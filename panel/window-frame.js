// 설정 창 틀: PC 에서 끌어 옮기기 · 크기 바꾸기 · 두 칸 나눔, 휴대폰에서 아래 창 높이, 창 자리 맞추기.
import { sheetDrag } from '../lib/sheet_drag.js';

// index.js 가 가진 것(설정 · 창 · 목록): 순환 import 를 만들지 않게 index.js 가 읽힐 때 connect 로 넘겨 받음
let NARROW_W, WIDE_W, dialog, rememberUi, sheet, ui, wide;
export function connect(host) { ({ NARROW_W, WIDE_W, dialog, rememberUi, sheet, ui, wide } = host); }

// 옮기기(PC): 위 줄을 끌어 창 자리를. 글 입력칸 · 버튼에서 누른 건 빼고. 휴대폰은 wireSheet
export function wireMove(root) {
    const win = root.querySelector('.etk-window');
    root.querySelector('.etk-top').addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || sheet() || e.target.closest('input, .interactable, .menu_button, .etk-tool')) return;
        e.preventDefault();
        const top = e.currentTarget, x0 = e.clientX, y0 = e.clientY, l0 = win.offsetLeft, t0 = win.offsetTop;
        top.setPointerCapture(e.pointerId);
        win.classList.add('etk-dragging');
        const move = (ev) => {
            ui.pos = { x: narrowX(l0 + ev.clientX - x0), y: t0 + ev.clientY - y0 };
            placeWindow();
        };
        const up = () => { top.removeEventListener('pointermove', move); win.classList.remove('etk-dragging'); placeWindow(true); rememberUi(); };
        top.addEventListener('pointermove', move);
        top.addEventListener('pointerup', up, { once: true });
        top.addEventListener('pointercancel', up, { once: true });
    });
}
// 휴대폰(아래에서 올라오는 창): 위 줄(손잡이)을 끌어 창 높이를, 아래로 확 내리면 닫기(lib/sheet_drag.js). 높이 범위는 placeWindow 가 정함
export function wireSheet(root, close) {
    const win = root.querySelector('.etk-window');
    sheetDrag(win, {
        zone: '.etk-top',
        skip: '.etk-tool',
        close,
        active: sheet,
        height: {
            get: () => win.offsetHeight,
            set: (px) => { ui.sheet = px / innerHeight; placeWindow(); },
            min: () => Math.min(SHEET_MIN, innerHeight * 0.5),
            max: () => innerHeight * SHEET_MAX,
            done: () => { placeWindow(true); rememberUi(); },
        },
    });
}
// 두 칸의 폭 나누기: 끌어 정한 비율이 있으면 그 비율로(없으면 style.css 의 기본). 비율로 두어 창 크기를 바꿔도 그대로 따라가고,
//   왼쪽 260px, 오른쪽 300px 아래로는 줄지 않게 CSS 가 막음
const SPLIT_MIN_LEFT = 260, SPLIT_MIN_RIGHT = 300;
export function applySplit(main) {
    if (ui.split) main.style.setProperty('--etk-split', `clamp(${SPLIT_MIN_LEFT}px, ${(ui.split * 100).toFixed(2)}%, calc(100% - ${SPLIT_MIN_RIGHT}px))`);
    // 끌어 정한 폭이 없으면 왼쪽 목록은 창이 좁을 때의 폭 그대로: 세부 설정을 열 때 목록이 좁아지며 글이 다시 접히면 창이 넓어지는 것과 겹쳐 덜컥거려 보였다
    else { const { nw, w } = winWidths(); main.style.setProperty('--etk-split', `${Math.max(SPLIT_MIN_LEFT, Math.min(nw, w - SPLIT_MIN_RIGHT))}px`); }   // 폭을 숫자로 못 박는다: 창 폭에 대한 식이면 창이 넓어지는 동안 목록이 같이 늘었다 줄며 오른쪽 체크가 흔들렸다
}
// 가운데 선을 끌어 두 칸 폭 조절, 두 번 누르면 기본으로. 두 칸은 다시 그릴 때마다 새로 만들어져서 창에 한 번만 걸어 둠
export function wireSplit(root) {
    const win = root.querySelector('.etk-window'), main = root.querySelector('.etk-main');
    main.addEventListener('pointerdown', (e) => {
        const bar = e.target.closest?.('.etk-split');
        if (!bar || e.button !== 0) return;
        e.preventDefault();
        bar.setPointerCapture(e.pointerId);
        win.classList.add('etk-dragging');   // 끄는 동안 글이 선택되지 않게
        const move = (ev) => {
            const r = main.getBoundingClientRect();
            const left = Math.max(SPLIT_MIN_LEFT, Math.min(ev.clientX - r.left, r.width - SPLIT_MIN_RIGHT));
            ui.split = Math.min(.99, Math.max(.01, left / r.width));
            applySplit(main);
        };
        const up = () => { bar.removeEventListener('pointermove', move); win.classList.remove('etk-dragging'); rememberUi(); };
        bar.addEventListener('pointermove', move);
        bar.addEventListener('pointerup', up, { once: true });
        bar.addEventListener('pointercancel', up, { once: true });
    });
    main.addEventListener('dblclick', (e) => { if (!e.target.closest?.('.etk-split')) return; ui.split = null; applySplit(main); rememberUi(); });
}
// 크기 바꾸기(PC): 왼쪽 · 오른쪽 · 아래 가장자리와 아래 두 모서리를 끌어서. 넓히면 목록이 두 단, 크기는 기억
export function wireResize(root) {
    const win = root.querySelector('.etk-window');
    for (const rz of root.querySelectorAll('.etk-rz')) rz.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || sheet()) return;
        e.preventDefault(); e.stopPropagation();
        const k = rz.dataset.rz, x0 = e.clientX, y0 = e.clientY, l0 = win.offsetLeft, w0 = win.offsetWidth, h0 = win.offsetHeight, W = innerWidth, key = wide() ? 'ww' : 'w', min = wide() ? MIN_WW : MIN_W;
        rz.setPointerCapture(e.pointerId);
        win.classList.add('etk-dragging');
        const move = (ev) => {
            const dx = ev.clientX - x0, size = ui.size ??= {};
            if (/[ew]/.test(k)) {
                const nwid = Math.max(Math.min(min, W - 16), Math.min(k.includes('w') ? w0 - dx : w0 + dx, k.includes('w') ? l0 + w0 - 8 : W - 8 - l0));
                size[key] = nwid;
                (ui.pos ??= { x: l0, y: win.offsetTop }).x = narrowX(k.includes('w') ? l0 + w0 - nwid : l0);
            }
            if (k.includes('s')) size.h = Math.max(MIN_H, Math.min(h0 + ev.clientY - y0, innerHeight - 8 - win.offsetTop));
            placeWindow();
        };
        const up = () => { rz.removeEventListener('pointermove', move); win.classList.remove('etk-dragging'); placeWindow(true); rememberUi(); };
        rz.addEventListener('pointermove', move);
        rz.addEventListener('pointerup', up, { once: true });
        rz.addEventListener('pointercancel', up, { once: true });
    });
}
// 창 폭: 목록만 있을 땐 nw(가장자리를 끌어 바꾼 폭 size.w), 세부 설정을 열어 두 칸일 땐 w(size.ww). 화면보다 크면 화면에 맞춤
const MIN_W = 300, MIN_WW = 620, MIN_H = 320;
function winWidths() {
    const W = innerWidth, fit = (v, min) => Math.max(Math.min(min, W - 16), Math.min(v, W - 16));
    const nw = fit(ui.size?.w ?? NARROW_W, MIN_W);
    return { nw, w: wide() ? fit(ui.size?.ww ?? WIDE_W, MIN_WW) : nw };
}
// 넓힌 창을 끌어 옮길 때 그 자리를 좁은 창 기준으로 바꿔 적음(넓힐 때 쓴 방향을 거꾸로)
function narrowX(x) {
    const W = innerWidth, { nw, w } = winWidths();
    if (w <= nw) return x;
    const right = x + w - nw;   // 왼쪽으로 넓힌 거라면 좁은 창 자리
    return right + nw / 2 > W / 2 ? right : x;
}
const SHEET_MIN = 240, SHEET_MAX = 0.92;   // 휴대폰 창 높이: 가장 낮게(px, 화면 절반을 넘지 않게) · 가장 높게(화면에 대한 비율)
// 창 자리 · 크기. 위치는 위 · 왼쪽 기준 px 로 직접 넣음(실리태번이 html 에 transform 을 걸어 고정 창의 기준이 높이 0 인 html 이 되므로 bottom 은 못 씀)
export function placeWindow(keep) {
    const win = dialog()?.querySelector('.etk-window');
    if (!win) return;
    const W = innerWidth, H = innerHeight;
    if (sheet()) {
        const h = Math.round(Math.min(H * SHEET_MAX, Math.max(Math.min(SHEET_MIN, H * 0.5), (ui.sheet || 0.62) * H)));
        if (keep) ui.sheet = h / H;
        Object.assign(win.style, { left: '0px', top: `${H - h}px`, width: `${W}px`, height: `${h}px` });
        win.style.removeProperty('--etk-final-w');
        return;
    }
    // 자리는 좁은 창 기준(ui.pos)으로 기억하고, 두 칸으로 넓힐 땐 창이 화면 오른쪽 반에 있으면 왼쪽으로 · 왼쪽 반이면 오른쪽으로 넓힘
    const { nw, w } = winWidths(), h = Math.max(Math.min(MIN_H, H - 16), Math.min(ui.size?.h ?? 600, H - 16));
    const nx = Math.max(8, Math.min(ui.pos?.x ?? W - nw - 24, W - nw - 8)), y = Math.max(8, Math.min(ui.pos?.y ?? 64, H - h - 8));
    const x = Math.max(8, Math.min(w > nw && nx + nw / 2 > W / 2 ? nx + nw - w : nx, W - w - 8));
    if (keep && ui.pos) ui.pos = { x: nx, y };
    Object.assign(win.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
    // 창 폭이 부드럽게 바뀌는 동안 한 칸 목록이 넓은 창을 따라 늘었다 줄지 않게, 다 바뀐 뒤의 폭을 알려 둔다
    win.style.setProperty('--etk-final-w', `${w}px`);
}
