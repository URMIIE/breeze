// 테마 맞추기: 설정 저장(기기 · 테마별 값, 화면 값 · 같이 쓰는 테마, 빈 값 정리).
import { appliedTheme } from '../../lib/theme-css.js';
import { nfc } from '../../lib/util.js';

export let api = null;
export const setApi = (a) => { api = a; };
export const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
export const dev = () => (isPhone() ? 'phone' : 'pc');
export const SCREEN_KEYS = ['panel', 'side', 'chat', 'font'];

// ── 설정
export function opts() {
    const o = api.options();
    o.screen ??= {};
    o.screen[dev()] ??= {};
    o.share ??= {};
    o.share[dev()] ??= {};
    o.themes ??= {};
    return o;
}
export const themeName = () => nfc(appliedTheme());
export function themeOpt(create) {
    const t = opts().themes, n = themeName();
    if (create) { t[n] ??= {}; t[n].area ??= {}; }
    t[n]?.styles?.forEach(wireStyle);
    if (t[n]?.area) wireArea(t[n].area);
    return t[n] || {};
}
// 사진 크기도 기기마다 따로(area.avD[기기] = { av, avCss, avW0 }): 한 기기에서 잰 px 값을 다른 기기에 그대로 걸면 어긋날 수 있음.
// 코드에서는 area.av · avCss · avW0 로 지금 기기 값을 읽고 씀(저장되지 않는 접근자, 지울 땐 null 을 넣음). 예전에 하나로 저장된 값은 두 기기에 똑같이 나눠 넣음
const AV_KEYS = ['av', 'avCss', 'avW0'];
function wireArea(a) {
    if (Object.getOwnPropertyDescriptor(a, 'av')?.get) return a;
    const old = {};
    for (const k of AV_KEYS) if (Object.hasOwn(a, k)) { if (a[k] != null) old[k] = a[k]; delete a[k]; }
    if (Object.keys(old).length) a.avD ??= { pc: old, phone: { ...old } };
    for (const k of AV_KEYS) Object.defineProperty(a, k, {
        get() { return this.avD?.[dev()]?.[k]; },
        set(v) { const b = (this.avD ??= {})[dev()] ??= {}; if (v == null) delete b[k]; else b[k] = v; },
        enumerable: false, configurable: true,
    });
    return a;
}
// 하나씩 손보기 값은 기기(PC · 휴대폰)마다 따로 둠(x.dev[기기]): 한 값을 두 기기에 같이 걸어 PC 에서 옮긴 자리가 휴대폰에서 겹쳤음.
// 코드에서는 x.props 로 지금 기기 값을 읽고 씀(저장되지 않는 접근자). 예전에 하나로 저장된 값은 두 기기에 똑같이 나눠 넣어 지금 모습을 그대로 둠
export function wireStyle(x) {
    const d = Object.getOwnPropertyDescriptor(x, 'props');
    if (d?.get) return x;
    if (d) { x.dev ??= { pc: d.value || {}, phone: JSON.parse(JSON.stringify(d.value || {})) }; delete x.props; }
    x.dev ??= {};
    Object.defineProperty(x, 'props', { get() { return this.dev[dev()] ??= {}; }, enumerable: false, configurable: true });
    return x;
}
export const devCount = (x) => Object.values(x.dev || { a: Object.getOwnPropertyDescriptor(x, 'props')?.value || {} }).filter(p => p && Object.keys(p).length).length;
// 화면 값(채팅 폭 · 패널 폭): 기본은 이 테마에만(scr). 테마마다 CSS 가 달라 '모든 테마' 기본은 다른 테마를 어긋나게 했음 →
// 사용자가 고른 테마들끼리만 같은 값을 함께 씀(share[기기][키] = { themes, v }). 예전 '모든 테마' 값(screen)은 읽기만
export const shareOf = (k) => { const g = opts().share[dev()][k]; return g && g.themes?.includes(themeName()) ? g : null; };
// 고친 항목 목록에서 잠시 꺼 둔 '테마 전체' 값(값은 두고 안 씀): 'scr:chat' · 'avatar' · 'noFont' · 'mg' · 'av' · 'd'
export const isOff = (k, t = themeOpt()) => !!t.offs?.includes(k);
export function screenVal(k) {
    if (isOff(`scr:${k}`)) return 0;
    const own = themeOpt().scr?.[dev()];
    if (own && k in own) return Number(own[k]) || 0;
    const g = shareOf(k);
    if (g) return Number(g.v) || 0;
    return Number(opts().screen[dev()][k]) || 0;
}
export function setScreen(k, v) {
    { const t0 = themeOpt(); if (t0.offs?.includes(`scr:${k}`)) t0.offs = t0.offs.filter(x => x !== `scr:${k}`); }   // 꺼 둔 값을 새로 바꾸면 다시 켬
    const g = shareOf(k), own = themeOpt().scr?.[dev()];
    if (g && !(own && k in own)) { g.v = v; return; }
    const t = themeOpt(true);
    t.scr ??= {};
    t.scr[dev()] ??= {};
    t.scr[dev()][k] = v;
    tidy();
}
// 같이 쓰던 값이 없어질 때 남는 테마에는 그 값을 제 값으로 남김(다른 테마에서 한 일로 폭이 바뀌지 않게)
function keepOwn(k, g, names, d = dev()) {
    const all = opts().themes;
    for (const n of names) ((((all[n] ??= {}).scr ??= {})[d]) ??= {})[k] ??= g.v;
}
/** 테마 하나를 같이 쓰기에서 뺌. 하나만 남으면 묶음을 풀고 그 테마 값으로 남김 */
function dropShared(d, k, name) {
    const g = opts().share[d]?.[k];
    if (!g?.themes?.includes(name)) return;
    const rest = g.themes.filter(n => n !== name);
    if (rest.length > 1) { g.themes = rest; return; }
    delete opts().share[d][k];
    keepOwn(k, g, rest, d);
}
/** 지금 테마만 같이 쓰기에서 뺌 */
export const leaveShare = (k) => dropShared(dev(), k, themeName());
/** 맞춘 값이 있는 테마 이름: 같이 쓰는 폭만 있는 테마는 themes 에 없음 */
export function fittedThemes() {
    const groups = Object.values(opts().share || {}).flatMap(d => Object.values(d || {}));
    return [...new Set([...Object.keys(opts().themes), ...groups.flatMap(g => g?.themes || [])])];
}
/** 테마 하나의 맞춘 값을 두 기기 것 모두 지움. 같이 쓰는 폭은 테마 밖(share)에 있어 거기서도 뺌 */
export function forgetTheme(name) {
    for (const [d, group] of Object.entries(opts().share || {})) for (const k of Object.keys(group || {})) dropShared(d, k, name);
    delete opts().themes[name];
}
// 같이 쓸 테마 정하기: 고른 테마들(지금 테마 포함)이 지금 값을 함께 씀. 하나만 남으면 그 테마 값으로 되돌림
export function setShare(k, themes) {
    const v = screenVal(k), all = opts().themes, now = themeName();
    const list = [...new Set([now, ...themes])];
    // 같이 쓰는 값은 테마 밖에 하나만 있어서, 묶음에서 빠지는 테마(체크를 뺀 것, 새 묶음에 밀려난 것)는 값이 없어졌음
    const before = opts().share[dev()][k];
    if (before) keepOwn(k, before, (before.themes || []).filter(n => !list.includes(n)));
    for (const n of list) { const sc = all[n]?.scr?.[dev()]; if (sc) delete sc[k]; }
    if (list.length > 1) opts().share[dev()][k] = { themes: list, v };
    else { delete opts().share[dev()][k]; setScreen(k, v); }
    for (const n of Object.keys(all)) tidyTheme(n);
}
export const themeList = () => [...document.querySelectorAll('#themes option')].map(o => o.value).filter(Boolean);
// 비운 테마 설정은 지워서 설정이 쌓이지 않게
export function tidy() { tidyTheme(themeName()); if (opts().hideAll && !opts().hideAll.length) delete opts().hideAll; }
export function tidyTheme(n) {
    const t = opts().themes, v = t[n];
    if (!v) return;
    for (const d of Object.keys(v.scr || {})) if (!Object.keys(v.scr[d]).length) delete v.scr[d];
    if (v.scr && !Object.keys(v.scr).length) delete v.scr;
    if (!v.fixes?.length) delete v.fixes;
    if (v.styles) v.styles = v.styles.filter(x => { if (x.dev) for (const k of Object.keys(x.dev)) if (!Object.keys(x.dev[k] || {}).length) delete x.dev[k]; return devCount(x) > 0; });
    if (!v.styles?.length) delete v.styles;
    if (v.area) { for (const k of Object.keys(v.area)) if (v.area[k] == null) delete v.area[k]; if (v.area.d == null) { delete v.area.rowH; delete v.area.pad0; } if (v.area.avD) { for (const k of Object.keys(v.area.avD)) if (!v.area.avD[k]?.av) delete v.area.avD[k]; if (!Object.keys(v.area.avD).length) delete v.area.avD; } else if (!v.area.av) { delete v.area.avCss; delete v.area.avW0; } if (v.area.mg == null) { delete v.area.mgX; delete v.area.mgV0; } if (!Object.keys(v.area).length) delete v.area; }
    if (v.offs) { v.offs = v.offs.filter(k => k.startsWith('scr:') ? ((q) => Object.values(v.scr || {}).some(o => q in o) || Object.values(opts().share || {}).some(d => d?.[q]?.themes?.includes(n)) || Object.values(opts().screen || {}).some(d => d?.[q]))(k.slice(4)) : k === 'avatar' ? v.avatar > 0 : k === 'noFont' ? !!v.noFont : v.area?.[k] != null); if (!v.offs.length) delete v.offs; }
    if (!v.scr && !v.noFont && !v.font && !(v.avatar > 0) && !v.fixes && !v.styles && !v.area) delete t[n];
}
