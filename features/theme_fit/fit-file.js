// 테마 맞추기: 맞춘 값 내보내기 · 불러오기(아는 항목 · 아는 형식만 받음).
import { pickFile, downloadText } from '../../lib/files.js';
import { SCREEN_KEYS, api, opts, themeName, themeOpt, tidy } from './settings.js';
import { mode } from './session.js';
import { resetNoMes } from './area-css.js';
import { commit, paintBar, remember } from './bar.js';

// ── 맞춘 값 내보내기 · 불러오기(이 테마 것만). 파일은 남이 만든 것일 수 있어, 아는 항목 · 아는 형식의 값만 골라 넣음(셀렉터 · 색 글자는 CSS 에 그대로 들어가므로 규칙을 끝내거나 새로 여는 글자를 막음).
// 기기에서 잰 값(사진 크기 규칙 · 메시지 간격 px · 목록 줄 원래 여백)은 화면 · 글꼴 · 깔린 확장에 따라 달라 빼고, 받은 쪽에서 다시 잼
const FIT_NUM = ['width', 'height', 'minH', 'fontSize', 'padding', 'margin', 'pt', 'pr', 'pb', 'pl', 'mt', 'mr', 'mb', 'ml', 'gap', 'order', 'zoom', 'lineHeight', 'moveX', 'moveY', 'opacity'];
const FIT_FLAG = ['unfloat', 'oneLine', 'stack', 'wrap', 'fit', 'unclip'];
const okNum = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100000;
const okSel = (v) => { if (typeof v !== 'string' || !v.trim() || v.length > 300 || /[{};@\\]|\/\*/.test(v)) return false; try { document.querySelector(v); return true; } catch { return false; } };
const okText = (v) => String(v ?? '').replace(/[<>&"'`]/g, '').slice(0, 80);
function cleanProps(p) {
    const out = {};
    if (!p || typeof p !== 'object') return out;
    for (const k of FIT_NUM) if (okNum(p[k]) || ((k === 'width' || k === 'height') && p[k] === 'auto')) out[k] = p[k];
    for (const k of FIT_FLAG) if (p[k] === true) out[k] = true;
    if (['row', 'col', 'wrap'].includes(p.dir)) out.dir = p.dir;
    if (['left', 'center', 'right'].includes(p.place)) out.place = p.place;
    for (const k of ['color', 'bg']) if (typeof p[k] === 'string' && /^(none|#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i.test(p[k].trim())) out[k] = p[k].trim();
    return out;
}
function cleanFit(t) {
    const out = {};
    if (!t || typeof t !== 'object') return out;
    const styles = (Array.isArray(t.styles) ? t.styles : []).filter(x => x && okSel(x.sel)).map(x => {
        const src = x.dev && typeof x.dev === 'object' ? x.dev : { pc: Object.getOwnPropertyDescriptor(x, 'props')?.value, phone: Object.getOwnPropertyDescriptor(x, 'props')?.value };
        const dv = {};
        for (const k of ['pc', 'phone']) { const p = cleanProps(src[k]); if (Object.keys(p).length) dv[k] = p; }
        const y = { sel: x.sel, label: okText(x.label || x.sel), dev: dv };
        if (x.img === true) y.img = true;
        if (x.off === true) y.off = true;
        if (typeof x.display === 'string' && /^[a-z-]{1,20}$/.test(x.display)) y.display = x.display;
        return y;
    }).filter(y => Object.keys(y.dev).length);
    if (styles.length) out.styles = styles;
    const fixes = (Array.isArray(t.fixes) ? t.fixes : []).filter(f => f && okSel(f.sel) && ['hide', 'pass'].includes(f.how)).map(f => ({ sel: f.sel, how: f.how, label: okText(f.label || f.sel), ...(f.off === true ? { off: true } : {}) }));
    if (fixes.length) out.fixes = fixes;
    const a = t.area && typeof t.area === 'object' ? t.area : {}, area = {};
    if (okNum(a.d)) area.d = a.d;
    if (okNum(a.mg)) area.mg = a.mg;
    const avD = {};
    for (const k of ['pc', 'phone']) { const v = a.avD?.[k]?.av ?? Object.getOwnPropertyDescriptor(a, 'av')?.value; if (okNum(v) && v >= 24 && v <= 800) avD[k] = { av: Math.round(v) }; }
    if (Object.keys(avD).length) area.avD = avD;
    if (Object.keys(area).length) out.area = area;
    const scr = {};
    for (const d of ['pc', 'phone']) { const v = {}; for (const k of SCREEN_KEYS) if (okNum(t.scr?.[d]?.[k]) && t.scr[d][k] > 0) v[k] = t.scr[d][k]; if (Object.keys(v).length) scr[d] = v; }
    if (Object.keys(scr).length) out.scr = scr;
    if (t.noFont === true) out.noFont = true;
    if (okNum(t.avatar) && t.avatar > 0) out.avatar = t.avatar;
    return out;
}
const fitCount = (d) => (d.styles?.length || 0) + (d.fixes?.length || 0) + Object.keys(d.area || {}).length + Object.values(d.scr || {}).reduce((n, v) => n + Object.keys(v).length, 0) + (d.noFont ? 1 : 0) + (d.avatar ? 1 : 0);
/** 이 테마에 적용되는 채팅 폭과 패널 폭: 다른 테마와 같이 쓰는 값은 테마 밖(share)에 있어서 파일에서 빠졌음 */
function widthsOf(name, t) {
    const scr = {};
    for (const d of ['pc', 'phone']) {
        scr[d] = { ...t.scr?.[d] };
        for (const [k, g] of Object.entries(opts().share[d] || {})) if (g?.themes?.includes(name) && !(k in scr[d])) scr[d][k] = g.v;
    }
    return scr;
}
/** 불러올 폭이 지금 같이 쓰는 값과 같으면 뺌: 테마 제 값으로 넣으면 그쪽이 이겨서, 값은 그대로인데 같이 쓰기만 끊겼음 */
function keepShared(name, data) {
    for (const [d, own] of Object.entries(data.scr || {})) for (const k of Object.keys(own)) {
        const g = opts().share[d]?.[k];
        if (g?.themes?.includes(name) && g.v === own[k]) delete own[k];
    }
    return data;
}
export function exportFit() {
    const t = themeOpt(), data = cleanFit({ ...t, scr: widthsOf(themeName(), t) }), name = themeName() || '기본 테마';
    if (!fitCount(data)) return toastr.info('이 테마에서 맞춘 값이 아직 없어요.', 'breeze');
    downloadText(`${name.replace(/[\\/:*?"<>|]/g, '_')} 맞춤.json`, JSON.stringify({ kind: 'breeze-theme-fit', version: 1, theme: name, data }, null, 1));
}
export async function importFit(after) {
    const file = await pickFile('.json,application/json');
    if (!file || !mode) return;
    let raw = null;
    try { raw = JSON.parse(await file.text()); } catch { /* 아래에서 알림 */ }
    if (raw?.kind !== 'breeze-theme-fit' || typeof raw.data !== 'object') return toastr.warning('테마 맞추기에서 내보낸 파일이 아니에요.', 'breeze');
    const data = cleanFit(raw.data), n = fitCount(data), now = themeName() || '기본 테마', from = okText(raw.theme);
    if (!n) return toastr.warning('파일에 맞춘 값이 없어요.', 'breeze');
    const c = api.ctx();
    const other = from && from !== now ? `<br>이 파일은 '${from}' 테마에서 맞춘 값이에요. 다른 테마에 넣으면 맞지 않을 수 있어요.` : '';
    const r = await c.callGenericPopup(`<h3>맞춘 값을 불러올까요?</h3>'${okText(now)}'에서 맞춘 값이 파일에 든 값(${n}개)으로 바뀌어요.${other}`, c.POPUP_TYPE.CONFIRM, '', { okButton: '불러오기', cancelButton: '취소' });
    if (r !== c.POPUP_RESULT.AFFIRMATIVE || !mode) return;
    remember();
    opts().themes[themeName()] = keepShared(themeName(), data);
    resetNoMes();
    tidy(); commit(); paintBar(); after?.();
    toastr.success(`맞춘 값 ${n}개를 넣었어요. ↺ 버튼(이전으로)을 누르면 되돌릴 수 있어요.`, 'breeze');
}
