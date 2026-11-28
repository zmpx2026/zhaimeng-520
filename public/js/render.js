import { el, icon, avatarNode, formatRelative, formatCount } from './utils.js?v=20261127h';

export const MOODS = {
  study: { label: '学习', emoji: '📖' },
  life: { label: '日常', emoji: '☁️' },
  food: { label: '美食', emoji: '🍰' },
  game: { label: '游戏', emoji: '🎮' },
  other: { label: '其他', emoji: '✨' },
};

export function renderPost(item, options) {
  const { currentUser, commentsOpen, onToggleComments, onLike, onComment, onImage, onDelete } = options;
  const article = el('article', 'post');
  article.dataset.checkinId = item.id;
  article.appendChild(avatarNode(item.user, 'avatar post-avatar'));

  const main = el('div', 'post-main');
  const meta = el('div', 'post-meta');
  meta.appendChild(el('strong', 'post-name', item.user.nickname));
  const mood = MOODS[item.mood] || MOODS.life;
  meta.appendChild(el('span', 'post-mood', `${mood.emoji} ${mood.label}`));
  if (item.pinned) meta.appendChild(el('span', 'post-pin', '置顶'));
  if (item.location) meta.appendChild(el('span', 'post-location', item.location));
  const time = document.createElement('time');
  time.className = 'post-time';
  time.dateTime = item.createdAt;
  time.textContent = formatRelative(item.createdAt);
  meta.appendChild(time);
  if (item.isMine && onDelete) {
    const menu = el('button', 'post-menu');
    menu.type = 'button';
    menu.setAttribute('aria-label', '删除这条动态');
    menu.appendChild(icon('trash'));
    menu.addEventListener('click', () => onDelete(item));
    meta.appendChild(menu);
  }
  main.appendChild(meta);

  if (item.title) main.appendChild(el('h2', 'post-title', item.title));
  if (item.content) main.appendChild(el('p', 'post-text', item.content));

  if (item.image) {
    const wrap = el('div', 'post-image-wrap');
    wrap.setAttribute('role', 'button');
    wrap.tabIndex = 0;
    wrap.setAttribute('aria-label', `查看图片：${item.title || item.content || '动态图片'}`);
    const img = document.createElement('img');
    img.className = 'post-image';
    img.src = item.image;
    img.alt = item.title || item.content || '动态图片';
    img.loading = 'lazy';
    img.decoding = 'async';
    /* 弱网下偶发加载失败时，静默重试一次 */
    img.addEventListener('error', () => {
      if (img.dataset.retry === '1') return;
      img.dataset.retry = '1';
      window.setTimeout(() => {
        img.src = item.image + (item.image.includes('?') ? '&' : '?') + 'r=' + Date.now();
      }, 700);
    });
    wrap.appendChild(img);
    wrap.addEventListener('click', () => onImage?.(item.image, img.alt));
    wrap.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onImage?.(item.image, img.alt); }
    });
    main.appendChild(wrap);
  }

  const actions = el('div', 'post-actions');
  const likeBtn = el('button', `post-action ${item.liked ? 'liked' : ''}`);
  likeBtn.type = 'button';
  likeBtn.setAttribute('aria-pressed', item.liked ? 'true' : 'false');
  likeBtn.setAttribute('aria-label', `点赞，当前 ${item.likes || 0} 个赞`);
  likeBtn.appendChild(icon('heart'));
  likeBtn.appendChild(el('span', '', formatCount(item.likes)));
  likeBtn.addEventListener('click', () => onLike?.(item, likeBtn));
  actions.appendChild(likeBtn);

  const commentBtn = el('button', 'post-action');
  commentBtn.type = 'button';
  commentBtn.setAttribute('aria-label', `评论，当前 ${item.comments?.length || 0} 条`);
  commentBtn.setAttribute('aria-expanded', commentsOpen ? 'true' : 'false');
  commentBtn.appendChild(icon('chat'));
  commentBtn.appendChild(el('span', '', formatCount(item.comments?.length || 0)));
  commentBtn.addEventListener('click', () => onToggleComments?.(item.id, commentBtn));
  actions.appendChild(commentBtn);

  const views = el('span', 'post-action post-views');
  views.setAttribute('aria-label', `浏览量 ${item.views || 0}`);
  views.appendChild(icon('eye'));
  views.appendChild(el('span', '', formatCount(item.views)));
  actions.appendChild(views);
  main.appendChild(actions);

  const comments = el('section', 'post-comments');
  comments.setAttribute('aria-label', '评论区');
  if (!commentsOpen) comments.hidden = true;
  const list = el('div', 'comment-list');
  if (item.comments?.length) {
    item.comments.forEach((comment) => {
      list.appendChild(renderComment(comment));
    });
  } else {
    list.appendChild(el('p', 'comment-empty', '还没有评论，来和小雪花说句话吧。'));
  }
  comments.appendChild(list);

  const form = el('form', 'comment-form');
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 200;
  input.placeholder = `以 ${currentUser?.nickname || '小雪花'} 的身份评论…`;
  input.setAttribute('aria-label', '评论内容');
  const send = el('button', 'comment-send');
  send.type = 'submit';
  send.setAttribute('aria-label', '发送评论');
  send.appendChild(icon('send'));
  form.append(input, send);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value) { input.focus(); return; }
    send.disabled = true;
    try {
      await onComment?.(item, value, input);
      input.value = '';
    } finally {
      send.disabled = false;
    }
  });
  comments.appendChild(form);
  main.appendChild(comments);
  article.appendChild(main);

  return article;
}

export function renderComment(comment) {
  const row = el('div', 'comment');
  row.appendChild(avatarNode(comment.user, 'avatar comment-avatar'));
  const body = el('div', 'comment-body');
  const line = el('p', 'comment-line');
  line.appendChild(el('strong', '', comment.user.nickname));
  line.appendChild(document.createTextNode(comment.content));
  body.appendChild(line);
  const ctime = document.createElement('time');
  ctime.className = 'comment-time';
  ctime.dateTime = comment.createdAt;
  ctime.textContent = formatRelative(comment.createdAt);
  body.appendChild(ctime);
  row.appendChild(body);
  return row;
}

export function renderFeedEmpty(container, onCompose) {
  container.textContent = '';
  const empty = el('div', 'feed-empty');
  const box = el('div', 'feed-empty-icon');
  box.appendChild(icon('image'));
  empty.append(box, el('h3', '', '朋友圈还是空白的'), el('p', '', '点击右下角的加号，分享你的第一条日常、学习进度、美食或游戏截图吧。'));
  const btn = el('button', 'btn btn-rose', '发布第一条动态');
  btn.type = 'button';
  btn.style.marginTop = '17px';
  btn.style.height = '42px';
  btn.addEventListener('click', onCompose);
  empty.appendChild(btn);
  container.appendChild(empty);
}
