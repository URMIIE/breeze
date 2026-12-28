// 메시지 버튼 관리: 자주 쓰는 버튼은 이름 옆에 꺼내 두고(⋯ 메뉴 안의 진짜 버튼을 이름 줄로 옮김), 안 쓰는 버튼은 숨긴다(CSS 로만, 기능은 그대로).
// 복제하지 않고 옮기므로 실리태번 · 확장이 건 클릭 처리와 켜짐 표시가 그대로 따라온다. 옮긴 자리에 주석 노드를 남겨 두었다가 풀면 제자리로.
// 다른 확장이 숨긴 버튼(display: none)는 목록에도 안 넣고 꺼내지도 않는다.
// 다른 확장 · 테마가 꺼내 둔 버튼은 그쪽에 맡긴다: 원래 ⋯ 메뉴 안에만 있는 실리태번 버튼이 우리가 옮기지 않았는데 이름 줄에 나와 있으면 그쪽이 꺼낸 것.
// 단 확장 버튼을 ⋯ 메뉴 칸에 둔 경우는 사용자가 정한 자리라, 그 확장이 이름 줄에 붙여도 ⋯ 메뉴로 되돌린다.
// 메시지를 배치할 때 그 메시지 줄만 한 번 보므로 따로 감시하지 않는다.
import { shouldRest } from '../translator/overlap.js';
import { idle } from '../lib/util.js';
import { eventGroup } from '../lib/events.js';
import { onChatAdded, skipOwnChanges } from '../lib/chat-added.js';
import { onThemeCss } from '../lib/theme-css.js';
import { group as groupStrays, ungroup as ungroupStrays, forget as forgetRows } from './message_pins/strays.js';

const GENERIC = new Set(['mes_button', 'interactable', 'etk-pinned', 'extraMesButtonsHint', 'mes_edit_cancel', 'mes_edit_done']);
// 메시지 상태에 따라 둘 중 하나만 보이는 짝 버튼: 늘 앞 버튼 자리에 붙여 자리가 바뀌지 않게
const PAIRS = { mes_hide: ['mes_unhide'], mes_media_gallery: ['mes_media_list'] };
const MENU_ONLY = ['mes_translate', 'sd_message_gen', 'mes_narrate', 'mes_prompt', 'mes_hide', 'mes_unhide', 'mes_media_gallery', 'mes_media_list', 'mes_embed', 'mes_swipe_picker', 'mes_create_bookmark', 'mes_create_branch', 'mes_copy'];
const TAKEN = MENU_ONLY.map(k => `:scope > .${k}:not(.etk-pinned)`).join(', ');
// 실리태번이 처음부터 이름 줄에 두는 버튼: ⋯ 메뉴 칸에 있어도 옮기지 않음
const ROW_OWN = ['mes_edit', 'mes_bookmark'];
let takenByOther = false;
// ⋯ 메뉴 버튼 자신의 자리: 고정 목록 안에 이 이름이 있으면 그 앞의 버튼은 ⋯ 앞에, 뒤의 버튼은 ⋯ 뒤에 붙임(없으면 예전처럼 모두 ⋯ 앞)
const HINT = 'extraMesButtonsHint';
const slots = new WeakMap();
let api = null, unwatch = null, events = null, hideStyle = null;

// breeze 번역의 맨 앞 버튼은 하나인데 번역이 있으면 종류 이름만 바뀐다 → 목록에서 한 줄로 보이고 두 종류를 함께 다룬다.
// 같은 종류 이름을 쓰는 다른 번역 확장은 실제로 버튼이 둘이라, breeze 번역을 켰고 그런 확장에 밀려 쉬지 않을 때만
const TRANSLATE = 'mes_llm_translate', TOGGLE = 'mes_toggle_original';
const oneButton = (a = api) => Boolean(a.ctx().extensionSettings.breeze?.enabled?.translator) && !shouldRest();
const isFirst = key => key === TRANSLATE || key === TOGGLE;
/** 두 종류 → 앞 종류 하나(줄을 세고 옮길 때) */
const foldFirst = list => [...new Set(list.map(key => (isFirst(key) ? TRANSLATE : key)))];
/** 앞 종류 하나 → 두 종류(저장할 때). 둘은 늘 붙어 있다 */
const unfoldFirst = list => foldFirst(list).flatMap(key => (key === TRANSLATE ? [TRANSLATE, TOGGLE] : [key]));
/** 숨김 목록: 둘 다 숨겼을 때만 숨긴 것, 한쪽만이면 보이는 쪽으로 */
const tidyHidden = list => (list.includes(TRANSLATE) === list.includes(TOGGLE) ? list : list.filter(key => !isFirst(key)));

const hiddenIn = list => (oneButton() ? tidyHidden(list) : list);
const orderIn = list => (oneButton() ? unfoldFirst(list) : list);
const hidden = () => hiddenIn((api.options().hidden ??= []).filter(k => /^[\w-]+$/.test(k)));
function applyHidden() {
    hideStyle ??= Object.assign(document.createElement('style'), { id: 'etk-mes-hide' });
    if (!hideStyle.isConnected) document.head.append(hideStyle);
    const keys = hidden();
    const order = menuOrder();
    hideStyle.textContent = (keys.length ? `#chat .mes :is(.mes_buttons, .extraMesButtons) :is(${keys.map(k => '.' + k).join(', ')}) { display: none !important; }` : '')
        // ⋯ 메뉴는 flex 라 order 로 순서만 바꿈(버튼을 옮기지 않아 다른 확장이 건 처리는 그대로), 짝 버튼은 앞 버튼과 같은 자리
        + (order.length ? `#chat .mes .extraMesButtons > * { order: ${order.length + 1}; }` + order.map((k, i) => `#chat .mes .extraMesButtons > :is(${[k, ...(PAIRS[k] || [])].map(x => '.' + x).join(', ')}) { order: ${i + 1}; }`).join('') : '')
        + foldExpanded(keys.includes(HINT))
        + OPEN_BELOW;
    document.dispatchEvent(new Event('breeze-message-buttons-hidden'));   // 숨긴 버튼이 바뀐 것을 알린다(버튼을 따로 그리는 쪽이 다시 맞추게)
}

// 실리태번 '메시지 동작 모두 펼치기'(테마 파일이 같이 켜기도 함)가 켜져 있으면 ⋯ 메뉴가 늘 펼쳐져, 꺼내지 않은 버튼이 다 보였음.
// 이 기능이 켜져 있는 동안은 그 설정이 켜져 있어도 ⋯ 메뉴를 접어 두고 ⋯ 를 눌렀을 때만 펼침(실리태번이 펼칠 때 붙이는 .visible).
// ⋯ 자체를 숨긴 사람은 메뉴만 접고 ⋯ 는 그대로 숨김
function foldExpanded(hintHidden) {
    const menu = 'body.expandMessageActions #chat .mes .mes_buttons .extraMesButtons:not(.visible) { display: none !important; }';
    const hint = 'body.expandMessageActions #chat .mes .mes_buttons .extraMesButtonsHint:not([style*="display: none"]) { display: revert !important; }';
    return hintHidden ? menu : menu + hint;
}
// ⋯ 를 눌러 펼친 메뉴는 ⋯ 바로 아래 떠 있는 상자로: 실리태번은 같은 줄 옆으로 펼쳐서, 꺼내 둔 버튼까지 줄이 길어지며 메시지 번호 같은 다른 글자와 겹쳐 가려졌음.
// 버튼 줄 높이는 그대로 두고 상자만 메시지 글 위에 겹쳐 띄움(버튼 줄이 넘친 것을 자르는 설정이라 펼친 동안만 풀어 줌)
// 상자 자리 기준은 버튼 줄. position: relative 는 :where 로 세기 0 에 둬서, 테마가 버튼 줄에 position(absolute 등)을 준 것은 덮지 않음(덮으면 떠 있던 버튼 줄이 이름 아래로 내려왔음)
const OPEN_BELOW = ':where(#chat .mes .mes_buttons:has(> .extraMesButtons.visible)) { position: relative; }'
    + '#chat .mes .mes_buttons:has(> .extraMesButtons.visible) { overflow: visible !important; z-index: 30; }'
    + '#chat .mes .mes_buttons > .extraMesButtons.visible { position: absolute; top: calc(100% + 4px); right: 0; z-index: 30; flex-wrap: wrap; justify-content: flex-end;'
    + ' width: max-content; max-width: min(320px, 80vw); padding: 6px; gap: 6px; border-radius: 10px;'
    + ' background: var(--SmartThemeBlurTintColor); border: 1px solid var(--SmartThemeBorderColor); box-shadow: 0 6px 18px rgba(0, 0, 0, .18);'
    // 실리태번 style.css 가 이 상자에 transition: all 을 걸어, 아래 fitMenu 가 넣는 translate 까지 0.25초 미끄러지며 밖에서 들어왔음 → 흐려지고 밝아지는 것만 움직임
    + ' transition-property: opacity !important; }'
    + '#chat .mes .mes_buttons > .extraMesButtons.visible.etk-fit-width { width: max-content !important; max-width: min(320px, 80vw) !important; }';
// 상자는 ⋯ 오른쪽 끝에 맞춰 왼쪽으로 펼쳐지므로, ⋯ 를 가운데 · 왼쪽으로 옮긴 테마에선 #chat 밖으로 나가 잘렸음.
// 열린 직후 재서 #chat 밖으로 넘친 만큼만 안쪽으로 민다(translate 라 실리태번이 쓰는 opacity · display 와 안 겹침). 안 넘치면 그대로, 닫히면 민 값을 지움
const EDGE = 6;
// 상자는 ⋯ 쪽에 붙여 펼친다: 버튼 줄이 #chat 왼쪽 절반에 있으면(⋯ 를 왼쪽에 둔 테마) 왼쪽 끝에 붙이고 버튼도 왼쪽부터, 아니면 기본(오른쪽)대로
const SIDE_PROPS = ['translate', 'left', 'right', 'justify-content', 'top'];
function fitMenu(menu) {
    menu.classList.remove('etk-fit-width');
    for (const k of SIDE_PROPS) menu.style.removeProperty(k);
    const chat = document.getElementById('chat');
    if (!chat || !menu.classList.contains('visible')) return;
    // 일부 테마는 빈 버튼 줄의 폭에 맞춰 메뉴를 여백만 남을 만큼 줄인다.
    if (menu.clientWidth < 24 && menu.scrollHeight > 0) menu.classList.add('etk-fit-width');
    const box = chat.getBoundingClientRect(), row = menu.parentElement?.getBoundingClientRect();
    // 버튼 줄이 가운데 있는 테마(베리팝: 이름 줄을 세로로 쌓아 가운데 정렬)는 오른쪽 끝에 맞추면 상자가 왼쪽으로만 길게 뻗어 치우쳐 보였음
    // → 줄 가운데가 #chat 가운데에서 폭의 15% 안이면 상자도 줄 가운데 아래로(넘치면 아래 dx 가 안쪽으로 밂)
    const rowMid = row?.width ? row.left + row.width / 2 : 0, chatMid = box.left + box.width / 2;
    const centered = row?.width && Math.abs(rowMid - chatMid) < box.width * 0.15;
    if (centered) menu.style.justifyContent = 'center';
    else if (row?.width && rowMid < chatMid) {
        menu.style.left = '0'; menu.style.right = 'auto'; menu.style.justifyContent = 'flex-start';
    }
    // 버튼 줄을 display: contents 로 푸는 테마(PC 폭의 일부 테마)는 줄 자체에 상자가 없어 top: 100% 가 메시지 전체 기준이 되어
    // 상자가 본문 한가운데에 떴음 → 그때는 보이는 버튼 상자(내린 버튼 줄) 또는 ⋯ 의 바로 아래로
    if (row && !row.width) {
        const anchor = [menu.parentElement.querySelector(':scope > .etk-strays'), menu.parentElement.querySelector(':scope > .extraMesButtonsHint')]
            .map(e => e?.getBoundingClientRect()).filter(a => a?.width).sort((a, b) => b.bottom - a.bottom)[0];
        // 기준 상자를 계산해 맞추지 않고 top 0 에 놓고 잰 차이만큼 옮김: 버튼 줄이 display: contents 라 offsetParent 가 크기 0 인 줄을 돌려줘
        // 기준을 잘못 잡았음(아이콘 줄보다 94px 아래)
        if (anchor) {
            menu.style.top = '0px';
            const at0 = menu.getBoundingClientRect().top;
            menu.style.top = `${Math.round(anchor.bottom + 4 - at0)}px`;
        }
    }
    const r = menu.getBoundingClientRect();
    if (!r.width) return;
    let dx = centered ? Math.round(rowMid - (r.left + r.width / 2)) : 0;
    if (r.left + dx < box.left + EDGE) dx = box.left + EDGE - r.left;
    else if (r.right + dx > box.right - EDGE) dx = Math.max(box.right - EDGE - r.right, box.left + EDGE - r.left);
    if (Math.abs(dx) >= 1) menu.style.translate = `${Math.round(dx)}px 0`;
}
// ⋯ 를 눌렀을 때만 잰다(평소엔 아무 일도 안 함). 실리태번은 ⋯ 를 흐리게 지운 뒤(애니메이션) .visible 을 붙이므로,
// 그 상자 하나의 class 만 잠깐 지켜보다 붙는 즉시(화면에 그리기 전) 잰다. 1초 안에 안 붙으면 그만
function onHintClick(e) {
    const menu = e.target.closest?.('#chat .extraMesButtonsHint')?.parentElement?.querySelector(':scope > .extraMesButtons');
    if (!menu) return;
    for (const k of SIDE_PROPS) menu.style.removeProperty(k);
    const watch = new MutationObserver(() => { if (!menu.classList.contains('visible')) return; done(); fitMenu(menu); });
    const timer = setTimeout(() => done(), 1000);
    const done = () => { watch.disconnect(); clearTimeout(timer); };
    watch.observe(menu, { attributes: true, attributeFilter: ['class'] });
}
// 위 설정이 켜져 있으면 실리태번은 바깥을 눌러도 펼친 ⋯ 메뉴를 닫지 않음(늘 펼쳐 두는 설정이라서): 그때만 여기서 닫고 ⋯ 를 다시 보이게
function closeMenus(e) {
    if (!document.body.classList.contains('expandMessageActions')) return;
    if (e.target.closest?.('.extraMesButtons, .extraMesButtonsHint')) return;
    for (const menu of document.querySelectorAll('#chat .extraMesButtons.visible')) {
        menu.classList.remove('visible');
        menu.style.removeProperty('display');
        menu.style.removeProperty('opacity');
    }
    for (const hint of document.querySelectorAll('#chat .extraMesButtonsHint')) {
        if (hint.style.display !== 'none') continue;
        hint.style.removeProperty('display');
        hint.style.removeProperty('opacity');
    }
}

const pins = () => orderIn((api.options().pins ??= []).filter(k => /^[\w-]+$/.test(k)));
const menuOrder = () => orderIn((api.options().menuOrder ??= []).filter(k => /^[\w-]+$/.test(k)));
// 버튼 종류 이름: 실리태번 · 확장이 붙인 첫 클래스. 한 확장이 버튼 여러 개에 같은 클래스를 붙이면(아이콘 · data 값으로만 다름)
//   모두 한 종류로 묶여 하나만 목록에 뜨고 숨기기 · 꺼내기가 함께 움직였음 → 같은 메시지 안에 같은 클래스 버튼이 또 있으면 아이콘(없으면 data 값)까지 붙여 가름
const ICON_STYLE = /^fa-(solid|regular|brands|light|thin|duotone|fw|lg|xs|sm)$/;
const keyOf = btn => {
    const base = [...btn.classList].find(c => !GENERIC.has(c) && !c.startsWith('fa-')) || '';
    if (!base) return '';
    const scope = btn.closest('.mes, #message_template') || btn.parentElement;
    if (!scope || scope.querySelectorAll(`.${CSS.escape(base)}`).length < 2) return base;
    const icon = [...btn.classList].find(c => c.startsWith('fa-') && !ICON_STYLE.test(c));
    if (icon) return `${base}.${icon}`;
    const data = [...btn.attributes].find(a => a.name.startsWith('data-') && a.value && /^[\w-]+$/.test(a.value));
    return data ? `${base}[${data.name}="${data.value}"]` : base;
};
const hiddenByOthers = btn => getComputedStyle(btn).display === 'none';

// 이름은 실리태번 · 그 확장이 버튼에 붙여 둔 이름(화면 언어로 번역된 것)만 씀(따로 지어 붙이면 실제 이름과 달라짐)
function labelOf(btn) {
    let t = (btn.getAttribute('title') || btn.getAttribute('aria-label') || '').split('\n')[0].trim();
    if (t.length > 28) t = t.replace(/\s*\(.*\)\s*$/, '');
    return t || '이름 모를 버튼';
}

// 테마가 버튼 아이콘을 그림(mask)으로 바꿔 그리면 목록도 그 그림으로: 글꼴 아이콘만 보여 주면 실제 버튼과 모양이 달랐음
function maskOf(btn) {
    for (const st of [getComputedStyle(btn, '::before'), getComputedStyle(btn)]) {
        const m = st.webkitMaskImage || st.maskImage;
        if (m && m !== 'none') return m;
    }
    return '';
}

// ⋯ 메뉴를 접어 두는 쪽이 있으면 안의 기본 버튼이 하나도 안 보인다: 그때는 버튼 하나하나를 숨긴 것이 아니다
function menuFolded(root) {
    const found = MENU_ONLY.map(key => root.querySelector(`.extraMesButtons .${key}`)).filter(Boolean);
    return found.length > 0 && found.every(hiddenByOthers);
}

function collectButtons() {
    const seen = new Map();
    // 우리가 숨긴 버튼도 목록에는 나와야 하므로, 모으는 동안만 우리 숨김 규칙을 잠깐 끔(다른 확장이 숨긴 것만 빠지게)
    if (hideStyle) hideStyle.disabled = true;
    try {
        for (const root of [...document.querySelectorAll('#chat .mes'), document.querySelector('#message_template')]) {   // 실제 메시지 먼저(테마가 그린 아이콘은 메시지 안에서만 보임)
            if (!root) continue;
            const folded = menuFolded(root), template = document.querySelector('#message_template');
            for (const btn of root.querySelectorAll('.mes_buttons .mes_button, .extraMesButtons .mes_button, .extraMesButtons > div[title]')) {
                const key = keyOf(btn);
                if (!key || seen.has(key)) continue;
                // 접힌 메뉴에서는 실리태번 버튼은 견본(#message_template)에서 보고, 견본에 없는 확장 버튼은 목록에 넣는다
                if (hiddenByOthers(btn) && (!folded || template?.querySelector(`.${CSS.escape(key.split(/[.[]/)[0])}`))) continue;
                seen.set(key, { key, label: labelOf(btn), mask: maskOf(btn), html: [...btn.classList].some(c => c.startsWith('fa-')) ? '' : (btn.querySelector('svg, img, i[class*="fa-"]')?.outerHTML || ''), icon: btn.classList.contains('etk_swipe_dup') ? 'fa-solid fa-angles-right' : [...btn.classList].filter(c => c.startsWith('fa-')).join(' ') });   // 목록은 모두 글꼴 아이콘이라, 직접 그린 화살표 버튼도 같은 형식의 글꼴 아이콘으로   // 글꼴 아이콘이 없는 breeze 버튼(가는 선 화살표)는 그 버튼 모양 이름을 그대로 써서 아이콘이 보이게
            }
        }
    } finally { if (hideStyle) hideStyle.disabled = false; }
    return [...seen.values()];
}

function unplace(row, extra, keep = []) {
    for (const btn of row.querySelectorAll(':scope > .etk-pinned')) {
        if (keep.includes(keyOf(btn))) continue;
        const slot = slots.get(btn);
        if (slot?.parentNode) slot.replaceWith(btn); else extra.append(btn);
        btn.classList.remove('etk-pinned');
    }
}

// 다른 쪽이 숨긴 버튼 종류: 한 차례 옮기기 전에 종류마다 하나씩만 재어 둠(옮기는 중에 재면 옮길 때마다 화면 계산을 다시 함)
// 잰 결과는 3초 동안 다시 씀: 채팅을 열 때 메시지 · 버튼이 붙을 때마다 다시 재면, 잴 때마다 브라우저가 화면 전체 모양을 다시 계산해 0.1초 가까이 썼음.
// 어떤 버튼을 숨기는지는 다른 확장 · 테마의 CSS 가 정하는 것이라 몇 초 사이엔 안 바뀜
let hiddenMemo = { at: 0, keys: '', value: new Set() };
// 3초가 지나면 다시 재던 것도 채팅을 열 때마다 화면 전체 계산(한 번에 30ms 쯤)을 치렀음 → 한 번 잰 결과는 계속 쓰고, 다시 재기는 화면이 한가할 때 뒤에서
let remeasure = 0;
function hiddenKinds(keys) {
    const sig = keys.join(' ');
    if (hiddenMemo.keys === sig && hiddenMemo.found) {
        if (Date.now() - hiddenMemo.at > 3000 && !remeasure) {
            remeasure = idle(() => { remeasure = 0; const before = [...hiddenMemo.value].join(' '); hiddenMemo.found = false; const now = hiddenKinds(keys); if ([...now].join(' ') !== before) placeAll(); }, { timeout: 2000, fallbackMs: 300 });
        }
        return hiddenMemo.value;
    }
    const hidden = new Set();
    let found = false;
    // 채팅을 열기 전 첫 화면의 안내 메시지는 버튼이 통째로 숨겨져 있음: 그걸 재어 기억해 두면 채팅을 연 뒤에도 '다른 쪽이 숨긴 버튼'으로 남아
    // 다음에 다시 잴 때(새 답이 올 때)까지 꺼내지 못했음 → 채팅이 열려 있을 때 잰 것만 기억
    if (!api?.ctx().getCurrentChatId?.()) return hidden;
    // 짝 버튼(프롬프트에서 빼기/넣기 등)은 메시지 상태에 따라 실리태번이 하나를 늘 숨김, 첫 버튼 하나만 재면 숨은 쪽을
    // '다른 쪽이 숨긴 버튼'으로 기억해 모든 메시지에서 꺼내지 않았음 → 짝이 다 숨었을 때만 다른 쪽이 숨긴 것
    const lead = k => Object.keys(PAIRS).find(l => PAIRS[l].includes(k)) || k;
    for (const key of keys) {
        const group = [lead(key), ...(PAIRS[lead(key)] || [])];
        const btns = group.map(k => document.querySelector(`#chat .mes_buttons .${k}:not(.btr-gone)`)).filter(Boolean);   // btr-gone: 번역이 없는 메시지에서 스스로 감춘 번역문 복사 버튼
        if (btns.length) found = true;
        if (btns.length && btns.every(hiddenByOthers)) hidden.add(key);
    }
    hiddenMemo = { at: Date.now(), keys: sig, value: hidden, found };   // 아직 버튼이 하나도 없을 때 잰 것은 기억하지 않음
    return hidden;
}

// 다른 쪽이 이름 줄에 꺼내 둔 버튼 종류(짝 버튼은 앞 버튼 이름으로): 원래 ⋯ 메뉴 안에만 있는 실리태번 버튼이 우리 표시 없이 줄에 나와 있는 것
// 확장 버튼도: ⋯ 메뉴 칸에 breeze 것이 아닌 자리 표시(주석 노드)가 있으면 다른 쪽이 진짜 버튼을 꺼내 옮기는 중이라,
// 그때 이름 줄에 우리 표시 없이 나와 있는 버튼은 그쪽 것으로 봄(우리가 다시 옮기거나 메뉴로 되돌리면 둘이 번갈아 옮김)
const ROW_BUTTONS = ':scope > .mes_button:not(.etk-pinned), :scope > :not(.extraMesButtons) > .mes_button:not(.etk-pinned)';
const otherSlot = (extra) => !!extra && [...extra.childNodes].some(n => n.nodeType === Node.COMMENT_NODE && n.data !== 'etk-pin');
function takenKinds(row, lead) {
    const out = new Set(row ? [...row.querySelectorAll(TAKEN)].map(btn => lead(keyOf(btn))) : []);
    if (row && otherSlot(row.querySelector(':scope > .extraMesButtons'))) {
        for (const btn of row.querySelectorAll(ROW_BUTTONS)) { const k = keyOf(btn); if (k && !ROW_OWN.includes(k)) out.add(lead(k)); }
    }
    return out;
}

function placeOne(mes, list, hiddenElsewhere, taken, backSel = '') {
    const row = mes.querySelector('.mes_buttons');
    const extra = row?.querySelector('.extraMesButtons');
    const hint = row?.querySelector('.extraMesButtonsHint');
    if (!row || !extra || !hint) return;
    const lead = k => Object.keys(PAIRS).find(l => PAIRS[l].includes(k)) || k;
    // 우리가 숨긴 버튼은 꺼내지 않음(⋯ 메뉴 안에 둠): 숨긴 채 줄 맨 앞에 꺼내 두면, '앞에 버튼이 있으면 사이에 세로줄'을 긋는 테마에서
    // 보이는 첫 버튼 앞에도 줄이 그어졌음
    const mine = new Set(hidden());
    // 다른 쪽이 꺼내 둔 종류는 그쪽 것이라 찾지도 옮기지도 않음(우리가 다시 옮기면 둘이 같은 버튼을 번갈아 옮김)
    const wanted = [...new Set(list.map(lead).flatMap(k => [k, ...(PAIRS[k] || [])]))].filter(k => !mine.has(k) && !taken.has(lead(k)));
    unplace(row, extra, wanted);
    // ⋯ 뒤에 붙일 버튼은 ⋯ 다음에 원래 있던 버튼(편집 등) 앞에 차례로
    let after = false, anchor = hint.nextElementSibling, prevInBox = null;
    while (anchor?.classList.contains('etk-pinned')) anchor = anchor.nextElementSibling;
    for (const key of wanted) {
        if (key === HINT) { after = true; continue; }
        // 다른 확장이 ⋯ 메뉴가 아니라 이름 줄에 바로 붙이는 버튼도 찾아 고정 순서에 넣음:
        // 전엔 이런 버튼은 그 확장이 붙인 자리(맨 앞)에 그대로 남아, 붙는 때에 따라 순서가 바뀌어 보였음
        const btn = row.querySelector(`:scope > .etk-pinned.${key}`) || extra.querySelector(`:scope > .${key}`) || row.querySelector(`:scope > .${key}, :scope > :not(.extraMesButtons) > .${key}`);
        if (!btn || hiddenElsewhere.has(key)) continue;
        if (!btn.classList.contains('etk-pinned')) {
            const slot = document.createComment('etk-pin');
            btn.replaceWith(slot);
            slots.set(btn, slot);
            btn.classList.add('etk-pinned');
        }
        // 다른 쪽이 줄의 버튼들을 상자 하나로 묶어 두었으면(줄을 격자로 푸는 테마에서 겹침을 막는 묶음) 이미 꺼낸 버튼은 그 안에 그대로 둠:
        // 다시 줄로 빼면 그쪽이 또 묶어, 둘이 번갈아 옮겼음
        // 다만 상자 안에서도 고정한 차례는 맞춘다: 전엔 상자에 들어간 차례대로 남아 고정한 순서와 달랐음. 차례가 맞으면 옮기지 않음
        if (btn.classList.contains('etk-pinned') && btn.parentElement !== row && btn.parentElement?.parentElement === row) {
            if (prevInBox && prevInBox.parentElement === btn.parentElement && prevInBox.nextElementSibling !== btn) prevInBox.after(btn);
            prevInBox = btn;
            continue;
        }
        row.insertBefore(btn, after ? anchor : hint);
    }
    // ⋯ 메뉴 칸에 둔 확장 버튼이 이름 줄에 나와 있으면 ⋯ 메뉴로 되돌림(메뉴 안 차례는 applyHidden 의 order 가 맞춤).
    // 전엔 다른 확장이 줄 맨 앞에 붙인 버튼을 그쪽 선택으로 보고 두어, 채팅을 열 때에 따라 고정 버튼 앞에 끼어들었음
    // 찾을 이름은 placeAll 에서 한 번 묶어 둠(메시지마다 이름 수만큼 찾지 않고 한 번에)
    if (backSel) for (const btn of row.querySelectorAll(backSel)) if (!taken.has(lead(keyOf(btn)))) extra.append(btn);
}

function placeAll(mesList = document.querySelectorAll('#chat .mes')) {
    const list = pins();
    const lead = k => Object.keys(PAIRS).find(l => PAIRS[l].includes(k)) || k;
    const hidden = hiddenKinds([...new Set(list.filter(k => k !== HINT).map(lead).flatMap(k => [k, ...(PAIRS[k] || [])]))]);
    let taken = false;
    const back = menuOrder().filter(k => !MENU_ONLY.includes(k) && !ROW_OWN.includes(k) && !list.includes(k)).map(k => '.' + CSS.escape(k)).join(', ');
    const backSel = back ? `:scope > :is(${back}):not(.etk-pinned), :scope > :not(.extraMesButtons) > :is(${back}):not(.etk-pinned)` : '';
    for (const mes of mesList) {
        if (!mes.isConnected) continue;
        const others = takenKinds(mes.querySelector('.mes_buttons'), lead);
        if (others.size) taken = true;
        placeOne(mes, list, hidden, others, backSel);
    }
    // 이름 줄을 격자로 푸는 테마에서 줄에 나온 버튼을 상자 하나로(message_pins/strays.js, 보통 테마에선 아무 일 없음)
    groupStrays(mesList);
    // 다른 쪽이 버튼 몇 개를 꺼내 두면 그 버튼만 맡기고 나머지 꺼내기 · 숨기기 · 순서는 그대로 함
    if (taken) api?.rest?.('part', { saw: '⋯ 메뉴에 있던 버튼 몇 개가 이름 줄에 나와 있어요.', who: { kind: 'unknown' }, back: '그 버튼을 ⋯ 메뉴로 돌려놓으면 다음에 채팅을 열 때부터 breeze 설정대로 나와요.' });
    else if (takenByOther) api?.rest?.(null);
    if (taken && hiddenNoted) { hiddenNoted = false; hiderSheet = null; api?.note?.(''); }
    takenByOther = taken;
    if (!taken) noteHiddenSoon();
}

// breeze 가 꺼낸 버튼이 다른 쪽 스타일 때문에 안 보이는지(이름 줄은 보이는데 버튼만 크기 0, visibility hidden, display none, 투명).
// 꺼내기는 그대로 하고 이 기능의 설정 칸에만 한 줄 적음(api.note), 누구인지는 그 숨김 규칙이 든 시트의 주인(lib/who.js hiddenBy).
// 실리태번 자체 규칙(짝 버튼 중 하나를 늘 숨김 등)은 hiddenBy 가 건너뛰어 '모름'이 되므로, 확장이나 테마 이름이 나온 것만 알림
let hiddenNoted = false, hiddenAsk = 0, hiderSheet = null, sheetObs = null, sheetTimer = 0, nobodySig = '';
const unseen = (btn) => { const cs = getComputedStyle(btn), r = btn.getBoundingClientRect(); return cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0 || r.width === 0 || r.height === 0; };
// 맨 뒤 메시지 몇 개만 봄(화면 계산 비용). checked = 꺼낸 버튼이 있던 메시지 수
function hiddenPins(mesList) {
    const out = [];
    let checked = 0;
    for (const mes of [...mesList].slice(-3)) {
        const row = mes.querySelector('.mes_buttons');
        const pinned = row ? [...row.querySelectorAll('.etk-pinned')] : [];
        if (!pinned.length || getComputedStyle(row).display === 'none' || !mes.getClientRects().length) continue;
        checked++;
        for (const btn of pinned) if (!btn.classList.contains('btr-gone') && unseen(btn)) out.push(btn);
    }
    // 메시지마다 같은 버튼이 숨으므로 종류마다 하나만(한 번 찾을 때마다 시트를 다 훑는다)
    return { checked, list: [...new Map(out.map(btn => [btn.className, btn])).values()].slice(0, 8) };
}
// 지금 시트들의 모양(개수 + 스크립트가 만든 <style> 글 길이): 같으면 이름 없는 숨김(실리태번 자체 등)을 다시 훑지 않음
const sheetSig = () => { const list = [...document.styleSheets]; return `${list.length}:${list.reduce((n, x) => n + (x.href ? 0 : (x.ownerNode?.textContent?.length || 0)), 0)}`; };
// 채팅을 여는 동안 메시지와 스타일이 잇달아 바뀐다: 잠잠해지고 한가할 때 한 번만 본다
const QUIET_MS = 2000;
function noteHiddenSoon() {
    clearTimeout(sheetTimer);
    sheetTimer = setTimeout(() => idle(() => { if (api) noteHiddenPins(document.querySelectorAll('#chat .mes')); }), QUIET_MS);
}
function noteHiddenPins(mesList) {
    if (!api || takenByOther) return;
    const { checked, list } = hiddenPins(mesList);
    if (!checked) return;
    // 알린 뒤엔 숨기던 시트가 아직 있는지만 봄(시트를 다 훑는 hiddenBy 를 자꾸 부르지 않게). 실리태번이 짝 버튼 하나를 늘 숨겨서 list 는 비지 않을 수 있음
    const gone = !hiderSheet || hiderSheet.disabled || ![...document.styleSheets].includes(hiderSheet);
    if (!list.length || (hiddenNoted && gone)) { if (hiddenNoted) { hiddenNoted = false; hiderSheet = null; api.note(''); } if (!list.length) return; }
    if (hiddenNoted) return;
    const sig = `${sheetSig()}|${list.map(b => b.className).join(' ')}`;
    if (sig === nobodySig) return;
    const ask = ++hiddenAsk;
    (async () => {
        const { hiddenBy } = await import('../lib/who.js');
        for (const btn of list) { const found = {}; const w = await hiddenBy(btn, found, () => ask !== hiddenAsk); if (w.kind === 'ext' || w.kind === 'theme') { hiderSheet = found.sheet; return w; } }
        return null;
    })().then((who) => {
        if (!who && ask === hiddenAsk && list.every(btn => btn.isConnected)) nobodySig = sig;   // 훑는 사이 다시 그려졌으면 다 본 것이 아님
        if (ask !== hiddenAsk || !who || !api || takenByOther || hiddenNoted) return;
        hiddenNoted = true;
        api.note('꺼내 둔 버튼 가운데 안 보이는 것이 있어요. {who}에서 숨기고 있어요.', who);
    }).catch(e => console.debug('[Breeze] 버튼 숨긴 쪽 찾기', e));
}
// 스타일시트가 생기거나 빠지거나 바뀔 때만 다시 봄(head 안, body 바로 아래의 style, link). 다른 쪽이 숨김 CSS 를 넣고 빼는 것은 메시지를 다시 그리지 않아서
const isSheetNode = (n) => n?.nodeName === 'STYLE' || (n?.nodeName === 'LINK' && /stylesheet/i.test(n.rel || ''));
function onSheets(records) {
    if (!records.some(r => r.type === 'characterData' ? isSheetNode(r.target.parentNode) : r.type === 'attributes' ? isSheetNode(r.target) : [...r.addedNodes, ...r.removedNodes].some(isSheetNode) || isSheetNode(r.target))) return;
    noteHiddenSoon();
}
function watchSheets() {
    sheetObs = new MutationObserver(onSheets);
    sheetObs.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'media', 'href'] });
    sheetObs.observe(document.body, { childList: true });
}

// 기다리지 않고 지금 하던 일이 끝나는 대로(화면에 나가기 전) 한 번: 이벤트가 여러 번 와도 한 번만.
// 타이머로 미루면 채팅을 열 때처럼 바쁠 때 밀려 버튼 줄이 한참 뒤에 바뀜. 확장이 늦게 붙이는 버튼은 아래 감시가 붙는 순간 바로 옮김
// 메시지 하나에 대한 이벤트(그림 · 고침 · 스와이프)는 그 메시지만 다시 놓음: 이벤트마다 모든 메시지를 다시 놓으면 긴 채팅에서 메시지 수만큼 돌았음.
// 채팅을 열 때 · 앞 메시지를 더 불러올 때와 번호를 못 알아본 이벤트는 전부 다시
let queued = false, queuedAll = false;
const queuedIds = new Set();
function flush() {
    queued = false;
    const all = queuedAll, ids = [...queuedIds];
    queuedAll = false; queuedIds.clear();
    if (!api) return;
    if (all) return placeAll();
    const chat = document.getElementById('chat');
    const list = ids.map(id => chat?.querySelector(`:scope > .mes[mesid="${id}"]`)).filter(Boolean);
    if (list.length) placeAll(list);
}
function schedule(id) {
    if (id === undefined) queuedAll = true;
    else queuedIds.add(id);
    if (queued) return;
    queued = true;
    queueMicrotask(flush);
}
const scheduleAll = () => schedule();
const scheduleOne = (mesId) => { const id = Number(mesId); if (Number.isInteger(id) && id >= 0) schedule(id); else schedule(); };

// 메시지가 새로 붙거나 다른 확장이 이름 줄에 버튼을 늦게 붙이면 그 메시지만 다시.
// 우리가 옮기며 생긴 변화(.etk-pinned)는 걸러내고, 끝난 뒤 남은 기록을 버려(다른 기능에는 넘김) 자기 변화에 다시 반응하지 않음
function onAdded(records) {
    const pending = new Set();
    for (const r of records) {
        for (const n of r.addedNodes) {
            if (n.nodeType !== 1) continue;
            if (n.classList.contains('mes')) pending.add(n);
            else if (n.classList.contains('mes_button') && !n.classList.contains('etk-pinned') && r.target.closest?.('.mes_buttons')) {
                const mes = r.target.closest('.mes'); if (mes) pending.add(mes);
            }
        }
    }
    if (!pending.size) return;
    // 기다리지 않고 바로(화면에 나가기 전) 옮김: 0.08초 뒤로 미루면 채팅을 열 때 다른 확장 일에 밀려 1초 넘게 늦게 옮겨져,
    // 메시지가 뜬 뒤에 버튼 줄이 뒤늦게 바뀌며 덜컥였음
    placeAll([...pending]);
    skipOwnChanges(onAdded);
}

export function start(a) {
    api = a;
    applyHidden();
    document.addEventListener('click', closeMenus);
    document.addEventListener('click', onHintClick);
    const ev = events = eventGroup(a.ctx());
    for (const name of ['CHAT_CHANGED', 'MORE_MESSAGES_LOADED']) ev.on(name, scheduleAll);
    for (const name of ['CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MESSAGE_UPDATED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED']) ev.on(name, scheduleOne);
    scheduleAll();
    unwatch = onChatAdded(onAdded);
    // 테마나 창 너비가 바뀌면 이름 줄 배치 방식이 달라질 수 있어 다시 재고 다시 놓음(바로 한 번 부르는 첫 호출은 위 scheduleAll 과 같은 일)
    unwatchTheme = onThemeCss(relayout);
    window.addEventListener('resize', relayout);
    watchSheets();
}
let unwatchTheme = null, relayoutTimer = 0;
function relayout() {
    clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(() => {
        if (!api) return;
        forgetRows();
        scheduleAll();
        queueMicrotask(() => {
            if (api) document.querySelectorAll('#chat .extraMesButtons.visible').forEach(fitMenu);
        });
    }, 150);
}

// 다른 기능(번역 설정의 버튼 숨기기)이 같은 숨김 목록을 고칠 때: 이 기능이 켜져 있을 때만 됨(꺼져 있으면 null)
export const isHidden = (key) => (api ? hidden().includes(key) : null);
export function setHidden(key, on) {
    if (!api || !/^[\w-]+$/.test(key)) return false;
    const o = api.options(); o.hidden ??= [];
    o.hidden = on ? [...new Set([...o.hidden, key])] : o.hidden.filter(k => k !== key);
    // 숨김 목록이 바뀌면 '화면에서 안 보이는 버튼' 기억을 버리고 다시 잼: 숨겨 둔 동안 잰 결과(안 보임)가 남아 있으면
    // 다시 보이게 한 버튼을 계속 안 보이는 버튼으로 알고 ⋯ 메뉴 안에 그대로 뒀음
    api.save(); applyHidden(); hiddenMemo.found = false; placeAll();
    return true;
}
// 다른 기능(번역 설정의 버튼 순서)이 같은 순서 목록을 고칠 때: 두 목록(바로 표시 pins, ⋯ 메뉴 menuOrder)을 읽고 쓴다. 이 기능이 꺼져 있으면 null · false
export const getOrder = () => (api ? { pins: [...pins()], menuOrder: [...menuOrder()] } : null);
export function setOrder({ pins: nextPins, menuOrder } = {}) {
    if (!api) return false;
    const clean = list => (Array.isArray(list) ? list.filter(k => typeof k === 'string' && /^[\w-]+$/.test(k)) : null);
    const o = api.options(), p = clean(nextPins), m = clean(menuOrder);
    if (p) o.pins = p;
    if (m) o.menuOrder = m;
    // ⋯ 메뉴 차례는 CSS order(applyHidden), 바로 표시 차례는 버튼을 다시 놓아(placeAll) 맞춘다
    api.save(); applyHidden(); placeAll();
    return true;
}
export function stop() {
    sheetObs?.disconnect(); sheetObs = null; clearTimeout(sheetTimer); hiddenNoted = false; hiderSheet = null; nobodySig = ''; hiddenAsk++;
    hideStyle?.remove(); hideStyle = null;
    document.removeEventListener('click', closeMenus);
    document.removeEventListener('click', onHintClick);
    unwatch?.(); unwatch = null;
    events?.off(); events = null;
    unwatchTheme?.(); unwatchTheme = null;
    window.removeEventListener('resize', relayout); clearTimeout(relayoutTimer);
    ungroupStrays();
    // 한가할 때 다시 재기로 잡아 둔 것도 거둠(끈 뒤에 버튼을 다시 놓지 않게). lib/util.js idle 이 고른 쪽과 같은 쪽으로 지움
    if (remeasure) { (typeof window.requestIdleCallback === 'function' ? cancelIdleCallback : clearTimeout)(remeasure); remeasure = 0; }
    for (const row of document.querySelectorAll('#chat .mes_buttons')) {
        const extra = row.querySelector('.extraMesButtons');
        if (extra) { unplace(row, extra); extra.classList.remove('etk-fit-width'); for (const k of SIDE_PROPS) extra.style.removeProperty(k); }
    }
    api = null;
    document.dispatchEvent(new Event('breeze-message-buttons-hidden'));   // 꺼서 숨김이 풀린 것도 알린다
}

/** 저장된 목록을 한 버튼에 맞게 고친다(바뀐 것이 있으면 true) */
function tidyLists(o) {
    const next = { pins: unfoldFirst(o.pins), menuOrder: unfoldFirst(o.menuOrder), hidden: tidyHidden(o.hidden) };
    const changed = Object.keys(next).filter(name => next[name].join(' ') !== o[name].join(' '));
    for (const name of changed) o[name] = next[name];
    return changed.length > 0;
}

/** 버튼 목록에서 두 종류를 한 줄로(첫 자리에, 번역 쪽 그림으로) */
function mergeFirst(list) {
    const first = list.find(b => b.key === TRANSLATE) ?? list.find(b => b.key === TOGGLE);
    if (!first) return list;
    const row = { ...first, key: TRANSLATE, label: '번역과 원문 전환' };
    return list.map(b => (isFirst(b.key) ? row : b)).filter((b, i, all) => all.indexOf(b) === i);
}

export function options(box, a) {
    const fold = list => (oneButton(a) ? foldFirst(list) : list);
    const unfold = list => (oneButton(a) ? unfoldFirst(list) : list);
    const keysOf = key => unfold([key]);
    // 순서 바꾸기: 화살표로 한 칸씩 옮기던 것을 손잡이(⠿)를 끌어서 한 번에. 휴대폰도 손잡이를 눌러 끌면 됨(손잡이 위에선 화면이 스크롤되지 않음)
    // 목록은 '메시지에 바로 표시' · '⋯ 메뉴' · '숨김' 세 칸으로 나눠 켜진 것 순서대로 보이게(숨긴 것은 맨 아래). 칸 사이로 끌면 바로 표시 ↔ 메뉴가 바뀜
    // 정리 · 저장: 목록을 한 버튼에 맞게 고치고, 지금 보이는 버튼을 기억에 적은 뒤 두 칸(바로 표시 · 메뉴)에 들어갈 줄을 만든다
    const prepare = () => {
        const o = a.options(); o.pins ??= []; o.hidden ??= []; o.menuOrder ??= [];
        if (oneButton(a) && tidyLists(o)) { a.save(); if (api) { applyHidden(); placeAll(); } }
        // 목록은 지금 화면에 있는 버튼만이 아니라 한 번이라도 본 버튼까지(번역 버튼이나 다른 확장의 빠른 버튼처럼 확장이 메시지에 붙이는 버튼은 채팅을 열어야만 화면에 있어서,
        // 채팅을 안 열면 고정해 둔 버튼이 목록에서 빠져 고정이 풀린 것처럼 보였음): 본 버튼의 이름 · 아이콘을 적어 두고 없을 땐 그걸로
        o.known ??= {};
        const seenNow = collectButtons();
        let knownChanged = false;
        for (const b of seenNow) { const k = o.known[b.key]; if (!k || k.label !== b.label || k.icon !== b.icon || (k.html || '') !== (b.html || '')) { o.known[b.key] = { label: b.label, icon: b.icon, html: b.html || '' }; knownChanged = true; } }
        if (knownChanged) a.save();
        let all = [...seenNow];
        for (const key of new Set([...o.pins, ...o.menuOrder, ...o.hidden])) if (!all.some(b => b.key === key) && o.known[key]) all.push({ key, ...o.known[key], mask: '' });
        if (oneButton(a)) all = mergeFirst(all);
        const hintRow = { key: HINT, label: '⋯ 메뉴 버튼 (나머지 버튼이 든 메뉴)', icon: 'fa-solid fa-ellipsis', mask: '', html: '' };
        const pinnedList = fold(o.pins.includes(HINT) ? o.pins : [...o.pins, HINT]).map(k => (k === HINT ? hintRow : all.find(b => b.key === k))).filter(Boolean);
        const rank = k => { const i = o.menuOrder.indexOf(k); return i < 0 ? Infinity : i; };
        const menuList = all.filter(b => !o.pins.includes(b.key)).map((b, i) => [b, i]).sort((x, y) => rank(x[0].key) - rank(y[0].key) || x[1] - y[1]).map(x => x[0]);
        return { o, pinnedList, menuList };
    };
    // 그리기: 머리 줄(범례 · 정렬)과 칸별 목록
    const draw = ({ o, pinnedList, menuList }) => {
        const keepTop = box.querySelector('.etk-pin-list')?.scrollTop || 0;   // 다시 그려도 보던 자리 그대로
        const sort = o.listSort === 'name' ? 'name' : 'base';
        box.innerHTML = '<div class="etk-flex etk-pin-head"><small class="etk-pin-legend"><span>드래그나 ↑↓ 로 순서 바꾸기</span><span><i class="fa-solid fa-thumbtack"></i>바로 표시</span><span><i class="fa-solid fa-eye-slash"></i>숨기기</span></small><select class="text_pole etk-pin-sort"><option value="base">켜진 순서</option><option value="name">이름순</option></select></div>'
            + (takenByOther ? '<small class="etk-rest">확장이나 테마가 이미 꺼내 둔 버튼은 그대로 두고 나머지만 꺼내요</small>' : '');
        const sel = box.querySelector('.etk-pin-sort');
        sel.value = sort;
        sel.addEventListener('change', () => { o.listSort = sel.value; a.save(); render(); });
        const list = document.createElement('div');
        list.className = 'etk-pin-list';
        box.append(list);
        const sections = sort === 'name'
            ? [{ id: 'all', items: [...pinnedList.filter(b => b.key !== HINT), ...menuList].sort((x, y) => x.label.localeCompare(y.label, 'ko')) }]
            : [{ id: 'pin', title: '메시지에 바로 표시', items: pinnedList }, { id: 'menu', title: '⋯ 메뉴', items: menuList.filter(b => !o.hidden.includes(b.key)) }, { id: 'hidden', title: '숨김', items: menuList.filter(b => o.hidden.includes(b.key)) }];
        for (const sec of sections) {
            if (sec.title) { const h = document.createElement('div'); h.className = 'etk-pin-sec'; h.dataset.sec = sec.id; h.innerHTML = `<span></span><small>${sec.items.length}</small>`; h.firstChild.textContent = sec.title; list.append(h); }
            for (const b of sec.items) list.append(rowOf(b, sec.id, o));
        }
        list.scrollTop = keepTop;
    };
    const render = () => draw(prepare());
    const rowOf = (b, secId, o) => {
        const row = document.createElement('div');
        row.className = 'etk-pin-row'; row.dataset.key = b.key; row.dataset.sec = secId;
        const canDrag = secId === 'pin' || secId === 'menu';
        row.innerHTML = `<i class="${b.icon} etk-pin-icon"></i><span></span><div class="etk-pin-ctrls">${canDrag ? '<div class="etk-pin etk-move fa-solid fa-chevron-up interactable" tabindex="0" title="한 칸 위로"></div><div class="etk-pin etk-move fa-solid fa-chevron-down interactable" tabindex="0" title="한 칸 아래로"></div>' : ''}<div class="etk-pin etk-eye fa-solid interactable" tabindex="0"></div><div class="etk-pin etk-tack fa-solid fa-thumbtack interactable" tabindex="0" title="메시지에 바로 표시"></div></div>`;
        row.querySelector('span').textContent = b.label;
        const ic = row.querySelector('.etk-pin-icon');
        if (b.mask) { ic.className = 'etk-pin-icon etk-pin-mask'; ic.style.webkitMaskImage = ic.style.maskImage = b.mask; }
        else if (b.html && !b.icon) { ic.className = 'etk-pin-icon etk-pin-html'; ic.innerHTML = b.html; }   // 글꼴 아이콘이 없는 버튼(그림 · svg)은 그 그림을 그대로
        const eye = row.querySelector('.etk-eye'), pin = row.querySelector('.etk-tack'), off = o.hidden.includes(b.key);
        if (b.key === HINT) for (const el of [eye, pin]) { el.style.visibility = 'hidden'; el.style.pointerEvents = 'none'; }   // ⋯ 는 순서만 바꿈(숨기기 · 고정 풀기 없음)
        eye.classList.add(off ? 'fa-eye-slash' : 'fa-eye'); eye.classList.toggle('etk-on', off);
        eye.title = off ? '누르면 다시 보이기' : '누르면 숨기기';
        pin.classList.toggle('etk-on', o.pins.includes(b.key));
        row.classList.toggle('etk-off', off);
        eye.addEventListener('click', () => { o.hidden = off ? o.hidden.filter(k => !keysOf(b.key).includes(k)) : [...o.hidden, ...keysOf(b.key)]; a.save(); applyHidden(); placeAll(); render(); });
        pin.addEventListener('click', () => { if (o.pins.includes(b.key)) o.pins = o.pins.filter(k => !keysOf(b.key).includes(k)); else { const l = [...o.pins], at = l.indexOf(HINT); l.splice(at < 0 ? l.length : at, 0, ...keysOf(b.key)); o.pins = l; } a.save(); placeAll(); render(); });
        // 한 칸씩은 ↑↓ 버튼으로, 멀리 옮길 땐 줄을 끌어서(둘 다 됨)
        const step = (d) => {
            if (secId === 'pin') { const l = fold(o.pins.includes(HINT) ? [...o.pins] : [...o.pins, HINT]), i = l.indexOf(b.key), j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; o.pins = unfold(l); placeAll(); }
            else { const shown = [...row.parentElement.querySelectorAll('.etk-pin-row')].filter(r => r.dataset.sec === 'menu').map(r => r.dataset.key); const i = shown.indexOf(b.key), j = i + d; if (j < 0 || j >= shown.length) return; [shown[i], shown[j]] = [shown[j], shown[i]]; const moved = unfold(shown); o.menuOrder = [...moved, ...o.menuOrder.filter(k => !moved.includes(k))]; applyHidden(); }
            a.save(); render();
        };
        if (canDrag) { row.querySelector('.fa-chevron-up').addEventListener('click', () => step(-1)); row.querySelector('.fa-chevron-down').addEventListener('click', () => step(1)); }
        if (canDrag) { row.classList.add('etk-pin-drag'); row.addEventListener('pointerdown', (e) => { if (!e.target.closest('.etk-pin') && e.button < 1) startDrag(e, row, o); }); }
        return row;
    };
    // 끌기(월드인포 폴더와 같은 방식): 줄 아무 데나 잡고(마우스는 누른 채 조금 움직이면, 손가락은 0.35초 눌렀다가) 끌면 줄이 목록 안에서 따라 움직이고,
    // 놓으면 칸(바로 표시 · 메뉴)마다 순서를 읽어 저장. 숨김 칸으로는 못 들어감. 손잡이(⠿)를 따로 두니 거기만 잡혀서 줄을 꾹 잡아 끌면 안 됐음
    const startDrag = (e, row, o) => {
        const list = row.parentElement, sx = e.clientX, sy = e.clientY, touch = e.pointerType !== 'mouse';
        let started = false, timer = 0, raf = 0, lastY = sy;
        const begin = () => {
            started = true;
            try { row.setPointerCapture(e.pointerId); } catch { /* 이미 뗌 */ }
            row.classList.add('etk-dragging');
            navigator.vibrate?.(10);
        };
        const noScroll = (te) => { if (started) te.preventDefault(); };
        const move = (ev) => {
            if (!started) {
                const d = Math.hypot(ev.clientX - sx, ev.clientY - sy);
                if (touch) { if (d > 8) quit(); return; }
                if (d < 6) return;
                begin();
            }
            ev.preventDefault();
            const y = lastY = ev.clientY, scroller = list.closest('.etk-main') || list, lr = scroller.getBoundingClientRect();   // 설정 창에선 목록이 다 펼쳐져 창 쪽이 스크롤함
            if (y < lr.top + 24) scroller.scrollTop -= 8; else if (y > lr.bottom - 24) scroller.scrollTop += 8;   // 가장자리에서 따라 스크롤
            if (raf) return;
            raf = requestAnimationFrame(() => { raf = 0; place(lastY); follow(lastY); });
        };
        // 잡은 줄은 손가락 · 마우스를 그대로 따라오게(자리만 바꾸면 줄이 다른 줄 가운데를 넘을 때마다 한 칸씩 뛰어 뚝뚝 끊겨 보였음)
        const grabDy = sy - (row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2);
        const follow = (y) => { const lr = list.getBoundingClientRect(); const natural = lr.top - list.scrollTop + row.offsetTop - list.offsetTop * 0 + row.offsetHeight / 2; row.style.transform = `translateY(${Math.round(y - grabDy - natural)}px)`; };
        const place = (y) => {
            {
                const items = [...list.children].filter(c => c !== row);
                const hiddenHead = list.querySelector('.etk-pin-sec[data-sec="hidden"]');
                let before = items.find(c => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; }) || null;
                if (before?.classList.contains('etk-pin-sec') && before.dataset.sec === 'pin') before = before.nextElementSibling === row ? row.nextElementSibling : before.nextElementSibling;   // 맨 위 칸 제목 위로는 못 감
                if (hiddenHead && (!before || before.compareDocumentPosition(hiddenHead) & Node.DOCUMENT_POSITION_PRECEDING)) before = hiddenHead;   // 숨김 칸 안으로는 못 감
                if (before !== row && row.nextElementSibling !== before) list.insertBefore(row, before);
            }
        };
        // 이벤트는 문서에서 받음: 끄는 줄을 목록 안에서 옮기면(insertBefore) 브라우저가 그 줄의 포인터 붙잡기를 풀어서, 줄 밖으로 나가는 순간 움직임 · 놓기가 안 와
        // 끌기가 중간에 멈추고 놓은 것도 못 받아 끄는 모양이 그대로 남았음
        const quit = () => { clearTimeout(timer); document.removeEventListener('pointermove', move, true); document.removeEventListener('pointerup', end, true); document.removeEventListener('pointercancel', end, true); document.removeEventListener('touchmove', noScroll, true); window.removeEventListener('blur', end); };
        const end = () => {
            quit();
            if (!started) return;
            if (!row.isConnected) return;   // 끄는 중에 설정 창이 닫혀 목록이 사라짐
            cancelAnimationFrame(raf); raf = 0; place(lastY); row.style.transform = '';   // 마지막 자리는 놓을 때 한 번 더(화면 그리기가 늦으면 마지막 움직임이 빠졌음)
            row.classList.remove('etk-dragging');
            let sec = 'pin';
            const pins = [], menu = [];
            for (const c of list.children) {
                if (c.classList.contains('etk-pin-sec')) { sec = c.dataset.sec; continue; }
                if (sec === 'pin') pins.push(...keysOf(c.dataset.key)); else if (sec === 'menu') menu.push(...keysOf(c.dataset.key));
            }
            const hiddenKeys = o.menuOrder.filter(k => o.hidden.includes(k) && !pins.includes(k));
            const pinsChanged = pins.join('|') !== o.pins.join('|'), secOld = row.dataset.sec, secNew = pins.includes(row.dataset.key) ? 'pin' : 'menu';
            o.pins = pins;
            o.menuOrder = [...menu, ...hiddenKeys, ...o.menuOrder.filter(k => !menu.includes(k) && !hiddenKeys.includes(k) && !pins.includes(k))];
            a.save(); applyHidden();
            // 놓을 때 하던 일(모든 메시지에 꺼낸 버튼 다시 붙이기 · 채팅 속 버튼을 전부 다시 모아 목록 새로 그리기)이 119ms 걸렸음 →
            // 꺼낸 버튼이 바뀐 때만 다시 붙이고, 목록은 줄이 이미 제자리라 칸이 바뀐 때만 새로 그림(칸 제목의 개수 · 고정 표시가 바뀌어서)
            if (pinsChanged) placeAll();
            if (secOld !== secNew) render();
        };
        if (touch) { timer = setTimeout(begin, 350); document.addEventListener('touchmove', noScroll, { passive: false, capture: true }); }
        else e.preventDefault();   // 마우스로 끌 때 글자가 골라지지 않게
        document.addEventListener('pointermove', move, true); document.addEventListener('pointerup', end, true); document.addEventListener('pointercancel', end, true); window.addEventListener('blur', end);
    };
    render();
    // 버튼을 붙이는 기능을 켜고 끄면 목록도 바로 바꿈(설정 창을 열어 둔 채 켜고 끄면 지운 버튼이 목록에 남아 있었음)
    const onChange = () => { if (!box.isConnected) return document.removeEventListener('etk-buttons-changed', onChange); render(); };
    document.addEventListener('etk-buttons-changed', onChange);
}
