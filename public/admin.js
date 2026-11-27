import { $, api, el, icon, formatRelative, formatCount, setBusy, showError, avatarNode, compressImage } from './js/utils.js?v=20261127l';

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
    const adminIp = $('#adminIpHint');
    if (adminIp) adminIp.textContent = data.adminIp || '—';
    renderBans(data.settings.bannedIps || []);
    const limitInput = $('#dailyLimitInput');
    if (limitInput) limitInput.value = String(data.settings.dailyPostLimit || 5);
    updateLimitState(data.settings.dailyPostLimit || 5);
    renderPosts(data.posts);
    renderUsers(data.users || []);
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
    if (post.pinned) wrap.classList.add('is-pinned');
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
    meta.appendChild(el('span', '', `❤ ${formatCount(post.likes)}`));
    meta.appendChild(el('span', '', `💬 ${formatCount(post.comments?.length || 0)}`));
    meta.appendChild(el('span', '', `👁 ${formatCount(post.views)}`));
    if (post.location) meta.appendChild(el('span', 'admin-loc', `📍 ${post.location}`));
    if (post.ip) meta.appendChild(el('span', 'admin-ip', `IP ${post.ip}`));
    info.appendChild(meta);
    row.appendChild(info);

    const tools = el('div', 'admin-post-tools');

    const pin = el('button', `admin-tool-btn ${post.pinned ? 'is-on' : ''}`, post.pinned ? '取消置顶' : '置顶');
    pin.type = 'button';
    pin.addEventListener('click', () => togglePin(post, pin));
    tools.appendChild(pin);

    const talk = el('button', 'admin-tool-btn', '评论');
    talk.type = 'button';
    talk.setAttribute('aria-expanded', 'false');
    tools.appendChild(talk);

    const del = el('button', 'admin-post-delete');
    del.type = 'button';
    del.title = '删除动态';
    del.setAttribute('aria-label', '删除动态');
    del.appendChild(icon('trash'));
    del.addEventListener('click', () => deletePost(post));
    tools.appendChild(del);
    row.appendChild(tools);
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

    const box = el('div', 'admin-comments-box');
    box.hidden = true;
    const commentList = el('div', 'admin-comments');
    box.appendChild(commentList);
    const form = el('form', 'admin-comment-form');
    const input = document.createElement('input');
    input.type = 'text';
    input.maxLength = 200;
    input.placeholder = '以「宅萌飘雪」的身份评论…';
    input.setAttribute('aria-label', '评论内容');
    const send = el('button', 'admin-comment-send', '发送');
    send.type = 'submit';
    form.append(input, send);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const value = input.value.trim();
      if (!value) { input.focus(); return; }
      send.disabled = true;
      try {
        const data = await api(`/api/admin/checkins/${post.id}/comments`, { method: 'POST', body: { content: value } });
        post.comments = [...(post.comments || []), data.comment];
        input.value = '';
        fillComments(commentList, post);
        talk.textContent = `评论 ${formatCount(post.comments.length)}`;
        toast('评论已发布');
      } catch (error) {
        toast(error.message, true);
      } finally {
        send.disabled = false;
      }
    });
    box.appendChild(form);
    fillComments(commentList, post);
    talk.textContent = `评论 ${formatCount(post.comments?.length || 0)}`;
    talk.addEventListener('click', () => {
      box.hidden = !box.hidden;
      talk.setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
      if (!box.hidden) input.focus({ preventScroll: true });
    });
    wrap.appendChild(box);
    list.appendChild(wrap);
  });
}

function fillComments(container, post) {
  container.textContent = '';
  if (!post.comments?.length) {
    container.appendChild(el('p', 'admin-comment-empty', '还没有评论，写第一条吧。'));
    return;
  }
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
    container.appendChild(commentRow);
  });
}

async function togglePin(post, button) {
  const next = !post.pinned;
  button.disabled = true;
  try {
    const data = await api(`/api/admin/checkins/${post.id}/pin`, { method: 'PUT', body: { pinned: next } });
    post.pinned = data.checkin.pinned;
    button.textContent = post.pinned ? '取消置顶' : '置顶';
    button.classList.toggle('is-on', post.pinned);
    button.closest('.admin-post-wrap')?.classList.toggle('is-pinned', post.pinned);
    toast(post.pinned ? '已置顶，首页会排在最前面' : '已取消置顶');
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

function renderUsers(users) {
  const list = $('#adminUserList');
  if (!list) return;
  list.textContent = '';
  $('#usersCount').textContent = `${users.length} 人`;
  if (!users.length) {
    list.innerHTML = '<div class="admin-empty">还没有注册成员。</div>';
    return;
  }
  users.forEach((user) => {
    const row = el('div', 'admin-user-row');
    row.appendChild(avatarNode(user, 'avatar avatar-sm'));
    const info = el('div', 'admin-user-info');
    info.appendChild(el('strong', '', user.nickname));
    const lines = el('p', '', '');
    lines.appendChild(el('span', '', `注册 ${formatFull(user.createdAt)}`));
    lines.appendChild(el('span', '', ` 最近 ${formatFull(user.lastLoginAt)}`));
    lines.appendChild(el('span', '', ` ${user.posts} 条动态`));
    info.appendChild(lines);
    const ip = el('p', 'admin-user-ip', '');
    ip.appendChild(el('span', '', `IP ${user.lastIp || '未知'}`));
    info.appendChild(ip);
    row.appendChild(info);
    const actions = el('div', 'admin-user-actions');
    const edit = el('button', 'admin-tool-btn', '编辑');
    edit.type = 'button';
    edit.addEventListener('click', () => editUser(user));
    actions.appendChild(edit);
    const reset = el('button', 'admin-tool-btn', '重置密码');
    reset.type = 'button';
    reset.addEventListener('click', () => resetPassword(user));
    actions.appendChild(reset);
    const del = el('button', 'admin-tool-btn danger', '删除');
    del.type = 'button';
    del.addEventListener('click', () => deleteUser(user));
    actions.appendChild(del);
    row.appendChild(actions);
    list.appendChild(row);
  });
}

function formatFull(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function editUser(user) {
  const modal = el('div', 'modal');
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  const backdrop = el('div', 'modal-backdrop');
  backdrop.addEventListener('click', () => modal.remove());
  modal.appendChild(backdrop);

  const sheet = el('div', 'sheet admin-edit-sheet');
  const head = el('div', 'sheet-head');
  const title = el('div');
  title.appendChild(el('span', 'eyebrow', 'EDIT MEMBER'));
  title.appendChild(el('h2', '', '编辑成员'));
  head.appendChild(title);
  const closeBtn = el('button', 'sheet-close');
  closeBtn.type = 'button';
  closeBtn.appendChild(icon('close'));
  closeBtn.addEventListener('click', () => modal.remove());
  head.appendChild(closeBtn);
  sheet.appendChild(head);

  let avatarData = null;
  const avatarBox = el('div', 'admin-edit-avatar');
  let preview = avatarNode(user, 'avatar admin-edit-avatar-img');
  const pickBtn = el('button', 'admin-edit-pick');
  pickBtn.type = 'button';
  pickBtn.appendChild(preview);
  pickBtn.appendChild(el('span', 'admin-edit-hint', '点击更换头像'));
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/*';
  file.hidden = true;
  pickBtn.addEventListener('click', () => file.click());
  file.addEventListener('change', async (event) => {
    const picked = event.target.files?.[0];
    event.target.value = '';
    if (!picked) return;
    try {
      avatarData = await compressImage(picked, { square: true, maxSize: 256, quality: 0.82 });
      const next = avatarNode({ nickname: nameInput.value.trim() || user.nickname, avatar: avatarData }, 'avatar admin-edit-avatar-img');
      preview.replaceWith(next);
      preview = next;
      toast('新头像已选择，记得点保存');
    } catch (error) {
      toast(error.message, true);
    }
  });
  avatarBox.append(pickBtn, file);
  sheet.appendChild(avatarBox);

  const field = el('label', 'field');
  field.appendChild(el('span', 'field-label', '网名'));
  const wrap = el('span', 'input-wrap');
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 16;
  nameInput.value = user.nickname;
  wrap.appendChild(nameInput);
  field.appendChild(wrap);
  sheet.appendChild(field);

  const actions = el('div', 'admin-edit-actions');
  const cancel = el('button', 'btn btn-ghost', '取消');
  cancel.type = 'button';
  cancel.addEventListener('click', () => modal.remove());
  const save = el('button', 'btn btn-primary', '保存修改');
  save.type = 'button';
  save.addEventListener('click', async () => {
    const nickname = nameInput.value.trim();
    if (Array.from(nickname).length < 2) {
      toast('网名至少需要 2 个字符', true);
      nameInput.focus();
      return;
    }
    setBusy(save, true, '保存中…');
    try {
      await api(`/api/admin/users/${user.id}`, { method: 'PUT', body: { nickname, avatar: avatarData || undefined } });
      toast('成员资料已更新');
      modal.remove();
      await loadOverview();
    } catch (error) {
      if (error.status === 401) showLogin();
      toast(error.message, true);
    } finally {
      setBusy(save, false);
    }
  });
  actions.append(cancel, save);
  sheet.appendChild(actions);

  modal.appendChild(sheet);
  document.body.appendChild(modal);
}

async function deleteUser(user) {
  if (!window.confirm(`确定删除成员「${user.nickname}」吗？TA 的动态、评论和图片会一起删除，无法恢复。`)) return;
  try {
    await api(`/api/admin/users/${user.id}`, { method: 'DELETE' });
    toast(`成员「${user.nickname}」已删除`);
    await loadOverview();
  } catch (error) {
    if (error.status === 401) showLogin();
    toast(error.message, true);
  }
}

async function resetPassword(user) {
  const next = window.prompt(`给「${user.nickname}」设置新密码（6–64 位）`, '');
  if (next === null) return;
  if (next.length < 6 || next.length > 64) { toast('密码长度需为 6–64 位', true); return; }
  try {
    await api(`/api/admin/users/${user.id}/password`, { method: 'POST', body: { password: next } });
    toast(`「${user.nickname}」的密码已重置`);
  } catch (error) {
    toast(error.message, true);
  }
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

function renderBans(list) {
  const box = $('#banList');
  const count = $('#bansCount');
  if (count) count.textContent = `${list.length} 个 IP`;
  if (!box) return;
  box.textContent = '';
  if (!list.length) {
    box.appendChild(el('p', 'ban-empty', '还没有封禁任何 IP。'));
    return;
  }
  list.forEach((entry) => {
    const row = el('div', 'ban-row');
    row.appendChild(el('code', '', entry.ip));
    const btn = el('button', 'admin-tool-btn', '解封');
    btn.type = 'button';
    btn.addEventListener('click', () => unbanIp(entry.ip));
    row.appendChild(btn);
    box.appendChild(row);
  });
}

async function banIp() {
  const input = $('#banIpInput');
  const ip = input.value.trim();
  if (!ip) {
    input.focus();
    toast('先填一个 IP 地址', true);
    return;
  }
  const btn = $('#banIpBtn');
  setBusy(btn, true, '封禁中');
  try {
    const data = await api('/api/admin/bans', { method: 'POST', body: { ip } });
    renderBans(data.bannedIps || []);
    input.value = '';
    toast(`已封禁 ${ip}`);
  } catch (error) {
    if (error.status === 401) showLogin();
    toast(error.message, true);
  } finally {
    setBusy(btn, false);
  }
}

async function unbanIp(ip) {
  try {
    const data = await api(`/api/admin/bans/${encodeURIComponent(ip)}`, { method: 'DELETE' });
    renderBans(data.bannedIps || []);
    toast(`已解封 ${ip}`);
  } catch (error) {
    if (error.status === 401) showLogin();
    toast(error.message, true);
  }
}

function updateLimitState(value) {
  const state = $('#limitState');
  if (state) state.textContent = `当前上限：${value} 条 / 天`;
}

async function saveDailyLimit() {
  const input = $('#dailyLimitInput');
  const value = Number(input.value);
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    toast('请输入 1–100 的整数', true);
    input.focus();
    return;
  }
  const btn = $('#saveLimitBtn');
  setBusy(btn, true, '保存中');
  try {
    const data = await api('/api/admin/limits', { method: 'PUT', body: { dailyPostLimit: value } });
    updateLimitState(data.dailyPostLimit);
    toast(`每日发帖上限已设为 ${data.dailyPostLimit} 条`);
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
  $('#banIpBtn').addEventListener('click', banIp);
  $('#banIpInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); banIp(); }
  });
  $('#saveLimitBtn').addEventListener('click', saveDailyLimit);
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
