// 휴대폰에서 키보드가 저절로 뜨지 않게. 입력칸을 직접 누르면 그대로 뜬다.
// 까닭: 실리태번은 세 곳에서 입력칸에 스스로 초점을 준다. 휴대폰에선 초점이 가면 키보드가 올라와 채팅 절반을 가린다.
//   - 채팅을 열 때: 채팅을 다 불러오고 0.2초 뒤 아래 입력칸에 초점(script.js 의 채팅 불러오기 끝)
//   - 채팅 파일 창을 열 때: 0.2초 뒤 찾기 칸에 초점(displayPastChats)
//   - 고치기(연필)를 누를 때: 새로 연 고치는 칸에 초점(messageEdit)
// 하는 일: 폭 768 이하에서 이 세 칸에 초점이 들어오는 순간, 마지막으로 누른 곳이 그 칸이 아니면 초점을 바로 뺀다.
//          아래 입력칸은 채팅을 연 뒤 사람이 아무것도 안 누른 동안만 본다(보내기를 누른 뒤 입력칸으로 초점을 돌려주는 실리태번 동작은 그대로).
// PC(폭 769 이상)는 초점 신호를 받아도 바로 돌아감.
const NARROW = '(max-width: 768px)';

let api = null, listeners = [], lastPressed = null, byKey = false, chatOpening = false;
const narrow = () => window.matchMedia(NARROW).matches;

function onPress(e) {
    lastPressed = e.target instanceof Element ? e.target : null;
    byKey = false;
    chatOpening = false;
}
// 글쇠로 옮겨 다니는 초점(Tab 등)은 사람이 한 것이라 막지 않음
function onKey() {
    byKey = true;
    chatOpening = false;
}

function autoTarget(el) {
    if (el.id === 'curEditTextarea' || el.id === 'select_chat_search') return true;
    return el.id === 'send_textarea' && chatOpening;
}

function onFocusIn(e) {
    if (!narrow()) return;
    const el = e.target;
    if (!(el instanceof HTMLElement) || !autoTarget(el)) return;
    if (byKey || (lastPressed && el.contains(lastPressed))) return;   // 사람이 그 칸을 직접 누름
    if (el.id === 'send_textarea') chatOpening = false;
    el.blur();
}

function onChatChanged() { chatOpening = true; }

export function start(a) {
    api = a;
    const { eventSource, eventTypes: ev } = a.ctx();
    eventSource.on(ev.CHAT_CHANGED, onChatChanged);
    listeners = [[ev.CHAT_CHANGED, onChatChanged]];
    document.addEventListener('pointerdown', onPress, { capture: true, passive: true });
    document.addEventListener('keydown', onKey, { capture: true, passive: true });
    document.addEventListener('focusin', onFocusIn, true);
}

export function stop() {
    const { eventSource } = api.ctx();
    for (const [n, fn] of listeners) eventSource.removeListener?.(n, fn);
    listeners = [];
    document.removeEventListener('pointerdown', onPress, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocusIn, true);
    lastPressed = null;
    byKey = false;
    chatOpening = false;
}
