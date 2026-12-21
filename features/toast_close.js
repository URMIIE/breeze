// 알림에 닫기(×) 버튼.
// 실리태번은 알림(toastr)을 닫기 버튼 없이 띄워서, 오래 떠 있는 알림을 닫으려면 어디를 눌러야 하는지 알기 어려웠음.
// 알림을 띄우는 함수(info · success · warning · error)를 한 줄 거쳐 가게 해, 그 알림의 옵션에 닫기 버튼을 켬(실리태번 · 다른 확장 알림 모두).
// 고르는 것(옵션 mode): 'sticky' 저절로 안 사라지거나(timeOut 0) 눌러도 안 닫히는(tapToDismiss false) 알림에만 · 'all' 모든 알림. 안 달려면 기능을 끔.
// 알림을 직접 닫기 버튼 없이 띄우라고 한 경우(closeButton: false)는 그대로 둠. × 는 어느 알림이든 오른쪽 위 모서리 한 자리(style.css). 끄면 원래 함수로.
// 알림이 셋 넘게 쌓이면 알림 묶음 맨 위에 '모두 닫기' 버튼을 붙인다(오류 알림이 여러 개 쌓이면 하나씩 눌러 닫아야 했음). 둘 아래로 줄면 뗀다.
// 겹침 감지:
//   ① 뜬 알림 안에 실리태번 × 말고 다른 쪽이 붙인 닫기 요소가 있으면 같은 일 → 쉼(누가는 그 요소의 표시, lib/who.js fromMarks)
//   ② toastr.options.closeButton 이 실리태번 기본(false)이 아니라 true 면 다른 쪽이 모든 알림에 × 를 켬 → 쉼.
//      켤 때 이미 true 면 누가는 모름, 그 뒤에 쓰면 쓴 쪽(fromWrite, 쓰기가 드물어 켜 둔 동안 내내)
//   우리 위에 알림 함수를 또 감싼 쪽은 누가를 못 찾았을 때만 outerOf 로 봄. 실리태번 안 확장이나 breeze 는 실리 기본으로 봄
import { wrapMethod } from '../lib/wrap.js';
import { fromMarks, fromWrite, outerOf, isOther } from '../lib/who.js';
import { restOnce } from '../lib/rest-once.js';

const KINDS = ['info', 'success', 'warning', 'error'];
const UNKNOWN = { kind: 'unknown', name: '' };
let api = null, optWatch = null;
const resting = restOnce(() => api);
const wraps = [];
async function coverer() {
    for (const w of wraps) if (w.covered()) { const who = await outerOf(w, 3000); if (isOther(who)) return who; }
    return UNKNOWN;
}
const restSame = (saw, who) => resting.rest('same', { saw, who: who || UNKNOWN, whoLater: isOther(who) ? undefined : coverer });
const CLOSE_LIKE = /close|dismiss|닫기/i;
// 알림 바로 안에서 실리태번 칸(제목, 글, 진행 막대, ×)과 breeze 것이 아닌 닫기 형식 요소
function otherClose(toast) {
    for (const el of toast?.children || []) {
        if (/(^|\s)(toast-close-button|toast-title|toast-message|toast-progress)(\s|$)/.test(el.className) || /etk-/.test(el.className)) continue;
        const label = `${el.className} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`;
        if (CLOSE_LIKE.test(label) || /^[×✕✖xX]$/.test((el.textContent || '').trim())) return el;
    }
    return null;
}
function checkToast(el) {
    if (resting.on || !el?.isConnected) return;
    const other = otherClose(el);
    if (other) fromMarks(other).then(who => restSame('알림에 닫기 버튼(×)이 이미 있어요.', isOther(who) ? who : UNKNOWN));
}
function watchOptions() {
    const o = window.toastr?.options;
    if (!o) return;
    if (o.closeButton === true) return restSame('알림에 닫기 버튼(×)이 이미 있어요.', UNKNOWN);
    optWatch = fromWrite(o, 'closeButton', { ms: Infinity, onWrite: ({ value, who }) => { if (value === true && isOther(who)) restSame('알림에 닫기 버튼(×)이 이미 있어요.', who); } });
}

const mode = () => (!api ? 'none' : api.options().mode === 'sticky' ? 'sticky' : 'all');
function sticky(options) {
    const base = window.toastr?.options || {};
    const pick = (k) => (options && options[k] !== undefined ? options[k] : base[k]);
    return Number(pick('timeOut')) === 0 || pick('tapToDismiss') === false;
}

// × 가 알림 바탕과 거의 같은 색이면(흰 바탕에 흰 ×, 검은 바탕에 검은 ×) 그 알림에서만 색을 바꿈.
// 알림 도구는 × 를 흰색으로 그리는데 테마가 알림 바탕만 밝게 바꾸면 × 가 묻힘. 잘 보이는 알림은 손대지 않음(테마가 정한 색 그대로).
// 바탕이 많이 비치는 알림은 뒤 화면 색을 알 수 없어 판단하지 않음.
function rgba(text) { const m = /rgba?\(([^)]+)\)/.exec(text || ''); if (!m) return null; const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return p.length >= 3 ? [p[0], p[1], p[2], p[3] ?? 1] : null; }
function light(c) { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); }
function gap(a, b) { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function readable(toast) {
    const x = toast?.querySelector?.('.toast-close-button');
    if (!x || !toast.isConnected) return;
    const bg = rgba(getComputedStyle(toast).backgroundColor), fg = rgba(getComputedStyle(x).color);
    if (!bg || !fg || bg[3] < 0.6 || gap(bg, fg) >= 2.2) return;
    const text = rgba(getComputedStyle(toast).color);
    const pick = text && gap(bg, text) >= 3 ? `rgb(${text[0]}, ${text[1]}, ${text[2]})` : light(bg) > 0.4 ? '#222' : '#fff';
    x.style.setProperty('color', pick, 'important');
}

// ───────── 모두 닫기 ─────────
// 버튼은 div 가 아니라 button 으로 붙인다: 알림 도구의 스타일이 묶음 바로 아래 div 를 모두 알림 모양으로 그림
const MANY = 3;
let stackWatch = null, stackBox = null;
function drawCloseAll() {
    const box = stackBox;
    if (!box?.isConnected) return;
    let btn = box.querySelector(':scope > .etk-toast-all');
    const many = !!api && !resting.on && box.querySelectorAll(':scope > .toast').length >= MANY;
    if (!many) { btn?.remove(); return; }
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'etk-toast-all';
        btn.textContent = '모두 닫기';
        btn.addEventListener('click', (e) => { e.stopPropagation(); window.toastr?.clear(); });
    }
    if (box.firstElementChild !== btn) box.prepend(btn);
}
// 알림 묶음은 알림이 하나도 없으면 사라졌다가 다음 알림 때 새로 생긴다: 알림이 뜰 때마다 지금 묶음을 지켜보는지 확인
function syncStack() {
    const box = document.getElementById('toast-container');
    if (!box) return;
    if (box !== stackBox) {
        stackWatch?.disconnect();
        stackBox = box;
        stackWatch = new MutationObserver(drawCloseAll);
        stackWatch.observe(box, { childList: true });
    }
    drawCloseAll();
}

export function start(a) {
    api = a;
    document.documentElement.classList.add('etk-toast-close');   // × 자리 맞추기(style.css)
    const toastr = window.toastr;
    if (!toastr) return;
    for (const kind of KINDS) {
        if (typeof toastr[kind] !== 'function') continue;
        const w = wrapMethod(toastr, kind, (orig) => function (message, title, options) {
            const m = mode();
            if (w.active() && api) requestAnimationFrame(syncStack);
            if (!w.active() || resting.on || m === 'none' || options?.closeButton === false || (m === 'sticky' && !sticky(options))) return orig.apply(this, arguments);
            const el = orig.call(this, message, title, { ...(options || {}), closeButton: true });
            requestAnimationFrame(() => { readable(el?.[0] || el); checkToast(el?.[0] || el); });
            return el;
        });
        wraps.push(w);
    }
    watchOptions();
}

// 우리 뒤에 다른 확장이 또 감쌌으면 그쪽 것을 지우지 않게 그대로 두고(그땐 그냥 지나가게) false 를 돌려줌: 새로고침해야 완전히 꺼짐
export function stop() {
    optWatch?.stop(); optWatch = null;
    stackWatch?.disconnect(); stackWatch = null; stackBox = null;
    document.querySelector('#toast-container > .etk-toast-all')?.remove();
    resting.reset();
    const all = wraps.splice(0).map(w => w.unwrap()).every(Boolean);
    document.documentElement.classList.remove('etk-toast-close');
    api = null;
    return all;
}

export function options(box, a) {
    const o = a.options();
    if (o.mode !== 'sticky') o.mode = 'all';
    box.innerHTML = `<div class="etk-form"><label>× 버튼을 달 알림</label><select class="text_pole" data-k="mode">
        <option value="sticky">계속 떠 있는 알림에만</option>
        <option value="all">모든 알림</option></select></div>`;
    const sel = box.querySelector('[data-k="mode"]');
    sel.value = o.mode;
    sel.addEventListener('change', () => { o.mode = sel.value; a.save(); });
}
