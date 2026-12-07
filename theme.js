/* 밝게/어둡게 전환. 모든 페이지 <head> 에서 가장 먼저 불러 깜빡임 없이 적용.
   처음엔 기기 설정을 따르고, 해/달 버튼으로 고르면 localStorage('breeze-theme')에 기억.
   색은 각 페이지의 :root[data-theme="dark"] 에서 변수만 바꾼다. */
(function () {
  var KEY = 'breeze-theme', root = document.documentElement;
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function current() { return saved() || (mq && mq.matches ? 'dark' : 'light'); }
  function apply(t) {
    root.dataset.theme = t;
    root.style.colorScheme = t;
    var b = document.getElementById('theme-btn');
    if (b) {
      b.setAttribute('aria-pressed', String(t === 'dark'));
      b.setAttribute('aria-label', t === 'dark' ? '밝게 보기' : '어둡게 보기');
      b.innerHTML = t === 'dark'
        ? '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
        : '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    }
  }
  apply(current());
  /* 버튼 모양은 여기 한 곳에서. 색은 currentColor 라 페이지 글자색을 따름 */
  var st = document.createElement('style');
  st.textContent = '.theme-btn{display:inline-grid;place-items:center;width:34px;height:34px;margin-left:12px;padding:0;border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:17px;background:none;color:inherit;cursor:pointer}'
    + '.theme-btn:hover{background:color-mix(in srgb,currentColor 8%,transparent)}'
    + '.theme-btn:focus-visible{outline:2px solid currentColor;outline-offset:2px}'
    + 'header.top>a:first-child{margin-right:auto}';
  document.head.appendChild(st);
  if (mq && mq.addEventListener) mq.addEventListener('change', function () { if (!saved()) apply(current()); });
  /* 버튼: 페이지에 [data-theme-slot] 이 있으면 그 안에, 없으면 header.top 끝에 넣음 */
  function mount() {
    if (document.getElementById('theme-btn')) return;
    var slot = document.querySelector('[data-theme-slot]') || document.querySelector('header.top');
    if (!slot) return;
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'theme-btn'; b.className = 'theme-btn';
    b.addEventListener('click', function () {
      var t = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, t); } catch (e) {}
      apply(t);
    });
    slot.appendChild(b);
    apply(root.dataset.theme);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
