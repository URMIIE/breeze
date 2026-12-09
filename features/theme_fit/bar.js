// 테마 맞추기: 화면 위 막대 그리기 · 자리, 고른 칸 테두리 · 안내선, 칸 놓기, 되돌리기 기록(remember · restore), 저장하고 다시 쓰기(commit).
import { SCREEN_KEYS, api, dev, opts, themeName, themeOpt } from './settings.js';
import { mode } from './session.js';
import { hideName, knownName } from './element-style.js';
import { refresh } from './area-css.js';
import { kidsOf } from './element-walk.js';

export const snapshot = () => JSON.stringify({ screen: opts().screen, share: opts().share, themes: opts().themes, hideAll: opts().hideAll || [] });
export function remember() { if (!mode) return; const snap = snapshot(); if (mode.undo[mode.undo.length - 1] === snap) return; mode.undo.push(snap); mode.redo = []; if (mode.undo.length > 200) mode.undo.shift(); paintBar(); }
export const commit = () => { api.save(); refresh(); };
// 실리태번은 열린 패널 밖을 누르면(mousedown · touchstart) 패널을 닫아서, 막대 · 조절 칸을 만지면 맞추던 패널이 닫혔음 → 우리 칸에서 시작한 누름은 위로 안 올려 보냄
// 누름 뒤 click 도 막음: 실리태번 메뉴(작가 노트 · 새 채팅…)는 바깥 click 에 닫혀서, 메뉴를 열어 둔 채 '고르기'를 누르면 메뉴가 닫혀 고를 수 없었음
const PRESS = ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click'];
export const keepPanels = (el) => { for (const t of PRESS) el.addEventListener(t, e => e.stopPropagation()); return el; };

// 막대 · 조절 칸 바탕: 테마 바탕색(--SmartThemeBlurTintColor)이 반투명인 테마는 뒤 글자가 비쳐 읽기 어려웠음 → 같은 색을 불투명하게
export function solidTint() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--SmartThemeBlurTintColor').trim();
    const m = v.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/);
    if (!m) return '';
    return `rgb(${m[1]}, ${m[2]}, ${m[3]})`;
}
export const paintTint = () => { const bg = solidTint(); for (const el of [mode?.bar, mode?.card, mode?.list, mode?.area, mode?.zapChip]) if (el) el.style.setProperty('--tf-bg', bg || ''); };
// 표시 상자 · 여백 띠 · 안내선 자리: 요소의 style 속성을 바꾸면 한 번에 16~25ms(화면 전체 스타일 다시 계산)라 끌 때 끊겼음 → 우리만 쓰는 스타일 규칙의 값을 바꿈(약 2ms)
let uiSheet = null;
export const dropUiSheet = () => { uiSheet?.remove(); uiSheet = null; };
const UI_RULES = ['.etk-tf-box', ...['mt', 'mr', 'mb', 'ml', 'pt', 'pr', 'pb', 'pl'].map(k => `.etk-tf-box .etk-tf-band[data-k="${k}"]`), '.etk-tf-guide-x', '.etk-tf-guide-y'];
function ui(i) {
    if (!uiSheet?.isConnected) {
        uiSheet = Object.assign(document.createElement('style'), { id: 'etk-theme-fit-ui' });
        uiSheet.textContent = UI_RULES.map(r => `${r} { }`).join('\n');
        document.head.append(uiSheet);
    }
    return uiSheet.sheet.cssRules[typeof i === 'number' ? i : UI_RULES.indexOf(i)].style;
}
const setRule = (st, obj) => { for (const [k, v] of Object.entries(obj)) st.setProperty(k, v, 'important'); };
export function outline(el) {
    const box = mode?.box;
    if (!box) return;
    if (!el || !el.isConnected) { box.classList.remove('etk-show'); return; }
    const r = mode.previewRect || el.getBoundingClientRect();   // 큰 칸을 끄는 동안엔 놓을 자리만 그림
    // 열어 두고 가만히 있을 때 매 프레임 칸의 여백까지 다시 읽었음 → 자리 · 크기 · 상태가 그대로면 건너뜀(값을 바꾸면 refresh · live 가 _key 를 비움)
    const key = `${r.left},${r.top},${r.width},${r.height},${!!mode.picking},${!!mode.peek},${!!mode.card},${el === mode.el}`;
    if (box._el === el && box._key === key) return;
    box._key = key;
    if (!mode.dragging) dodgeBar(el === mode.el && !mode.picking ? r : null);
    // 읽기를 먼저 다 하고 쓰기를 한 번에: 규칙을 바꾼 뒤 칸의 여백을 읽으면 그때마다 스타일을 다시 계산해서 한 프레임에 여러 번 계산했음
    const cs = getComputedStyle(el), num = (v) => Math.round(parseFloat(v) || 0);
    const pad = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(num), mar = [cs.marginTop, cs.marginRight, cs.marginBottom, cs.marginLeft].map(num);
    const barB = mode.bar?.getBoundingClientRect();
    const edit = !mode.picking && !mode.peek && !!mode.card && el === mode.el;
    if (box._el !== el) { box._el = el; box.dataset.name = mode?.zap && mode.picking ? `숨기기: ${hideName(el)}` : knownName(el) || '이 부분'; }
    box.classList.toggle('etk-hover', !!mode.picking);
    box.classList.toggle('etk-edit', edit);
    box.classList.add('etk-show');
    // 칸이 위쪽 막대 가까이 있으면 이름표가 막대에 가려져서 칸 안쪽 위에 붙임
    box.classList.toggle('etk-tag-in', r.top - 34 < (barB && barB.top < innerHeight / 2 ? barB.bottom : 0));
    const px = (v) => `${Math.max(0, v)}px`, P = pad.map(px), M = mar.map(px);
    setRule(ui(0), { transform: `translate(${Math.round(r.left)}px, ${Math.round(r.top)}px)`, width: `${Math.round(r.width)}px`, height: `${Math.round(r.height)}px`,
        '--tf-pad': P.join(' '), '--tf-mar': M.join(' '), '--tf-mar-t': `-${M[0]}`, '--tf-mar-r': `-${M[1]}`, '--tf-mar-b': `-${M[2]}`, '--tf-mar-l': `-${M[3]}` });
    // 여백 띠: 두께가 바뀐 때만 씀
    const bandKey = edit ? `${pad},${mar}` : '';
    if (edit && box._bands !== bandKey) {
        box._bands = bandKey;
        const min = matchMedia('(pointer: coarse)').matches ? 14 : 8, n = (v) => `${Math.max(min, v)}px`;
        const B = (k) => ui(`.etk-tf-box .etk-tf-band[data-k="${k}"]`);
        setRule(B('pt'), { top: '0', left: '0', right: '0', height: n(pad[0]) });
        setRule(B('pb'), { bottom: '0', left: '0', right: '0', height: n(pad[2]) });
        setRule(B('pl'), { top: '0', bottom: '0', left: '0', width: n(pad[3]) });
        setRule(B('pr'), { top: '0', bottom: '0', right: '0', width: n(pad[1]) });
        setRule(B('mt'), { bottom: '100%', left: '0', right: '0', height: n(mar[0]) });
        setRule(B('mb'), { top: '100%', left: '0', right: '0', height: n(mar[2]) });
        setRule(B('ml'), { top: '0', bottom: '0', right: '100%', width: n(mar[3]) });
        setRule(B('mr'), { top: '0', bottom: '0', left: '100%', width: n(mar[1]) });
    }
}
// 숫자 대신 화면에서 바로: 고른 칸을 끌어 옮기고(가로 · 세로 위치), 가장자리를 끌어 크기를 바꿈(폭 · 높이). 끄는 동안 바로 보이고 놓으면 저장
// 자석: 옮길 때 붙을 선(감싸는 칸 안쪽의 왼쪽 · 가운데 · 오른쪽 · 위 · 아래, 옆 칸들의 가장자리 · 가운데)
export function snapLines(el) {
    const x = [], y = [];
    let par = el.parentElement;
    while (par && par !== document.body && getComputedStyle(par).display === 'contents') par = par.parentElement;
    if (par && par !== document.body) {
        const q = par.getBoundingClientRect(), pc = getComputedStyle(par), n = (v) => parseFloat(v) || 0;
        const L = q.left + n(pc.borderLeftWidth) + n(pc.paddingLeft), R = q.right - n(pc.borderRightWidth) - n(pc.paddingRight);
        const T = q.top + n(pc.borderTopWidth) + n(pc.paddingTop), B = q.bottom - n(pc.borderBottomWidth) - n(pc.paddingBottom);
        x.push(L, (L + R) / 2, R); y.push(T, (T + B) / 2, B);
        for (const k of kidsOf(par).slice(0, 40)) {
            if (k === el || k.contains(el) || el.contains(k)) continue;
            const r = k.getBoundingClientRect();
            if (r.bottom < 0 || r.top > innerHeight) continue;
            x.push(r.left, r.left + r.width / 2, r.right); y.push(r.top, r.top + r.height / 2, r.bottom);
        }
    }
    return { x, y };
}
// 붙은 자리에 가는 안내선(가로 · 세로 한 줄씩)
export function guides(x, y) {
    for (const [k, v] of [['x', x], ['y', y]]) {
        let g = document.querySelector(`.etk-tf-guide-${k}`);
        if (v == null) { g?.remove(); continue; }
        if (!g) { g = Object.assign(document.createElement('div'), { className: `etk-tf-guide etk-tf-guide-${k}` }); document.body.append(g); }
        setRule(ui(`.etk-tf-guide-${k}`), { transform: k === 'x' ? `translateX(${Math.round(v)}px)` : `translateY(${Math.round(v)}px)` });
    }
}
// 최소 높이에 묶인 부분: 위아래 안쪽 여백을 줄여도 테마 · 확장이 정한 최소 높이(min-height, 테두리 포함 계산) 때문에 키가 그대로였음 → 줄인 만큼 최소 높이도 같이 낮춤
export function minBase(el, x) {
    if (x.base) return;
    const cs = getComputedStyle(el), mh = parseFloat(cs.minHeight);
    if (!(mh > 0) || cs.boxSizing !== 'border-box') return;
    x.base = { minH: Math.round(mh), pt: Math.round(parseFloat(cs.paddingTop) || 0), pb: Math.round(parseFloat(cs.paddingBottom) || 0) };
}
export function fitMinH(x) {
    const b = x.base, p = x.props;
    if (!b || p.height != null) return;
    const v = b.minH - (b.pt - (p.pt ?? b.pt)) - (b.pb - (p.pb ?? b.pb));
    if (v >= b.minH) delete p.minH; else p.minH = Math.max(0, Math.round(v));
}
// 막대 자리: 화면 밖으로는 안 나가게
export function placeBar(x, y, r) {
    const bar = mode?.bar; if (!bar) return;
    Object.assign(bar.style, { left: `${Math.max(0, Math.min(x, innerWidth - r.width))}px`, top: `${Math.max(0, Math.min(y, innerHeight - r.height))}px`, bottom: 'auto', transform: 'none' });
    bar.classList.remove('etk-tf-bar-dodge');
}
const BAR_KEY = 'breeze.themeFitBar';
export function barPos(v) {
    try {
        const all = JSON.parse(localStorage.getItem(BAR_KEY) || '{}');
        if (v === undefined) return all[dev()] || null;
        all[dev()] = v; localStorage.setItem(BAR_KEY, JSON.stringify(all));
    } catch { /* 저장 못 해도 이번엔 그 자리 */ }
    return null;
}
// 고른 칸(과 바깥으로 조금 나온 손잡이)을 막대가 덮으면 손잡이를 못 잡아서(입력창은 막대 바로 밑이라 옮기기 손잡이가 가려졌음), 막대를 화면 반대쪽 끝으로 잠시 비킴
function dodgeBar(r) {
    const bar = mode?.bar; if (!bar || mode.barDragging) return;
    const was = bar.classList.contains('etk-tf-bar-dodge');
    if (was) bar.classList.remove('etk-tf-bar-dodge');
    const b = bar.getBoundingClientRect(), pad = 26;
    const hit = r && b.left < r.right + pad && b.right > r.left - pad && b.top < r.bottom + pad && b.bottom > r.top - pad;
    if (!hit) return;
    const up = r.top + r.height / 2 > innerHeight / 2;   // 칸이 화면 아래쪽이면 막대를 맨 위로, 위쪽이면 맨 아래로
    bar.classList.add('etk-tf-bar-dodge');
    bar.style.setProperty('--tf-dodge-top', up ? '8px' : `${innerHeight - b.height - 8}px`);
}
export function follow() {
    if (!mode) return;
    outline(mode.picking || mode.peek ? mode.hover : mode.el);
    mode.raf = requestAnimationFrame(follow);
}

export function paintBar() {
    if (!mode) return;
    const t = themeOpt();
    const n = (opts().hideAll?.length || 0) + (t.fixes?.length || 0) + (t.styles?.filter(x => Object.keys(x.props).length).length || 0) + (t.area?.d != null ? 1 : 0) + (t.area?.av ? 1 : 0) + (t.area?.mg != null ? 1 : 0) + (t.noFont ? 1 : 0) + (t.avatar > 0 ? 1 : 0) + Object.keys(t.scr?.[dev()] || {}).length + SCREEN_KEYS.filter(k => opts().screen[dev()][k]).length;
    mode.bar.querySelector('.etk-tf-count').textContent = String(n);
    mode.bar.querySelector('.etk-tf-undo').classList.toggle('disabled', !mode.undo.length);
    mode.bar.querySelector('.etk-tf-first').classList.toggle('disabled', !mode.undo.length);
    mode.bar.querySelector('.etk-tf-redo').classList.toggle('disabled', !mode.redo.length);
    mode.bar.querySelector('.etk-tf-snapbtn').classList.toggle('etk-on', !opts().noSnap);
    mode.bar.querySelector('.etk-tf-pickbtn').classList.toggle('etk-on', !!mode.picking && !mode.zap);
    // 고르기 버튼은 늘 막대에(고르는 중에만 보이게 했더니, 한 번 그만 고르면 막대에서 다시 고를 수가 없어 테마 맞추기를 닫았다 열어야 했음)
    { const pb = mode.bar.querySelector('.etk-tf-pickbtn'), on = !!mode.picking && !mode.zap; pb.hidden = false; pb.innerHTML = `<i class="fa-solid fa-crosshairs"></i> ${on ? '고르는 중' : '고르기'}`; pb.title = on ? '고르는 중이에요. 누르면 고르기를 멈춰요(Esc도 돼요)' : '화면에서 고칠 곳 고르기'; }
    mode.bar.querySelector('.etk-tf-zapbtn').classList.toggle('etk-on', !!mode.picking && !!mode.zap);
    mode.box.classList.toggle('etk-tf-zapping', !!mode.picking && !!mode.zap);
    mode.bar.querySelector('.etk-tf-areabtn')?.classList.toggle('etk-on', !!mode.area);
    mode.bar.querySelector('.etk-tf-name').textContent = themeName() || '기본 테마';
    fitBar(mode.bar);
}

// 테마가 모든 버튼에 최소 크기 · 안쪽 여백 · 글자 크기를 더 센 규칙(더 구체적인 선택자 + !important)으로 걸면 막대 규칙이 져서,
// 줄 바꿈 없는 막대가 폰 폭을 넘고 '끝' 버튼이 화면 밖으로 밀렸음 → 넘칠 때만 막대 버튼에 막대 크기를 직접 붙임(넘치지 않으면 손대지 않음)
function fitBar(bar) {
    if (bar.dataset.fit || bar.scrollWidth <= bar.clientWidth + 1) return;
    bar.dataset.fit = '1';
    for (const b of bar.querySelectorAll('.menu_button')) {
        for (const [k, v] of [['min-width', '0'], ['min-height', '0'], ['padding', '4px 6px'], ['font-size', '12.5px']]) b.style.setProperty(k, v, 'important');
    }
}
// 조절 칸이 고른 칸(과 그 손잡이)을 덮으면 끌어서 고칠 수 없어서, 고른 칸 오른쪽 · 왼쪽 빈자리에 먼저 둠. 둘 다 좁으면 누른 자리 옆
export function placeBeside(card, el, x, y) {
    const w = card.offsetWidth, h = card.offsetHeight, r = el.getBoundingClientRect(), cs = getComputedStyle(el), m = (k) => Math.max(0, parseFloat(cs[k]) || 0);
    // 바깥 여백 띠도 끌 수 있어야 해서 여백까지 피함
    const o = { left: r.left - m('marginLeft'), right: r.right + m('marginRight'), top: r.top - m('marginTop'), bottom: r.bottom + m('marginBottom') };
    const gap = 12, top = Math.max(o.top, 60), roomR = innerWidth - o.right, roomL = o.left;
    if (roomR >= w + gap + 8) return place(card, o.right + gap - 14, top - 14);
    if (roomL >= w + gap + 8) return place(card, o.left - gap - w - 14, top - 14);
    if (o.top - gap - 60 >= h) return place(card, x, o.top - gap - h - 14);
    if (innerHeight - o.bottom - gap - 60 >= h) return place(card, x, o.bottom + gap - 14);
    // 빈자리가 모자라면 넓은 쪽 화면 끝에 붙여 가리는 곳을 가장 적게
    place(card, roomR >= roomL ? innerWidth : -innerWidth, y);
}
// 카드가 고른 칸(바깥 여백 포함)과 겹치는지: 칸을 옮겨 고를 때 카드가 그대로 덮고 있으면 비켜 줌
export function covers(card, el, pad = 0) {
    const c = card.getBoundingClientRect(), r = el.getBoundingClientRect(), cs = getComputedStyle(el), m = (k) => Math.max(0, parseFloat(cs[k]) || 0) + pad;
    const L = Math.max(0, r.left - m('marginLeft')), R = Math.min(innerWidth, r.right + m('marginRight')), T = Math.max(0, r.top - m('marginTop')), B = Math.min(innerHeight, r.bottom + m('marginBottom'));
    return c.left < R && c.right > L && c.top < B && c.bottom > T;
}
export function place(card, x, y) {
    if (sheet()) return;
    const w = card.offsetWidth, h = card.offsetHeight;
    card.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - w - 8))}px`;
    // 막대와 겹치지 않게: 막대가 아래에 있으면 그 위까지, 위에 있으면 그 아래부터
    const br = mode?.bar?.getBoundingClientRect();
    const barLow = br && br.top > innerHeight / 2;
    const ceil = br && !barLow ? br.bottom + 8 : 8, floor = br && barLow ? br.top - 8 : innerHeight - 8;
    card.style.top = `${Math.max(ceil, Math.min(y + 14, floor - h))}px`;
}
// 휴대폰(좁은 화면): 조절 칸을 화면 아래에서 올라오는 판으로
export const sheet = () => matchMedia('(max-width: 700px)').matches;

// 되돌리기 기록: 이전으로(undo) · 앞으로(redo) · 처음으로. 새로 고치면(remember) 앞으로 갈 기록은 지움
export function restore(snap) {
    const prev = JSON.parse(snap), o = opts();
    o.screen = prev.screen; o.share = prev.share || {}; o.themes = prev.themes;
    if (prev.hideAll?.length) o.hideAll = prev.hideAll; else delete o.hideAll;
}
