// 테마 맞추기: 고른 칸 하나를 직접 조절하는 값을 CSS 로(styleCss)와, 고른 칸 이름 · 셀렉터 · 저장 항목 찾기.
import { themeOpt, wireStyle } from './settings.js';
import { mode } from './session.js';

const ICONS = ':not(i):not(.fa):not([class*="fa-"]):not([class*="icon"]):not([class*="Icon"])';

// ── 고른 칸 하나를 직접 조절(이 칸): 폭 · 높이 · 글자 크기 · 여백 · 간격 · 줄바꿈 · 배율 · 불투명도
const PROPS = {
    width: { label: '폭', unit: 'px', min: 0, step: 1, max: (r) => Math.max(innerWidth, Math.round(r.width * 2)), now: (r) => Math.round(r.width) },
    height: { label: '높이', unit: 'px', min: 0, step: 1, max: (r) => Math.max(innerHeight, Math.round(r.height * 2)), now: (r) => Math.round(r.height), notImg: true },
    fontSize: { label: '글자 크기', unit: 'px', min: 6, step: 1, max: () => 60, now: (r, cs) => Math.round(parseFloat(cs.fontSize)) || 14, notImg: true },
    padding: { label: '안쪽 여백', unit: 'px', min: 0, step: 1, max: () => 60, now: (r, cs) => Math.round(parseFloat(cs.paddingTop)) || 0, notImg: true },
    margin: { label: '바깥 여백', unit: 'px', min: -100, step: 1, max: () => 100, now: (r, cs) => Math.round(parseFloat(cs.marginTop)) || 0 },
    lineHeight: { label: '줄 간격', unit: '배', min: 0.8, step: 0.05, max: () => 3, now: (r, cs) => Math.round((parseFloat(cs.lineHeight) / parseFloat(cs.fontSize) || 1.4) * 20) / 20, notImg: true },
    moveX: { label: '가로 위치', unit: 'px', min: -300, step: 1, max: () => 300, now: () => 0 },
    moveY: { label: '세로 위치', unit: 'px', min: -300, step: 1, max: () => 300, now: () => 0 },
    gap: { label: '안에 있는 것끼리 간격', unit: 'px', min: 0, step: 1, max: () => 60, now: (r, cs) => Math.round(parseFloat(cs.gap)) || 0, flexOnly: true },
    zoom: { label: '전체 배율', unit: '배', min: 0.3, step: 0.05, max: () => 2.5, now: () => 1 },
    opacity: { label: '불투명도', unit: '', min: 0.05, step: 0.05, max: () => 1, now: (r, cs) => Number(cs.opacity) },
};
export const isFlex = (cs) => /flex|grid/.test(cs.display);
// 폭, 높이, 떠 있는 칸 제자리에 선언
function pushSizeDecls(p, x, d) {
    // 'auto' = 테마가 고정해 둔 크기(폭 0 · 높이 150px 등)를 풀어 내용에 맞춤
    // 나란히 놓인 칸(flex) 안에서 남은 자리를 채우게 된 칸(입력창 글 칸 등)은 폭을 정해도 그대로 늘어나서, 폭을 정하면 늘고 줄지 않게
    if (p.width != null) d.push(`width: ${p.width === 'auto' ? 'auto' : `${p.width}px`}`, 'max-width: none', 'min-width: 0', ...(p.width !== 'auto' ? ['flex: 0 0 auto'] : []), ...(x.img ? ['height: auto'] : []));
    if (p.height != null) d.push(`height: ${p.height === 'auto' ? 'auto' : `${p.height}px`}`, 'min-height: 0', 'max-height: none');
    else if (p.minH != null) d.push(`min-height: ${p.minH}px`);
    // 떠 있는 칸 제자리에: 테마가 위치를 고정해 띄운 칸(position absolute 등)을 다른 칸들 차례에 놓음 → 위에 무엇이 끼어들어도 밀려서 안 겹침
    if (p.unfloat) d.push('position: relative', 'inset: auto', 'transform: none');
}
// 이 칸 자리, 글자 크기, 여백, 간격 선언
function pushBoxDecls(p, d) {
    // 이 칸 자리: 감싸는 칸 안에서 왼쪽 · 가운데 · 오른쪽(바깥 여백 auto). 글자처럼 줄 안에 놓이는 칸은 블록으로 바꿔야 먹음
    // 줄 전체를 차지한 칸만 내용 폭으로 줄임(fit): 폭이 남는 칸까지 줄이면 테마가 준 폭이 사라져 양옆 간격이 좁아졌음
    if (p.place) d.push(`margin-left: ${p.place === 'left' ? '0' : 'auto'}`, `margin-right: ${p.place === 'right' ? '0' : 'auto'}`, 'align-self: auto', ...(p.fit && p.width == null ? ['width: fit-content'] : []));
    if (p.fontSize != null) d.push(`font-size: ${p.fontSize}px`);
    if (p.padding != null) d.push(`padding: ${p.padding}px`);
    if (p.margin != null) d.push(`margin: ${p.margin}px`);
    // 여백 네 방향 따로(상자 그림 · 화면의 여백 띠 끌기)
    for (const [k, css] of [['pt', 'padding-top'], ['pr', 'padding-right'], ['pb', 'padding-bottom'], ['pl', 'padding-left'], ['mt', 'margin-top'], ['mr', 'margin-right'], ['mb', 'margin-bottom'], ['ml', 'margin-left']]) if (p[k] != null) d.push(`${css}: ${p[k]}px`);
    if (p.gap != null) d.push(`gap: ${p.gap}px`);
}
export function styleCss(S, x) {
    const p = x.props || {}, d = [];
    pushSizeDecls(p, x, d);
    // 세로로 쌓기: 안의 칸들을 옆으로 늘어놓지 않고 위아래로
    const dir = p.dir || (p.oneLine ? 'row' : p.stack ? 'col' : p.wrap ? 'wrap' : null);
    if (dir === 'col') d.push('flex-direction: column', 'flex-wrap: nowrap');
    if (dir === 'row') d.push('flex-direction: row', 'flex-wrap: nowrap', 'align-items: center');
    if (dir === 'wrap') d.push('flex-wrap: wrap');
    pushBoxDecls(p, d);

    if (p.order != null) d.push(`order: ${p.order}`);
    if (p.zoom != null) d.push(`zoom: ${p.zoom}`);
    if (p.lineHeight != null) d.push(`line-height: ${p.lineHeight}`);
    if (p.moveX != null || p.moveY != null) d.push(`translate: ${p.moveX || 0}px ${p.moveY || 0}px`);
    // 테마가 칸 높이를 고정하고 넘친 걸 잘라 두면(overflow: hidden) 안쪽 글이 잘렸음 → 높이를 내용에 맞추고 넘친 것도 보이게
    if (p.unclip) d.push('overflow: visible', ...(p.height == null ? ['height: auto', 'max-height: none'] : []));
    if (p.opacity != null) d.push(`opacity: ${p.opacity}`);
    // 색: 글자색 · 바탕색(없애기 = 바탕 칠과 무늬를 지움: 대사의 형광펜 같은 것)
    if (p.color) d.push(`color: ${p.color}`);
    if (p.bg === 'none') d.push('background: none', 'box-shadow: none');
    else if (p.bg) d.push(`background-color: ${p.bg}`);
    if (!d.length) return '';
    let css = `${S} ${x.sel} { ${d.map(v => `${v} !important`).join('; ')}; }`;
    // 글 칸 말고는 제 크기만(테마가 버튼 묶음에 폭 100% · flex 1 을 걸어 둬 글 칸이 좁아졌음)
    if (p.place && /^inline/.test(x.display || '')) css += `\n${S} ${x.sel} { display: block !important; }`;
    // 한 줄: 테마가 안쪽 칸 순서(order)와 위 여백을 바꿔 둬서 '입력 칸 · 왼쪽 아이콘 · 오른쪽 아이콘'처럼 놓였음 → 원래 차례대로, 위아래 여백 없이(:where 로 약하게 걸어 사용자가 고른 순서는 그대로)
    if (dir === 'row') css += `\n${S} ${x.sel} > :where(*) { order: 0 !important; margin-top: 0 !important; margin-bottom: 0 !important; }`;
    if (dir === 'row') css += `\n${S} ${x.sel} > :not(textarea, input, [contenteditable="true"]) { flex: 0 1 auto !important; width: auto !important; min-width: 0 !important; }\n${S} ${x.sel} > :is(textarea, input, [contenteditable="true"]) { flex: 1 1 0 !important; width: auto !important; }`;
    // 안쪽 글이 따로 크기를 갖고 있으면 칸의 글자 크기를 바꿔도 그대로라, 아이콘을 뺀 안쪽 글은 이 칸 크기를 따르게
    if (p.fontSize != null) css += `\n${S} ${x.sel} *${ICONS} { font-size: inherit !important; }`;
    return css;
}
const SIDE = { pt: '위 공간(안)', pr: '오른쪽 공간(안)', pb: '아래 공간(안)', pl: '왼쪽 공간(안)', mt: '위 공간', mr: '오른쪽 공간', mb: '아래 공간', ml: '왼쪽 공간' };
export const SIDE_PLAIN = { t: '위', r: '오른쪽', b: '아래', l: '왼쪽' };
const WORD = { place: { left: '왼쪽에 놓기', center: '가운데 놓기', right: '오른쪽에 놓기' }, dir: { row: '안에 있는 것 한 줄로', col: '안에 있는 것 세로로', wrap: '안에 있는 것 줄바꿈' } };
export const PROP_TEXT = (p) => Object.entries(p).filter(([k]) => k !== 'fit').map(([k, v]) => (WORD[k]?.[v] || (k === 'wrap' ? '넘치면 다음 줄로' : k === 'unclip' ? '잘린 내용 보이기' : k === 'oneLine' ? '한 줄로 놓기' : k === 'unfloat' ? '겹치지 않게 놓기' : k === 'minH' ? `최소 높이 ${v}px` : k === 'stack' ? '세로로 쌓기' : k === 'order' ? `순서 ${v}` : k === 'color' ? `글자색 ${v}` : k === 'bg' ? (v === 'none' ? '바탕 없앰' : `바탕색 ${v}`) : `${SIDE[k] || PROPS[k]?.label || k} ${v === 'auto' ? '자동' : `${v}${SIDE[k] ? 'px' : PROPS[k]?.unit || ''}`}`))).join(' · ');

// ── 고른 칸 이름 · 셀렉터
export const SKIP = new Set(['HTML', 'BODY']);
// 메시지마다 붙었다 떨어지는 표시(추론 있음 · 마지막 메시지 등)가 셀렉터에 들어가면 그 표시 없는 메시지엔 안 걸렸음
export const STATE = /^(open|closed|opened|active|selected|hover|focus|focused|visible|hidden|show|shown|interactable|etk-|ui-|fa-|flex|wide|margin|padding|justify|align)|^(reasoning|last_mes|lastInContext|editing|expanded|collapsed)$/i;
// 고유 이름(id)이 있는 칸은 그 칸 하나만. '같은 모양 칸 모두'를 고르면(mode.group) 이름을 빼고 모양(태그 · 클래스)으로 잡아 메뉴 줄 전체 같은 곳에 걸림
export function selectorFor(el, noId) {
    if (!noId && !(mode?.group && mode.group === el) && el.id && !/^\d/.test(el.id)) return `#${CSS.escape(el.id)}`;
    const useful = (e) => [...e.classList].filter(c => !STATE.test(c) && !/\d{3,}/.test(c)).slice(0, 3);
    let self = el.tagName.toLowerCase() + useful(el).map(c => `.${CSS.escape(c)}`).join('');
    // 글의 종류를 나타내는 칸(대사 q · 문단 p · 강조 em 등)은 어느 칸 안에 있든 메시지의 같은 종류 전부에: 번역 원문 칸 안 대사를 고르면 원문 칸 안 대사에만 걸렸음
    const textTag = /^(Q|P|EM|STRONG|B|I|U|SPAN|A|LI|H[1-6]|BLOCKQUOTE|CODE)$/.test(el.tagName) && el.closest('#chat .mes');
    if (!useful(el).length && !textTag) {
        for (let a = el.parentElement, i = 0; a && a !== document.body && i < 3 && !a.id; a = a.parentElement, i++) {
            const c = useful(a);
            if (c.length) { self = `${a.tagName.toLowerCase()}.${CSS.escape(c[0])} ${self}`; break; }
        }
    }
    // 홈 화면 최근 채팅 카드도 #chat 안에 그려져, 메시지에서 고른 칸(프로필 사진 등)이 홈 화면 카드에도 걸렸음 → 메시지 안이면 .mes 안으로 좁힘
    if (el.closest('#chat .mes') && !el.classList.contains('mes') && !/(^|\s|\.)mes(\s|$|\.)/.test(self)) self = `.mes ${self}`;
    const anc = el.parentElement?.closest('[id]');
    return anc && anc !== document.body && !/^\d/.test(anc.id) ? `#${CSS.escape(anc.id)} ${self}` : self;
}
// 코드 이름만 뜨면 무엇인지 알기 어려워, 실리태번의 흔한 칸은 우리말 이름을 붙임(위에서부터 처음 맞는 것)
const NAMES = [
    ['.mes_reasoning_header, .mes_reasoning_header_block, .mes_reasoning_summary', '추론 머리'],
    ['.mes_reasoning_details, .mes_reasoning', '추론'],
    ['.mes .avatar img', '프로필 사진'],
    ['.mes .avatar', '프로필 사진 틀'],
    ['.mesAvatarWrapper', '프로필 사진 묶음'],
    ['.mes_buttons, .extraMesButtons, .mes_button', '메시지 버튼'],
    ['.mes_timer, .tokenCounterDisplay', '시간과 토큰 수'],
    ['.mes .ch_name, .mes .name_text', '메시지 이름'],
    ['.mes .timestamp', '메시지 날짜'],
    ['.mes .mesIDDisplay', '메시지 번호'],
    ['.mes_text', '메시지 글'],
    ['.mes_block', '메시지 안쪽'],
    ['.mes', '메시지'],
    ['#chat', '채팅 목록'],
    ['#completion_prompt_manager_list', '프롬프트 목록'],
    ['#completion_prompt_manager', '프롬프트 관리'],
    ['#sheld', '채팅 화면'],
    ['#top-bar, #top-settings-holder', '맨 위 아이콘 줄'],
    ['#right-nav-panel-tabs', '캐릭터 이름 줄'],
    ['#rm_PinAndTabs', '캐릭터 위쪽 줄'],
    ['#top-settings-holder > .drawer, .drawer-toggle, .drawer-icon', '위쪽 아이콘'],
    ['#left-nav-panel', '왼쪽 패널'],
    ['#right-nav-panel', '오른쪽 패널'],
    ['.drawer-content', '설정 패널'],
    ['#send_form, #send_textarea', '입력창'],
    ['#bg1, #bg_custom', '배경'],
    ['iframe', '상태창/꾸밈'],
    ['#chat q', '대사'],
    ['p', '문단'],
    ['h1, h2, h3, h4, h5, h6', '제목'],
    ['button, .menu_button', '버튼'],
    ['input, textarea, select', '입력란'],
    ['img', '그림'],
];
export const knownName = (el) => NAMES.find(([sel]) => { try { return el.matches(sel); } catch { return false; } })?.[1];
export function describe(el) {
    const r = el.getBoundingClientRect();
    const useful = [...el.classList].find(c => !STATE.test(c));
    const code = el.id ? `#${el.id}` : `${el.tagName.toLowerCase()}${useful ? `.${useful}` : ''}`;
    return `${knownName(el) || '부분'}, ${code} (${Math.round(r.width)}×${Math.round(r.height)})`;
}

export function styleEntry(el, create) {
    const sel = selectorFor(el), tt = themeOpt(create);
    if (!create) return (tt.styles || []).find(x => x.sel === sel);
    tt.styles ??= [];
    let x = tt.styles.find(y => y.sel === sel);
    if (!x) { x = wireStyle({ sel, label: describe(el), dev: {} }); if (/^(IMG|VIDEO|CANVAS|SVG)$/i.test(el.tagName)) x.img = true; tt.styles.push(x); }
    x.at = Date.now(); // 고친 항목 목록의 '최근 고친 순'
    return x;
}
// 목록 · 알림에 보일 이름: 메시지 칸은 우리말 이름(시간 · 버튼 등), 설정 줄은 그 줄의 글(첫 줄)
const PLAIN = new Set(['버튼', '입력란', '문단', '그림', '제목', '설정 패널']);
export function hideName(el) {
    const known = knownName(el);
    if (known && !PLAIN.has(known)) return known;
    // 메시지 안 글은 채팅 내용(인물 이름 · 대사)이라 이름으로 쓰지 않음
    if (el.closest('#chat .mes')) return known ? `메시지 ${known}` : '메시지 안 부분';
    // 보이는 첫 줄(innerText)을 먼저: textContent 는 드롭다운 목록 글까지 붙어 'Instruct 템플릿 AdventureA…' 형식이 됐음.
    // 이미 숨긴 안쪽 칸만 글이 있으면(감싼 칸까지 넓힐 때) innerText 가 비어 textContent 로.
    // 숫자부터는 뺌: 머리 줄 글에 토큰 수처럼 바뀌는 숫자가 붙어 목록 이름이 '프롬프트 총 토큰: 86292' 형식이 됐음
    // 제목 같은 칸(h · b · 굵은 머리 줄)이 들어 있으면 그 글을 먼저: 줄 하나에 제목과 고르는 칸 글이 함께 나와 'Instruct 템플릿 AdventureA…' 형식이 됐음
    const head = [el, ...el.querySelectorAll('h1, h2, h3, h4, h5, h6, b, strong, .standoutHeader, summary')].find(e => e.matches('h1, h2, h3, h4, h5, h6, b, strong, .standoutHeader, summary') && e.textContent.trim());
    const line = (e) => (e?.innerText || '').split('\n').map(x => x.trim()).find(Boolean) || '';
    const txt = (line(head) || (el.innerText || '').split('\n').map(x => x.trim()).find(Boolean) || el.textContent.replace(/\s+/g, ' ').trim() || el.getAttribute('title') || el.getAttribute('aria-label') || '').replace(/\s*\d[\s\S]*$/, '').replace(/[\s:·,(/-]+$/, '').trim();
    return txt ? (txt.length > 24 ? `${txt.slice(0, 23)}…` : txt) : known || describe(el);
}
