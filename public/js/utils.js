export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
export const ICON_NS = 'http://www.w3.org/2000/svg';
export const XLINK_NS = 'http://www.w3.org/1999/xlink';

export function icon(name, className = '') {
  const svg = document.createElementNS(ICON_NS, 'svg');
  if (className) svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ICON_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.appendChild(use);
  return svg;
}

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

export async function api(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = { Accept: 'application/json', ...(options.headers || {}) };
  if (method !== 'GET' && method !== 'HEAD') headers['X-ZM-CSRF'] = '1';
  try {
    const savedToken = localStorage.getItem('zm-token');
    if (savedToken) headers.Authorization = `Bearer ${savedToken}`;
  } catch { /* ignore */ }
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  const response = await fetch(path, {
    ...options, method, headers, credentials: 'same-origin', cache: 'no-store',
  });
  let payload = null;
  try { payload = await response.json(); } catch { /* ignore non json */ }
  if (!response.ok || !payload?.ok) {
    const error = new Error(payload?.error?.message || `请求失败 (${response.status})`);
    error.code = payload?.error?.code;
    error.status = response.status;
    throw error;
  }
  return payload.data;
}

export function avatarNode(user, sizeClass = 'avatar-md') {
  const node = el('span', `avatar ${sizeClass}`);
  if (user?.avatar) {
    const img = document.createElement('img');
    img.src = user.avatar;
    img.alt = `${user.nickname || '用户'}的头像`;
    img.loading = 'lazy';
    img.decoding = 'async';
    node.appendChild(img);
  } else {
    const name = user?.nickname || '雪';
    node.textContent = Array.from(name)[0] || '雪';
  }
  return node;
}

export function setAvatar(container, user) {
  container.textContent = '';
  if (user?.avatar) {
    const img = document.createElement('img');
    img.src = user.avatar;
    img.alt = `${user.nickname || '用户'}的头像`;
    container.appendChild(img);
  } else {
    container.textContent = Array.from(user?.nickname || '雪')[0] || '雪';
  }
}

export function formatCount(value) {
  const n = Number(value) || 0;
  if (n < 1000) return String(n);
  if (n < 10_000) return (n / 1000).toFixed(n % 1000 === 0 ? 0 : 1).replace(/\.0$/, '') + 'k';
  const k = n / 1000;
  const text = k >= 100 ? String(Math.round(k)) : k.toFixed(1).replace(/\.0$/, '');
  return text + 'k';
}

export function formatRelative(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  if (diff < 60_000) return '刚刚';
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((start - target) / 86400_000);
  if (days === 0) return `今天 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (days === 1) return '昨天';
  if (days > 1 && days < 7) return `${days} 天前`;
  if (date.getFullYear() === now.getFullYear()) return `${date.getMonth() + 1}月${date.getDate()}日`;
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatFullDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function greet() {
  const hour = new Date().getHours();
  if (hour < 5) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function todayLabel() {
  const now = new Date();
  const week = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];
  return `${now.getMonth() + 1}月${now.getDate()}日 · 星期${week}`;
}

export function toast(message, type = 'success', duration = 2800) {
  const stack = $('#toastStack');
  if (!stack) return;
  const node = el('div', `toast ${type === 'error' ? 'error' : ''}`);
  node.appendChild(icon(type === 'error' ? 'close' : 'check'));
  node.appendChild(el('span', '', message));
  stack.appendChild(node);
  setTimeout(() => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 320);
  }, duration);
}

export function setBusy(button, busy, label = '处理中…') {
  if (!button) return;
  if (busy) {
    if (!button.dataset.originalHtml) button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.innerHTML = `<span class="spinner"></span><span>${label}</span>`;
  } else {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    if (button.dataset.originalHtml) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
  }
}

export function debounce(fn, wait = 200) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function showError(node, message) {
  if (!node) return;
  node.textContent = message;
  node.hidden = !message;
}

export function isImageFile(file) {
  return file && /^image\/(jpeg|png|webp|gif|heic|heif)$/i.test(file.type);
}

const webpSupported = (() => {
  try {
    const c = document.createElement('canvas');
    c.width = 1; c.height = 1;
    return c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch {
    return false;
  }
})();

export async function compressImage(file, { maxSize = 1800, quality = 0.84, square = false, maxBytes = 4.6 * 1024 * 1024 } = {}) {
  if (!file) throw new Error('请选择图片');
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
  if (file.size > 20 * 1024 * 1024) throw new Error('图片超过 20MB，请先压缩后再上传');

  let source;
  let width;
  let height;
  try {
    if ('createImageBitmap' in window) {
      source = await createImageBitmap(file, { imageOrientation: 'from-image' });
      width = source.width;
      height = source.height;
    } else {
      source = await loadImage(URL.createObjectURL(file));
      width = source.naturalWidth;
      height = source.naturalHeight;
    }
    let sx = 0;
    let sy = 0;
    let sw = width;
    let sh = height;
    if (square) {
      const side = Math.min(width, height);
      sx = (width - side) / 2;
      sy = (height - side) / 2;
      sw = side;
      sh = side;
    }
    let targetW = sw;
    let targetH = sh;
    if (!square) {
      const scale = Math.min(1, maxSize / Math.max(sw, sh));
      targetW = Math.max(1, Math.round(sw * scale));
      targetH = Math.max(1, Math.round(sh * scale));
    } else {
      targetW = Math.min(256, Math.max(96, sw));
      targetH = targetW;
    }
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fdfdfd';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, targetW, targetH);
    if (source.close) source.close();

    let q = quality;
    const encode = (qualityValue) => {
      if (webpSupported) {
        const webp = canvas.toDataURL('image/webp', qualityValue);
        if (webp.startsWith('data:image/webp')) return webp;
      }
      return canvas.toDataURL('image/jpeg', qualityValue);
    };
    let dataUrl = encode(q);
    while (dataUrl.length * 0.75 > maxBytes && q > 0.5) {
      q -= 0.08;
      dataUrl = encode(q);
    }
    if (dataUrl === 'data:,' || !dataUrl.startsWith('data:image/')) throw new Error('图片处理失败，请换一张试试');
    return dataUrl;
  } catch (error) {
    if (source?.close) source.close?.();
    throw error;
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败')); };
    img.src = url;
  });
}

export function openConfirm({ title = '确认操作', text = '此操作无法撤销。', confirmText = '确认', danger = false } = {}) {
  return new Promise((resolve) => {
    const modal = el('div', 'modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.style.zIndex = '160';
    const backdrop = el('div', 'modal-backdrop');
    const sheet = el('div', 'sheet');
    sheet.style.width = 'min(380px, 100%)';
    const head = el('div', 'sheet-head');
    head.style.marginBottom = '10px';
    head.appendChild(el('h2', '', title));
    head.style.fontSize = '22px';
    const p = el('p', '', text);
    p.style.color = '#7f7e95';
    p.style.fontSize = '12px';
    p.style.lineHeight = '1.7';
    const actions = el('div', '');
    actions.style.display = 'flex';
    actions.style.gap = '8px';
    actions.style.marginTop = '22px';
    const cancel = el('button', 'btn btn-ghost', '取消');
    cancel.type = 'button';
    cancel.style.flex = '1';
    const confirm = el('button', 'btn btn-primary', confirmText);
    confirm.type = 'button';
    confirm.style.flex = '1';
    if (danger) confirm.style.background = 'linear-gradient(135deg,#e66a78,#d95364)';
    actions.append(cancel, confirm);
    sheet.append(head, p, actions);
    modal.append(backdrop, sheet);
    document.body.appendChild(modal);
    document.body.classList.add('modal-open');
    const finish = (value) => {
      modal.remove();
      if (!document.querySelector('.modal:not(.hidden)')) document.body.classList.remove('modal-open');
      resolve(value);
    };
    cancel.addEventListener('click', () => finish(false));
    confirm.addEventListener('click', () => finish(true));
    backdrop.addEventListener('click', () => finish(false));
  });
}
