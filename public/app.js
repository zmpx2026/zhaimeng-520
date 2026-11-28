import {
  $, $$, api, el, icon, avatarNode, setAvatar, formatRelative,
  toast, setBusy, showError, compressImage, formatCount,
} from './js/utils.js?v=20261128b';
import { renderPost, renderComment, renderFeedEmpty, MOODS } from './js/render.js?v=20261128a';

const state = {
  user: null,
  stats: null,
  site: { announcement: '雪落无声，认真生活的你值得被看见。' },
  checkins: [],
  commentsOpen: new Set(),
  composeImage: null,
  mood: 'life',
  musicOn: false,
  entering: false,
  loginAvatar: null,
};

const bgm = $('#bgm');
const BGM_SRC = bgm.getAttribute('src') || '/audio/snowfall.mp3';
bgm.volume = 0.8;
let musicWanted = false;
let musicUserPaused = false;
let musicRecoverTimer = 0;
let musicRecoverCount = 0;

const THEMES = [
  { key: 'light', label: '浅色', icon: 'i-sun' },
  { key: 'dark', label: '深色', icon: 'i-moon' },
  { key: 'blue', label: '浅蓝', icon: 'i-drop' },
];

init();

function init() {
  document.body.classList.add('welcome-open');
  try { sessionStorage.removeItem('zm-boot-retry'); } catch { /* ignore */ }
  armMusicAutostart();
  initPetals();
  initLoginAvatar();
  bindEvents();
  applyTheme(currentTheme());
  window.__zmBooted = true;
  boot();
}

function initPetals() {
  const layer = $('#petalLayer');
  if (!layer || document.documentElement.classList.contains('wx-lite')) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const count = window.innerWidth < 700 ? 15 : 24;
  for (let i = 0; i < count; i += 1) {
    const isSnow = i % 5 === 0;
    const node = el('span', isSnow ? 'snow-dot' : 'petal');
    node.style.left = `${Math.random() * 100}%`;
    node.style.animationDuration = `${12 + Math.random() * 14}s`;
    node.style.animationDelay = `${-Math.random() * 22}s`;
    node.style.setProperty('--drift', `${-80 + Math.random() * 190}px`);
    node.style.setProperty('--o', `${0.25 + Math.random() * 0.5}`);
    if (isSnow) {
      const size = 2 + Math.random() * 3;
      node.style.width = `${size}px`;
      node.style.height = `${size}px`;
    } else {
      node.style.width = `${7 + Math.random() * 7}px`;
      node.style.height = `${5 + Math.random() * 4}px`;
    }
    layer.appendChild(node);
  }
}

async function boot() {
  try {
    const [site, me] = await Promise.all([
      api('/api/site').catch(() => null),
      api('/api/me').catch((error) => {
        if (error?.status === 401) { try { localStorage.removeItem('zm-token'); } catch { /* ignore */ } }
        return null;
      }),
    ]);
    if (site) applySite(site);
    if (me) {
      state.user = me.user;
      state.stats = me.stats;
      applyUser();
      await loadFeed();
    }
  } catch (error) {
    console.error(error);
  }
}

function applySite(site) {
  state.site = site;
  $('#loginAnnouncement').textContent = site.announcement;
  $('#appAnnouncement').textContent = site.announcement;
}

function applyUser() {
  const user = state.user;
  if (!user) return;
  setAvatar($('#headerAvatar'), user);
  setAvatar($('#composeAvatar'), user);
  setAvatar($('#profileAvatar'), user);
  $('#composeName').textContent = user.nickname;
  $('#profileName').textContent = user.nickname;
  const days = Math.max(1, Math.floor((Date.now() - new Date(user.createdAt).getTime()) / 86400_000) + 1);
  $('#profileMeta').textContent = `加入小屋的第 ${days} 天`;
  updateProfileStats();
}

function updateProfileStats() {
  if (!state.user) return;
  const mine = state.checkins.filter((item) => item.user.id === state.user.id);
  const likes = mine.reduce((sum, item) => sum + (item.likes || 0), 0);
  $('#profilePosts').textContent = String(mine.length || state.stats?.total || 0);
  $('#profileLikes').textContent = String(likes);
  $('#profileDays').textContent = String(state.stats?.activeDays || 0);
}

async function loadFeed() {
  const [feed, me, site] = await Promise.all([
    api('/api/checkins?limit=100'),
    api('/api/me'),
    api('/api/site').catch(() => null),
  ]);
  state.checkins = feed.checkins || [];
  state.user = me.user;
  state.stats = me.stats;
  if (site) applySite(site);
  applyUser();
  renderFeed();
}

/* ------------------------------- entrance ------------------------------- */

async function enterSite() {
  if (state.entering) return;
  state.entering = true;
  playMusic().catch(() => toast('浏览器拦截了音乐，点右上角音乐按钮即可开启', 'error', 3600));
  const welcome = $('#welcome');
  welcome.classList.add('is-leaving');
  document.body.classList.remove('welcome-open');
  window.setTimeout(() => welcome.classList.add('hidden'), 620);
  if (state.user) {
    await showApp();
  } else {
    showLogin();
  }
}

/* 登录界面就响：先尝试自动播放，被拦截时等用户第一次触摸页面再自动开启 */
function armMusicAutostart() {
  document.addEventListener('pointerdown', () => {
    if (musicUserPaused || !bgm.paused) return;
    playMusic().catch(() => {});
  }, { passive: true });
  bgm.play().then(() => { musicWanted = true; updateMusicUi(); }).catch(() => {});
}

async function playMusic() {
  musicWanted = true;
  musicUserPaused = false;
  bgm.volume = 0.8;
  try {
    await bgm.play();
  } catch (error) {
    musicWanted = false;
    updateMusicUi();
    throw error;
  }
  updateMusicUi();
}

/* 网络抖动或微信后台切换导致中断时，自动续播（最多 3 次，避免死循环） */
function recoverMusic() {
  if (!musicWanted || musicRecoverTimer) return;
  musicRecoverTimer = window.setTimeout(() => {
    musicRecoverTimer = 0;
    if (!musicWanted) return;
    musicRecoverCount += 1;
    if (musicRecoverCount > 3) {
      toast('音乐加载不太顺，点右上角音乐按钮可重新开启', 'error', 3600);
      return;
    }
    bgm.src = BGM_SRC + '?r=' + Date.now();
    bgm.load();
    bgm.play().catch(() => {});
  }, 1200);
}

function updateMusicUi(labelText) {
  state.musicOn = !bgm.paused;
  ['#loginMusicBtn', '#musicBtn'].forEach((selector) => {
    const btn = $(selector);
    if (!btn) return;
    btn.classList.toggle('is-playing', state.musicOn);
    btn.classList.toggle('is-muted', !state.musicOn);
    btn.setAttribute('aria-pressed', state.musicOn ? 'true' : 'false');
  });
  const label = $('#musicState');
  if (label) label.textContent = labelText || (state.musicOn ? '播放中' : '已暂停');
}

async function toggleMusic() {
  if (bgm.paused) {
    try { await playMusic(); } catch { toast('音乐播放失败，请稍后再试', 'error'); }
  } else {
    musicWanted = false;
    musicUserPaused = true;
    bgm.pause();
    updateMusicUi();
  }
}

function showLogin() {
  document.body.classList.remove('is-app');
  document.body.classList.add('login-open');
  try {
    const savedName = localStorage.getItem('zm-nickname');
    const nameInput = $('#nicknameInput');
    if (savedName && nameInput && !nameInput.value) nameInput.value = savedName;
  } catch { /* ignore */ }
  $('#appView').classList.add('hidden');
  $('#loginView').classList.remove('hidden');
  applySite(state.site);
}

async function showApp() {
  document.body.classList.remove('login-open');
  document.body.classList.add('is-app');
  $('#loginView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  applyUser();
  applySite(state.site);
  if (!state.checkins.length) await loadFeed().catch(() => {});
  renderFeed();
  window.scrollTo({ top: 0 });
}

/* -------------------------------- login --------------------------------- */

const AVATAR_STORE_KEY = 'zm-login-avatar';

async function resolveLoginAvatar() {
  const choice = state.loginAvatar;
  if (!choice?.value) return null;
  return choice.value;
}

function applyLoginAvatar(choice) {
  state.loginAvatar = choice?.value ? { type: 'custom', value: choice.value } : null;
  const upload = $('#loginAvatarUpload');
  const custom = $('#loginAvatarCustom');
  const text = $('#loginAvatarText');
  if (upload) upload.classList.toggle('has-image', Boolean(state.loginAvatar));
  if (custom) {
    if (state.loginAvatar) {
      custom.src = state.loginAvatar.value;
      custom.hidden = false;
    } else {
      custom.removeAttribute('src');
      custom.hidden = true;
    }
  }
  if (text) text.hidden = Boolean(state.loginAvatar);
  const badge = $('#avatarPickState');
  if (badge) badge.textContent = state.loginAvatar ? '已设置' : '必选';
  try { localStorage.setItem(AVATAR_STORE_KEY, JSON.stringify(state.loginAvatar)); } catch { /* ignore */ }
}

function initLoginAvatar() {
  const upload = $('#loginAvatarUpload');
  const input = $('#loginAvatarInput');
  if (!upload || !input) return;
  input.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImage(file, { square: true, maxSize: 256, quality: 0.82 });
      applyLoginAvatar({ value: dataUrl });
    } catch (error) {
      toast(error.message, 'error');
    }
  });
  try {
    const saved = JSON.parse(localStorage.getItem(AVATAR_STORE_KEY) || 'null');
    if (saved?.value) applyLoginAvatar(saved);
  } catch { /* ignore */ }
}

async function submitLogin(event) {
  event.preventDefault();
  const nickname = $('#nicknameInput').value.trim();
  const password = $('#passwordInput').value;
  const errorNode = $('#loginError');
  showError(errorNode, '');
  if (Array.from(nickname).length < 2) return showError(errorNode, '网名至少需要 2 个字符');
  if (password.length < 6) return showError(errorNode, '密码至少需要 6 位');
  const btn = $('#loginBtn');
  setBusy(btn, true, '正在进入…');
  try {
    const avatar = state.loginAvatar ? await resolveLoginAvatar().catch(() => null) : null;
    const data = await api('/api/auth/login', { method: 'POST', body: { nickname, password, avatar } });
    /* 记住这台设备：下次点开直接进自己的账号 */
    try {
      if (data.token) localStorage.setItem('zm-token', data.token);
      localStorage.setItem('zm-nickname', data.user.nickname);
    } catch { /* ignore */ }
    state.user = data.user;
    state.stats = data.stats;
    await loadFeed();
    await showApp();
    toast(data.newAccount ? `欢迎加入，${data.user.nickname}！` : `欢迎回来，${data.user.nickname}`);
  } catch (error) {
    showError(errorNode, error.message);
  } finally {
    setBusy(btn, false);
  }
}

/* -------------------------------- feed ---------------------------------- */

function renderFeed() {
  const list = $('#feedList');
  if (!list) return;
  list.textContent = '';
  if (!state.checkins.length) {
    renderFeedEmpty(list, openCompose);
    return;
  }
  state.checkins.forEach((item) => {
    list.appendChild(renderPost(item, {
      currentUser: state.user,
      commentsOpen: state.commentsOpen.has(item.id),
      onToggleComments: toggleComments,
      onLike: toggleLike,
      onComment: submitComment,
      onImage: openLightbox,
      onDelete: deletePost,
    }));
  });
}

function toggleComments(id, button) {
  const open = !state.commentsOpen.has(id);
  if (open) state.commentsOpen.add(id);
  else state.commentsOpen.delete(id);
  const post = document.querySelector(`[data-checkin-id="${CSS.escape(id)}"]`);
  const section = post?.querySelector('.post-comments');
  if (section) section.hidden = !open;
  if (button) button.setAttribute('aria-expanded', open ? 'true' : 'false');
  // 不自动聚焦评论框：避免手机键盘弹起、页面被顶走
}

async function toggleLike(item, button) {
  try {
    const data = await api(`/api/checkins/${item.id}/like`, { method: 'POST' });
    item.liked = data.liked;
    item.likes = data.likes;
    button.classList.toggle('liked', item.liked);
    button.setAttribute('aria-pressed', item.liked ? 'true' : 'false');
    const count = button.querySelector('span');
    if (count) count.textContent = formatCount(item.likes);
    button.setAttribute('aria-label', `点赞，当前 ${item.likes || 0} 个赞`);
    const source = state.checkins.find((row) => row.id === item.id);
    if (source) { source.liked = item.liked; source.likes = item.likes; }
    updateProfileStats();
  } catch (error) {
    toast(error.message, 'error');
  }
}

async function submitComment(item, value, input) {
  try {
    const data = await api(`/api/checkins/${item.id}/comments`, { method: 'POST', body: { content: value } });
    item.comments = item.comments || [];
    item.comments.push(data.comment);
    state.commentsOpen.add(item.id);
    appendCommentToDom(item, data.comment);
    toast('评论已送达');
  } catch (error) {
    toast(error.message, 'error');
    input?.blur();
  }
}

function appendCommentToDom(item, comment) {
  const post = document.querySelector(`[data-checkin-id="${CSS.escape(item.id)}"]`);
  if (!post) return;
  const section = post.querySelector('.post-comments');
  if (section) section.hidden = false;
  const list = post.querySelector('.comment-list');
  if (!list) return;
  list.querySelector('.comment-empty')?.remove();
  list.appendChild(renderComment(comment));
  const button = post.querySelector('.post-action[aria-expanded]');
  if (button) {
    button.setAttribute('aria-expanded', 'true');
    const badge = button.querySelector('span');
    if (badge) badge.textContent = formatCount(item.comments.length);
  }
}

async function deletePost(item) {
  if (!window.confirm('确定删除这条动态吗？相关评论也会一起删除。')) return;
  try {
    await api(`/api/checkins/${item.id}`, { method: 'DELETE' });
    state.checkins = state.checkins.filter((row) => row.id !== item.id);
    state.commentsOpen.delete(item.id);
    renderFeed();
    updateProfileStats();
    toast('动态已删除');
  } catch (error) {
    toast(error.message, 'error');
  }
}

function openLightbox(src, title) {
  const img = $('#lightboxImage');
  img.src = src;
  img.alt = title || '动态图片';
  $('#lightbox').classList.remove('hidden');
  document.body.classList.add('modal-open');
}

function closeLightbox() {
  $('#lightbox').classList.add('hidden');
  $('#lightboxImage').removeAttribute('src');
  if (!document.querySelector('.modal:not(.hidden)')) document.body.classList.remove('modal-open');
}

/* -------------------------------- compose -------------------------------- */

function openCompose() {
  if (!state.user) return;
  const form = $('#composeForm');
  form.reset();
  state.composeImage = null;
  state.mood = 'life';
  $$('.mood-chip').forEach((chip) => chip.classList.toggle('active', chip.dataset.mood === 'life'));
  $('#composeCount').textContent = '0';
  $('#imageEmpty').classList.remove('hidden');
  $('#imagePreview').classList.add('hidden');
  $('#imageLoading').classList.add('hidden');
  $('#previewImage').removeAttribute('src');
  showError($('#composeError'), '');
  openModal('composeModal');
  window.setTimeout(() => $('#composeText').focus(), 360);
}

async function handleComposeImage(file) {
  if (!file) return;
  $('#imageEmpty').classList.add('hidden');
  $('#imagePreview').classList.add('hidden');
  $('#imageLoading').classList.remove('hidden');
  try {
    const dataUrl = await compressImage(file, { maxSize: 1280, quality: 0.8 });
    state.composeImage = dataUrl;
    $('#previewImage').src = dataUrl;
    $('#imagePreview').classList.remove('hidden');
  } catch (error) {
    toast(error.message, 'error');
    if (state.composeImage) $('#imagePreview').classList.remove('hidden');
    else $('#imageEmpty').classList.remove('hidden');
  } finally {
    $('#imageLoading').classList.add('hidden');
  }
}

function removeImage(event) {
  event?.stopPropagation();
  state.composeImage = null;
  $('#composeImage').value = '';
  $('#previewImage').removeAttribute('src');
  $('#imagePreview').classList.add('hidden');
  $('#imageEmpty').classList.remove('hidden');
}

async function submitCompose(event) {
  event.preventDefault();
  const text = $('#composeText').value.trim();
  const errorNode = $('#composeError');
  showError(errorNode, '');
  if (!text && !state.composeImage) return showError(errorNode, '写点什么，或者添加一张图片吧');
  const btn = $('#composeSubmit');
  setBusy(btn, true, '正在发布…');
  try {
    const data = await api('/api/checkins', {
      method: 'POST',
      body: { title: '', content: text, mood: state.mood, image: state.composeImage || null },
    });
    closeModal('composeModal');
    await loadFeed();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    window.setTimeout(() => {
      const post = document.querySelector(`[data-checkin-id="${CSS.escape(data.checkin.id)}"]`);
      if (post) {
        post.classList.add('is-highlight');
        window.setTimeout(() => post.classList.remove('is-highlight'), 1700);
      }
    }, 300);
    toast('已发布到朋友圈');
  } catch (error) {
    showError(errorNode, error.message);
  } finally {
    setBusy(btn, false);
  }
}

/* --------------------------------- theme --------------------------------- */

function currentTheme() {
  const key = document.documentElement.dataset.theme;
  return THEMES.some((item) => item.key === key) ? key : 'light';
}

function applyTheme(key) {
  const meta = THEMES.find((item) => item.key === key) || THEMES[0];
  if (meta.key === 'light') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = meta.key;
  const btn = $('#themeBtn');
  if (btn) {
    const use = btn.querySelector('use');
    if (use) use.setAttribute('href', '#' + meta.icon);
    btn.setAttribute('aria-label', `切换主题（当前：${meta.label}）`);
  }
  try { localStorage.setItem('zm-theme', meta.key); } catch { /* ignore */ }
}

function cycleTheme() {
  const order = THEMES.map((item) => item.key);
  const next = order[(order.indexOf(currentTheme()) + 1) % order.length];
  applyTheme(next);
  const meta = THEMES.find((item) => item.key === next);
  toast(`已切换到${meta.label}主题`);
}

/* ------------------------------- leaderboard ------------------------------ */

async function openLeaderboard() {
  const view = $('#leaderboardView');
  if (!view) return;
  view.classList.remove('hidden');
  document.body.classList.add('modal-open');
  view.scrollTop = 0;
  const list = $('#lbList');
  list.textContent = '';
  const loading = el('div', 'lb-loading', '正在统计大家的点赞…');
  list.appendChild(loading);
  try {
    const data = await api('/api/leaderboard');
    renderLeaderboard(data.leaderboard || []);
  } catch (error) {
    list.textContent = '';
    list.appendChild(el('div', 'lb-empty', error.message || '读取失败，请稍后再试'));
  }
}

function closeLeaderboard() {
  const view = $('#leaderboardView');
  if (!view) return;
  view.classList.add('hidden');
  if (!document.querySelector('.modal:not(.hidden)')) document.body.classList.remove('modal-open');
}

function renderLeaderboard(rows) {
  const list = $('#lbList');
  list.textContent = '';
  if (!rows.length) {
    list.appendChild(el('div', 'lb-empty', '还没有成员上榜，发布动态收获点赞吧。'));
    return;
  }
  rows.forEach((row) => {
    const card = el('div', 'lb-row');
    const rank = el('span', `lb-rank ${row.rank <= 3 ? 'r' + row.rank : ''}`, String(row.rank));
    card.appendChild(rank);
    card.appendChild(avatarNode(row, 'avatar lb-avatar'));
    const info = el('span', 'lb-info');
    info.appendChild(el('strong', '', row.nickname));
    info.appendChild(el('small', '', row.location ? row.location : '未设置归属地'));
    card.appendChild(info);
    const likes = el('span', 'lb-likes');
    likes.appendChild(icon('heart'));
    likes.appendChild(el('b', '', formatCount(row.likes)));
    card.appendChild(likes);
    list.appendChild(card);
  });
}

/* -------------------------------- profile -------------------------------- */

function openProfile() {
  if (!state.user) return;
  applyUser();
  updateProfileStats();
  const locationInput = $('#profileLocation');
  if (locationInput) locationInput.value = state.user.location || '';
  openModal('profileModal');
}

async function saveLocation() {
  const input = $('#profileLocation');
  const value = input.value.trim().replace(/\s+/g, ' ');
  const btn = $('#saveLocationBtn');
  setBusy(btn, true, '保存中');
  try {
    const data = await api('/api/me/location', { method: 'POST', body: { location: value } });
    state.user = data.user;
    input.value = data.user.location || '';
    toast(value ? `归属地已设为 ${value}` : '已恢复按 IP 自动显示');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    setBusy(btn, false);
  }
}

async function handleAvatar(file) {
  if (!file) return;
  const node = $('#profileAvatar');
  node.style.opacity = '.45';
  try {
    const dataUrl = await compressImage(file, { square: true, maxSize: 256, quality: 0.82 });
    const data = await api('/api/me/avatar', { method: 'POST', body: { image: dataUrl } });
    state.user = data.user;
    state.checkins.forEach((item) => {
      if (item.user.id === state.user.id) item.user = data.user;
      item.comments?.forEach((comment) => { if (comment.user.id === state.user.id) comment.user = data.user; });
    });
    applyUser();
    renderFeed();
    toast('头像换好啦');
  } catch (error) {
    toast(error.message, 'error');
  } finally {
    node.style.opacity = '';
    $('#avatarInput').value = '';
  }
}

async function logout() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
  try { localStorage.removeItem('zm-token'); } catch { /* ignore */ }
  state.user = null;
  state.stats = null;
  state.checkins = [];
  state.commentsOpen.clear();
  closeModal('profileModal');
  showLogin();
  window.scrollTo({ top: 0 });
  toast('已退出登录，期待下次见');
}

/* --------------------------------- modal --------------------------------- */

function openModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.remove('hidden');
  document.body.classList.add('modal-open');
  modal.scrollTop = 0;
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.add('hidden');
  if (!document.querySelector('.modal:not(.hidden)')) document.body.classList.remove('modal-open');
}

/* --------------------------------- events -------------------------------- */

function bindEvents() {
  $('#enterBtn').addEventListener('click', enterSite);
  $('#loginForm').addEventListener('submit', submitLogin);
  $('#togglePassword').addEventListener('click', () => {
    const input = $('#passwordInput');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('#togglePassword').textContent = show ? '隐藏' : '显示';
    $('#togglePassword').setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
  });
  $('#loginMusicBtn').addEventListener('click', toggleMusic);
  $('#musicBtn').addEventListener('click', toggleMusic);
  $('#profileMusicRow').addEventListener('click', toggleMusic);
  bgm.addEventListener('play', () => updateMusicUi());
  bgm.addEventListener('playing', () => { musicRecoverCount = 0; updateMusicUi(); });
  bgm.addEventListener('pause', () => { if (!document.hidden) updateMusicUi(); });
  bgm.addEventListener('waiting', () => { if (musicWanted) updateMusicUi('缓冲中'); });
  bgm.addEventListener('stalled', recoverMusic);
  bgm.addEventListener('error', recoverMusic);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (musicWanted && bgm.paused) bgm.play().catch(() => updateMusicUi());
  });

  $('#avatarBtn').addEventListener('click', openProfile);
  $('#composeBtn').addEventListener('click', openCompose);
  $('#profileAvatarBtn').addEventListener('click', () => $('#avatarInput').click());
  $('#changeAvatarBtn').addEventListener('click', () => $('#avatarInput').click());
  $('#avatarInput').addEventListener('change', (event) => handleAvatar(event.target.files?.[0]));
  $('#logoutBtn').addEventListener('click', logout);
  $('#themeBtn').addEventListener('click', cycleTheme);
  $('#leaderboardBtn').addEventListener('click', openLeaderboard);
  $('#lbBack').addEventListener('click', closeLeaderboard);
  $('#saveLocationBtn').addEventListener('click', saveLocation);

  document.addEventListener('click', (event) => {
    const close = event.target.closest('[data-close]');
    if (close) { closeModal(`${close.dataset.close}Modal`); return; }
  });

  const dropzone = $('#imageDrop');
  const imageInput = $('#composeImage');
  dropzone.addEventListener('click', (event) => {
    if (event.target.closest('#removeImage')) return;
    imageInput.click();
  });
  dropzone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); imageInput.click(); }
  });
  imageInput.addEventListener('change', (event) => handleComposeImage(event.target.files?.[0]));
  $('#removeImage').addEventListener('click', removeImage);
  ['dragenter', 'dragover'].forEach((name) => dropzone.addEventListener(name, (event) => {
    event.preventDefault(); dropzone.classList.add('dragover');
  }));
  ['dragleave', 'drop'].forEach((name) => dropzone.addEventListener(name, (event) => {
    event.preventDefault(); dropzone.classList.remove('dragover');
  }));
  dropzone.addEventListener('drop', (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) handleComposeImage(file);
  });

  $$('.mood-chip').forEach((chip) => chip.addEventListener('click', () => {
    state.mood = chip.dataset.mood;
    $$('.mood-chip').forEach((node) => node.classList.toggle('active', node === chip));
  }));
  $('#composeText').addEventListener('input', (event) => {
    $('#composeCount').textContent = String(Array.from(event.target.value).length);
  });
  $('#composeForm').addEventListener('submit', submitCompose);

  $('#lightbox').addEventListener('click', (event) => {
    if (event.target === $('#lightbox') || event.target.closest('.lightbox-close')) closeLightbox();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!$('#lightbox').classList.contains('hidden')) return closeLightbox();
    const open = $$('.modal:not(.hidden)').pop();
    if (open) closeModal(open.id);
  });
  window.addEventListener('beforeunload', () => bgm.pause());
}
