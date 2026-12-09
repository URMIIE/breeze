// 요술봉 앱 서랍: 마법봉 버튼을 누르면 원래 메뉴 대신 아이콘이 놓인 반투명 창을 띄운다. 옮기고 크기를 바꾸고 꾸밀 수 있다.
// 원래 메뉴는 그대로 두고 안 보이게만 한다. 우리 아이콘을 누르면 원래 줄을 대신 눌러 준다(wand_window/menu.js).
// 창이 닫혀 있는 동안은 감시 · 타이머가 없다: 메뉴는 창을 열 때 한 번 읽고, 열려 있는 동안에만 메뉴가 바뀌는지 본다.
// 설정 칸(api.options()): look · color · clear · blur · icon · font · pinned · order · hidden · names · icons · folders · dock · place
import { WAND_WINDOW_NAME } from '../features.js';
import { menuRoot, readMenu, signature, press, clearProbe } from '../wand_window/menu.js';
import { fill, importOld, colorOf, clearOf, TONES } from '../wand_window/settings.js';
import { paintGrid } from '../wand_window/grid.js';
import { esc } from '../lib/util.js';
import { CSS } from '../wand_window/style.js';
import { dragWith, fit, MARGIN, bucket } from '../lib/window-drag.js';
import * as edit from '../wand_window/edit.js';
import * as dock from '../wand_window/dock.js';
import { fromInsert, fromStack, fromMarks, isThirdParty } from '../lib/who.js';
import { catchStop } from '../lib/stopped.js';

const S = { api: null, o: null, win: null, grid: null, sheet: null, items: [], sig: '', open: false, editing: false, folder: null, sheetMode: 'main' };
let style = null, observer = null, watchRaf = 0;
const REDUCED = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── 보이는 값(창 색 · 투명하게 · 흐림 · 크기)은 CSS 변수로만: 슬라이더를 움직이는 동안 다시 그리지 않게 ──
function applyVars(el) {
    const o = S.o;
    el.style.setProperty('--bw-color', colorOf(o));
    el.style.setProperty('--bw-mix', `${100 - clearOf(o)}%`);
    el.style.setProperty('--bw-blur', `${o.blur}px`);
    el.style.setProperty('--bw-icon', `${o.icon}px`);
    el.style.setProperty('--bw-font', `${o.font}px`);
    el.classList.toggle('bw-look-b', o.look === 'b');
    for (const t of TONES) el.classList.toggle(`bw-tone-${t}`, o.look !== 'b' && o.tone === t);
}
const refreshLook = () => { if (S.win) applyVars(S.win); dock.applyLook(applyVars); };

function save() { S.api.save(); }

function hint(text) {
    S.win?.querySelector('.bw-hint')?.remove();
    S.win?.insertAdjacentHTML('beforeend', `<div class="bw-hint" role="status">${esc(text)}</div>`);
}

// ── 창 만들기 ──
function headHtml() {
    if (S.editing) return '<span></span><span class="bw-grip"></span><button type="button" class="bw-hbtn bw-done" data-act="done">완료</button>';
    const pin = S.o.pinned, row = S.o.dock.on;
    return '<span class="bw-hgroup">'
        + `<button type="button" class="bw-hbtn${pin ? ' bw-pin-on' : ''}" data-act="pin" aria-pressed="${pin}" aria-label="창 고정" title="창 고정"><i class="fa-solid fa-thumbtack"></i></button>`
        + `<button type="button" class="bw-hbtn${row ? ' bw-pin-on' : ''}" data-act="dock" aria-pressed="${row}" aria-label="늘 떠 있는 줄" title="늘 떠 있는 줄"><i class="fa-solid fa-ellipsis"></i></button>`
        + '</span><span class="bw-grip"></span>'
        + '<button type="button" class="bw-hbtn bw-hend" data-act="edit" aria-label="꾸미기" title="꾸미기"><i class="fa-solid fa-sliders"></i></button>';
}
const paintHead = () => { S.win.querySelector('.bw-head').innerHTML = headHtml(); };

function build() {
    const win = document.createElement('div');
    win.id = 'bw_win';
    win.className = 'bw-glass';
    win.hidden = true;
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', WAND_WINDOW_NAME);
    win.innerHTML = '<div class="bw-head"></div><div class="bw-grid"></div><div class="bw-split" aria-hidden="true"></div><div class="bw-sheet" hidden></div><div class="bw-rs bw-rs-x" data-axis="x" aria-hidden="true"></div><div class="bw-rs bw-rs-y" data-axis="y" aria-hidden="true"></div><div class="bw-rs" aria-hidden="true"></div>';
    document.body.append(win);
    S.win = win;
    S.grid = win.querySelector('.bw-grid');
    S.sheet = win.querySelector('.bw-sheet');
    if (S.o?.sheetH) S.sheet.style.flex = `0 0 ${S.o.sheetH}px`;
    win.querySelector('.bw-split').addEventListener('pointerdown', onSplitDown);
    win.addEventListener('click', onWinClick);
    win.addEventListener('keydown', onWinKey);
    win.querySelector('.bw-head').addEventListener('pointerdown', onHeadDown);
    for (const grip of win.querySelectorAll('.bw-rs')) grip.addEventListener('pointerdown', onResizeDown);
    S.grid.addEventListener('pointerdown', (e) => edit.onGridDown(S, H, e));
    win.addEventListener('pointerdown', (e) => edit.onPopDown(S, H, e));
    applyVars(win);
}

// 다시 그리기: 줄 · 설정이 바뀌었을 때만. 열려 있는 폴더는 같은 폴더로 다시 엶
function render({ sheet = true } = {}) {
    if (!S.win) return;
    paintHead();
    S.win.classList.toggle('bw-editing', S.editing);
    if (!S.editing) S.grid.style.flex = '';
    paintGrid(S.grid, S.o, S.items);
    edit.paintFolder(S, H);
    if (S.editing && sheet) edit.paintSheet(S, H);
}

// 기능 파일 밖(edit · dock)에서 부르는 것
const H = { render, save, hint, fitEdit: () => fitEdit(), refreshLook, applyVars, activate: (key, el) => activate(key, el), renderDock: () => dock.render(S, H), close: () => closeWin() };

// ── 자리 · 크기 ──
const place = () => (S.o.place[bucket()] ??= {});
// 처음 크기: PC · 휴대폰 모두 가로 3개 · 세로 3줄이 보이게(나머지는 창 안에서 스크롤). 아이콘 크기를 바꿨으면 그만큼 넓힘
function defaultSize() {
    const grow = (S.o.icon - 48) * 3;
    return { w: 228 + grow, h: 290 + grow };
}
function defaultSpot(w, h) {
    const b = document.getElementById('extensionsMenuButton')?.getBoundingClientRect();
    if (!b || !b.width) return { left: MARGIN, top: innerHeight - h - 80 };
    return { left: b.left, top: b.top - h - 10 };
}
const WIN_MIN = { w: 150, h: 160 };
function applyPlace() {
    const p = place(), d = defaultSize();
    const w = p.w || d.w, h = p.h || d.h;
    const spot = Number.isFinite(p.x) ? { left: p.x * innerWidth, top: p.y * innerHeight } : defaultSpot(w, h);
    const r = fit(spot.left, spot.top, w, p.h ? h : wholeRows(w, h), WIN_MIN);
    Object.assign(S.win.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.w}px`, height: `${r.h}px`, transform: '' });
}
/**
 * 처음 크기의 높이를 아이콘 줄이 딱 떨어지게 맞춘다. 정해 둔 높이(290)는 아이콘 크기 · 글자 크기 · 테마 글꼴에 따라
 * 마지막 줄이 반쯤 걸려 잘려 보였다. 그 높이에 가장 가까운 줄 수로, 아이콘이 그보다 적으면 있는 줄만큼.
 * 사용자가 크기를 바꾼 뒤(p.h 가 있음)에는 손대지 않는다.
 */
function wholeRows(w, h) {
    // 열기 전엔 창이 hidden 이라 크기가 0 으로 잰다: 재는 동안만 안 보이게 펼친다
    const hidden = S.win.hidden;
    Object.assign(S.win.style, { width: `${w}px`, height: `${h}px`, visibility: 'hidden' });
    S.win.hidden = false;
    try { return rowsHeight(h, Math.round); } finally { S.win.hidden = hidden; S.win.style.visibility = ''; }
}
/** 지금 창 크기에서 아이콘 칸이 round(반올림 · 내림)한 줄 수만큼만 차는 창 높이 */
function rowsHeight(h, round) {
    const grid = S.grid, apps = [...grid.children].filter(el => el.classList.contains('bw-app'));
    if (!apps.length) return h;
    const cs = getComputedStyle(grid), gap = parseFloat(cs.rowGap) || 0;
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const rowH = Math.max(...apps.map(el => el.offsetHeight)), pitch = rowH + gap;
    const perRow = Math.max(1, apps.filter(el => el.offsetTop === apps[0].offsetTop).length);
    const total = Math.ceil(apps.length / perRow);
    const rows = Math.max(1, Math.min(total, round((grid.clientHeight - pad + gap) / pitch)));
    // 꾸미는 동안 아이콘 위로 튀어나온 빼기 표시(−)가 다음 줄 것까지 보였다: 튀어나온 만큼 덜 보이게
    const top = apps[0].getBoundingClientRect().top;
    const over = Math.max(0, ...[...apps[0].querySelectorAll('*')].filter(el => el.offsetParent).map(el => top - el.getBoundingClientRect().top));
    return Math.round(S.win.offsetHeight - grid.clientHeight + pad + rows * rowH + (rows - 1) * gap - (rows < total ? over : 0));
}
function rememberPlace() {
    const r = S.win.getBoundingClientRect(), p = place();
    p.x = r.left / innerWidth; p.y = r.top / innerHeight;
    p.w = Math.round(r.width); p.h = Math.round(r.height);
    save();
}

// 옮기기: 움직이는 동안은 transform 만 한 프레임에 한 번, 놓을 때 자리로 굳힘
function onHeadDown(e) {
    if (e.button > 0 || e.target.closest('button')) return;
    e.preventDefault();
    const start = S.win.getBoundingClientRect();
    S.win.classList.add('bw-moving');
    dragWith(e, (dx, dy) => {
        const r = fit(start.left + dx, start.top + dy, start.width, start.height, WIN_MIN);
        S.win.style.transform = `translate3d(${r.left - start.left}px, ${r.top - start.top}px, 0)`;
    }, (dx, dy) => {
        S.win.classList.remove('bw-moving');
        const r = fit(start.left + dx, start.top + dy, start.width, start.height, WIN_MIN);
        Object.assign(S.win.style, { left: `${r.left}px`, top: `${r.top}px`, transform: '' });
        if (dx || dy) rememberPlace();
    });
}
function onResizeDown(e) {
    if (e.button > 0) return;
    e.preventDefault();
    const start = S.win.getBoundingClientRect();
    // 오른쪽 가장자리는 폭만, 아래 가장자리는 높이만, 모서리는 둘 다
    const axis = e.currentTarget.dataset.axis, wide = axis !== 'y', tall = axis !== 'x';
    const size = (dx, dy) => ({
        w: Math.min(Math.max(WIN_MIN.w, start.width + (wide ? dx : 0)), innerWidth - start.left - MARGIN),
        h: Math.min(Math.max(WIN_MIN.h, start.height + (tall ? dy : 0)), innerHeight - start.top - MARGIN),
    });
    dragWith(e, (dx, dy) => {
        const s = size(dx, dy);
        Object.assign(S.win.style, { width: `${s.w}px`, height: `${s.h}px` });
    }, (dx, dy) => { if (dx || dy) rememberPlace(); });
}
function onViewport() { if (S.open) applyPlace(); }

// 꾸미는 동안: 저장된 크기에서 아래 칸(펼친 내용)이 다 보이고 아이콘도 두 줄은 보이게 창을 키움(저장 안 함, 완료하면 저장된 크기로).
//   작게 줄여 둔 창에서는 아래 칸이 아이콘을 다 가렸음. 화면이 더 작으면 화면 안까지만 키우고 아래 칸이 안에서 스크롤
const EDIT_MIN_W = 228, HEAD_H = 30;
/** 설정 칸이 눌리지 않고 다 펼쳐졌을 때 가장 긴 내용의 높이(content = 안여백 뺀 높이, outer = 안여백까지). 안 보이는 사본에서 잰다 */
function sheetNatural(width) {
    const savedWidth = S.win.style.width;
    S.win.style.width = `${width}px`;
    const probes = edit.heightSamples(S).map(html => {
        const probe = document.createElement('div');
        probe.className = 'bw-sheet';
        probe.style.cssText = 'position:absolute;left:0;right:0;top:0;visibility:hidden;max-height:none';
        probe.innerHTML = html;
        return probe;
    });
    S.win.append(...probes);
    const heights = probes.map(probe => {
        const pane = probe.querySelector('.bw-pane');
        const inside = pane ? pane.scrollHeight - pane.clientHeight : 0;
        return {
            content: Math.ceil(parseFloat(getComputedStyle(probe).height) + inside),
            outer: Math.ceil(probe.getBoundingClientRect().height + inside),
        };
    });
    for (const probe of probes) probe.remove();
    S.win.style.width = savedWidth;
    return heights.reduce((a, b) => (b.outer > a.outer ? b : a));
}
function fitEdit() {
    if (!S.editing || !S.open) return;
    const p = place(), d = defaultSize();
    const base = { w: p.w || d.w, h: p.h || d.h };
    const rows = (S.o.icon + 34) * 2;
    S.grid.style.flex = '';
    const natural = sheetNatural(Math.max(base.w, EDIT_MIN_W));
    const need = HEAD_H + rows + natural.outer + 8;
    const r = S.win.getBoundingClientRect();
    const f = fit(r.left, r.top, Math.max(base.w, EDIT_MIN_W), Math.max(base.h, need), WIN_MIN);
    Object.assign(S.win.style, { left: `${f.left}px`, top: `${f.top}px`, width: `${f.w}px`, height: `${f.h}px` });
    // 아이콘이 많으면 아래 칸이 아이콘 칸과 같이 눌렸다: 설정 높이를 지킨다(끌어서 정한 높이가 있으면 그 높이).
    // 정한 높이가 없으면 꾸미는 중에 창을 늘린 만큼 설정 칸이 받는다(아이콘 칸은 그대로라 줄이 잘리지 않음)
    S.sheet.style.flex = S.o.sheetH ? `0 0 ${S.o.sheetH}px` : `999 0 ${natural.content}px`;
    // 아래 칸을 다 보이게 키우고 남은 자리에 아이콘 줄이 반쯤 걸려 잘려 보였다: 들어가는 줄까지만 남기고 줄인다
    S.win.style.height = `${rowsHeight(f.h, Math.floor)}px`;
    // 아이콘 칸은 모든 줄이 다 들어갈 높이를 바라서 창을 늘린 자리를 먼저 가져갔다: 정한 높이가 없으면 맞춘 줄 수 높이에 묶어 둔다
    if (!S.o.sheetH) S.grid.style.flex = `0 1 ${S.grid.offsetHeight}px`;
}

// 꾸미기 아래 설정 칸 높이: 아이콘 칸과 설정 칸 사이 줄을 위아래로 끌어 바꾸고, 놓으면 저장(다음에 열 때도 그 높이)
const SHEET_MIN = 120;
function onSplitDown(e) {
    if (e.button > 0) return;
    e.preventDefault();
    const sy = e.clientY, start = S.sheet.getBoundingClientRect().height;
    S.grid.style.flex = '';   // 줄로 높이를 정하면 남는 자리는 다시 아이콘 칸이 받음
    const most = () => S.win.getBoundingClientRect().height - HEAD_H - S.o.icon - 34;
    const heightAt = y => Math.round(Math.max(SHEET_MIN, Math.min(most(), start - (y - sy))));
    const move = ev => { S.sheet.style.flex = `0 0 ${heightAt(ev.clientY)}px`; };
    const up = ev => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', up);
        S.o.sheetH = heightAt(ev.clientY);
        save();
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
}

function finishEdit() {
    edit.exitEdit(S, H);
    applyPlace();
}

// ── 여닫기 ──
function onOutside(e) {
    if (S.o.pinned || S.editing) return;
    const t = e.target;
    if (S.win.contains(t) || t.closest?.('#extensionsMenuButton, #bw_dock')) return;
    closeWin();
}

// 열려 있는 동안만 메뉴가 바뀌는지 봄(누르면 줄이 바뀌는 확장). 메뉴 자신의 style 은 원래 메뉴가 열리고 닫히며 바꾸는 것이라 뺌
function watch() {
    const root = menuRoot();
    if (!root || observer) return;
    observer = new MutationObserver((list) => {
        if (list.every(m => m.target === root && m.type === 'attributes')) return;
        if (!watchRaf) watchRaf = requestAnimationFrame(reread);
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'title'] });
}
function unwatch() {
    observer?.disconnect(); observer = null;
    cancelAnimationFrame(watchRaf); watchRaf = 0;
}
function reread() {
    watchRaf = 0;
    if (edit.dragging()) { watchRaf = requestAnimationFrame(reread); return; }
    const items = readMenu(), sig = signature(items);
    S.items = items;
    if (sig === S.sig) return;
    S.sig = sig;
    render();
}

function openWin({ animate = true } = {}) {
    // 메뉴는 창을 붙이기 전에 읽음: 창을 먼저 붙이면 줄을 읽을 때 화면 전체 모양 계산을 한 번 더 기다림
    S.items = readMenu();
    if (!S.win) build();
    S.sig = signature(S.items);
    applyVars(S.win);   // 다른 기기 · 탭에서 바뀐 설정이 들어왔을 수 있어 열 때마다 맞춤(변수 몇 개라 가벼움)
    render();
    applyPlace();
    S.win.hidden = false;
    S.open = true;
    if (animate && !REDUCED()) S.win.animate([{ opacity: 0, transform: 'scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 140, easing: 'ease-out' });
    document.addEventListener('pointerdown', onOutside, true);
    addEventListener('resize', onViewport);
    watch();
    if (S.o.pinned && !place().open) { place().open = true; save(); }
}

function closeWin({ animate = true } = {}) {
    if (!S.open) return;
    S.open = false;
    document.removeEventListener('pointerdown', onOutside, true);
    removeEventListener('resize', onViewport);
    unwatch();
    if (S.editing) edit.exitEdit(S, H, { quiet: true });
    S.folder = null;
    S.win.classList.remove('bw-folder-open');
    S.win.querySelector('.bw-pop')?.remove();
    if (place().open) { place().open = false; save(); }
    const win = S.win;
    const hide = () => { if (!S.open) win.hidden = true; };
    if (!animate || REDUCED()) return hide();
    win.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 140, easing: 'ease-in' }).finished.then(hide, hide);
}

// 마법봉 버튼 누름을 가장 먼저(창 전체의 잡기 단계에서) 받아 원래 메뉴 쪽으로는 안 보냄.
//   보내면 원래 메뉴가 안 보이는 채로 서서히 나타나는 움직임을 돌려, 그 사이 프레임마다 화면 전체 모양 계산이 다시 돌았음(열 때 버벅임)
function onWandClick(e) {
    if (!e.target.closest?.('#extensionsMenuButton')) return;
    wandReached = true;
    e.stopPropagation();
    S.open ? closeWin() : openWin();
}

// 겹침 알아채기(알리기만, breeze 는 계속 함). 마법봉 버튼을 누를 때만, 평소엔 아무것도 안 함:
// ① 누르는 순간(pointerdown)부터 0.5초 동안 화면에 요소를 붙이는 곳을 지켜봐서, 확장 코드가 붙인 요소 안에 마법봉 메뉴 줄 이름이 셋 넘게 들어 있으면
//    다른 확장이 같은 메뉴를 자기 창으로 보여 주는 것. ② 누름(click)이 우리 처리기에 오기 전에 다른 코드가 멈추면 그 쪽이 누름을 가로챈 것(window 단계에서 먼저 받아 멈춤 함수만 지켜봄)
let wandReached = false, wandNoticed = false;
function notice(saw, who) {
    if (wandNoticed || !isThirdParty(who)) return;
    wandNoticed = true;
    S.api?.rest('notice', { saw, who });
}
// 켤 때 한 번: 요술봉 메뉴(#extensionsMenu) 밖에 메뉴 줄 이름을 셋 넘게 담은 창이 이미 있으면 다른 쪽이 메뉴를 따로 꾸미는 것.
// 주인은 그 창의 class, data- 표시를 쓰는 확장 파일로 찾음(남의 이름, id 를 적지 않음)
function scanExisting() {
    if (wandNoticed || !S.api) return;
    const names = readMenu().map(i => i.label).filter(Boolean);
    if (names.length < 3) return;
    const has = (el) => { const t = el.textContent || ''; return names.filter(l => t.includes(l)).length > 2; };
    const menu = document.getElementById('extensionsMenu');
    // 실리태번이 확장 설정을 모아 두는 칸(#extensions_settings, 2)은 확장마다 설정 제목이 메뉴 줄 이름과 같아 걸렸음(메뉴가 아닌데 다른 창으로 봄)
    const settingsList = (el) => !!el.querySelector?.('#extensions_settings, #extensions_settings2');
    const hit = [...document.body.children].find(el => el !== menu && !el.contains(menu) && el !== S.win && !el.id?.startsWith('bw') && !settingsList(el) && has(el));
    if (!hit) return;
    let inner = hit;
    for (let c = [...inner.children].find(has); c; c = [...inner.children].find(has)) inner = c;
    fromMarks(inner).then(who => notice('요술봉 메뉴 줄들을 담은 다른 창이 이미 화면에 있어요(같이 켜면 메뉴가 두 번 꾸며져요)', who)).catch(() => { });
}
function onWandDown(e) {
    if (wandNoticed || !e.target.closest?.('#extensionsMenuButton')) return;
    const names = readMenu().map(i => i.label).filter(Boolean);
    if (names.length < 3) return;
    const match = (n) => { const t = n.textContent || ''; return names.filter(l => t.includes(l)).length > 2; };
    fromInsert(match, async () => { }, 500).then(who => notice('요술봉 버튼을 누르자 다른 확장이 요술봉 메뉴 줄들을 담은 창을 화면에 붙였어요', who)).catch(() => { });
}
function onWandPre(e) {
    if (wandNoticed || !e.target.closest?.('#extensionsMenuButton')) return;
    wandReached = false;
    const seen = catchStop(e);
    setTimeout(() => { if (!wandReached && seen.stack) fromStack(seen.stack).then(who => notice('요술봉 버튼을 누르는 것을 다른 확장이 breeze보다 먼저 가로챘어요', who)).catch(() => { }); }, 0);
}

// ── 누르기 ──
function activate(key, el) {
    const r = el?.querySelector('.bw-ic')?.getBoundingClientRect() || el?.getBoundingClientRect();
    if (!press(key, r ? { left: r.left, top: r.top } : null)) return hint('이 줄을 지금 메뉴에서 찾지 못했어요.');
    if (!S.o.pinned && S.open && !el?.closest('#bw_dock')) closeWin();
}

function togglePin() {
    S.o.pinned = !S.o.pinned;
    place().open = S.o.pinned && S.open;
    save();
    paintHead();
    hint(S.o.pinned ? '창 고정: 아이콘이나 창 밖을 눌러도 창이 남아요' : '고정 풀림: 아이콘을 누르면 창이 닫혀요');
}

function toggleDockRow() {
    S.o.dock.on = !S.o.dock.on;
    save();
    dock.render(S, H);
    paintHead();
    hint(S.o.dock.on ? '늘 떠 있는 줄을 켰어요' : '늘 떠 있는 줄을 껐어요');
}

function onWinClick(e) {
    // 원래 줄을 대신 누른 클릭이 문서까지 올라가면, 옆 메뉴를 띄운 확장이 '바깥을 눌렀다'고 보고 그 메뉴를 바로 닫았음
    e.stopPropagation();
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'pin') return togglePin();
    if (act === 'dock') return toggleDockRow();
    if (act === 'edit') return edit.enterEdit(S, H);
    if (act === 'done') return finishEdit();
    if (S.editing) return edit.onEditClick(S, H, e);
    if (edit.onFolderClick(S, H, e)) return;
    const app = e.target.closest('.bw-app');
    if (app?.dataset.key) activate(app.dataset.key, app);
}
function onWinKey(e) {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.bw-app')) { e.preventDefault(); e.target.click(); }
}

// ── 켜고 끄기 ──
export function start(api) {
    S.api = api;
    S.o = fill(api.options());
    const ext = api.ctx().extensionSettings;
    importOld(S.o, ext, save);
    setTimeout(scanExisting, 1500);   // 켤 때 이미 화면에 있는 다른 쪽 메뉴 창(누를 때 붙는 것은 onWandDown 이 봄)
    style = Object.assign(document.createElement('style'), { id: 'bw-style', textContent: CSS });
    document.head.append(style);
    document.documentElement.classList.add('bw-on');
    wandNoticed = false;
    window.addEventListener('click', onWandPre, true);   // onWandClick 보다 먼저 받도록 먼저 등록
    document.addEventListener('pointerdown', onWandDown, true);
    window.addEventListener('click', onWandClick, true);
    dock.render(S, H);
    if (S.o.pinned && place().open) openWin({ animate: false });
}

export function stop() {
    closeWin({ animate: false });
    window.removeEventListener('click', onWandClick, true);
    window.removeEventListener('click', onWandPre, true);
    document.removeEventListener('pointerdown', onWandDown, true);
    edit.reset();
    dock.remove();
    S.win?.remove();
    S.win = S.grid = S.sheet = null;
    style?.remove(); style = null;
    document.documentElement.classList.remove('bw-on');
    clearProbe();
}
