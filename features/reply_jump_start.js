// 답이 끝나면 새 답의 첫머리가 화면에 오게.
// 까닭: 실리태번은 답을 받는 동안(그리고 다 받은 뒤) 채팅을 맨 아래로 내린다. 긴 답은 끝부분만 보여서 첫머리까지 거슬러 올라가 읽어야 한다.
// 하는 일: 답 받기(보내기 · 다시 만들기 · 스와이프)가 시작될 때 채팅이 맨 아래에 있었으면 적어 두고, 답이 끝나면
//          새 답 메시지의 첫머리가 화면 위쪽에 오게 한 번 옮긴다. 메시지가 통째로 보이면 옮기지 않는다.
//          받는 동안 사람이 채팅을 굴렸거나, 멈춤을 눌렀거나, 고치는 칸을 열었으면 손대지 않는다.
// 답이 끝난 직후 실리태번 · 다른 코드가 맨 아래로 다시 내리면 잠깐 동안은 내릴 때마다 첫머리로 돌린다(사람이 만지거나 새로 보내면 그만).
// 그 사이 스크립트가 앞 메시지를 지우면 메시지 번호가 당겨지므로, 답은 번호가 아니라 채팅 배열의 메시지 자체로 기억한다.
// 답을 받는 동안 사람이 채팅을 만지지 않았으면 글이 바뀔 때마다 바로 맨 아래로 맞춘다(follow).
//   까닭: 다른 확장(예: Name2Avatar)이 다음 화면 직전에 '맨 아래인가'를 재는데, 글이 막 늘어난 순간이라 아니라고 보고
//   맨 위 메시지를 붙잡음 → 그 스크롤에 실리태번도 따라 내리기를 멈춰 화면이 앞 답에 남았다.
//   글이 바뀐 즉시(MutationObserver, 다음 화면보다 먼저) 맨 아래로 두면 그 확장도 맨 아래로 보고 같이 내려간다.
// 굴림은 scrollTop 에 값을 넣는 것만 쓴다(부드럽게 굴리기는 안 씀).
const TYPES = new Set(['normal', 'regenerate', 'swipe']);
const AT_BOTTOM = 5;        // 실리태번이 '맨 아래'로 보는 거리(채팅 스크롤 처리와 같은 값)
const HOLD_MS = 3000;       // 끝난 뒤 맨 아래로 다시 내리는 것을 되돌리는 한도. 스크립트 끝의 메시지 지우기가 내린 것이 끝난 뒤 0.95초(PC에서 잼, 휴대폰은 안 잼)
const GESTURES = ['wheel', 'touchmove', 'pointerdown'];
const NAV_KEYS = /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End)$/;

let api = null, chat = null, listeners = [];
let armed = null, hold = null, follow = null;
let jumpedTo = null;   // 우리가 마지막으로 첫머리로 옮겨 둔 scrollTop. 사람이 안 굴려 그대로면 다음 답도 챙김

const atBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < AT_BOTTOM;

function startFollow() {
    stopFollow();
    follow = new MutationObserver(() => { if (!atBottom()) chat.scrollTop = chat.scrollHeight; });
    follow.observe(chat, { childList: true, subtree: true, characterData: true, attributes: true });
}

function stopFollow() { follow?.disconnect(); follow = null; }

// 다른 확장의 조용한 요청(quiet) · 이어 쓰기 · 대신 쓰기는 보지 않음(받던 답의 표시를 덮어쓰지 않게)
function onStarted(type, _opts, dryRun) {
    if (dryRun || !TYPES.has(type)) return;
    endHold();
    const stay = jumpedTo != null && Math.abs(chat.scrollTop - jumpedTo) < AT_BOTTOM;
    jumpedTo = null;
    armed = atBottom() || stay ? { from: api.ctx().chat.length, type } : null;
    startFollow();   // 실리태번도 답 받기를 시작할 때 맨 아래로 내린다(script.js generate 의 scrollLock = false)
}

function disarm() { armed = null; jumpedTo = null; endHold(); stopFollow(); }

function onGesture(e) {
    if (e.type === 'keydown' && (!NAV_KEYS.test(e.key) || e.target?.closest?.('input, textarea, select, [contenteditable]'))) return;
    disarm();
}

// 이번에 받은 답 메시지: 보내기는 시작 뒤 새로 붙은 첫 AI 메시지, 다시 만들기 · 스와이프는 마지막 메시지
function replyOf(run) {
    const list = api.ctx().chat;
    if (run.type !== 'normal') return list[list.length - 1] ?? null;
    for (let i = Math.max(0, run.from); i < list.length; i++) if (!list[i].is_user && !list[i].is_system) return list[i];
    return null;
}

function jump(message) {
    const id = api.ctx().chat.indexOf(message);
    if (id < 0) return;
    const mes = chat.querySelector(`:scope > .mes[mesid="${id}"]`);
    if (!mes) return;
    const top = mes.getBoundingClientRect().top - chat.getBoundingClientRect().top;
    if (top >= 0 && top + mes.offsetHeight <= chat.clientHeight) return;   // 통째로 보임
    chat.scrollTop += top;
    jumpedTo = chat.scrollTop;
}

function endHold() {
    if (!hold) return;
    clearTimeout(hold.timer);
    chat.removeEventListener('scroll', hold.onScroll);
    hold = null;
}

function onEnded() {
    // 답을 아직 받는 중인데 끝 신호가 왔으면(다른 요청의 끝) 기다림
    const p = api.ctx().streamingProcessor;
    if (p && !p.isFinished && !p.isStopped) return;
    stopFollow();
    const run = armed;
    if (!run) return;
    // 실리태번의 맨 아래 내리기는 다음 화면 직전에 돌므로 그 뒤에 옮김.
    // 멈춤을 누르면 끝 신호 바로 뒤에 멈춤 신호가 와서 armed 가 비므로 여기서 걸러짐
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (armed !== run) return;
        armed = null;
        const message = replyOf(run);
        if (!message || chat.querySelector('#curEditTextarea')) return;
        jump(message);
        endHold();
        const onScroll = () => { if (atBottom()) jump(message); };
        hold = { timer: setTimeout(endHold, HOLD_MS), onScroll };
        chat.addEventListener('scroll', onScroll, { passive: true });
    }));
}

export function start(a) {
    api = a;
    chat = document.getElementById('chat');
    if (!chat) return;
    const { eventSource, eventTypes: ev } = a.ctx();
    const on = (name, fn) => { if (ev[name]) { eventSource.on(ev[name], fn); listeners.push([ev[name], fn]); } };
    on('GENERATION_STARTED', onStarted);
    on('GENERATION_ENDED', onEnded);
    on('GENERATION_STOPPED', disarm);
    on('CHAT_CHANGED', disarm);
    for (const g of GESTURES) chat.addEventListener(g, onGesture, { capture: true, passive: true });
    document.addEventListener('keydown', onGesture, { capture: true, passive: true });
}

export function stop() {
    const { eventSource } = api.ctx();
    for (const [n, fn] of listeners) eventSource.removeListener?.(n, fn);
    listeners = [];
    for (const g of GESTURES) chat?.removeEventListener(g, onGesture, true);
    document.removeEventListener('keydown', onGesture, true);
    disarm();
}
