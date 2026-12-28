// 테마 맞추기: 고른 칸 둘레 찾기(위 · 안쪽 칸, 잘림 · 빈 칸 보기, 칸 종류 · 여백 읽기).
import { isPhone, screenVal, themeOpt } from './settings.js';
import { mode, ours } from './session.js';
import { SKIP, STATE, selectorFor } from './element-style.js';

// 테마가 '누를 수 없게'(pointer-events: none) 만든 칸은 브라우저가 건너뛰어서, 그런 칸(커진 프로필 사진 등)을 못 골랐음 → 재는 순간에만 모든 칸을 잡히게
export function under(x, y) {
    const html = document.documentElement;
    let all = [];
    html.classList.add('etk-tf-hit');
    try { all = document.elementsFromPoint(x, y); } finally { html.classList.remove('etk-tf-hit'); }
    return all.filter(el => !SKIP.has(el.tagName) && !ours(el) && !isGlass(el));
}
// 다른 확장이 떠 있는 버튼 등을 놓으려고 화면 전체에 깔아 둔 투명한 층: 눈에 안 보이는데 맨 위라 어디를 눌러도 이것만 골라졌음
function isGlass(el) {
    const r = el.getBoundingClientRect();
    if (r.width < innerWidth || r.height < innerHeight) return false;
    const cs = getComputedStyle(el);
    return cs.pointerEvents === 'none' && cs.position === 'fixed' && looksEmpty(el);
}
// 칸 사이 공간이 고른 칸이 아니라 안쪽 칸들의 여백에서 생기는 경우(메뉴 줄 등): 어디를 고쳐야 하는지 알려 줌
export function spaceHint(el, cs) {
    const own = Math.max(parseFloat(cs.paddingTop) || 0, parseFloat(cs.paddingBottom) || 0, parseFloat(cs.rowGap) || 0, parseFloat(cs.gap) || 0);
    if (own > 2) return null;
    const kids = kidsOf(el);
    if (kids.length < 2) return null;
    const k = kids[0], kc = getComputedStyle(k);
    const pad = Math.round((parseFloat(kc.paddingTop) || 0) + (parseFloat(kc.paddingBottom) || 0)), mar = Math.round((parseFloat(kc.marginTop) || 0) + (parseFloat(kc.marginBottom) || 0));
    if (pad < 6 && mar < 6) return null;
    const what = pad >= mar ? `안쪽 여백(위아래 ${pad}px)` : `바깥 여백(위아래 ${mar}px)`;
    return { kid: k, text: `이 부분엔 여백이 없어요. 사이 공간은 안에 있는 것 ${kids.length}개의 ${what}에서 생겨요.`, button: '안에 있는 것 모두 고르기' };
}
// 'rgb(1, 2, 3)' · 'rgba(…)' → '#010203'(색 고르기 칸은 #rrggbb 만 받음). 투명이면 대신 fallback
export function hexOf(v, fallback = '#000000') {
    if (/^#[0-9a-f]{6}$/i.test(v || '')) return v;
    const m = String(v || '').match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/);
    if (!m || (m[4] != null && parseFloat(m[4]) === 0)) return fallback;
    return '#' + [m[1], m[2], m[3]].map(n => Math.round(Number(n)).toString(16).padStart(2, '0')).join('');
}
export function looksEmpty(el) {
    const cs = getComputedStyle(el);
    const bg = cs.backgroundColor, painted = (bg && !/rgba\(.*,\s*0\)$|transparent/.test(bg)) || cs.backgroundImage !== 'none' || parseFloat(cs.borderTopWidth) > 0;
    return !painted && ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
}

// 잘린 칸 찾기: 넘친 걸 자르는 칸(overflow hidden · clip)인데 안쪽 칸이 밖으로 삐져나감.
// scrollHeight 는 가운데 정렬로 위로 넘친 부분을 안 세서 놓쳤음 → 안쪽 칸 위치를 직접 견줌(많아야 300칸)
export function isClipped(el, cs) {
    if (!/hidden|clip/.test(cs.overflowY + cs.overflowX)) return false;
    if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) return true;
    const r = el.getBoundingClientRect();
    let n = 0;
    for (const c of el.querySelectorAll('*')) {
        if (++n > 300) break;
        const q = c.getBoundingClientRect();
        if (!q.width || !q.height) continue;
        if (q.top < r.top - 1 || q.bottom > r.bottom + 1 || q.left < r.left - 1 || q.right > r.right + 1) return true;
    }
    return false;
}
// 테마가 'display: contents' 로 만든 칸은 크기가 없어 고르면 테두리도 조절도 소용없고, 아래로 갈 자식이 없다고 판단해 이동이 막혔음 → 건너뜀
const ghost = (e) => getComputedStyle(e).display === 'contents';
const solid = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
// 크기가 0인데 안쪽은 밖으로 넘쳐 보이는 칸(테마가 폭 0으로 둔 프로필 사진 · 메시지 버튼 묶음 등)도 같은 식으로 지나감
const hollow = (e) => ghost(e) || !solid(e);
export function upOf(e) {
    let p = e.parentElement;
    while (p && !SKIP.has(p.tagName) && hollow(p)) p = p.parentElement;
    return p && !SKIP.has(p.tagName) ? p : null;
}
export function kidsOf(e) {
    const out = [];
    for (const c of e.children) {
        if (c.closest('.etk-tf-bar, .etk-tf-card, .etk-tf-list, .etk-tf-box')) continue;
        if (solid(c) && !ghost(c)) out.push(c); else out.push(...kidsOf(c));
    }
    return out;
}
// 아래로: 처음 누른 칸을 품은 자식 → 처음 누른 자리를 덮는 자식 → 첫 자식 (위로 갔다 내려오면 처음 누른 칸으로 돌아오게)
export function downOf(e) {
    // 처음 누른 칸 쪽은 크기와 상관없이 먼저 따라감(마우스를 올려야 보이는 메시지 버튼처럼, 조절 칸으로 마우스를 옮기면 크기가 0이 되는 칸이 있음)
    const trail = mode?.trail;
    if (trail && e !== trail && e.contains(trail)) {
        let c = [...e.children].find(x => x.contains(trail));
        while (c && c !== trail && hollow(c)) c = [...c.children].find(x => x.contains(trail));
        if (c) return c;
    }
    const kids = kidsOf(e);
    if (!kids.length) return null;
    const pt = mode?.point;
    return (pt && kids.find(c => { const r = c.getBoundingClientRect(); return pt[0] >= r.left && pt[0] <= r.right && pt[1] >= r.top && pt[1] <= r.bottom; }))
        || kids[0];
}

// 고른 칸에 맞는 조절만: 무엇 안에 있는지로 판단
// 채팅 폭 · 패널 폭은 실리태번 값(--sheldWidth)이나 패널 최소 폭으로 바꿔야 해서, 그 칸을 골랐을 때 일반 '폭' 대신 이것을 씀(따로 '전체' 칸에 두지 않음)
export function wideKey(el) {
    if (isPhone()) return null;
    // 메시지 상자를 골라도 채팅 폭으로(메시지는 채팅 칸 안이라 메시지 폭만 바꾸면 그 메시지만 늘거나 채팅 칸에 막혔음)
    if (el.matches('#sheld, #chat, #chat > .mes')) return 'chat';
    if (el.matches('#left-nav-panel, #right-nav-panel')) return 'side';
    if (el.matches('#top-settings-holder .drawer-content')) return 'panel';
    return null;
}
// 슬라이더 처음 자리는 지금 화면에서 잰 값(테마대로일 때도 지금 크기에서 시작)
export const SLIDERS = {
    panel: { label: '설정 패널 폭', min: 300, max: 1600, step: 10, unit: 'px', now: (el) => Math.round(el.closest('.drawer-content')?.getBoundingClientRect().width || 600) },
    side: { label: '양옆 패널 폭', min: 200, max: 1000, step: 10, unit: 'px', now: (el) => Math.round(el.closest('#left-nav-panel, #right-nav-panel')?.getBoundingClientRect().width || 400) },
    chat: { label: '채팅 폭', min: 25, max: 100, step: 1, unit: '%', now: () => Math.round(document.getElementById('sheld')?.getBoundingClientRect().width / innerWidth * 100) || 50 },
    font: { label: '메시지 글자 크기', min: 0.6, max: 1.8, step: 0.05, unit: '배', now: () => 1 },
    avatar: { label: '프로필 사진 최대 폭', min: 30, max: 500, step: 5, unit: 'px', theme: true, now: (el) => Math.round((el.closest('.mes')?.querySelector('.avatar img') || el).getBoundingClientRect().width) || 100 },
};
export const valOf = (k) => (k === 'avatar' ? Number(themeOpt().avatar) || 0 : screenVal(k));
export const sidesOf = (cs) => { const n = (v) => Math.round(parseFloat(v) || 0); return { pt: n(cs.paddingTop), pr: n(cs.paddingRight), pb: n(cs.paddingBottom), pl: n(cs.paddingLeft), mt: n(cs.marginTop), mr: n(cs.marginRight), mb: n(cs.marginBottom), ml: n(cs.marginLeft) }; };
// 한쪽 공간을 d 만큼: 줄일 땐 안쪽 여백부터(0까지) 그다음 바깥 여백(마이너스 가능), 늘릴 땐 바깥 여백. padOnly 면(가운데 놓기 등 바깥이 auto) 안쪽만
export function spread(x, side, d, base, padOnly) {
    const pk = 'p' + side, mk = 'm' + side;
    let pv = base[pk], mv = base[mk];
    if (d < 0) { const cut = Math.min(pv, -d); pv -= cut; if (!padOnly) mv -= -d - cut; }
    else if (padOnly) pv += d; else mv += d;
    if (pv !== base[pk]) x.props[pk] = pv;
    if (mv !== base[mk]) x.props[mk] = mv;
}
// 고른 것이 목록(위아래로 3줄 넘게 쌓인 것) 안에 있으면 그 목록
export function listOf(el) {
    for (let e = el, i = 0; e && i < 6; e = e.parentElement, i++) {
        const P = e.parentElement;
        if (!P || P === document.body || SKIP.has(P.tagName)) return null;
        const ks = kidsOf(P);
        if (ks.length < 3) continue;
        let down = 0;
        for (let j = 1; j < ks.length && j < 12; j++) if (ks[j].getBoundingClientRect().top >= ks[j - 1].getBoundingClientRect().bottom - 2) down++;
        if (down >= Math.min(ks.length, 12) * 0.6) return P;
    }
    return null;
}
// 목록 안의 '줄' 모양들: 목록 폭의 절반 넘게 넓고 한 줄 높이쯤인 것이 3번 넘게 나오면 한 모양. 모양은 태그 + 첫 이름으로만 묶음(접힘 · 꺼짐 같은 상태 이름이 붙은 줄도 같은 모양으로).
// 위아래 공간이 없는 것(줄 안의 글 칸 등)은 빼고, 다른 줄을 품은 묶음도 빼서 실제로 공간을 가진 가장 안쪽 줄만
export function rowKinds(P) {
    const pw = P.getBoundingClientRect().width, seen = new Map(), base = selectorFor(P);
    let n = 0;
    for (const e of P.querySelectorAll('*')) {
        if (++n > 3000) break;
        const r = e.getBoundingClientRect();
        if (r.height < 12 || r.height > 160 || r.width < pw * 0.5) continue;
        const c = [...e.classList].find(c => !STATE.test(c));
        const key = `${base} ${e.tagName.toLowerCase()}${c ? `.${CSS.escape(c)}` : ''}`;
        const v = seen.get(key);
        if (v) v.els.push(e); else seen.set(key, { sel: key, e, els: [e] });
    }
    // 접힌 묶음 안에 숨은 줄도 세서(보이는 게 2줄뿐이어도 같은 모양이 많으면 목록 줄)
    let kinds = [...seen.values()].filter(v => { if (v.els.length >= 3) return true; try { return document.querySelectorAll(v.sel).length >= 3; } catch { return false; } });
    kinds = kinds.filter(v => { const cs = getComputedStyle(v.e), sp = sidesOf(cs); return sp.pt + sp.pb + sp.mt + sp.mb + (parseFloat(cs.minHeight) || 0) > 0; });
    return kinds.filter(v => !kinds.some(o => o !== v && v.els.some(e => o.els.some(x => e !== x && e.contains(x)))));
}
