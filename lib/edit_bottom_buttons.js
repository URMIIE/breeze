// 메시지 고치는 칸(실리태번 #curEditTextarea) 아래 오른쪽에 취소, 확인 버튼을 단다. 누르면 그 메시지 위쪽의 실리태번 취소(.mes_edit_cancel), 확인(.mes_edit_done)을 누른다.
// 설정 목록에 없는 기본 동작: breeze 가 켜져 있으면 늘 돈다(index.js 가 start 를 부름).
// 까닭: 실리태번의 취소, 확인은 메시지 맨 위 버튼 줄에만 있어서, 긴 메시지를 아래까지 고친 뒤 다시 위로 올라가야 했다.
// 자리: 버튼 줄을 칸 바로 뒤(본문 .mes_text 안)에 두고 CSS sticky 로 채팅 칸 아래 끝에 붙인다. sticky 는 부모(.mes_text, 칸 하나만 든 상자) 안에서만
//       움직이므로 칸이 화면에 보이는 동안만 아래 끝에 붙고, 칸 끝까지 내리면 칸 바로 아래에 멈추고, 칸을 벗어나면 따라오지 않는다(스크롤 신호는 안 받음).
// 본문 안에 두지만 버튼 글은 CSS 로 그린다(::after): 본문 글(textContent, innerText)을 읽는 확장이 버튼 글을 읽지 않게.
// 휴대폰 글자판: 화면 크기가 안 바뀌고 보이는 부분만 줄어드는 브라우저(iOS)에서는 채팅 칸 아래 끝이 글자판 뒤로 가므로, 가려진 높이만큼 띄운다.
// 칸이 닫히거나(확인, 취소, 다른 확장이 본문을 다시 그림) 메시지가 화면에서 없어지면 버튼 줄도 뗀다.
// 저장, 취소 때 보던 자리를 지키는 일은 lib/edit-place.js 가 한다.
import { useEditPlace } from './edit-place.js';

const CANCEL = '취소', DONE = '확인';
// 버튼 누름이 메시지를 누른 것으로 번지면 다른 확장(메시지 누르면 하는 일)이 같이 돈다
const KEEP_IN = ['click', 'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend'];

let chat = null, release = null, row = null, watch = null;

function makeRow() {
    const el = document.createElement('div');
    el.className = 'etk-edit-bottom';
    el.innerHTML = `<div class="etk-edit-bottom-btn" role="button" tabindex="0" data-act="cancel" data-label="${CANCEL}" aria-label="${CANCEL}"><i class="fa-solid fa-xmark"></i></div>`
        + `<div class="etk-edit-bottom-btn etk-edit-bottom-done" role="button" tabindex="0" data-act="done" data-label="${DONE}" aria-label="${DONE}"><i class="fa-solid fa-check"></i></div>`;
    for (const type of KEEP_IN) el.addEventListener(type, onRowEvent);
    el.addEventListener('keydown', onRowKey);
    return el;
}

function press(btn) {
    const mes = btn.closest('.mes');
    const target = mes?.querySelector(btn.dataset.act === 'done' ? '.mes_edit_done' : '.mes_edit_cancel');
    target?.click();
}

function onRowEvent(e) {
    e.stopPropagation();
    // PC: 누르는 순간 고치는 칸의 초점이 빠지지 않게
    if (e.type === 'mousedown') e.preventDefault();
    if (e.type !== 'click') return;
    const btn = e.target instanceof Element ? e.target.closest('.etk-edit-bottom-btn') : null;
    if (btn) press(btn);
}

function onRowKey(e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const btn = e.target instanceof Element ? e.target.closest('.etk-edit-bottom-btn') : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    press(btn);
}

// 채팅 칸 아래쪽이 글자판에 가린 높이(가린 게 없으면 0)
function liftOverKeyboard() {
    if (!row) return;
    const vv = window.visualViewport;
    const hidden = vv ? chat.getBoundingClientRect().bottom - (vv.offsetTop + vv.height) : 0;
    row.style.setProperty('--etk-edit-lift', `${Math.max(0, Math.round(hidden))}px`);
}

function unmount() {
    watch?.disconnect();
    watch = null;
    window.visualViewport?.removeEventListener('resize', liftOverKeyboard);
    row?.remove();
    row = null;
}

// 칸 바로 뒤에 그대로 있는 동안만 둔다
function stillEditing() {
    if (row?.isConnected && row.previousElementSibling?.id === 'curEditTextarea') return;
    unmount();
}

function mount(ta) {
    if (!chat.contains(ta) || !ta.parentElement?.classList.contains('mes_text')) return;
    if (row && row.previousElementSibling === ta) return;
    unmount();
    row = makeRow();
    ta.after(row);
    liftOverKeyboard();
    window.visualViewport?.addEventListener('resize', liftOverKeyboard);
    watch = new MutationObserver(stillEditing);
    watch.observe(chat, { childList: true, subtree: true });
}

function onFocusIn(e) {
    if (e.target instanceof HTMLTextAreaElement && e.target.id === 'curEditTextarea') mount(e.target);
}

export function start(api) {
    chat = document.getElementById('chat');
    if (!chat) return;
    release = useEditPlace(api);
    document.addEventListener('focusin', onFocusIn, true);
    // 시작하는 순간 이미 열려 있는 칸
    const open = chat.querySelector('#curEditTextarea');
    if (open) mount(open);
}

export function stop() {
    document.removeEventListener('focusin', onFocusIn, true);
    unmount();
    release?.();
    release = null;
}
