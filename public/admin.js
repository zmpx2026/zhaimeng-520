import { $, api, el, icon, formatRelative, setBusy, showError, avatarNode } from './js/utils.js';

const loginSection = $('#adminLogin');
const dashboard = $('#adminDashboard');
const logoutBtn = $('#adminLogout');
let savedAnnouncement = '';

init();

async function init() {
  const local = ['localhost', '127.0.0.1', '::1'].includes(location.hostname);
  if (local) $('#localPasswordHint').classList.remove('hidden');
  const deadline = new Promise((resolve) => setTimeout(resolve, 1200));
  try {
    const session = await api('/api/admin/session');
    await deadline;
    if (session.loggedIn) await showDashboard();
    else showLogin();
  } catch {
    await deadline;
    showLogin();
  }
  bindEvents();
}

function showLogin() {
  loginSection.classList.remove('hidden');
  dashboard.classList.add('hidden');
  logoutBtn.classList.add('hidden');
  setTimeout(() => $('#adminPassword')?.focus(), 200);
}

async function showDashboard() {
  loginSection.classList.add('hidden');
  dashboard.classList.remove('hidden');
  logoutBtn.classList.remove('hidden');
  await loadOverview();
}

async function loadOverview() {
  const list = $('#adminPostList');
  list.innerHTML = '<div class="admin-loading">正在读小屋里的故事…</div>';
  try {
    const data = await api('/api/admin/overview');
    $('#adminUsers').textContent = String(data.stats.users);
    $('#adminCheckins').textContent = String(data.stats.checkins);
    $('#adminComments').textContent = String(data.stats.comments);
    savedAnnouncement = data.settings.announcement;
    const input = $('#announcementInput');
    input.value = data.settings.announcement;
    updatePreview();
    $('#savedState').textContent = '已同步';
    $('#savedState').classList.remove('unsaved');
    renderPosts(data.posts);
  } catch (error) {
    if (error.status === 401) {
      showLogin();
      return;
    }
    list.innerHTML = '<div class="admin-empty">读取失败，请刷新重试</div>';
    toast(error.message, true);
  }
}

function renderPosts(posts) {
  const list = $('#adminPostList');
  list.textContent = '';
  $('#postsCount').textContent = `${posts.length} 条`;
  if (!posts.length) {
    list.innerHTML = '<div class="admin-empty">小屋里还没有打卡，等待第一片雪花。</div>';
    return;
  }
  posts.forEach((post) => {
    const wrap = el('div', 'admin-post-wrap');
    const row = el('div', 'admin-post');
    if (post.image) {
      const img = document.createElement('img');
      img.className = 'admin-post-thumb';
      img.src = post.image;
      img.alt = post.title || '动态图片';
      img.loading = 'lazy';
      row.appendChild(img);
    } else {
      const placeholder = el('div', 'admin-post-thumb admin-post-noimg');
      placeholder.appendChild(icon('image'));
      row.appendChild(placeholder);
    }

    const info = el('div', 'admin-post-info');
    info.appendChild(el('strong', '', post.title || '无标题动态'));
    info.appendChild(el('p', '', post.content || '（没有填写正文）'));
    const meta = el('div', 'admin-post-meta');
    meta.appendChild(el('span', '', `${post.user.nickname} · ${formatRelative(post.createdAt)}`));
    meta.appendChild(el('span', '', `❤ ${post.likes || 0}`));
    meta.appendChild(el('span', '', `💬 ${post.comments?.length || 0}`));
    meta.appendChild(el('span', '', `👁 ${post.views || 0}`));
    info.appendChild(meta);
    row.appendChild(info);

    const del = el('button', 'admin-post-delete');
    del.type = 'button';
    del.title = '删除动态';
    del.setAttribute('aria-label', '删除动态');
    del.appendChild(icon('trash'));
    del.addEventListener('click', () => deletePost(post));
    row.appendChild(del);
    wrap.appendChild(row);

    const editor = el('div', 'admin-stat-editor');
    editor.appendChild(el('span', 'admin-stat-editor-label', '数据调整'));
    const likesField = el('label', '', '点赞');
    const likesInput = document.createElement('input');
    likesInput.type = 'number';
    likesInput.min = '0';
    likesInput.max = '999999999';
    likesInput.step = '1';
    likesInput.value = String(post.likes || 0);
    likesInput.setAttribute('aria-label', `「${post.title || '动态'}」的点赞数`);
    likesField.appendChild(likesInput);
    editor.appendChild(likesField);

    const viewsField = el('label', '', '浏览');
    const viewsInput = document.createElement('input');
    viewsInput.type = 'number';
    viewsInput.min = '0';
    viewsInput.max = '999999999';
    viewsInput.step = '1';
    viewsInput.value = String(post.views || 0);
    viewsInput.setAttribute('aria-label', `「${post.title || '动态'}」的浏览量`);
    viewsField.appendChild(viewsInput);
    editor.appendChild(viewsField);

    const saveStats = el('button', 'admin-stat-save', '保存数据');
    saveStats.type = 'button';
    saveStats.addEventListener('click', () => savePostStats(post, editor));
    editor.appendChild(saveStats);
    wrap.appendChild(editor);

    if (post.comments?.length) {
      const comments = el('div', 'admin-comments');
      post.comments.forEach((comment) => {
        const commentRow = el('div', 'admin-comment-row');
        commentRow.appendChild(avatarNode(comment.user, 'avatar avatar-xs'));
        const text = el('p', '', '');
        text.appendChild(el('strong', '', `${comment.user.nickname}：`));
        text.appendChild(document.createTextNode(comment.content));
        commentRow.appendChild(text);
        const remove = el('button', 'admin-comment-delete', '删除');
        remove.type = 'button';
        remove.addEventListener('click', () => deleteComment(comment, post));
        commentRow.appendChild(remove);
        comments.appendChild(commentRow);
      });
      wrap.appendChild(comments);
    }
    list.appendChild(wrap);
  });
}

async function deletePost(post) {
  if (!window.confirm(`确定删除「${post.title}」吗？相关评论也会一起删除。`)) return;
  try {
    await api(`/api/admin/checkins/${post.id}`, { method: 'DELETE' });
    toast('动态已删除');
    await loadOverview();
  } catch (error) {
    toast(error.message, true);
  }
}

async function deleteComment(comment, post) {
  if (!window.confirm('确定删除这条评论吗？')) return;
  try {
    await api(`/api/admin/comments/${comment.id}`, { method: 'DELETE' });
    toast('评论已删除');
    await loadOverview();
  } catch (error) {
    toast(error.message, true);
  }
}

async function savePostStats(post, editor) {
  const likesInput = editor.querySelector('label:nth-of-type(1) input');
  const viewsInput = editor.querySelector('label:nth-of-type(2) input');
  const likes = Number(likesInput?.value);
  const views = Number(viewsInput?.value);
  if (!Number.isInteger(likes) || likes < 0 || likes > 999_999_999) {
    toast('点赞数需为 0–999999999 的整数', true);
    likesInput?.focus();
    return;
  }
  if (!Number.isInteger(views) || views < 0 || views > 999_999_999) {
    toast('浏览量需为 0–999999999 的整数', true);
    viewsInput?.focus();
    return;
  }
  const btn = editor.querySelector('.admin-stat-save');
  setBusy(btn, true, '保存中…');
  try {
    const data = await api(`/api/admin/checkins/${post.id}/stats`, {
      method: 'PUT',
      body: { likes, views },
    });
    post.likes = data.checkin.likes;
    post.views = data.checkin.views;
    const meta = editor.closest('.admin-post-wrap')?.querySelector('.admin-post-meta');
    const stats = meta?.querySelectorAll('span');
    if (stats?.[1]) stats[1].textContent = `❤ ${post.likes}`;
    if (stats?.[3]) stats[3].textContent = `👁 ${post.views}`;
    toast('点赞数与浏览量已保存');
  } catch (error) {
    if (error.status === 401) showLogin();
    toast(error.message, true);
  } finally {
    setBusy(btn, false);
  }
}

function updatePreview() {
  const input = $('#announcementInput');
  const value = input.value.trim() || '雪落无声，认真生活的你值得被看见。';
  $('#announcementPreview').textContent = value;
  $('#announcementCount').textContent = String(Array.from(input.value).length);
  const dirty = input.value.trim() !== savedAnnouncement;
  $('#savedState').textContent = dirty ? '待保存' : '已同步';
  $('#savedState').classList.toggle('unsaved', dirty);
}

async function saveAnnouncement() {
  const input = $('#announcementInput');
  const value = input.value.trim();
  if (!value) {
    toast('公告不能为空', true);
    input.focus();
    return;
  }
  const btn = $('#saveAnnouncement');
  setBusy(btn, true, '保存中…');
  try {
    const data = await api('/api/admin/settings', { method: 'PUT', body: { announcement: value } });
    savedAnnouncement = data.settings.announcement;
    input.value = savedAnnouncement;
    updatePreview();
    toast('公告已保存，刷新网站即可看到');
  } catch (error) {
    if (error.status === 401) showLogin();
    toast(error.message, true);
  } finally {
    setBusy(btn, false);
  }
}

function bindEvents() {
  $('#adminLoginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = $('#adminPassword').value;
    const errorNode = $('#adminLoginError');
    showError(errorNode, '');
    const btn = $('#adminLoginBtn');
    setBusy(btn, true, '验证中…');
    try {
      await api('/api/admin/login', { method: 'POST', body: { password } });
      $('#adminPassword').value = '';
      await showDashboard();
    } catch (error) {
      showError(errorNode, error.message);
    } finally {
      setBusy(btn, false);
    }
  });
  $('#announcementInput').addEventListener('input', updatePreview);
  $('#saveAnnouncement').addEventListener('click', saveAnnouncement);
  logoutBtn.addEventListener('click', async () => {
    try { await api('/api/admin/logout', { method: 'POST' }); } catch { /* ignore */ }
    showLogin();
  });
}

function toast(message, isError = false) {
  const stack = $('#adminToast');
  if (!stack) return;
  const node = el('div', `toast ${isError ? 'error' : ''}`);
  node.appendChild(icon(isError ? 'close' : 'check'));
  node.appendChild(el('span', '', message));
  stack.appendChild(node);
  setTimeout(() => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 320);
  }, 2800);
}
