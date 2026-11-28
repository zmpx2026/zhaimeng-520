import express from 'express';
import compression from 'compression';
import path from 'node:path';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildDemoDb } from './scripts/demo-data.js';
import { createPgStore } from './pg-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const IS_PROD = process.env.NODE_ENV === 'production';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Piaoxue@2026';
const STORAGE_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'storage'));
const UPLOAD_DIR = path.join(STORAGE_DIR, 'uploads');
const DB_FILE = path.join(STORAGE_DIR, 'db.json');
const SECRET_FILE = path.join(STORAGE_DIR, 'secret.key');
const SESSION_DAYS = 180;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const COOKIE_USER = 'zm_session';
const COOKIE_ADMIN = 'zm_admin';

const MOODS = new Set(['study', 'life', 'food', 'game', 'other']);
const OWNER_ID = 'owner';
const OWNER_USER = { id: OWNER_ID, nickname: '宅萌飘雪', avatar: '/assets/logo.svg', createdAt: '2026-01-01T00:00:00.000Z' };
const DEFAULT_ANNOUNCEMENT = '雪落无声，认真生活的你值得被看见。欢迎来到宅萌飘雪的小屋，今天也要好好打卡呀。';

await fsp.mkdir(UPLOAD_DIR, { recursive: true });

const DATABASE_URL = (process.env.DATABASE_URL || '').trim();
let pgStore = null;
if (DATABASE_URL) {
  const candidate = createPgStore(DATABASE_URL);
  try {
    await candidate.init();
    pgStore = candidate;
    console.log('[storage] 已连接 Postgres，动态与图片会持久保存');
  } catch (error) {
    console.error('[storage] Postgres 连接失败，暂时回退到本地文件存储：', error.message);
    await candidate.close().catch(() => {});
  }
}

const secret = await loadSecret();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression({ threshold: 512 }));
app.use(securityHeaders);
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

/* ------------------------------ data store ------------------------------ */

let db = await loadDb();
let saveChain = Promise.resolve();

if (!db.users.length && !db.checkins.length && process.env.SEED_DEMO !== '0') {
  db = await buildDemoDb();
  await saveDb();
  console.log('[db] 空数据目录，已自动写入演示内容');
}

function nowIso() {
  return new Date().toISOString();
}

function newId() {
  return crypto.randomBytes(9).toString('base64url');
}

async function loadSecret() {
  if (pgStore) {
    const existing = await pgStore.readSecret('session');
    if (existing) return existing;
    const value = crypto.randomBytes(48).toString('base64url');
    await pgStore.writeSecret('session', value);
    return value;
  }
  try {
    return await fsp.readFile(SECRET_FILE, 'utf8');
  } catch {
    const value = crypto.randomBytes(48).toString('base64url');
    await fsp.mkdir(path.dirname(SECRET_FILE), { recursive: true });
    await fsp.writeFile(SECRET_FILE, value, { mode: 0o600 });
    return value;
  }
}

function normalizeDb(parsed) {
  parsed.users ||= [];
  parsed.checkins ||= [];
  parsed.comments ||= [];
  parsed.settings ||= { announcement: DEFAULT_ANNOUNCEMENT };
  parsed.settings.announcement ||= DEFAULT_ANNOUNCEMENT;
  if (!Array.isArray(parsed.settings.bannedIps)) parsed.settings.bannedIps = [];
  if (!Number.isInteger(parsed.settings.dailyPostLimit) || parsed.settings.dailyPostLimit < 1 || parsed.settings.dailyPostLimit > 100) {
    parsed.settings.dailyPostLimit = 5;
  }
  for (const checkin of parsed.checkins) {
    if (!Array.isArray(checkin.likes)) checkin.likes = [];
    if (!Number.isInteger(checkin.likeCount) || checkin.likeCount < 0) {
      checkin.likeCount = checkin.likes.length;
    }
    if (!Number.isInteger(checkin.views) || checkin.views < 0) checkin.views = 0;
    if (!Array.isArray(checkin.viewedBy)) checkin.viewedBy = [];
  }
  return parsed;
}

async function persistFresh(fresh) {
  if (pgStore) {
    await pgStore.writeState(fresh);
    return;
  }
  await fsp.mkdir(path.dirname(DB_FILE), { recursive: true });
  await fsp.writeFile(DB_FILE, JSON.stringify(fresh, null, 2), 'utf8');
}

async function loadDb() {
  if (pgStore) {
    // 数据库模式：读失败就直接启动失败，绝不能用空数据覆盖线上内容
    const state = await pgStore.readState();
    if (state) return normalizeDb(state);
  } else {
    try {
      const raw = await fsp.readFile(DB_FILE, 'utf8');
      return normalizeDb(JSON.parse(raw));
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('[db] 读取失败，已创建新数据文件：', error.message);
    }
  }
  const fresh = {
    meta: { version: 1, createdAt: nowIso() },
    settings: { announcement: DEFAULT_ANNOUNCEMENT, updatedAt: nowIso() },
    users: [],
    checkins: [],
    comments: [],
  };
  await persistFresh(fresh);
  return fresh;
}

function saveDb() {
  const snapshot = JSON.stringify(db, null, 2);
  saveChain = saveChain.then(async () => {
    if (pgStore) {
      await pgStore.writeState(snapshot);
      return;
    }
    await fsp.mkdir(path.dirname(DB_FILE), { recursive: true });
    const tmp = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, snapshot, 'utf8');
    await fsp.rename(tmp, DB_FILE);
  }).catch((error) => {
    console.error('[db] 保存失败：', error);
    throw error;
  });
  return saveChain;
}
/* --------------------------------- geo ---------------------------------- */

const geoCache = new Map();

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === '::1' || ip === 'localhost') return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(ip)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true;
  if (/^(fc|fd|fe80)/i.test(ip) && ip.includes(':')) return true;
  return false;
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')
    .map((part) => part.trim().replace(/^\[|\]$/g, '').replace(/^::ffff:/i, ''))
    .filter(Boolean);
  const direct = String(req.ip || '').replace(/^::ffff:/i, '').trim();
  const chain = [...forwarded, direct].filter(Boolean);
  return chain.find((ip) => !isPrivateIp(ip)) || chain[0] || '';
}

function trimRegion(value) {
  return String(value || '').replace(/(省|市|自治区|特别行政区|自治州)$/u, '').trim();
}

async function fetchJson(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'zhaimeng-piaoxue/1.0' } });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function rememberGeo(ip, value) {
  const ttl = value.region || value.city ? 86_400_000 : 600_000;
  geoCache.set(ip, { value, at: Date.now(), ttl });
  if (geoCache.size > 800) geoCache.delete(geoCache.keys().next().value);
  return value;
}

async function lookupLocation(ip) {
  if (!ip) return { region: '', city: '' };
  if (isPrivateIp(ip)) {
    return process.env.RENDER ? { region: '', city: '' } : { region: '本机', city: '' };
  }
  const cached = geoCache.get(ip);
  if (cached && Date.now() - cached.at < (cached.ttl || 86_400_000)) return cached.value;

  const primary = await fetchJson(`http://ip-api.com/json/${encodeURIComponent(ip)}?lang=zh-CN&fields=status,country,regionName,city`, 3000);
  if (primary && primary.status === 'success') {
    const value = {
      region: trimRegion(primary.regionName) || trimRegion(primary.country),
      city: trimRegion(primary.city),
    };
    if (value.region || value.city) return rememberGeo(ip, value);
  }

  const fallback = await fetchJson(`https://ip.zxinc.org/api.php?type=json&ip=${encodeURIComponent(ip)}`, 3000);
  const head = String(fallback?.data?.location || '').split(/\s+/)[0] || '';
  const parts = head.split(/[–\-]/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    const value = { region: trimRegion(parts[1]), city: trimRegion(parts[2] || '') };
    if (value.region || value.city) return rememberGeo(ip, value);
  }
  return rememberGeo(ip, { region: '', city: '' });
}

function formatLocation(location) {
  if (!location) return '';
  const parts = [location.region, location.city].filter(Boolean);
  if (parts.length === 2 && parts[0] === parts[1]) parts.pop();
  return parts.join(' ');
}

/* --------------------------- bans & daily limit -------------------------- */

const dayKeyFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
});

function chinaDayKey(date = new Date()) {
  return dayKeyFormatter.format(date);
}

function isValidIp(value) {
  const ip = String(value || '').trim();
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
    return ip.split('.').every((part) => Number(part) <= 255);
  }
  return /^[0-9a-fA-F:]{2,45}$/.test(ip) && ip.includes(':');
}

function isBannedIp(ip) {
  if (!ip) return false;
  return (db.settings.bannedIps || []).some((entry) => entry.ip === ip);
}

/* ------------------------------- security ------------------------------- */

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "connect-src 'self'",
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '));
  next();
}

const buckets = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || now > bucket.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}
setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) if (now > bucket.reset) buckets.delete(key);
}, 60_000).unref();

function csrfGuard(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (req.get('x-zm-csrf') !== '1') {
    return fail(res, 403, 'CSRF_REJECTED', '请求来源校验失败，请刷新页面后重试');
  }
  next();
}

/* -------------------------------- tokens -------------------------------- */

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signToken(payload) {
  const body = b64url(JSON.stringify(payload));
  const signature = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, signature] = token.split('.');
  const expected = crypto.createHmac('sha256', secret).update(body).digest();
  let received;
  try { received = Buffer.from(signature, 'base64url'); } catch { return null; }
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) {
      try { out[key] = decodeURIComponent(value); } catch { out[key] = value; }
    }
  }
  return out;
}

function setSessionCookie(req, res, name, token) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const secure = req.secure ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${name}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

function clearCookie(res, name) {
  res.append('Set-Cookie', `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

function userToken(user) {
  return signToken({ kind: 'user', uid: user.id, exp: Date.now() + SESSION_DAYS * 86400_000 });
}

function adminToken() {
  return signToken({ kind: 'admin', exp: Date.now() + 12 * 3600_000 });
}

/* 登录态同时接受 Cookie 与本机保存的 Bearer 令牌：微信清 Cookie 时也能免登录回来 */
function requestToken(req) {
  const cookieToken = parseCookies(req)[COOKIE_USER];
  if (cookieToken) return cookieToken;
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return '';
}

function currentUser(req) {
  const payload = verifyToken(requestToken(req));
  if (!payload || payload.kind !== 'user') return null;
  const user = db.users.find((item) => item.id === payload.uid);
  return user || null;
}

function isAdmin(req) {
  const payload = verifyToken(parseCookies(req)[COOKIE_ADMIN]);
  return Boolean(payload && payload.kind === 'admin');
}

function requireUser(req, res, next) {
  const user = currentUser(req);
  if (!user) return fail(res, 401, 'UNAUTHORIZED', '登录状态已失效，请重新登录');
  req.user = user;
  next();
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return fail(res, 401, 'ADMIN_UNAUTHORIZED', '管理员登录已失效，请重新登录');
  next();
}

/* -------------------------------- helpers ------------------------------- */

function fail(res, status, code, message) {
  return res.status(status).json({ ok: false, error: { code, message } });
}

function ok(res, data, status = 200) {
  return res.status(status).json({ ok: true, data });
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);
}

function normalizeNickname(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ');
}

function nicknameKey(value) {
  return normalizeNickname(value).toLocaleLowerCase('zh-CN');
}

function validNickname(name) {
  const length = Array.from(name).length;
  return length >= 2 && length <= 16 && /^[\p{L}\p{N}\p{Extended_Pictographic}·_.-]+$/u.test(name);
}

function publicUser(user) {
  return {
    id: user.id,
    nickname: user.nickname,
    avatar: user.avatar || null,
    location: user.location || '',
    createdAt: user.createdAt,
  };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, derived) => {
      if (error) reject(error);
      else resolve({ salt, hash: derived.toString('hex') });
    });
  });
}

async function verifyPassword(password, user) {
  const derived = await new Promise((resolve, reject) => {
    crypto.scrypt(password, user.passwordSalt, 64, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
  const stored = Buffer.from(user.passwordHash, 'hex');
  return stored.length === derived.length && crypto.timingSafeEqual(stored, derived);
}

function dateKey(iso) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(iso));
}

function dayNumber(key) {
  const [year, month, day] = key.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / 86400_000);
}

function userStats(userId) {
  const posts = db.checkins.filter((item) => item.userId === userId);
  const days = new Set(posts.map((item) => dateKey(item.createdAt)));
  const sorted = [...days].sort();
  let streak = 0;
  if (sorted.length) {
    const today = dayNumber(dateKey(nowIso()));
    const last = dayNumber(sorted[sorted.length - 1]);
    if (today - last <= 1) {
      streak = 1;
      for (let i = sorted.length - 1; i > 0; i -= 1) {
        if (dayNumber(sorted[i]) - dayNumber(sorted[i - 1]) === 1) streak += 1;
        else break;
      }
    }
  }
  return {
    total: posts.length,
    activeDays: days.size,
    streak,
    firstCheckinAt: posts.length ? posts.reduce((min, item) => item.createdAt < min ? item.createdAt : min, posts[0].createdAt) : null,
    lastCheckinAt: posts.length ? posts.reduce((max, item) => item.createdAt > max ? item.createdAt : max, posts[0].createdAt) : null,
  };
}

function leaderboard() {
  return db.users.map((user) => {
    const stats = userStats(user.id);
    return { user: publicUser(user), ...stats };
  }).filter((row) => row.total > 0).sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (b.activeDays !== a.activeDays) return b.activeDays - a.activeDays;
    if (a.firstCheckinAt && b.firstCheckinAt && a.firstCheckinAt !== b.firstCheckinAt) {
      return a.firstCheckinAt.localeCompare(b.firstCheckinAt);
    }
    return a.user.createdAt.localeCompare(b.user.createdAt);
  }).map((row, index) => ({ ...row, rank: index + 1 }));
}

function commentsFor(checkinId) {
  return db.comments
    .filter((comment) => comment.checkinId === checkinId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((comment) => {
      const author = db.users.find((user) => user.id === comment.userId);
      return {
        id: comment.id,
        content: comment.content,
        createdAt: comment.createdAt,
        user: author ? publicUser(author) : (comment.userId === OWNER_ID ? OWNER_USER : { id: null, nickname: '已注销用户', avatar: null }),
      };
    });
}

function checkinView(checkin, viewerId, options = {}) {
  const author = db.users.find((user) => user.id === checkin.userId);
  const likes = Array.isArray(checkin.likes) ? checkin.likes : [];
  const likeCount = Number.isInteger(checkin.likeCount) ? checkin.likeCount : likes.length;
  const views = Number.isInteger(checkin.views) ? checkin.views : 0;
  const view = {
    id: checkin.id,
    title: checkin.title,
    content: checkin.content || '',
    mood: checkin.mood,
    image: checkin.image,
    createdAt: checkin.createdAt,
    likes: likeCount,
    views,
    pinned: Boolean(checkin.pinned),
    location: formatLocation(checkin.location),
    liked: viewerId ? likes.includes(viewerId) : false,
    isMine: viewerId ? checkin.userId === viewerId : false,
    user: author ? publicUser(author) : { id: null, nickname: '已注销用户', avatar: null },
    comments: commentsFor(checkin.id),
  };
  if (options.private) {
    view.ip = checkin.ip || null;
    view.locationRaw = checkin.location || null;
    view.pinned = Boolean(checkin.pinned);
  }
  return view;
}
function recordCheckinViews(checkins, viewerId) {
  if (!viewerId) return false;
  let changed = false;
  for (const checkin of checkins) {
    if (checkin.userId === viewerId) continue;
    if (!Array.isArray(checkin.viewedBy)) checkin.viewedBy = [];
    if (checkin.viewedBy.includes(viewerId)) continue;
    checkin.viewedBy.push(viewerId);
    checkin.views = (Number.isInteger(checkin.views) ? checkin.views : 0) + 1;
    changed = true;
  }
  return changed;
}

function parseImage(dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const match = /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;
  let ext;
  if (match[1] === 'jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) ext = 'jpg';
  else if (match[1] === 'png' && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ext = 'png';
  else if (match[1] === 'webp' && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') ext = 'webp';
  else return null;
  return { buffer, ext };
}

const MIME_BY_EXT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

async function saveImage(dataUrl, prefix) {
  const parsed = parseImage(dataUrl);
  if (!parsed) return { error: '图片格式不支持，或图片超过 5MB' };
  const filename = `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(5).toString('hex')}.${parsed.ext}`;
  if (pgStore) {
    await pgStore.putImage(filename, MIME_BY_EXT[parsed.ext], parsed.buffer);
  } else {
    await fsp.writeFile(path.join(UPLOAD_DIR, filename), parsed.buffer);
  }
  return { url: `/uploads/${filename}` };
}

async function deleteUpload(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return;
  const filename = path.basename(url);
  if (pgStore) {
    await pgStore.deleteImage(filename).catch(() => {});
    return;
  }
  const full = path.join(UPLOAD_DIR, filename);
  if (path.dirname(full) !== UPLOAD_DIR) return;
  await fsp.unlink(full).catch(() => {});
}

/* --------------------------------- site/* --------------------------------- site --------------------------------- */

app.get('/api/health', (req, res) => ok(res, { status: 'ok', storage: pgStore ? 'postgres' : 'file', rev: (process.env.RENDER_GIT_COMMIT || '').slice(0, 7), time: nowIso() }));

app.get('/api/site', (req, res) => {
  return ok(res, {
    announcement: db.settings.announcement,
    stats: {
      members: db.users.length,
      checkins: db.checkins.length,
      comments: db.comments.length,
    },
  });
});

app.use('/api', csrfGuard);

/* --------------------------------- auth --------------------------------- */

app.post('/api/auth/login', async (req, res) => {
  if (!rateLimit(`login:${clientIp(req)}`, 20, 60_000)) return fail(res, 429, 'TOO_MANY', '操作太频繁，请稍后再试');
  const nickname = normalizeNickname(req.body?.nickname);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!validNickname(nickname)) return fail(res, 400, 'BAD_NICKNAME', '网名需为 2–16 个字符，支持中英文、数字、常用符号与 Emoji');
  if (password.length < 6 || password.length > 64) return fail(res, 400, 'BAD_PASSWORD', '密码长度需为 6–64 位');

  const key = nicknameKey(nickname);
  let user = db.users.find((item) => item.nicknameKey === key);
  const newAccount = !user;
  const ip = clientIp(req);
  if (isBannedIp(ip)) return fail(res, 403, 'IP_BANNED', '你的网络已被管理员限制登录，如有疑问请联系管理员');

  if (user) {
    const valid = await verifyPassword(password, user);
    if (!valid) return fail(res, 401, 'WRONG_PASSWORD', '这个网名已经被使用，密码不正确');
    if (!user.avatar && req.body?.avatar) {
      const savedAvatar = await saveImage(req.body.avatar, 'avatar');
      if (!savedAvatar.error) user.avatar = savedAvatar.url;
    }
    user.lastLoginAt = nowIso();
    user.lastIp = ip;
  } else {
    let avatar = null;
    if (req.body?.avatar) {
      const savedAvatar = await saveImage(req.body.avatar, 'avatar');
      if (savedAvatar.error) return fail(res, 400, 'BAD_AVATAR', savedAvatar.error);
      avatar = savedAvatar.url;
    }
    if (!avatar) return fail(res, 400, 'NEED_AVATAR', '第一次登录请先设置一个头像');
    const { salt, hash } = await hashPassword(password);
    user = {
      id: newId(),
      nickname,
      nicknameKey: key,
      passwordSalt: salt,
      passwordHash: hash,
      avatar,
      createdAt: nowIso(),
      lastLoginAt: nowIso(),
      lastIp: ip,
    };
    db.users.push(user);
  }

  await saveDb();
  const token = userToken(user);
  setSessionCookie(req, res, COOKIE_USER, token);
  return ok(res, { user: publicUser(user), stats: userStats(user.id), newAccount, token });
});

app.post('/api/auth/logout', (req, res) => {
  clearCookie(res, COOKIE_USER);
  return ok(res, { loggedOut: true });
});

app.get('/api/me', (req, res) => {
  const user = currentUser(req);
  if (!user) return fail(res, 401, 'UNAUTHORIZED', '请先登录');
  /* 用令牌自动登录成功时，顺手补回 Cookie，后续请求更稳 */
  if (!parseCookies(req)[COOKIE_USER]) setSessionCookie(req, res, COOKIE_USER, userToken(user));
  const stats = userStats(user.id);
  const rank = leaderboard().find((row) => row.user.id === user.id)?.rank || null;
  return ok(res, { user: publicUser(user), stats: { ...stats, rank } });
});

app.post('/api/me/avatar', requireUser, async (req, res) => {
  if (!rateLimit(`avatar:${clientIp(req)}`, 10, 60_000)) return fail(res, 429, 'TOO_MANY', '上传太频繁，请稍后再试');
  const saved = await saveImage(req.body?.image, 'avatar');
  if (saved.error) return fail(res, 400, 'BAD_IMAGE', saved.error);
  const old = req.user.avatar;
  req.user.avatar = saved.url;
  await saveDb();
  await deleteUpload(old);
  return ok(res, { user: publicUser(req.user) });
});

app.post('/api/me/location', requireUser, async (req, res) => {
  if (!rateLimit(`location:${req.user.id}`, 10, 60_000)) return fail(res, 429, 'TOO_MANY', '改太频繁啦，稍后再试');
  const raw = normalizeNickname(req.body?.location || '');
  const length = Array.from(raw).length;
  if (raw && (length < 2 || length > 20)) return fail(res, 400, 'BAD_LOCATION', '归属地需为 2–20 个字符');
  req.user.location = raw;
  await saveDb();
  return ok(res, { user: publicUser(req.user) });
});

app.get('/api/leaderboard', async (req, res) => {
  const rows = db.users.map((user) => {
    const posts = db.checkins.filter((item) => item.userId === user.id);
    const likes = posts.reduce((sum, item) => sum + (Number(item.likeCount) || 0), 0);
    let location = user.location || '';
    if (!location) {
      const latest = [...posts].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
      location = formatLocation(latest?.location) || '';
    }
    return {
      id: user.id,
      nickname: user.nickname,
      avatar: user.avatar || null,
      location,
      likes,
      posts: posts.length,
    };
  })
    .sort((a, b) => b.likes - a.likes || b.posts - a.posts || a.nickname.localeCompare(b.nickname, 'zh-CN'))
    .slice(0, 100)
    .map((row, index) => ({ ...row, rank: index + 1 }));
  return ok(res, { leaderboard: rows, total: db.users.length });
});

/* -------------------------------- checkins ------------------------------- */

app.get('/api/checkins', async (req, res) => {
  const viewer = currentUser(req);
  const mood = typeof req.query.mood === 'string' ? req.query.mood : '';
  const limit = Math.min(Math.max(Number(req.query.limit) || 60, 1), 100);
  const visible = [...db.checkins]
    .sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.createdAt.localeCompare(a.createdAt);
    })
    .filter((item) => !mood || item.mood === mood)
    .slice(0, limit);
  if (recordCheckinViews(visible, viewer?.id)) await saveDb();
  const rows = visible.map((item) => checkinView(item, viewer?.id));
  return ok(res, { checkins: rows, total: db.checkins.length });
});

app.post('/api/checkins', requireUser, async (req, res) => {
  if (isBannedIp(clientIp(req))) return fail(res, 403, 'IP_BANNED', '你的网络已被限制发布动态');
  if (!rateLimit(`checkin:${req.user.id}`, 12, 60_000)) return fail(res, 429, 'TOO_MANY', '打卡太频繁，休息一下再来吧');
  const dailyLimit = db.settings.dailyPostLimit || 5;
  if (dailyLimit > 0) {
    const key = chinaDayKey();
    const todayCount = db.checkins.filter((item) => item.userId === req.user.id && chinaDayKey(new Date(item.createdAt)) === key).length;
    if (todayCount >= dailyLimit) return fail(res, 429, 'DAILY_LIMIT', `今天已经发了 ${dailyLimit} 条动态了，明天再来吧`);
  }
  const title = cleanText(req.body?.title, 40);
  const content = cleanText(req.body?.content, 500);
  const mood = MOODS.has(req.body?.mood) ? req.body.mood : 'life';
  if (!title && !content && !req.body?.image) {
    return fail(res, 400, 'EMPTY_POST', '写点什么，或者添加一张图片吧');
  }

  let saved = { url: null };
  if (req.body?.image) {
    saved = await saveImage(req.body.image, 'checkin');
    if (saved.error) return fail(res, 400, 'BAD_IMAGE', saved.error);
  }

  const ip = clientIp(req);
  const location = req.user.location ? { region: req.user.location, city: '' } : await lookupLocation(ip);

  const checkin = {
    id: newId(),
    userId: req.user.id,
    ip,
    location,
    title,
    content,
    mood,
    image: saved.url,
    likes: [],
    likeCount: 0,
    views: 0,
    viewedBy: [],
    createdAt: nowIso(),
  };
  db.checkins.push(checkin);
  await saveDb();
  return ok(res, { checkin: checkinView(checkin, req.user.id) }, 201);
});

app.post('/api/checkins/:id/like', requireUser, async (req, res) => {
  const checkin = db.checkins.find((item) => item.id === req.params.id);
  if (!checkin) return fail(res, 404, 'NOT_FOUND', '这条动态不存在');
  if (!Array.isArray(checkin.likes)) checkin.likes = [];
  if (!Number.isInteger(checkin.likeCount) || checkin.likeCount < 0) checkin.likeCount = checkin.likes.length;
  const index = checkin.likes.indexOf(req.user.id);
  if (index >= 0) {
    checkin.likes.splice(index, 1);
    checkin.likeCount = Math.max(0, checkin.likeCount - 1);
  } else {
    checkin.likes.push(req.user.id);
    checkin.likeCount += 1;
  }
  await saveDb();
  return ok(res, { liked: index < 0, likes: checkin.likeCount });
});

app.delete('/api/checkins/:id', requireUser, async (req, res) => {
  const index = db.checkins.findIndex((item) => item.id === req.params.id);
  if (index === -1) return fail(res, 404, 'NOT_FOUND', '这条动态不存在');
  const checkin = db.checkins[index];
  if (checkin.userId !== req.user.id && !isAdmin(req)) return fail(res, 403, 'FORBIDDEN', '只能删除自己的动态');
  db.checkins.splice(index, 1);
  db.comments = db.comments.filter((comment) => comment.checkinId !== checkin.id);
  await saveDb();
  await deleteUpload(checkin.image);
  return ok(res, { deleted: true });
});

app.post('/api/checkins/:id/comments', requireUser, async (req, res) => {
  if (isBannedIp(clientIp(req))) return fail(res, 403, 'IP_BANNED', '你的网络已被限制发表评论');
  if (!rateLimit(`comment:${req.user.id}`, 15, 60_000)) return fail(res, 429, 'TOO_MANY', '评论太快啦，慢一点说');
  const checkin = db.checkins.find((item) => item.id === req.params.id);
  if (!checkin) return fail(res, 404, 'NOT_FOUND', '这条动态不存在');
  const content = cleanText(req.body?.content, 200);
  if (!content) return fail(res, 400, 'BAD_COMMENT', '评论不能为空（200 字以内）');
  const comment = { id: newId(), checkinId: checkin.id, userId: req.user.id, content, createdAt: nowIso() };
  db.comments.push(comment);
  await saveDb();
  const author = db.users.find((user) => user.id === req.user.id);
  return ok(res, {
    comment: { id: comment.id, content, createdAt: comment.createdAt, user: publicUser(author) },
  }, 201);
});

app.get('/api/leaderboard', (req, res) => {
  const rows = leaderboard();
  const viewer = currentUser(req);
  const mine = viewer ? rows.find((row) => row.user.id === viewer.id) || null : null;
  return ok(res, { leaderboard: rows.slice(0, 50), me: mine, totalMembers: db.users.length });
});

/* --------------------------------- admin --------------------------------- */

app.post('/api/admin/login', rateLimitAdmin, async (req, res) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const supplied = Buffer.from(password);
  const expected = Buffer.from(ADMIN_PASSWORD);
  const same = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  if (!same) return fail(res, 401, 'WRONG_ADMIN_PASSWORD', '后台密码不正确');
  setSessionCookie(req, res, COOKIE_ADMIN, adminToken());
  return ok(res, { loggedIn: true });
});

function rateLimitAdmin(req, res, next) {
  if (!rateLimit(`admin:${clientIp(req)}`, 8, 60_000)) return fail(res, 429, 'TOO_MANY', '尝试次数过多，请一分钟后再试');
  next();
}

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  clearCookie(res, COOKIE_ADMIN);
  return ok(res, { loggedOut: true });
});

app.get('/api/admin/session', (req, res) => ok(res, { loggedIn: isAdmin(req) }));

app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const posts = [...db.checkins].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  }).slice(0, 100).map((item) => checkinView(item, null, { private: true }));

  const users = [...db.users]
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .map((user) => ({
      id: user.id,
      nickname: user.nickname,
      avatar: user.avatar || null,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt || null,
      lastIp: user.lastIp || null,
      posts: db.checkins.filter((item) => item.userId === user.id).length,
    }));

  return ok(res, {
    settings: {
      announcement: db.settings.announcement,
      updatedAt: db.settings.updatedAt,
      dailyPostLimit: db.settings.dailyPostLimit,
      bannedIps: db.settings.bannedIps,
    },
    stats: {
      users: db.users.length,
      checkins: db.checkins.length,
      comments: db.comments.length,
    },
    posts,
    users,
    adminIp: clientIp(req),
  });
});
app.put('/api/admin/settings', requireAdmin, async (req, res) => {
  const announcement = cleanText(req.body?.announcement, 200);
  if (!announcement) return fail(res, 400, 'BAD_ANNOUNCEMENT', '公告内容不能为空（200 字以内）');
  db.settings.announcement = announcement;
  db.settings.updatedAt = nowIso();
  await saveDb();
  return ok(res, { settings: db.settings });
});

app.post('/api/admin/bans', requireAdmin, async (req, res) => {
  const ip = String(req.body?.ip || '').trim();
  if (!isValidIp(ip)) return fail(res, 400, 'BAD_IP', '请输入正确的 IP 地址');
  if (!db.settings.bannedIps.some((entry) => entry.ip === ip)) {
    db.settings.bannedIps.push({ ip, at: nowIso() });
    await saveDb();
  }
  return ok(res, { bannedIps: db.settings.bannedIps });
});

app.delete('/api/admin/bans/:ip', requireAdmin, async (req, res) => {
  const ip = String(req.params.ip || '').trim();
  const before = db.settings.bannedIps.length;
  db.settings.bannedIps = db.settings.bannedIps.filter((entry) => entry.ip !== ip);
  if (db.settings.bannedIps.length === before) return fail(res, 404, 'NOT_FOUND', '这个 IP 不在封禁列表里');
  await saveDb();
  return ok(res, { bannedIps: db.settings.bannedIps });
});

app.put('/api/admin/limits', requireAdmin, async (req, res) => {
  const dailyPostLimit = Number(req.body?.dailyPostLimit);
  if (!Number.isInteger(dailyPostLimit) || dailyPostLimit < 1 || dailyPostLimit > 100) {
    return fail(res, 400, 'BAD_LIMIT', '每日发帖上限需为 1–100 的整数');
  }
  db.settings.dailyPostLimit = dailyPostLimit;
  await saveDb();
  return ok(res, { dailyPostLimit });
});

app.put('/api/admin/checkins/:id/stats', requireAdmin, async (req, res) => {
  const checkin = db.checkins.find((item) => item.id === req.params.id);
  if (!checkin) return fail(res, 404, 'NOT_FOUND', '动态不存在');
  const likes = Number(req.body?.likes);
  const views = Number(req.body?.views);
  if (!Number.isInteger(likes) || likes < 0 || likes > 999_999_999) {
    return fail(res, 400, 'BAD_LIKE_COUNT', '点赞数需为 0–999999999 的整数');
  }
  if (!Number.isInteger(views) || views < 0 || views > 999_999_999) {
    return fail(res, 400, 'BAD_VIEW_COUNT', '浏览量需为 0–999999999 的整数');
  }
  checkin.likeCount = likes;
  checkin.views = views;
  await saveDb();
  return ok(res, { checkin: checkinView(checkin, null) });
});

app.delete('/api/admin/checkins/:id', requireAdmin, async (req, res) => {
  const index = db.checkins.findIndex((item) => item.id === req.params.id);
  if (index === -1) return fail(res, 404, 'NOT_FOUND', '动态不存在');
  const [checkin] = db.checkins.splice(index, 1);
  db.comments = db.comments.filter((comment) => comment.checkinId !== checkin.id);
  await saveDb();
  await deleteUpload(checkin.image);
  return ok(res, { deleted: true });
});

app.delete('/api/admin/comments/:id', requireAdmin, async (req, res) => {
  const before = db.comments.length;
  db.comments = db.comments.filter((comment) => comment.id !== req.params.id);
  if (db.comments.length === before) return fail(res, 404, 'NOT_FOUND', '评论不存在');
  await saveDb();
  return ok(res, { deleted: true });
});

app.put('/api/admin/checkins/:id/pin', requireAdmin, async (req, res) => {
  const checkin = db.checkins.find((item) => item.id === req.params.id);
  if (!checkin) return fail(res, 404, 'NOT_FOUND', '动态不存在');
  checkin.pinned = Boolean(req.body?.pinned);
  await saveDb();
  return ok(res, { checkin: checkinView(checkin, null, { private: true }) });
});

app.post('/api/admin/checkins/:id/comments', requireAdmin, async (req, res) => {
  const checkin = db.checkins.find((item) => item.id === req.params.id);
  if (!checkin) return fail(res, 404, 'NOT_FOUND', '动态不存在');
  const content = cleanText(req.body?.content, 200);
  if (!content) return fail(res, 400, 'BAD_COMMENT', '评论不能为空（200 字以内）');
  const comment = { id: newId(), checkinId: checkin.id, userId: OWNER_ID, content, createdAt: nowIso() };
  db.comments.push(comment);
  await saveDb();
  return ok(res, { comment: { id: comment.id, content: comment.content, createdAt: comment.createdAt, user: OWNER_USER } }, 201);
});

app.post('/api/admin/users/:id/password', requireAdmin, async (req, res) => {
  const user = db.users.find((item) => item.id === req.params.id);
  if (!user) return fail(res, 404, 'NOT_FOUND', '用户不存在');
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 6 || password.length > 64) return fail(res, 400, 'BAD_PASSWORD', '新密码长度需为 6–64 位');
  const { salt, hash } = await hashPassword(password);
  user.passwordSalt = salt;
  user.passwordHash = hash;
  await saveDb();
  return ok(res, { reset: true, userId: user.id });
});

app.put('/api/admin/users/:id', requireAdmin, async (req, res) => {
  const user = db.users.find((item) => item.id === req.params.id);
  if (!user) return fail(res, 404, 'NOT_FOUND', '用户不存在');
  if (typeof req.body?.nickname === 'string') {
    const nickname = normalizeNickname(req.body.nickname);
    if (!validNickname(nickname)) return fail(res, 400, 'BAD_NICKNAME', '网名需为 2–16 个字符，支持中英文、数字、常用符号与 Emoji');
    const key = nicknameKey(nickname);
    if (db.users.some((item) => item.id !== user.id && item.nicknameKey === key)) {
      return fail(res, 409, 'NICKNAME_TAKEN', '这个网名已经有其他成员在用了');
    }
    user.nickname = nickname;
    user.nicknameKey = key;
  }
  let oldAvatar = null;
  if (req.body?.avatar) {
    const saved = await saveImage(req.body.avatar, 'avatar');
    if (saved.error) return fail(res, 400, 'BAD_IMAGE', saved.error);
    oldAvatar = user.avatar;
    user.avatar = saved.url;
  }
  await saveDb();
  if (oldAvatar) await deleteUpload(oldAvatar);
  return ok(res, { user: publicUser(user) });
});

app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
  const index = db.users.findIndex((item) => item.id === req.params.id);
  if (index === -1) return fail(res, 404, 'NOT_FOUND', '用户不存在');
  if (db.users.length <= 1) return fail(res, 400, 'LAST_USER', '至少要保留一个成员');
  const [user] = db.users.splice(index, 1);
  const posts = db.checkins.filter((item) => item.userId === user.id);
  const postIds = new Set(posts.map((item) => item.id));
  db.checkins = db.checkins.filter((item) => item.userId !== user.id);
  db.comments = db.comments.filter((item) => item.userId !== user.id && !postIds.has(item.checkinId));
  await saveDb();
  for (const post of posts) await deleteUpload(post.image);
  await deleteUpload(user.avatar);
  return ok(res, { deleted: true, posts: posts.length });
});

/* -------------------------------- static -------------------------------- */

/* 图片热缓存：同一张图第二次被请求时直接走内存，省掉一次数据库往返 */
const imageCache = new Map();
const IMAGE_CACHE_MAX_BYTES = 48 * 1024 * 1024;
let imageCacheBytes = 0;
function rememberImage(name, row) {
  if (!row || !row.buffer || row.buffer.length > 6 * 1024 * 1024) return;
  imageCache.set(name, row);
  imageCacheBytes += row.buffer.length;
  while (imageCacheBytes > IMAGE_CACHE_MAX_BYTES && imageCache.size) {
    const [key, old] = imageCache.entries().next().value;
    imageCache.delete(key);
    imageCacheBytes -= old.buffer.length;
  }
}

if (pgStore) {
  app.get('/uploads/:name', async (req, res, next) => {
    try {
      const name = path.basename(req.params.name);
      const etag = '"' + name + '"';
      res.setHeader('ETag', etag);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', IS_PROD ? 'public, max-age=31536000, immutable' : 'no-store');
      if (req.headers['if-none-match'] === etag) return res.status(304).end();
      let row = imageCache.get(name);
      if (row) {
        imageCache.delete(name);
        imageCache.set(name, row);
      } else {
        row = await pgStore.getImage(name);
        if (!row) return res.status(404).type('text/plain').send('Not found');
        rememberImage(name, row);
      }
      res.setHeader('Content-Type', row.mime);
      return res.send(row.buffer);
    } catch (error) {
      return next(error);
    }
  });
} else {
  app.use('/uploads', express.static(UPLOAD_DIR, {
    fallthrough: false,
    maxAge: IS_PROD ? '30d' : 0,
    immutable: IS_PROD,
    setHeaders(res) { res.setHeader('X-Content-Type-Options', 'nosniff'); },
  }));
}
app.use(express.static(path.join(__dirname, 'public'), {
  extensions: ['html'],
  maxAge: IS_PROD ? '1h' : 0,
  setHeaders(res, filename) {
    if (filename.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store');
      return;
    }
    if (/\.(js|mjs|css|json|webmanifest)$/i.test(filename)) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }
  },
}));

app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return fail(res, 404, 'NOT_FOUND', '接口不存在');
  return res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error('[server]', error);
  if (error.type === 'entity.too.large') return fail(res, 413, 'PAYLOAD_TOO_LARGE', '上传内容过大，请压缩图片后重试');
  if (error instanceof SyntaxError && 'body' in error) return fail(res, 400, 'BAD_JSON', '请求内容格式错误');
  if (error.status === 404) return fail(res, 404, 'NOT_FOUND', '资源不存在');
  return fail(res, 500, 'INTERNAL_ERROR', '服务器开小差了，请稍后重试');
});

app.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ❄  宅萌飘雪的专属朋友圈已启动');
  console.log(`  ➜  网站：http://localhost:${PORT}`);
  console.log(`  ➜  后台：http://localhost:${PORT}/admin`);
  if (!process.env.ADMIN_PASSWORD) {
    console.log('  ⚠  当前使用默认后台密码 Piaoxue@2026，部署前请设置 ADMIN_PASSWORD 环境变量');
  }
  console.log('');
});
