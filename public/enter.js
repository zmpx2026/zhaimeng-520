/* 欢迎页兜底：脚本加载失败时也能进入登录页 */
try {
  var savedTheme = localStorage.getItem('zm-theme');
  if (savedTheme === 'dark' || savedTheme === 'blue') document.documentElement.setAttribute('data-theme', savedTheme);
} catch (e) { /* ignore */ }

/* 微信内置浏览器：提前打标记，启用轻量渲染（少模糊、少动画），明显减轻卡顿 */
try {
  var zmUa = navigator.userAgent || '';
  if (/MicroMessenger/i.test(zmUa)) {
    document.documentElement.classList.add('wx-lite');
    if (/iPhone|iPad|iPod/i.test(zmUa)) document.documentElement.classList.add('wx-ios');
  }
} catch (e) { /* ignore */ }

var GAOKAO_DAY = new Date(2027, 5, 7, 0, 0, 0);

function updateGaokao() {
  var node = document.getElementById('gkDays');
  if (!node) return;
  var now = new Date();
  var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var days = Math.round((GAOKAO_DAY - today) / 86400000);
  node.textContent = days > 0 ? String(days) : '0';
}

(function () {
  updateGaokao();
  function bindFallback() {
    var btn = document.getElementById('enterBtn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      if (window.__zmBooted) return;
      var welcome = document.getElementById('welcome');
      var login = document.getElementById('loginView');
      if (welcome) welcome.classList.add('hidden');
      document.body.classList.remove('welcome-open');
      if (login) login.classList.remove('hidden');
      var old = document.getElementById('bootHint');
      if (old) old.remove();
      var hint = document.createElement('p');
      hint.id = 'bootHint';
      hint.className = 'boot-hint';
      hint.innerHTML = '页面没有加载完整，<a href="' + location.pathname + '?v=' + Date.now() + '">点这里重新加载</a>';
      var form = document.getElementById('loginForm');
      if (form && form.parentNode) form.parentNode.insertBefore(hint, form);
      else document.body.appendChild(hint);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindFallback);
  else bindFallback();

  /* 弱网/缓存异常兜底：5 秒没启动先自动重载一次，仍失败才提示手动重试 */
  window.setTimeout(function () {
    if (window.__zmBooted || document.getElementById('bootHint')) return;
    if (document.visibilityState === 'hidden') return;
    var retried = false;
    try { retried = sessionStorage.getItem('zm-boot-retry') === '1'; } catch (e) { /* ignore */ }
    if (!retried) {
      try { sessionStorage.setItem('zm-boot-retry', '1'); } catch (e) { /* ignore */ }
      location.replace(location.pathname + '?v=' + Date.now());
      return;
    }
    var hint = document.createElement('p');
    hint.id = 'bootHint';
    hint.className = 'boot-hint';
    hint.innerHTML = '加载有点慢… <a href="' + location.pathname + '?v=' + Date.now() + '">点这里重新加载</a>';
    var card = document.querySelector('#welcome .welcome-card') || document.body;
    card.appendChild(hint);
  }, 7000);
})();
