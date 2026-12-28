// 테마 맞추기: 화면 값 · 영역별 맞추기 · 고친 칸을 <style> 로 쓰기(build), 테마 글꼴 끄기, 기기에서 재는 값(사진 크기 · 메시지 간격 · 목록 줄 여백), 미리 보기.
import { api, dev, isOff, opts, screenVal, themeOpt } from './settings.js';
import { mode } from './session.js';
import { styleCss } from './element-style.js';

export let style = null;
export const setStyle = (el) => { style = el; };
/** 끌 때: 이 기능이 쓴 <style> 을 모두 걷음 */
export function removeStyles() { style?.remove(); style = null; fixStyle?.remove(); fixStyle = null; for (const el of parts.values()) el.remove(); parts.clear(); }
// ── 테마 글꼴 끄기: 테마 CSS(#custom-style) 안의 글꼴 선언만 뺌. 예전엔 모든 칸에 기본 글꼴을 강한 규칙으로 덮어써서,
// 다른 확장이나 사용자가 따로 정한 글꼴(메시지 · 입력창 등)까지 같이 꺼졌음. 아이콘 글꼴은 남김.
// 테마를 바꾸면 실리태번이 #custom-style 을 새로 써서 뺀 것도 함께 없어지고, build 가 새 시트에서 다시 뺌
const ICON_FONT = /awesome|icon|symbol|material|glyph/i;
// 아이콘 칸인지는 :not(…) 안을 빼고 봄: 테마가 ':not(i):not(.fa) { 글꼴 }'(아이콘만 빼고 전부)로 쓴 규칙을 아이콘 규칙으로 잘못 알아 못 껐음
const ICON_SEL = /(^|[\s,>+~(])i([.:#[\s,>+~)]|$)|\.fa\b|fa-|icon/i;
const isIconSel = (p) => ICON_SEL.test(p.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ''));
const splitSel = (sel) => { const r = []; let d = 0, cur = ''; for (const ch of sel) { if (ch === '(') d++; else if (ch === ')') d--; if (ch === ',' && !d) { r.push(cur.trim()); cur = ''; } else cur += ch; } r.push(cur.trim()); return r.filter(Boolean); };
let fontCut = null;   // { sheet, undo: [되돌리는 함수] }
export function themeFontOff(on) {
    const sheet = document.getElementById('custom-style')?.sheet || null;
    if (fontCut && (!on || fontCut.sheet !== sheet)) {
        if (fontCut.sheet === sheet) for (const f of fontCut.undo.reverse()) { try { f(); } catch { /* 이미 바뀐 시트 */ } }
        fontCut = null;
    }
    if (!on || !sheet || fontCut) return;
    const undo = [];
    const drop = (st, k) => { const v = st.getPropertyValue(k), pr = st.getPropertyPriority(k); st.removeProperty(k); undo.push(() => st.setProperty(k, v, pr)); };
    const add = (list, after, text) => {
        const added = list.cssRules[list.insertRule(text, [...list.cssRules].indexOf(after) + 1)];
        undo.push(() => { const i = [...list.cssRules].indexOf(added); if (i >= 0) list.deleteRule(i); });
    };
    const cut = (r, list) => {
        const st = r.style;
        if (st.getPropertyValue('--mainFontFamily')) drop(st, '--mainFontFamily');
        if (![...st].includes('font-family')) return;
        // 중첩 규칙 안 선언 묶음(셀렉터 없음)은 바깥 셀렉터를 따름: 쪼개지 않고 아이콘 글꼴만 남김
        const parts = r.selectorText ? splitSel(r.selectorText) : [''], icons = parts.filter(isIconSel), rest = parts.filter(p => !isIconSel(p));
        if (!rest.length) return;
        const fam = st.getPropertyValue('font-family'), pr = st.getPropertyPriority('font-family') ? ' !important' : '';
        if (fam) {
            if (ICON_FONT.test(fam)) return;
            drop(st, 'font-family');
            // 아이콘 셀렉터가 같은 목록에 섞여 있으면 그쪽 글꼴은 따로 남김
            if (icons.length && r.selectorText) add(list, r, `${icons.join(', ')} { font-family: ${fam}${pr} }`);
            return;
        }
        // font 줄임 형식에 var() 가 있으면 글꼴 값이 비어 읽혀(크기 · 굵기와 한 덩어리) 따로 뺄 수 없어,
        // 같은 셀렉터 규칙을 바로 뒤에 넣어 글꼴만 물려받게 함. 줄임 형식 뒤에 font-style 등을 덧붙이면 font 값도 비어 읽혀 cssText 로 봄
        if (ICON_FONT.test(st.cssText) || !r.selectorText) return;
        add(list, r, `${rest.join(', ')} { font-family: inherit${pr} }`);
    };
    const walk = (list) => {
        for (const r of [...list.cssRules]) {
            if (r instanceof CSSFontFaceRule || r instanceof CSSImportRule) continue;
            if (r.style) cut(r, list);
            if (r.cssRules?.length) walk(r);
        }
    };
    try { walk(sheet); } catch (e) { console.warn('[Breeze] 테마 글꼴 끄기', e); }
    fontCut = { sheet, undo };
}

// 규칙을 칸마다 따로 둠: 하나를 바꿀 때 전체를 새로 쓰면 화면 전체 스타일을 처음부터 다시 계산했음(글꼴 규칙이 모든 칸에 걸려 있어 특히) →
// 바뀐 칸의 규칙만 고치면 브라우저가 그 셀렉터에 맞는 칸만 다시 계산함. 순서: 화면 전체 값 · 글꼴 → 칸마다 → 숨기기 · 뒤 누르기
let fixStyle = null;
export const parts = new Map();   // sel → <style>
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
export function build() {
    if (!style) return;
    const t = themeOpt(), out = [], v = (k) => screenVal(k);
    // 다른 확장 · 테마가 같은 곳을 !important 로 더 강하게 고정해 둔 경우(양옆 패널 최소 폭 등) 우리 값이 안 먹었음 → 아이디 셋만큼 강하게
    const S = 'html:not(#etk-tf-a):not(#etk-tf-b):not(#etk-tf-c) body';
    // 실리태번 채팅 폭 값(--sheldWidth)은 채팅 칸에만: 페이지 전체에 걸면 그 값으로 '채팅 옆 남은 자리'를 재는 테마에서 설정 패널까지 같이 좁아졌음
    // (채팅 칸 안에서는 실리태번 · 테마 규칙이 이 값으로 폭 · 가운데 자리를 계산함)
    if (v('chat') > 0) out.push(`${S} #sheld { --sheldWidth: ${v('chat')}vw !important; }`);
    // 실리태번 채팅 폭 값을 테마가 상한으로만 쓰는 경우(예: min(채팅 폭, 화면 - 그림 자리)) 값을 키워도 더 안 넓어졌음 → 채팅 칸 폭도 직접(위치는 테마대로라 오른쪽에 붙은 테마는 왼쪽으로 넓어짐)
    if (v('chat') > 0) out.push(`${S} #sheld { width: min(${v('chat')}vw, 100vw) !important; max-width: 100vw !important; }`);
    // 채팅 칸을 넓혀도 안쪽 칸의 최대 폭(테마 96개 중 메시지 16 · 글 칸 29개가 둠)에 막혀 글은 그대로였음 → 채팅 폭을 정했으면 안쪽 최대 폭도 풂
    // (메시지 안 여백 · 이름 칸은 테마 모양이라 그대로 두고, 그건 '메시지 왼쪽 빈자리'로 따로)
    if (v('chat') > 0) out.push(`${S} :is(#chat, #chat .mes, #chat .mes .mes_block, #chat .mes .mes_text) { max-width: none !important; }`);
    // 글자 크기: 실리태번 글자 배율(--fontScale)은 글자를 px 로 박아 둔 테마에선 아이콘만 커져서, 메시지 글 칸 자체를 확대 · 축소
    if (v('font') > 0) out.push(`${S} #chat .mes :is(.mes_text, .mes_reasoning_details) { zoom: ${v('font')} !important; }`);
    if (v('panel') > 0) out.push(`${S} #top-settings-holder .drawer-content:not(.fillLeft):not(.fillRight):not(#left-nav-panel):not(#right-nav-panel) { min-width: min(${v('panel')}px, calc(100vw - 16px)) !important; left: 50% !important; right: auto !important; transform: translateX(-50%) !important; }`);
    if (v('side') > 0) out.push(`${S} :is(#left-nav-panel, #right-nav-panel) { min-width: min(${v('side')}px, calc(100vw - 16px)) !important; width: min(${v('side')}px, calc(100vw - 16px)) !important; }`);
    themeFontOff(!!t.noFont && !isOff('noFont', t));
    if (t.avatar > 0 && !isOff('avatar', t)) out.push(`${S} #chat .mes .avatar { max-width: ${t.avatar}px !important; height: auto !important; }
${S} #chat .mes .avatar img { max-width: ${t.avatar}px !important; max-height: ${Math.round(t.avatar * 1.5)}px !important; width: auto !important; height: auto !important; }`);
    out.push(...areaCss(S, t));
    if (t.area?.mg != null && t.area.mgX?.[dev()] == null && !gapBusy && !gapNoMes) requestAnimationFrame(() => fitGap(t.area.mg, true));
    // 사진 크기는 정해져 있는데 이 기기에서 잰 규칙이 아직 없으면(불러온 값 · 다른 기기에서 정한 값) 한 번 재서 맞춤. 메시지가 없으면 채팅을 열 때 다시, 맞출 수 없는 테마면 값을 지움
    if (t.area?.av && t.area.avCss == null && !avBusy && !avMeasuring && !avNoMes) { avBusy = true; requestAnimationFrame(() => fitSavedAvatar(t)); }
    if (t.area?.d != null && (!t.area.rowH || Object.keys(LIST_ROWS).some(k => t.area.pad0?.[k] == null))) requestAnimationFrame(measureListRow);
    setText(style, out.join('\n'));
    if (!fixStyle?.isConnected) { fixStyle = Object.assign(document.createElement('style'), { id: 'etk-theme-fit-fixes', media: style.media }); style.after(fixStyle); }
    const want = new Map();
    for (const x of t.styles || []) if (!x.off) { const css = styleCss(S, x); if (css) want.set(x.sel, (want.get(x.sel) ? want.get(x.sel) + '\n' : '') + css); }
    for (const [sel, el] of parts) if (!want.has(sel)) { el.remove(); parts.delete(sel); }
    for (const [sel, css] of want) {
        let el = parts.get(sel);
        if (!el?.isConnected) { el = Object.assign(document.createElement('style'), { className: 'etk-theme-fit-part', media: style.media }); fixStyle.before(el); parts.set(sel, el); }
        setText(el, css);
    }
    setText(fixStyle, [...(opts().hideAll || []).map(f => ({ ...f, how: 'hide' })), ...(t.fixes || [])].filter(f => !f.off).map(f => `${S} ${f.sel} { ${f.how === 'hide' ? 'display: none' : 'pointer-events: none'} !important; }`).join('\n'));
}
// ── 영역별 맞추기: 실리태번 화면 구조(테마가 달라도 같음)를 알고 결과만 고르게 함. 무엇을 바꿀지는 여기서 정함
// 프롬프트 · 캐릭터 목록 줄 간격: 줄 높이를 실제로 정하는 곳은 테마마다 달라서(줄 안쪽 여백 · 최소 높이 · 고정 높이 · 줄 사이 · 긴 이름이 두 줄로 꺾임) 그걸 한꺼번에 바꿈.
// 그룹 줄처럼 프롬프트 줄 높이를 재서 따라가는 것은 바꾼 뒤 잰 줄 높이(rowH)를 --pf-row-h 로 넘겨 같이 맞춤
const LIST_ROWS = {
    prompt: '#completion_prompt_manager_list li.completion_prompt_manager_prompt',
    char: '#rm_print_characters_block :is(.character_select, .group_select, .bogus_folder_select)',
};
// 줄 위아래 여백은 테마 원래 여백(pad0, 목록마다 잼)에서 d 만큼 늘리거나 줄임: 고정값으로 하면 원래 여백이 큰 테마에서 '넓게'가 오히려 좁아졌음.
// 아직 못 잰 목록은 줄일 때만 3px 로(늘릴 땐 원래보다 좁아질 수 있어 걸지 않음)
const listPad = (a, k) => { const p0 = a.pad0?.[k]; if (a.d == null) return null; return p0 == null ? (a.d < 0 ? 3 : null) : Math.max(0, p0 + a.d); };
export const TIGHT = 3;
export const LOOSE = 6;   // 빽빽하게: 프롬프트 줄 여백 3px, 널찍하게: 원래 + 6px
function areaCss(S, t) {
    const a = t.area || {}, out = [];
    if (a.av && a.avCss && !avMeasuring && !isOff('av', t)) out.push(a.avCss);
    const gx = a.mg != null && !isOff('mg', t) ? a.mgX?.[dev()] : null;
    if (gx != null) out.push(`${S} #chat .mes { margin-bottom: ${gx}px !important; }`);
    if (a.d == null || isOff('d', t)) return out;
    for (const [k, sel] of Object.entries(LIST_ROWS)) {
        const pad = listPad(a, k);
        if (pad == null) continue;
        out.push(`${S} ${sel} { padding-top: ${pad}px !important; padding-bottom: ${pad}px !important; min-height: 0 !important; height: auto !important; margin-top: 0 !important; margin-bottom: ${a.d < 0 ? 1 : 4}px !important; }`);
    }
    if (a.rowH > 0) out.push(`${S} #completion_prompt_manager_list { --pf-row-h: ${a.rowH}px !important; --etk-pg-row-h: ${a.rowH}px !important; }`);
    // 프롬프트 줄 높이를 따라가는 그룹 줄도 제 여백 때문에 더 줄지 못했음 → 같은 여백으로
    const pp = listPad(a, 'prompt');
    if (pp != null) out.push(`${S} #completion_prompt_manager_list :is(.pf-group-head, .etk-pg-group-head) { padding-top: ${Math.max(0, pp - 2)}px !important; padding-bottom: ${Math.max(0, pp - 2)}px !important; }`);
    return out;
}
// 목록마다 테마 원래 줄 여백: 우리 규칙을 잠깐 끄고 잼(이미 걸린 값을 재면 원래 여백을 알 수 없어서). 보이는 목록만, 한 번만
export function measurePad0(a) {
    const todo = Object.entries(LIST_ROWS).filter(([k]) => a.pad0?.[k] == null).map(([k, sel]) => [k, [...document.querySelectorAll(sel)].find(e => e.getBoundingClientRect().height > 0)]).filter(([, e]) => e);
    if (!todo.length) return false;
    setMedia('not all');
    a.pad0 ??= {};
    for (const [k, e] of todo) a.pad0[k] = Math.round(parseFloat(getComputedStyle(e).paddingTop) || 0);
    setMedia('');
    return true;
}
// 바꾼 뒤 한 줄짜리 프롬프트 줄 높이를 재 둠(목록이 보일 때만). 재면 그 값을 따라가는 줄(그룹 줄)도 같이 맞춰짐
// 사진 크기: 테마마다 사진을 그리는 방식이 달라(액자째 그림 · 화면 폭의 % · 떠 있는 프레임을 최소 폭과 고정 높이로 묶음) 방법 하나로는 깨지는 테마가 있었음 →
// 방법을 차례로 걸어 실제로 목표 크기가 된 것을 씀. 떠 있는 사진이면 바뀐 높이만큼 글 위 여백 · 사진 밑 표시를 옮기고, 이름 · 글을 덮으면 비켜 놓음.
// 끝으로 사진이 보이는지 · 메시지 밖으로 삐져나오지 않는지 · 이름과 글을 덮지 않는지 다시 재서 하나라도 어긋나면 걸지 않고 되돌림(처음 보는 방식의 테마에서 화면이 깨진 채 남지 않게)
const AV_S = 'html:not(#etk-tf-a):not(#etk-tf-b):not(#etk-tf-c) body #chat .mes';
const shown = (e) => { if (!e) return false; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 2 && r.height > 2 && c.display !== 'none' && c.visibility !== 'hidden' && parseFloat(c.opacity) > 0.05; };
export function avatarMes() { return [...document.querySelectorAll('#chat .mes')].reverse().find(m => shown(m.querySelector('.avatar'))); }
const rectOf = (e) => e.getBoundingClientRect();
const isFloating = (e) => /absolute|fixed/.test(getComputedStyle(e).position);
/** 두 사각형이 겹친 넓이 */
const overlapArea = (x, y) => Math.max(0, Math.min(x.right, y.right) - Math.max(x.left, y.left)) * Math.max(0, Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top));
/** 사진 밑과 글 위 사이에 떠 있는 시간 · 토큰 · 번호 표시의 첫 클래스들(사진이 커지면 같이 옮김) */
const marksBelow = (mes, avB0, txtTop0) => [...mes.querySelectorAll('.mes_timer, .tokenCounterDisplay, .mesIDDisplay')].filter(e => isFloating(e) && rectOf(e).height > 0 && rectOf(e).top >= avB0 - 8 && rectOf(e).top <= txtTop0).map(e => [...e.classList][0]);
/** 사진 크기를 거는 방법들(앞에서부터 해 봄): 통째로 확대 · 최대 폭 · 폭과 높이 고정 */
function sizeWays(T, w0, h0) {
    const S = AV_S, base = `${S} .avatar, ${S} .avatar * { transition: none !important; }`;
    return [
        `${S} .avatar { zoom: ${(T / w0).toFixed(3)} !important; }`,
        `${S} .avatar { max-width: ${T}px !important; } ${S} .avatar img { max-width: 100% !important; height: auto !important; max-height: none !important; }`,
        `${S} .avatar { width: ${T}px !important; min-width: 0 !important; max-width: none !important; height: ${Math.round(h0 * T / w0)}px !important; }`,
    ].map(w => base + w);
}
/** 방법을 차례로 걸어 보고 목표 크기가 된 첫 CSS. 하나도 안 되면 null */
async function firstWorkingSize(st, ways, hit) {
    for (const w of ways) { st.textContent = w; await frame2(); if (hit()) return st.textContent; }
    return null;
}
/** 화면에 실제로 그려지는 부분: 감싼 칸이 잘라 낸 곳은 뺀 사각형. 다 잘렸으면 null */
function visibleBox(e, m) {
    const r = rectOf(e);
    let x = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    for (let p = e.parentElement; p && p !== m; p = p.parentElement) {
        if (getComputedStyle(p).overflow === 'visible') continue;
        const q = rectOf(p);
        x = { left: Math.max(x.left, q.left), right: Math.min(x.right, q.right), top: Math.max(x.top, q.top), bottom: Math.min(x.bottom, q.bottom) };
        if (x.right - x.left < 2 || x.bottom - x.top < 2) return null;
    }
    return x;
}
/** 메시지 하나에서 떠 있는 사진 자리를 지나가는 글 줄 가운데 가장 아래 줄 밑까지 사진을 내려야 할 px */
function avatarDropIn(m) {
    const a = m.querySelector('.avatar'), text = m.querySelector('.mes_text');
    if (!shown(a) || !text) return 0;
    const ar = rectOf(a), tt = rectOf(text).top;
    // 글자를 직접 가진 칸으로 찾음(아이콘이 같이 든 칸도 글 줄). 접힌 추론(닫힌 details)처럼 화면에 안 그려지는 글도 크기는 재져서 사진이 쓸데없이 내려갔음 → 그려지는 글만, 감싼 칸이 잘라 낸 부분은 빼고 잼
    const lines = [...m.querySelectorAll('.mes_block *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !e.closest('.mes_text, .ch_name, .avatar, .mesAvatarWrapper') && !isFloating(e) && shown(e) && !e.closest('details:not([open]) > :not(summary)') && (e.checkVisibility?.({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }) ?? true));
    let need = 0;
    for (const e of lines) { const r = visibleBox(e, m); if (r && r.bottom <= tt + 1 && overlapArea(ar, r) >= 40) need = Math.max(need, Math.round(r.bottom + 6 - ar.top)); }
    return need;
}
/** 떠 있는 사진: 바뀐 높이만큼 글 위 여백과 사진 밑 표시를 옮기고, 지나가는 글 줄이 있으면 사진을 내림. 덧붙일 CSS 와 글 위 여백 */
function floatingShift(av, h0, tm0, below) {
    const S = AV_S;
    let dh = Math.round(rectOf(av).height - h0), tm = tm0, css = '';
    if (dh < 0 && tm0 > 0) tm = Math.max(0, tm0 + dh);
    // 떠 있는 사진은 메시지마다 같은 자리에 그려지는데, 일부 메시지에만 있는 줄(다른 확장이 이름 밑에 넣는 줄 등)이 그 자리를 지나가면 사진에 덮였음.
    // 맨 아래 메시지 하나만 재면 그 줄이 없어 못 봤음 → 그려진 메시지 여러 개에서 사진 자리를 지나가는 글 줄을 찾아, 가장 아래 줄 밑으로 사진을 내림
    const down = Math.max(0, ...[...document.querySelectorAll('#chat .mes')].slice(-15).map(m => avatarDropIn(m)));
    if (down) { css += ` ${S} .avatar { translate: 0 ${down}px !important; }`; dh += down; }
    if (dh) css += below.map(c => ` ${S} .${c} { translate: 0 ${dh}px !important; }`).join('');
    return { css, tm };
}
// 커진 사진이 이름이나 글을 덮으면 비켜 놓음: 한 번 옮기면 다른 칸 자리도 바뀌어서, 겹침이 없어질 때까지 다시 재며 최대 5번.
// 이름은 메시지 칸 → 이름 줄 → 이름 글자 순으로 밀어 봄(테마가 칸을 크기 없는 칸(display: contents)으로 만들면 그 칸에 준 여백은 먹지 않았음)
/** 비켜 놓은 뒤의 CSS(st 에 걸린 글) */
async function dodgeOverlaps({ mes, av, txt, blk, nameEl, st, css, tm, tm0, below }) {
    const S = AV_S;
    const solidBox = (e) => e && getComputedStyle(e).display !== 'contents';
    const nameWays = [blk, mes.querySelector('.ch_name'), nameEl].filter(solidBox).filter((e, i, arr) => arr.indexOf(e) === i);
    const sel = (e) => (e === blk ? '.mes_block' : e === nameEl && nameEl.classList.contains('name_text') ? '.ch_name .name_text' : '.ch_name');
    const extra = new Map();   // 셀렉터 → 덧붙일 규칙
    const write = async () => { st.textContent = css + [...extra.values()].join('') + (tm !== tm0 ? ` ${S} .mes_text { margin-top: ${tm}px !important; }` : ''); await frame2(); };
    await write();
    for (let i = 0; i < 5; i++) {
        let moved = false;
        if (nameEl && overlapArea(rectOf(av), rectOf(nameEl)) >= 40 && rectOf(av).left < rectOf(nameEl).left) {
            const e = nameWays.shift();
            if (e) {
                // 안쪽 여백으로 밀면 칸 자리는 그대로라 겹침이 안 풀려서, 바깥 여백으로 칸째 밈
                const push = Math.round(rectOf(av).right - rectOf(nameEl).left + 8), k = sel(e), now = parseFloat(getComputedStyle(e).marginLeft) || 0;
                extra.set(k, ` ${S} ${k} { margin-left: ${Math.round(now + push)}px !important; }`);
                moved = true;
            }
        }
        // 사진 밑에 따라 내려간 시간 · 토큰 표시도 글을 덮으면 안 돼서, 사진과 그 표시 중 가장 아래를 기준으로 비킴
        const low = Math.max(rectOf(av).bottom, ...[...mes.querySelectorAll(below.map(c => '.' + c).join(', ') || ':not(*)')].filter(shown).map(e => rectOf(e).bottom));
        if ((overlapArea(rectOf(av), rectOf(txt)) >= 80 || low > rectOf(av).bottom) && low + 8 > rectOf(txt).top) {
            // 위 칸의 아래 여백과 겹쳐 합쳐지는 바람에(마진 겹침) 글 위 여백을 늘려도 덜 내려갔음 → 실제로 벌어진 여백에서 더함
            const prev = txt.previousElementSibling, prevMb = prev ? parseFloat(getComputedStyle(prev).marginBottom) || 0 : 0;
            tm = Math.round(Math.max(tm, prevMb) + low + 8 - rectOf(txt).top);
            moved = true;
        }
        if (!moved) break;
        await write();
    }
    return st.textContent;
}
/** 다 건 뒤 다시 잼: 어긋난 까닭('size' · 'hidden' · 'out' · 'name' · 'text'), 괜찮으면 '' */
function avatarProblem({ mes, av, img, txt, nameEl, hit }) {
    const a3 = rectOf(av), nm = nameEl ? rectOf(nameEl) : null;
    return !hit() ? 'size' : !shown(av) || !shown(img) ? 'hidden' : a3.top < rectOf(mes).top - 4 ? 'out' : nm && overlapArea(a3, nm) >= 40 ? 'name' : overlapArea(a3, rectOf(txt)) >= 80 ? 'text' : '';
}
// 재는 동안 임시 규칙이 화면에 걸려 있어서, 버튼을 잇달아 누르면 뒤의 것이 앞의 임시 규칙이 걸린 크기를 테마 원래 크기로 쟀음 → 앞의 것이 끝난 뒤 마지막에 누른 것만 함.
// 재는 데 몇 초 걸릴 수 있어서, 그 사이 되돌리거나 테마를 바꾸면 늦게 끝난 값이 되돌린 값을 덮어썼음 → dropAvatarWork 로 버림(why 'late')
let avTurn = Promise.resolve(), avAsk = 0;
let avWidthNow = null;     // 재는 동안의 테마 원래 폭: 화면의 사진은 임시 규칙으로 커지거나 작아져 있어, 그때 화면을 재면 원래 폭이 아님
let avMeasuring = false;   // 재는 동안 저장된 사진 규칙을 화면에서만 뺌(저장 값을 비우면 그 사이의 되돌리기 기록에 빈 값이 남음)
export const dropAvatarWork = () => { avAsk++; };
export const avatarSettled = () => avTurn;
export const avatarWidthNow = () => avWidthNow;
export function fitAvatar(T) {
    const ask = ++avAsk, late = () => ask !== avAsk;
    const run = avTurn.then(() => (late() ? { ok: false, why: 'late' } : fitAvatarNow(T, late)));
    avTurn = run.catch(() => {});
    return run;
}
/** 저장된 사진 크기를 이 기기에서 재서 맞춤(build 가 부름) */
async function fitSavedAvatar(t) {
    let r = { ok: false, why: 'fail' };
    try { r = await fitAvatar(t.area.av); } catch (e) { console.warn('[Breeze] 사진 크기 맞추기', e); }
    avBusy = false;
    if (r.ok) return api.save();
    if (r.why === 'nomes') { avNoMes = true; return; }
    // 재는 사이 테마가 바뀌면 새 테마의 크기는 재는 중이라 건너뛰었음 → 줄 선 것이 끝난 뒤 지금 테마로 다시 봄
    if (r.why === 'late') { await avatarSettled(); build(); return; }
    t.area.av = t.area.avCss = t.area.avW0 = null;
    build();
}
/** 테마의 움직임 효과를 잠깐 끔: 크기나 여백이 천천히 바뀌는 테마에서 덜 바뀐 값을 원래 값으로 잼. 돌려준 것을 remove() 하면 다시 켜짐.
 * 사진은 나타나는 움직임(@keyframes)이 끝나야 보이는 테마가 있어, 그것까지 끄면 사진이 없는 메시지로 봄 → 사진을 잴 때는 서서히 바뀌는 것만 끔 */
function holdStill(rules) {
    const still = Object.assign(document.createElement('style'), { textContent: `${AV_S}, ${AV_S} * { ${rules} }` });
    document.head.append(still);
    return still;
}
async function fitAvatarNow(T, late) {
    const still = holdStill('transition: none !important;');
    try { return await tryAvatarSize(T, late); } finally { still.remove(); }
}
async function tryAvatarSize(T, late) {
    const t = themeOpt(true);
    t.area ??= {};
    avMeasuring = true; build();
    const undoTo = (why) => { avMeasuring = false; avWidthNow = null; build(); return { ok: false, why }; };
    const mes = avatarMes();
    if (!mes) return undoTo('nomes');
    const av = mes.querySelector('.avatar'), img = av.querySelector('img') || av, txt = mes.querySelector('.mes_text'), blk = mes.querySelector('.mes_block');
    if (!txt) return undoTo('fail');
    const w0 = rectOf(av).width, h0 = rectOf(av).height, wrap = av.closest('.mesAvatarWrapper') || av;
    avWidthNow = Math.round(w0);
    const floatAv = isFloating(av) || isFloating(wrap);
    const tm0 = parseFloat(getComputedStyle(txt).marginTop) || 0;
    const below = marksBelow(mes, rectOf(av).bottom, rectOf(txt).top);
    const st = document.createElement('style');
    document.head.append(st);
    const hit = () => Math.abs(rectOf(av).width - T) <= 15 || Math.abs(rectOf(img).width - T) <= 15;
    let css = await firstWorkingSize(st, sizeWays(T, w0, h0), hit);
    if (!css) { st.remove(); return undoTo('size'); }
    st.textContent = css; await frame2();
    let tm = tm0;
    if (floatAv) { const shift = floatingShift(av, h0, tm0, below); css += shift.css; tm = shift.tm; }
    const nameEl = mes.querySelector('.ch_name .name_text') || mes.querySelector('.ch_name');
    css = await dodgeOverlaps({ mes, av, txt, blk, nameEl, st, css, tm, tm0, below });
    const why = avatarProblem({ mes, av, img, txt, nameEl, hit });
    st.remove();
    if (late()) return undoTo('late');
    if (why) return undoTo(why);
    avMeasuring = false; avWidthNow = null;
    t.area.avW0 = Math.round(w0); t.area.av = T; t.area.avCss = css.replace(/\s+/g, ' ').trim();
    build();
    return { ok: true };
}
// 메시지 사이 간격: 테마마다 간격을 만드는 곳이 달라(메시지 바깥 여백 · 메시지 안 빈 곳 · 채팅 줄 사이 · 떠 있는 사진) 한 값을 걸면 테마마다 결과가 달랐음 →
// 눈에 보이는 간격(위 메시지의 마지막 보이는 것 ~ 아래 메시지의 첫 보이는 것)을 재서, 메시지 아래 여백을 목표에 닿을 때까지 고침(최대 4번).
// 휴대폰은 메시지 안 배치가 달라 기기마다 따로 잼(mgX[기기]). d = 테마 원래 간격(mgV0)에서 얼마나 늘리고 줄일지
// gapNoMes: 이 기기 값을 재려 했는데 메시지가 없었음 → 채팅이 열릴 때까지 다시 재지 않음(안 그러면 build 마다 다시 재러 가 프레임마다 되풀이)
let gapBusy = false, gapNoMes = false, avBusy = false, avNoMes = false;
export const resetNoMes = () => { gapNoMes = false; avNoMes = false; };
export const gapTight = (v0) => Math.min(8, v0);
export const GAP_LOOSE = 24;   // 좁게: 보이는 간격 8px(원래 더 좁으면 그대로), 넓게: 원래 + 24px
const frame2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
function gapPairs() {
    const R = (e) => e.getBoundingClientRect();
    // 화면에서 먼 메시지는 그리기를 건너뛰어(content-visibility) 안쪽 자리를 잴 수 없어서 뺌
    const mes = [...document.querySelectorAll('#chat > .mes')].filter(m => m.getBoundingClientRect().height > 0 && getComputedStyle(m).contentVisibility !== 'auto').slice(-8);
    // 스크롤에 따라 자리가 바뀌는 칸(sticky · fixed)은 메시지 자리와 상관없어 뺌
    // 크기부터 보고(싼 것) 크기 있는 칸만 계산된 스타일을 한 번 읽음: 긴 메시지는 칸이 수천 개라 칸마다 두 번 읽으면 버튼 한 번에 0.2초가 걸렸음
    const edge = (m) => { let top = Infinity, bot = -Infinity; for (const e of m.querySelectorAll('*')) { const r = R(e); if (r.width <= 2 || r.height <= 2 || (r.top >= top && r.bottom <= bot)) continue; const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || parseFloat(c.opacity) <= 0.05 || /sticky|fixed/.test(c.position)) continue; top = Math.min(top, r.top); bot = Math.max(bot, r.bottom); } return [top, bot]; };
    const ed = mes.map(edge), out = [];
    for (let i = 1; i < mes.length; i++) if (mes[i].previousElementSibling === mes[i - 1] && Number.isFinite(ed[i][0]) && Number.isFinite(ed[i - 1][1])) out.push({ g: Math.round(ed[i][0] - ed[i - 1][1]), mb: parseFloat(getComputedStyle(mes[i - 1]).marginBottom) || 0 });
    return out;
}
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
// 한 번만 재고 바로 계산: 메시지 안 빈 곳은 바깥 여백과 상관없으니, 짝마다 '그 짝이 목표가 되는 아래 여백'(지금 여백 + 목표 − 지금 간격)을 구해 가운데 값을 씀.
// 고치고 다시 재며 맞추는 방식은 재는 사이 화면 밖 메시지가 펼쳐지며 자리가 움직여(긴 메시지) 값이 엉뚱하게 쌓였음
export async function fitGap(d, quiet) {
    if (gapBusy) return { ok: false, why: 'busy' };
    const t = themeOpt(true);
    t.area ??= {};
    const a = t.area, keep = a.mgX?.[dev()];
    gapBusy = true;
    const still = holdStill('transition: none !important; animation: none !important;');
    try {
        a.mgX ??= {};
        delete a.mgX[dev()]; build(); await frame2();
        const p0 = gapPairs();
        if (!p0.length) { if (keep != null) a.mgX[dev()] = keep; if (quiet) gapNoMes = true; build(); return { ok: false, why: 'nomes' }; }
        const v0 = median(p0.map(x => x.g));
        if (typeof d === 'function') d = d(v0);
        const T = Math.max(Math.min(0, v0), v0 + d);
        a.mgV0 = v0; a.mg = d;
        a.mgX[dev()] = Math.round(median(p0.map(x => x.mb + T - x.g)));
        build();
        if (quiet) api.save();
        return { ok: true, v0, T };
    } finally { gapBusy = false; still.remove(); }
}
export function measureListRow() {
    const t = themeOpt();
    if (t.area?.d == null) return;
    if (measurePad0(t.area)) { api.save(); build(); }
    // 한 줄짜리 줄 높이: 이름이 두 줄로 꺾인 줄을 재면 따라가는 줄까지 커졌음 → 보이는 줄 중 가장 낮은 것
    const hs = [...document.querySelectorAll(LIST_ROWS.prompt)].map(e => e.getBoundingClientRect().height).filter(h => h > 0);
    if (!hs.length) return;
    const h = Math.round(Math.min(...hs));
    if (h > 0 && h !== t.area.rowH) { t.area.rowH = h; api.save(); build(); }
}
// 원래 모습 잠깐 보기: 우리 규칙 전부를 잠시 끔
export function setMedia(m) { for (const el of [style, fixStyle, ...parts.values()]) if (el) el.media = m; }
export const refresh = () => { if (mode?.box) mode.box._key = null; build(); };
// 끄는 동안 · 방향키로 옮기는 동안 미리 보기: 전체 규칙을 매번 새로 쓰면 화면 전체 스타일을 다시 계산해 한 번 움직일 때 30ms 넘게 걸렸음(메시지가 많을수록 더) →
// 잡은 칸 하나에만 표시(data-etk-tf-live)를 달고 그 표시만 고르는 작은 규칙으로 미리 보여 주고, 손을 떼면 한 번만 전체를 새로 씀
let liveStyle = null, liveEl = null;
export function live(el, x) {
    liveStyle ??= Object.assign(document.createElement('style'), { id: 'etk-theme-fit-live' });
    if (!liveStyle.isConnected) document.head.append(liveStyle);
    if (liveEl !== el) { liveEl?.removeAttribute('data-etk-tf-live'); liveEl = el; el.setAttribute('data-etk-tf-live', ''); }
    liveStyle.textContent = styleCss('html:not(#etk-tf-a):not(#etk-tf-b):not(#etk-tf-c):not(#etk-tf-d):not(#etk-tf-e):not(#etk-tf-f) body', { ...x, sel: '[data-etk-tf-live]' });
    if (mode?.box) mode.box._key = null;
}
export function liveEnd() {
    liveEl?.removeAttribute('data-etk-tf-live'); liveEl = null;
    if (liveStyle) liveStyle.textContent = '';
}
