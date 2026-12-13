// 이름 줄의 '월드인포 n'(worldinfo_fired.js), '정규식 n'(regex_used.js), '토글 +n −n'(preset_stamp) 칸 자리 잡기. 세 기능이 같이 쓴다(메시지 버튼 고정을 꺼도 돌게 그쪽과 따로 둠).
// - 두 칸은 늘 상자(.etk-name-chips) 하나에 같이 넣는다: 보통 테마에서 줄이 좁으면 '정규식 n' 만 따로 다음 줄로 내려갔음 → 둘이 같이 내려감
// - 이름 줄(.ch_name)째 display: contents 로 푸는 테마(낭만 고양이 PC 넓이)는 두 칸이 자리 없이 남은 격자 칸에 하나씩 떨어져
//   좁은 칸(빈칸 열, 폭 33px)에서 글자가 넘쳐 서로 겹쳤음 → 그때는 상자를 이름과 같은 열, 바로 아랫줄에 둔다
// - 그 아랫줄은 큰 아바타 아래에서 시작해 이름과 너무 떨어져 보였음 → 이름 글자 바로 밑(6px)까지 끌어올릴 높이를 재서 #chat 의 --etk-row2-up 에(style.css).
//   메시지 버튼 고정이 아이콘 줄을 같은 줄로 내릴 때(message_pins/strays.js)도 이 값으로 같이 올린다
import { onThemeCss } from './theme-css.js';
import { fromMarks } from './who.js';
import { getCurrentLocale } from '../../../../i18n.js';

export const CHIP_BOX = 'etk-name-chips';
const GRID_CHIPS = 'etk-name-chips-grid';   // 격자 자리를 준 상자 표시(style 글은 grid-area 하나로 합쳐져 글로 찾을 수 없음)
const BELOW = 'etk-name-chips-below';   // 이름 밑 줄에 따로 둔 상자 표시
const OWN_ROW = 'etk-name-chips-own';   // 번호 뒤에서 버튼과 겹쳐 이름 줄 아래 한 줄을 따로 쓰는 상자 표시
const BTN_ROW = 'etk-name-chips-btnrow';   // 격자 테마에서 버튼 줄 바로 아래(구분선 위)에 둔 상자 표시
const ABOVE_TEXT = 'etk-chips-above-text';   // 메시지 표시: 격자 테마에서 상자를 글 칸 맨 위에 두고 글을 --etk-chips-mt 만큼 내림
const ID_DOWN = 'etk-id-down';   // #chat 표시: 번호(.mesIDDisplay)를 --etk-id-down 만큼 내려 그림(시네마노트 베이지)
const CHIPS = '.etk-wif-chip, .etk-rxu-chip, .etk-pst-chip';

// 칸 글자: 실리태번 화면 언어가 영어면 영어, 아니면 한글
const WORDS = { ko: { wif: '월드인포', rxu: '정규식', pst: '토글' }, en: { wif: 'WorldInfo', rxu: 'Regex', pst: 'Toggles' } };
/** 칸 글자. kind 는 'wif'(월드인포), 'rxu'(정규식), 'pst'(토글) */
export const chipLang = () => (getCurrentLocale().startsWith('en') ? 'en' : 'ko');
export const chipText = (kind, n) => `${WORDS[chipLang()][kind]} ${n}`;
/** 칸 이름 낱말만(두 칸짜리 표시가 앞 칸에 씀) */
export const chipWord = (kind) => WORDS[chipLang()][kind];

// 이름 칸 자리는 테마가 정하므로 내 메시지 · 상대 메시지마다 한 번만 잰다. 테마 · 창 너비가 바뀌면 비운다
const namePlace = new Map();
function namePlaceOf(mes, name, nameText) {
    const side = mes.getAttribute('is_user') === 'true' ? 'user' : 'char';
    let p = namePlace.get(side);
    if (p === undefined) {
        p = null;
        if (getComputedStyle(name).display === 'contents' && nameText) {
            const cs = getComputedStyle(nameText);
            const end = cs.gridRowEnd, start = cs.gridRowStart;
            // 이름 칸이 끝나는 줄 = 다음 줄의 시작. 이름으로 정한 칸(name)이면 name-end 줄
            const row = /^\d+$/.test(end) ? end : /^\d+$/.test(start) ? String(+start + 1) : start !== 'auto' ? `${start}-end` : '';
            if (row && cs.gridColumnStart !== 'auto') p = { col: `${cs.gridColumnStart} / ${cs.gridColumnEnd}`, row, ml: cs.marginLeft };
        }
        if (!p) {
            // 보통 테마: 날짜(모델 아이콘) 뒤, 날짜가 안 보이는 테마면 이름 뒤. 그 요소의 order 를 따라야 한다:
            // 시네마노트 베이지는 이름에 order: 1 을 줘서, order 없는 상자가 이름 앞에 나왔음
            // 날짜를 숨기고 메시지 번호(#22)만 두는 테마(시네마노트)는 번호 바로 뒤에: 그 답에 대한 정보끼리 한 줄에 모임
            const shown = el => el && el.getClientRects().length > 0;
            let which = WHICH.find(w => shown(anchorOf(mes, name, nameText, w))) || 'name';
            // 번호 칸이 줄 전체 폭(block)인 테마(시네마노트 화이트)는 번호 뒤가 늘 다음 줄이고, 번호 옆에 옮겨 그려도 따로 떠 보였음
            // (버튼 줄 끝에도 두어 봤으나 사용자: 이름 옆에 나란히) → 이름 바로 옆, 같은 줄
            if (which === 'id' && !getComputedStyle(anchorOf(mes, name, nameText, 'id')).display.startsWith('inline')) which = 'beside';
            const at = anchorOf(mes, name, nameText, which);
            p = { flow: true, which, order: at ? getComputedStyle(at).order : '0' };
        }
        namePlace.set(side, p);
    }
    return p;
}

const WHICH = ['icon', 'time', 'id', 'name'];
function anchorOf(mes, name, nameText, which) {
    if (which === 'icon') return name.querySelector('.timestamp + .timestamp-icon');
    if (which === 'time') return name.querySelector('.timestamp');
    if (which === 'id') return mes.querySelector('.mesIDDisplay');   // 번호는 이름 줄이 아니라 아바타 칸 안에 있음
    return nameText;   // 'name', 'beside'
}
function place(mes) {
    const name = mes.querySelector('.mes_block > .ch_name');
    if (!name) return;
    const nameText = name.querySelector('.name_text');
    let box = mes.querySelector(`.${CHIP_BOX}`);   // 번호 뒤에 둔 상자는 이름 줄 밖(아바타 칸)에 있어 메시지 전체에서 찾음
    const chips = [...mes.querySelectorAll(CHIPS)].filter(c => c.parentNode !== box);
    if (!box && !chips.length) return;
    if (!box) { box = document.createElement('span'); box.className = CHIP_BOX; }
    box.classList.remove(OWN_ROW, BTN_ROW); box.style.removeProperty('grid-area');
    mes.classList.remove(ABOVE_TEXT);
    const p = namePlaceOf(mes, name, nameText);
    if (!p.flow) {
        if (box.previousElementSibling !== nameText) nameText.after(box);
        box.style.gridColumn = p.col; box.style.gridRow = `${p.row} / span 1`; box.style.marginLeft = p.ml;
        box.classList.add(GRID_CHIPS);
        box.classList.remove(BELOW);
        box.style.removeProperty('order');
    } else {
        // 보통 테마: 날짜 뒤(모델 아이콘이 있으면 그 뒤) 원래 자리
        const at = anchorOf(mes, name, nameText, p.which);
        if (at && at.nextElementSibling !== box) at.after(box);
        box.style.removeProperty('grid-column'); box.style.removeProperty('grid-row'); box.style.removeProperty('margin-left');
        if (p.order !== '0') box.style.order = p.order; else box.style.removeProperty('order');
        // 날짜가 안 보여 이름 뒤에 붙는 테마(시네마노트)는 이름 옆에 붙이면 답답해 보였음 → 이름 밑 줄, 왼쪽에(style.css)
        box.classList.toggle(BELOW, p.which === 'name');
        box.classList.remove(GRID_CHIPS);
    }
    // 월드인포, 정규식, 토글 차례
    // (차례가 이미 맞으면 건드리지 않음: 메시지를 지켜보는 쪽이 있어 쓸데없이 옮기지 않게)
    const want = ['.etk-wif-chip', '.etk-rxu-chip', '.etk-pst-chip'].map(sel => mes.querySelector(sel)).filter(Boolean);
    if (want.some((c, i) => box.children[i] !== c) || box.children.length !== want.length) box.append(...want);
    const down = p.which === 'id' ? idDownOf(box.previousElementSibling, box, p) : 0;
    if (down) box.style.transform = `translateY(${down}px)`;
    else box.style.removeProperty('transform');
}

// 번호가 글자 줄 안(inline)인 테마(시네마노트 베이지)는 칸이 번호보다 키가 커서 위 아바타 그림 아래 끝을 덮었음
// → 아바타 아래 끝보다 3px 아래로 내려 그림(transform 이라 뒤 줄 자리는 그대로). 같은 줄 오른쪽 버튼 줄이 더 아래 있으면 그 가운데 높이까지
//   (사용자: 칸이 선에 붙어 보여 버튼 줄처럼 내려 달라고 함). 내 메시지 · 상대 메시지마다 한 번만 잼. 돌려주는 값 = 내릴 px
function idDownOf(id, box, p) {
    if (!id?.classList.contains('mesIDDisplay')) return 0;
    if (p.idDown === undefined) {
        p.idDown = 0;
        box.style.removeProperty('transform');
        const av = id.parentElement?.querySelector('.avatar');
        const a = av?.getBoundingClientRect(), b = box.getBoundingClientRect();
        let down = a && a.height && Math.min(a.right, b.right) > Math.max(a.left, b.left) ? Math.ceil(a.bottom + 3 - b.top) : 0;
        // 버튼 줄 전체가 아니라 보이는 버튼 하나로 잼: ⋯ 를 펼쳐 둔 메시지는 버튼 줄이 두 줄 높이라 가운데가 9px 아래로 잡혔음
        const btn = [...(id.closest('.mes')?.querySelectorAll('.mes_buttons > .mes_button') || [])].find(el => el.getClientRects().length);
        const row = btn?.getBoundingClientRect();
        if (row?.height && row.top < b.bottom + down + 8 && row.bottom > b.top) {
            down = Math.max(down, Math.round(row.top + (row.height - b.height) / 2 - b.top));
            // 칸만 내리니 번호(#22)가 혼자 위에 남아 어긋나 보였음 → 번호도 버튼 줄 가운데로(칸 없는 메시지 번호도 같이: #chat 의 변수, style.css)
            // 번호 내림 값은 #chat 하나라 처음 잰 쪽 것만 씀: 다른 쪽(내 메시지)을 잴 때는 번호가 이미 내려가 있어 더 작은 값으로 덮어썼음
            const chat = document.getElementById('chat');
            if (chat && !chat.classList.contains(ID_DOWN)) {
                const range = document.createRange();
                range.selectNodeContents(id);
                const t = range.getBoundingClientRect();
                const idDown = t.height ? Math.round(row.top + row.height / 2 - (t.top + t.height / 2)) : 0;
                if (idDown > 0) { chat.style.setProperty('--etk-id-down', `${idDown}px`); chat.classList.add(ID_DOWN); }
            }
        }
        p.idDown = Math.max(0, down);
    }
    return p.idDown;
}

function idDownOff() {
    const chat = document.getElementById('chat');
    chat?.classList.remove(ID_DOWN); chat?.style.removeProperty('--etk-id-down');
}

/** 둘째 줄을 이름 글자 바로 밑까지 끌어올릴 높이를 다시 잰다(message_pins/strays.js 도 아이콘 줄을 내린 뒤 부름) */
export function lift() {
    const chat = document.getElementById('chat');
    if (!chat) return;
    chat.style.removeProperty('--etk-row2-up');
    const row2 = [...chat.querySelectorAll(`.ch_name .${GRID_CHIPS}, .mes.etk-strays-down .mes_buttons > .etk-strays`)].reverse().find(e => e.offsetParent);
    const name = row2?.closest('.mes')?.querySelector('.ch_name .name_text');
    if (!name) return;
    const r = row2.getBoundingClientRect();
    // 이름과 둘째 줄 사이에 날짜 줄이 따로 있으면(낭만 고양이 휴대폰 폭) 그 아래까지만: 이름까지 올려 버튼이 날짜를 덮었음
    const floor = [...row2.closest('.mes').querySelectorAll('.ch_name .timestamp, .mesIDDisplay')].map(el => el.getBoundingClientRect())
        .filter(d => d.width && d.bottom <= r.top + 2).reduce((y, d) => Math.max(y, d.bottom), name.getBoundingClientRect().bottom);
    const up = Math.round(r.top - floor - 6);
    if (up > 0) chat.style.setProperty('--etk-row2-up', `${up}px`);
}

// 자리가 모자라도 줄이 바뀌지 않는 두 자리에서 다른 것을 덮었음 → 겹치는 메시지만 이름 줄 아래 한 줄을 따로 씀
// ① 번호 뒤(이름 줄 밖, 아바타 칸 안): 오른쪽 메시지 버튼과 겹침(시네마노트 베이지 390px, 칸 셋일 때)
// ② 격자 테마의 이름 아랫줄: 그 줄에 날짜와 번호가 있으면 겹침(낭만 고양이 390px) → ⋯ 버튼 묶음이 쓰는 줄, 내린 버튼 줄 바로 아래로
//    (2026-12-13 사용자 '구분선 위에'). 그런 줄이 없는 테마는 글 칸 맨 위에 두고 글을 그만큼 내림
// 글자 길이와 버튼 수가 메시지마다 달라 메시지마다 재되, 재기를 다 한 뒤 한꺼번에 옮김
const overlaps = (a, b) => a.width > 0 && a.left < b.right + 4 && a.right > b.left && a.top < b.bottom - 2 && a.bottom > b.top + 2;
function clearRow(list) {
    const moves = [];
    let dropped = false;
    for (const mes of list) {
        const box = mes.querySelector(`.${CHIP_BOX}`);
        const grid = !!box?.classList.contains(GRID_CHIPS);
        if (!grid && !box?.previousElementSibling?.classList.contains('mesIDDisplay')) continue;
        // 격자 줄은 끌어올리지 않은 제자리에서 잼(뒤따르는 lift 가 다시 끌어올림)
        if (grid && !dropped) { document.getElementById('chat')?.style.removeProperty('--etk-row2-up'); dropped = true; }
        const b = box.getBoundingClientRect();
        const others = mes.querySelectorAll(`.mes_buttons .mes_button, .mes_buttons .extraMesButtonsHint${grid ? ', .ch_name .timestamp, .mesIDDisplay' : ''}`);
        if (!b.width || ![...others].some(el => overlaps(el.getBoundingClientRect(), b))) continue;
        const rowOf = (sel) => { const el = mes.querySelector(sel); return el ? getComputedStyle(el).gridRowStart : 'auto'; };
        const exRow = grid ? rowOf('.mes_buttons > .extraMesButtons') : 'auto';
        const row = exRow !== 'auto' && exRow !== rowOf('.ch_name .timestamp') ? exRow : '';
        const text = grid && !row ? mes.querySelector('.mes_block > .mes_text') : null;
        const cs = text && getComputedStyle(text);
        moves.push({ mes, box, row, area: cs?.gridArea, mt: cs && Math.ceil(box.firstElementChild.offsetHeight + 8 + (parseFloat(cs.marginTop) || 0)) });
    }
    for (const { mes, box, row, area, mt } of moves) {
        box.removeAttribute('style');
        box.classList.remove(GRID_CHIPS);
        box.classList.add(OWN_ROW);
        mes.querySelector('.mes_block > .ch_name').after(box);
        if (row) { box.style.gridArea = `${row} / 1 / ${row} / -1`; box.classList.add(BTN_ROW); }
        if (!area) continue;
        box.style.gridArea = area;
        mes.style.setProperty('--etk-chips-mt', `${mt}px`);
        mes.classList.add(ABOVE_TEXT);
    }
}
let liftFrame = 0;
const painted = new Set();   // 이번 프레임에 칸을 그린 메시지
const liftSoon = () => { cancelAnimationFrame(liftFrame); liftFrame = requestAnimationFrame(() => { const list = [...painted]; painted.clear(); clearRow(list); lift(); }); };

/** 칸을 하나 그린 뒤 부른다: 그 메시지의 두 칸을 상자에 모아 자리를 잡는다 */
export function chipPainted(mes) {
    if (!mes?.isConnected || !users) return;
    place(mes);
    painted.add(mes);
    liftSoon();
}

// 테마 · 창 너비가 바뀌면 이름 칸 자리를 다시 재서 그려진 상자를 모두 옮긴다(잠깐 기다렸다 한 번)
let users = 0, unwatch = null, timer = 0, bodyWatch = null;
// 날짜 · 메시지 번호 숨기기는 테마 CSS 가 아니라 설정이 body 에 붙이는 class(no-timestamps 등)라 CSS 감시로는 못 봤음
// (Winter 에서 시네마노트 베이지로 바꾸면 날짜가 숨었는데도 칸이 숨은 날짜 뒤에 남았음) → body class 가 바뀌어도 다시 잼
function relayout() {
    clearTimeout(timer);
    timer = setTimeout(() => {
        namePlace.clear();
        idDownOff();
        const list = [...document.querySelectorAll('#chat > .mes')].filter(mes => mes.querySelector(CHIPS));
        list.forEach(place);
        clearRow(list);
        lift();
    }, 150);
}

/** 두 기능이 켤 때 부른다. 돌려받은 함수를 끌 때 부르면, 둘 다 꺼졌을 때 감시를 멈추고 빈 상자를 치운다 */
export function useChips() {
    if (!users++) {
        unwatch = onThemeCss(relayout);
        window.addEventListener('resize', relayout);
        bodyWatch = new MutationObserver(relayout);
        bodyWatch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    let done = false;
    return () => {
        if (done) return;
        done = true;
        if (--users) return;
        unwatch?.(); unwatch = null;
        window.removeEventListener('resize', relayout);
        bodyWatch?.disconnect(); bodyWatch = null;
        clearTimeout(timer); cancelAnimationFrame(liftFrame); painted.clear();
        for (const box of document.querySelectorAll(`#chat .${CHIP_BOX}`)) box.remove();
        for (const mes of document.querySelectorAll(`#chat .${ABOVE_TEXT}`)) { mes.classList.remove(ABOVE_TEXT); mes.style.removeProperty('--etk-chips-mt'); }
        namePlace.clear();
        idDownOff();
        lift();
    };
}

// ───────── 겹침 감지: 이름 줄에 다른 쪽이 붙인 칸 ─────────
// 답의 이름 줄(.ch_name 안, 메시지 버튼 줄은 뺌: 버튼을 붙이는 확장은 많음)과 .mes_block 바로 아래에, 실리태번 메시지 틀(#message_template)에 없는 클래스만 가졌고 breeze 것도 아닌 요소.
// '월드인포 n', '정규식 n' 처럼 같은 자리에 칸을 붙이는 다른 확장을 알아챌 때(worldinfo_fired.js, regex_used.js). 그 답을 받은 뒤 한 번씩만 부름
const OWN_PREFIX = /^(etk|bw|bcs|bzp|btr|bzr|qrs|qln|cpm)-/;
let templateClasses = null;
function templateSet() {
    if (templateClasses) return templateClasses;
    templateClasses = new Set();
    const tpl = document.querySelector('#message_template');
    const root = tpl?.content || tpl;
    for (const el of root?.querySelectorAll?.('*') || []) for (const c of el.classList) templateClasses.add(c);
    return templateClasses;
}
/** 이름 줄에 붙은 남의 칸 하나(없으면 null) */
export function foreignInNameLine(mes) {
    const known = templateSet();
    if (!known.size) return null;
    const spots = [...(mes?.querySelectorAll('.ch_name *') || []), ...(mes?.querySelectorAll('.mes_block > *') || [])];
    return spots.find(el => el.classList.length && ![...el.classList].some(c => known.has(c) || OWN_PREFIX.test(c) || c.startsWith('fa-') || c === 'interactable') && !el.closest('[class*="etk-"], .mes_buttons, .extraMesButtons, .mes_edit_buttons')) || null;
}

/**
 * 답을 받은 뒤(그 답이 다 그려지게 0.3초 뒤) 이름 줄에 남의 칸이 있고, 그 칸의 주인이 후보 가운데 하나면 그 후보. 아니면 null.
 * rivalsOf(): 후보 목록(Promise 도 됨). 남의 칸이 보였을 때만 부름: 후보 찾기는 확장 파일을 훑어 비싸서
 * (전에는 페이지를 열 때마다 미리 찾았음). 칸 주인을 못 찾았는데 후보가 하나뿐이면 그 후보.
 * worldinfo_fired.js, regex_used.js 가 같이 씀
 */
export async function rivalInNameLine(id, rivalsOf) {
    await new Promise(r => setTimeout(r, 300));
    const el = document.querySelector(`#chat > .mes[mesid="${id}"]`);
    const other = el && foreignInNameLine(el);
    if (!other) return null;
    const rivals = await rivalsOf();
    if (!rivals?.length) return null;
    const by = await fromMarks(other);
    return rivals.find(r => r.folder && r.folder === by.folder) || (by.kind === 'unknown' && rivals.length === 1 ? rivals[0] : null);
}
