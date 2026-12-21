// 휴대폰에서 키보드가 저절로 뜨지 않게. 입력칸을 직접 누르면 그대로 뜬다.
// 까닭: 실리태번은 세 곳에서 입력칸에 스스로 초점을 준다. 휴대폰에선 초점이 가면 키보드가 올라와 채팅 절반을 가린다.
//   - 채팅을 열 때: 채팅을 다 불러오고 0.2초 뒤 아래 입력칸에 초점(script.js 의 채팅 불러오기 끝)
//   - 채팅 파일 창을 열 때: 0.2초 뒤 찾기 칸에 초점(displayPastChats)
//   - 고치기(연필)를 누를 때: 새로 연 고치는 칸에 초점(messageEdit)
// 하는 일: 폭 768 이하에서 이 세 칸에 초점이 들어오는 순간, 마지막으로 누른 곳이 그 칸이 아니면 초점을 바로 뺀다.
//          아래 입력칸은 채팅을 연 뒤 사람이 아무것도 안 누른 동안만 본다(보내기를 누른 뒤 입력칸으로 초점을 돌려주는 실리태번 동작은 그대로).
// PC(폭 769 이상)는 초점 이벤트를 받아도 바로 돌아감.
// 겹침 감지(폭 768 이하, 그 세 칸에서만):
//   ① 그 칸에 사람이 고르지 않은 초점이 든 뒤 우리 말고 다른 확장이 초점을 빼면(focusout 의 스택, lib/who.js fromScripted) 같은 일 → 쉼
//   ② 채팅을 열 때 아래 입력칸에 실리태번 프레임(index.html)에 없는 inputmode="none" 이나 readonly 가 걸려 있으면 다른 길로 키보드를 막음 → 쉼.
//      누가는 기록이 없어, HTMLElement.prototype.focus 가 바뀌어 있으면 그 함수 글의 주인(fromSource), 아니면 모름
//   실리태번 자체, 실리태번 안 확장, breeze 가 뺀 것은 실리 기본으로 봄
import { fromScripted, fromSource, isOther } from '../lib/who.js';
import { restOnce } from '../lib/rest-once.js';
import { twice } from '../lib/stopped.js';
const NARROW = '(max-width: 768px)';

let api = null, listeners = [], lastPressed = null, byKey = false, chatOpening = false, blurring = false;
const resting = restOnce(() => api);
const blurs = twice();   // 커서를 한 번 뺀 것은 창을 닫으며 뺀 것일 수 있음: 같은 확장이 두 번 이어 뺄 때만 쉼
const narrow = () => window.matchMedia(NARROW).matches;

function onPress(e) {
    lastPressed = e.target instanceof Element ? e.target : null;
    byKey = false;
    chatOpening = false;
}
// 키로 옮겨 다니는 초점(Tab 등)은 사람이 한 것이라 막지 않음
function onKey() {
    byKey = true;
    chatOpening = false;
}

function autoTarget(el) {
    if (el.id === 'curEditTextarea' || el.id === 'select_chat_search') return true;
    return el.id === 'send_textarea' && chatOpening;
}

function onFocusOut(e) {
    if (resting.on || blurring || !narrow()) return;
    const el = e.target;
    if (!(el instanceof HTMLElement) || !autoTarget(el) || byKey || (lastPressed && el.contains(lastPressed))) return;
    fromScripted(e).then(who => isOther(who) && blurs.hit(who) && resting.rest('same', { saw: '휴대폰에서 입력칸에 생긴 커서가 바로 사라져요.', who })).catch(() => {});
}

function checkBlocked() {
    if (resting.on || !narrow()) return;
    const box = document.getElementById('send_textarea');
    if (!box || !(box.getAttribute('inputmode') === 'none' || box.hasAttribute('readonly'))) return;
    const focus = HTMLElement.prototype.focus;
    resting.rest('same', { saw: '아래 입력칸에서 키보드가 뜨는 것이 이미 막혀 있어요.', who: { kind: 'unknown', name: '' }, whoLater: () => fromSource(focus).then(w => (isOther(w) ? w : { kind: 'unknown', name: '' })) });
}

function onFocusIn(e) {
    if (!narrow() || resting.on) return;
    const el = e.target;
    if (!(el instanceof HTMLElement) || !autoTarget(el)) return;
    if (byKey || (lastPressed && el.contains(lastPressed))) return;   // 사람이 그 칸을 직접 누름
    if (el.id === 'send_textarea') chatOpening = false;
    blurring = true;   // 우리가 빼는 초점(그 안에서 나는 focusout)은 감지에서 뺌
    try { el.blur(); } finally { blurring = false; }
}

function onChatChanged() { chatOpening = true; checkBlocked(); }

export function start(a) {
    api = a;
    const { eventSource, eventTypes: ev } = a.ctx();
    eventSource.on(ev.CHAT_CHANGED, onChatChanged);
    listeners = [[ev.CHAT_CHANGED, onChatChanged]];
    document.addEventListener('pointerdown', onPress, { capture: true, passive: true });
    document.addEventListener('keydown', onKey, { capture: true, passive: true });
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
}

export function stop() {
    const { eventSource } = api.ctx();
    for (const [n, fn] of listeners) eventSource.removeListener?.(n, fn);
    listeners = [];
    document.removeEventListener('pointerdown', onPress, true);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('focusin', onFocusIn, true);
    document.removeEventListener('focusout', onFocusOut, true);
    resting.reset();
    lastPressed = null;
    byKey = false;
    chatOpening = false;
}
