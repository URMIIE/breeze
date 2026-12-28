// 캐릭터 목록 창 안에 실리태번 편집 칸(캐릭터 · 그룹)을 띄우는 곳.
// 칸을 새로 만들지 않고 실리태번 오른쪽 서랍에 있는 칸을 창 안으로 옮겼다가 되돌린다: 입력 · 저장은 실리태번 코드가 그대로 한다.
// 실리태번은 메뉴를 바꿀 때 서랍 안의 '.right_menu' 만 끄고 켜서(script.js selectRightMenuWithAnimation) 창에 옮겨 둔 칸은 모른다.
//   그래서 칸이 창에 있는 동안 메뉴 종류 · 서랍의 다른 메뉴 · 서랍 열림 · 채팅 바뀜을 지켜보다가, 하나라도 바뀌면 먼저 서랍 자리로 되돌린다.
import { eventSource, event_types } from '../../../../../script.js';

const BLOCK_ID = { character: 'rm_ch_create_block', create: 'rm_ch_create_block', group: 'rm_group_chats_block' };
const MENU_TYPE = { character: 'character_edit', create: 'create', group: 'group_edit' };
// 메뉴 종류마다 실리태번이 서랍에 보여 주는 칸(script.js setMenuType 을 부르는 곳들)
const BLOCK_OF_MENU = {
    character_edit: 'rm_ch_create_block', create: 'rm_ch_create_block',
    group_edit: 'rm_group_chats_block', group_create: 'rm_group_chats_block',
    characters: 'rm_characters_block',
};
// selectRightMenuWithAnimation 이 칸마다 쓰는 display 값(목록에 없으면 block)
const DISPLAY = { rm_group_chats_block: 'flex', rm_characters_block: 'flex' };

/** 옮겨 둔 것: { block, parts: [{ el, mark, home }], type, isCurrent, onLost, onRestore, observer, onChat } */
let moved = null;

const panel = () => document.getElementById('right-nav-panel');
const displayOf = (id) => DISPLAY[id] ?? 'block';

/** 서랍에 이 칸 말고 떠 있는 메뉴가 있는지(실리태번이 다른 메뉴로 바꿨는지) */
function otherMenuShown(except) {
    return [...document.querySelectorAll('#right-nav-panel .right_menu')]
        .some(menu => menu !== except && getComputedStyle(menu).display !== 'none');
}

/** 옮기기 전에 원래 자리에 주석 표시를 남김: 되돌릴 때 원래 부모 · 원래 순서 그대로 */
function lift(el, into) {
    const mark = document.createComment('breeze: editor place');
    const home = el.parentElement;
    el.before(mark);
    into.append(el);
    return { el, mark, home };
}

function putBack({ el, mark, home }) {
    if (mark.isConnected) mark.replaceWith(el);
    else home?.append(el);
}

/** 되돌린 칸의 display 를 실리태번이 지금 고른 메뉴에 맞춤: 메뉴 종류가 이 칸이고 다른 메뉴가 안 떠 있을 때만 보임 */
function fitDisplay(block) {
    const shown = BLOCK_OF_MENU[panel()?.dataset.menuType] === block.id && !otherMenuShown(block);
    block.style.display = shown ? displayOf(block.id) : 'none';
}

/** 창에 띄운 칸이 아직 실리태번이 보여 주려는 그 캐릭터 · 그룹의 편집 칸인지 */
function stillCurrent() {
    const p = panel();
    return !!p && !p.classList.contains('openDrawer')
        && p.dataset.menuType === MENU_TYPE[moved.type]
        && moved.isCurrent()
        && !otherMenuShown(moved.block);
}

/** chatChanged = 실리태번이 채팅을 바꿔서 되돌림(그때 실리태번이 고른 캐릭터가 맞음) */
function lose({ chatChanged = false } = {}) {
    if (!moved) return;
    const { onLost } = moved;
    restore({ chatChanged });
    onLost?.();
}

function onPanelChange() {
    if (moved && !stillCurrent()) lose();
}

/**
 * 지켜보기: 서랍의 class(열림) · data-menu-type(setMenuType), 서랍에 남은 메뉴들의 style(selectRightMenuWithAnimation 이 display 를 바꿈),
 * 채팅 바뀜. 서랍 전체 하위를 보지 않고 이 몇 칸만 봄(목록을 다시 그릴 때마다 불리지 않게)
 */
function watch() {
    const p = panel();
    moved.observer = new MutationObserver(onPanelChange);
    moved.observer.observe(p, { attributes: true, attributeFilter: ['class', 'data-menu-type'] });
    for (const menu of p.querySelectorAll('.right_menu')) moved.observer.observe(menu, { attributes: true, attributeFilter: ['style'] });
    moved.onChat = () => lose({ chatChanged: true });
    eventSource.on(event_types.CHAT_CHANGED, moved.onChat);
}

/**
 * 실리태번이 서랍에 띄워 둔 편집 칸과 그 위 이름 · 토큰 수 줄(#right-nav-panel-tabs)을 box 안으로 옮김.
 * 부르기 전에 실리태번 편집 칸을 그 캐릭터 · 그룹으로 채우고 편집 메뉴로 바꿔 둬야 함(지금 채팅이면 data.continueChat, 다른 캐릭터면 peek.begin).
 * 서랍이 열려 있거나(고정한 서랍) 실리태번 메뉴가 그 편집이 아니면 옮기지 않고 false
 * @param {HTMLElement} box .bcs-editor(안에 .bcs-editor-top · .bcs-editor-main)
 * @param {{ type: 'character' | 'group' | 'create' }} entry create = 새 캐릭터 만들기(data.openCreateForm 뒤에)
 * @param {{ isCurrent: () => boolean, onLost: () => void, onRestore?: (how: { chatChanged: boolean }) => void }} hooks
 *   isCurrent = 실리태번이 지금 그 캐릭터 · 그룹인지, onLost = 실리태번이 바꿔서 되돌린 뒤 부름,
 *   onRestore = 어느 길로든(뒤로 가기 · 창 닫기 · 실리태번이 바꿈) 칸을 서랍으로 되돌린 직후 부름
 */
export function show(box, entry, { isCurrent, onLost, onRestore }) {
    const p = panel();
    const block = document.getElementById(BLOCK_ID[entry.type]);
    const tabs = document.getElementById('right-nav-panel-tabs');
    if (moved || !p || !block || !tabs || !p.contains(block) || !p.contains(tabs)) return false;
    if (p.classList.contains('openDrawer') || p.dataset.menuType !== MENU_TYPE[entry.type] || otherMenuShown(block)) return false;
    const parts = [lift(tabs, box.querySelector('.bcs-editor-top')), lift(block, box.querySelector('.bcs-editor-main'))];
    moved = { block, parts, type: entry.type, isCurrent, onLost, onRestore, observer: null, onChat: null };
    block.style.display = displayOf(block.id);
    watch();
    return true;
}

/** 옮겨 둔 칸을 서랍 원래 자리로. 되돌린 것이 있으면 true */
export function restore({ chatChanged = false } = {}) {
    if (!moved) return false;
    const m = moved;
    moved = null;
    m.observer?.disconnect();
    if (m.onChat) eventSource.removeListener(event_types.CHAT_CHANGED, m.onChat);
    for (const part of m.parts) putBack(part);
    fitDisplay(m.block);
    m.onRestore?.({ chatChanged });
    return true;
}
