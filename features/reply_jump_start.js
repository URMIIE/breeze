// 답이 끝나면 새 답의 첫머리가 화면에 오게.
// 까닭: 실리태번은 답을 받는 동안(그리고 다 받은 뒤) 채팅을 맨 아래로 내린다. 긴 답은 끝부분만 보여서 첫머리까지 거슬러 올라가 읽어야 한다.
// 하는 일: 답 받기(보내기 · 다시 만들기 · 스와이프)가 시작될 때 채팅이 맨 아래에 있었으면 적어 두고, 답이 끝나면
//          새 답 메시지의 첫머리가 화면 위쪽에 오게 한 번 옮긴다. 메시지가 통째로 보이면 옮기지 않는다.
//          받는 동안 사람이 채팅을 맨 아래에서 화면 1/3 넘게 올렸거나, 멈춤을 눌렀거나, 고치는 칸을 열었으면 손대지 않는다.
//          만지기만 하거나 조금 굴린 것은 그만두지 않는다. 올렸다가 맨 아래로 돌아오면 다시 챙긴다.
//          까닭: 사용자 제보(2026-12-09) '조금만 움직여도 위로 안 가는 것 같다'. 전에는 휠 한 칸 · 탭 한 번에도 그만뒀음
// 답이 끝난 직후 실리태번 · 다른 코드가 맨 아래로 다시 내리면 잠깐 동안은 내릴 때마다 첫머리로 돌린다(사람이 만지거나 새로 보내면 그만).
// 그 사이 스크립트가 앞 메시지를 지우면 메시지 번호가 당겨지므로, 답은 번호가 아니라 채팅 배열의 메시지 자체로 기억한다.
// 답을 받는 동안 사람이 채팅을 만지지 않았으면 글이 바뀔 때마다 바로 맨 아래로 맞춘다(follow).
//   까닭: 다른 확장(예: Name2Avatar)이 다음 화면 직전에 '맨 아래인가'를 재는데, 글이 막 늘어난 순간이라 아니라고 보고
//   맨 위 메시지를 붙잡음 → 그 스크롤에 실리태번도 따라 내리기를 멈춰 화면이 앞 답에 남았다.
//   글이 바뀐 즉시(MutationObserver, 다음 화면보다 먼저) 맨 아래로 두면 그 확장도 맨 아래로 보고 같이 내려간다.
// 굴림은 scrollTop 에 값을 넣는 것만 쓴다(부드럽게 굴리기는 안 씀).
// 다른 길로 붙은 답(스크립트의 /sendas, 백그라운드 답장, 그 밖의 확장): 실리태번이 직접 답을 받지 않으면 위의 시작 · 끝 신호가 없다.
//   그래서 채팅 맨 끝에 새 AI 메시지 칸이 생기는 것을 지켜본다(어디서 붙였든 같은 규칙). 붙기 직전 맨 아래였거나 채팅을 연 지 얼마 안 됐으면
//   첫머리로 옮기고, 잠깐 동안은 다른 코드가 맨 아래 · 가운데로 옮기면 다시 첫머리로 돌린다.
//   채팅을 열어 통째로 그릴 때(칸이 한꺼번에 여럿 생김)와 실리태번이 답을 받는 중(위의 길이 맡음)은 보지 않는다.
import { eventGroup } from '../lib/events.js';
import { watchScrollRival } from '../lib/scroll-rival.js';
import { restOnce } from '../lib/rest-once.js';
// 겹침 감지: 첫머리를 지키는 동안(이미 지켜보는 HOLD_MS)만 채팅 칸의 scrollTop 쓰기를 한 겹 거쳐 누가 썼는지 본다(lib/scroll-rival.js).
//   실리태번 자체의 맨 아래 내리기는 지금 되돌리는 대상이라 그대로. 다른 확장이 새 답 첫머리 자리(± AT_BOTTOM)로 옮기면 같은 일 → 쉼,
//   다른 자리로 두 번 넘게 다시 쓰면 되돌림 싸움 → 물러남. 실리태번 안 확장이나 breeze 가 쓴 것은 실리 기본으로 봄

const TYPES = new Set(['normal', 'regenerate', 'swipe']);
const AT_BOTTOM = 5;        // 실리태번이 '맨 아래'로 보는 거리(채팅 스크롤 처리와 같은 값)
const HOLD_MS = 3000;
// 지키는 동안 답 칸이 다시 그려지거나 자라면(답 끝 뒤 실리태번과 다른 확장이 칸을 늦게 다시 그림) 다시 맞추고 지키기를 HOLD_MS 늘림. 늘려도 이 한도까지
// 까닭: 8000 문제 보고(2026-12-09, 자동사냥): 답 끝 직후 답 칸 높이가 171px(글 16000자)이라 '통째로 보임'으로 보고 안 옮김,
//   그 뒤 칸이 다시 그려져 길어졌는데(MESSAGE_RECEIVED 1.3초, 보낸 말 지운 뒤 다시 그림 1.1초) 3초 지키기가 끝나 맨 아래에 남았음
const HOLD_MAX = 15000;       // 끝난 뒤 맨 아래로 다시 내리는 것을 되돌리는 한도. 스크립트 끝의 메시지 지우기가 내린 것이 끝난 뒤 0.95초(PC에서 잼, 휴대폰은 안 잼)
const GESTURES = ['wheel', 'touchmove', 'pointerdown'];
const NAV_KEYS = /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End)$/;

let api = null, chat = null, events = null;
let armed = null, hold = null, follow = null;
let paused = null, touched = false;   // 받는 동안 사람이 멀리 올려 쉬는 중인 답 받기 · 받는 동안 사람이 만졌나
let jumpedTo = null;
let watchWrites = null;
const resting = restOnce(() => api);
let added = null, wasBottom = true, openedAt = 0, known = 0, openedChat = null;   // 다른 길로 붙은 답 지켜보기
const OPEN_MS = 8000;       // 채팅을 연 뒤 이 사이에 붙은 답은 맨 아래가 아니었어도 챙김(보러 가서 열자마자 붙는 답)   // 우리가 마지막으로 첫머리로 옮겨 둔 scrollTop. 사람이 안 굴려 그대로면 다음 답도 챙김

const atBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < AT_BOTTOM;
const gap = () => Math.round(chat.scrollHeight - chat.scrollTop - chat.clientHeight);
const farUp = () => gap() > chat.clientHeight / 3;   // 맨 아래에서 화면 1/3 넘게 올라가 있음
const topOf = mes => Math.round(mes.getBoundingClientRect().top - chat.getBoundingClientRect().top);
// 왜 옮겼는지 · 안 옮겼는지는 콘솔 디버그에 '[Breeze] 첫 줄로: …'로 남긴다(숫자만, 채팅 글 없음). 문제 보고가 기록 중이면 담는다
const log = (why) => console.debug(`[Breeze] 첫 줄로: ${why}`);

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
    paused = null; touched = false;
    const stay = jumpedTo != null && Math.abs(chat.scrollTop - jumpedTo) < AT_BOTTOM;
    jumpedTo = null;
    armed = atBottom() || stay ? { from: api.ctx().chat.length, type } : null;
    log(`답 받기 시작(${type}), 맨 아래에서 ${gap()}px${stay ? ', 앞 답 첫머리에 둔 그대로' : ''} → ${armed ? '끝나면 옮김' : '안 옮김(맨 아래가 아님)'}`);
    startFollow();   // 실리태번도 답 받기를 시작할 때 맨 아래로 내린다(script.js generate 의 scrollLock = false)
}

// 답 끝 신호 때 답 메시지가 아직 없었음(스크립트가 답을 뒤에 붙임, 백그라운드 답장): 이 시각까지 붙는 새 답 칸은 맨 아래가 아니었어도 챙김
let lateUntil = 0;
const LATE_MS = 120000;
function disarm() { armed = null; paused = null; touched = false; jumpedTo = null; lateUntil = 0; endHold(); stopFollow(); }

function onGesture(e) {
    if (e.type === 'keydown' && (!NAV_KEYS.test(e.key) || e.target?.closest?.('input, textarea, select, [contenteditable]'))) return;
    // 답을 받는 동안: 만지기만으로는 그만두지 않음. 맨 아래로 맞추기만 멈추고, 얼마나 올렸는지는 onChatScroll 이 봄
    if (!hold && (armed || paused || follow)) {
        if (!touched) log(`만짐(${e.type}) → 화면 1/3 넘게 올리면 그만둠`);
        touched = true;
        stopFollow();
        return;
    }
    if (armed || hold || follow) log(`만져서 그만둠(${e.type})`);
    disarm();
}

// 이번에 받은 답 메시지: 보내기는 시작 뒤 새로 붙은 첫 AI 메시지, 다시 만들기 · 스와이프는 마지막 메시지
function replyOf(run) {
    const list = api.ctx().chat;
    if (run.type !== 'normal') return list[list.length - 1] ?? null;
    for (let i = Math.max(0, run.from); i < list.length; i++) if (!list[i].is_user && !list[i].is_system) return list[i];
    return null;
}

function mesOf(message) {
    const id = api.ctx().chat.indexOf(message);
    return id < 0 ? null : chat.querySelector(`:scope > .mes[mesid="${id}"]`);
}

/** 첫머리로 옮길 만큼 어긋났나: 통째로 보이면 아니고, 화면보다 긴데 첫머리가 화면 위에 붙어 있지 않으면 그렇다 */
function offStart(top, height, view) {
    if (top >= 0 && top + height <= view) return false;
    return Math.abs(top) >= AT_BOTTOM;
}

function jump(message, why) {
    const mes = mesOf(message);
    if (!mes) return log(`${why}: 답 칸을 못 찾음`);
    const top = mes.getBoundingClientRect().top - chat.getBoundingClientRect().top;
    if (!offStart(top, mes.offsetHeight, chat.clientHeight)) { if (why !== '되돌림') log(`${why}: 안 옮김(통째로 보이거나 첫머리가 이미 위), 첫머리 ${Math.round(top)}px, 높이 ${mes.offsetHeight}, 화면 ${chat.clientHeight}`); return; }
    chat.scrollTop += top;
    jumpedTo = chat.scrollTop;
    log(`${why}: ${Math.round(top)}px 옮김 → 첫머리 ${topOf(mes)}px, 맨 아래에서 ${gap()}px`);
}

/** QR 책장이 QR 답을 스와이프로 다시 받는 동안은 새 답 칸을 숨기고 그 글을 그 QR 답 칸(마지막 메시지 표시가 붙은 칸)에 옮겨 그린다
 *  (qr_shelf/run.js startSwipeView). 다 받으면 새 답은 그 QR 답의 새 스와이프가 되고 새 칸은 지워진다 → 보이는 그 QR 답을 기준으로 */
function shownReply(message) {
    const mes = mesOf(message);
    if (!mes?.classList.contains('qrs-swipe-hide')) return message;
    const box = chat.querySelector(':scope > .mes.last_mes:not(.qrs-swipe-hide)');
    const id = box ? Number(box.getAttribute('mesid')) : NaN;
    return Number.isInteger(id) ? (api.ctx().chat[id] ?? message) : message;
}

/** 첫머리로 옮기고, 잠깐 동안 다른 코드가 맨 아래 · 다른 자리로 옮기면 되돌린다(사람이 만지면 disarm 이 그만두게 함) */
function jumpAndHold(message, why) {
    if (resting.on) return log(`${why}: 안 옮김(다른 확장이 같은 일을 해서 쉼)`);
    message = shownReply(message);
    jump(message, why);
    endHold();
    watchOthers(message);
    const onScroll = () => {
        const mes = mesOf(message);
        if (!mes) return;
        const top = mes.getBoundingClientRect().top - chat.getBoundingClientRect().top;
        if (atBottom() || offStart(top, mes.offsetHeight, chat.clientHeight)) jump(message, '되돌림');
    };
    const begun = Date.now();
    const done = () => { const mes = mesOf(message); log(`지키기 끝(${((Date.now() - begun) / 1000).toFixed(1)}초): 첫머리 ${mes ? topOf(mes) : '?'}px, 맨 아래에서 ${gap()}px`); endHold(); };
    hold = { timer: setTimeout(done, HOLD_MS), onScroll, raf: 0, grow: null, size: null, sized: null };
    chat.addEventListener('scroll', onScroll, { passive: true });
    // 칸이 다시 그려지거나 자람: 다음 화면에 한 번 다시 맞추고 지키기를 늘림(한도 HOLD_MAX)
    const recheck = () => {
        if (!hold) return;
        hold.raf = 0;
        const mes = mesOf(message);
        if (mes && mes !== hold.sized) { hold.size.disconnect(); hold.size.observe(mes); hold.sized = mes; }
        if (!mes) return;
        const top = mes.getBoundingClientRect().top - chat.getBoundingClientRect().top;
        if (atBottom() || offStart(top, mes.offsetHeight, chat.clientHeight)) jump(message, '다시 그려짐');
        clearTimeout(hold.timer);
        const left = HOLD_MAX - (Date.now() - begun);
        hold.timer = setTimeout(done, Math.max(0, Math.min(HOLD_MS, left)));
    };
    const later = () => { if (hold && !hold.raf) hold.raf = requestAnimationFrame(recheck); };
    hold.grow = new MutationObserver(later);
    hold.grow.observe(chat, { childList: true, subtree: true });
    hold.size = new ResizeObserver(later);
    const mes = mesOf(message);
    if (mes) { hold.size.observe(mes); hold.sized = mes; }
}

/** 칸이 하나 · 둘 붙은 것만 새 답으로 본다(채팅을 열어 통째로 그리면 여럿이 한꺼번에 붙는다) */
function newReplyIn(nodes, chatLength, knownLength) {
    const mes = nodes.filter(n => n.nodeType === 1 && n.classList?.contains('mes'));
    if (!mes.length || mes.length > 2) return null;
    const last = mes[mes.length - 1], id = Number(last.getAttribute('mesid'));
    if (!Number.isInteger(id) || id !== chatLength - 1 || id < knownLength) return null;
    if (last.getAttribute('is_user') === 'true' || last.getAttribute('is_system') === 'true') return null;
    return id;
}

function onAdded(records) {
    const nodes = records.flatMap(r => [...r.addedNodes]);
    const length = api.ctx().chat.length;
    const id = newReplyIn(nodes, length, known);
    if (nodes.some(n => n.classList?.contains('mes'))) known = Math.max(known, length);
    if (id == null || armed || follow) { wasBottom = atBottom(); return; }
    const stay = jumpedTo != null && Math.abs(chat.scrollTop - jumpedTo) < AT_BOTTOM;   // 앞 답 첫머리에 둔 채 그대로면 이 답도 챙김
    const late = Date.now() < lateUntil;
    if (!wasBottom && !stay && !late && Date.now() - openedAt > OPEN_MS) return;
    lateUntil = 0;
    const message = api.ctx().chat[id];
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!message || chat.querySelector('#curEditTextarea')) return;
        jumpAndHold(message, '새 칸');
    }));
}

/** 채팅을 연 뒤 이미 있던 마지막 AI 칸을 나중에 채운 답(백그라운드 답장 등): 새 칸이 붙지 않아 onAdded 가 못 봄.
 *  채운 뒤 그려졌다는 신호로 잡아 첫머리로 옮기고 지킨다(다른 코드가 가운데 · 맨 아래로 옮겨도 되돌림). */
const chatNow = () => api.ctx().getCurrentChatId?.() ?? null;
/** 채팅이 바뀌었는데 열림 신호(CHAT_CHANGED)가 아직 안 왔으면 지금을 연 때로 친다(답 채우기가 열림 신호보다 먼저 올 때가 있음) */
function noteOpen() {
    const id = chatNow();
    if (id === openedChat) return;
    openedChat = id;
    openedAt = Date.now();
    known = api.ctx().chat.length;
}

function onRendered(id, type) {
    noteOpen();
    if (type === 'first_message' || armed || follow) return;
    if (Date.now() - openedAt > OPEN_MS) return;
    const list = api.ctx().chat;
    if (Number(id) !== list.length - 1) return;
    const message = list[id];
    if (!message || message.is_user || message.is_system) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (chat.querySelector('#curEditTextarea')) return log('채운 답: 안 옮김(수정 칸 열림)');
        jumpAndHold(message, '채운 답');
    }));
}

function onChatScroll() {
    if (!hold) wasBottom = atBottom();
    if (!touched || hold) return;
    if (armed && farUp()) { paused = armed; armed = null; log(`올려 읽는 중(맨 아래에서 ${gap()}px) → 끝나도 안 옮김`); }
    else if (atBottom() && (armed || paused)) {
        if (paused) { armed = paused; paused = null; log('맨 아래로 돌아옴 → 끝나면 옮김'); }
        if (!follow) startFollow();
    }
}

function onChatChanged() {
    // 같은 채팅을 막 연 것으로 이미 쳤으면(답 채우기가 먼저 옴) 그때 건 첫머리 지키기는 두고, 연 때도 그대로
    if (chatNow() === openedChat && hold) { armed = null; stopFollow(); }
    else { disarm(); openedAt = Date.now(); }
    openedChat = chatNow();
    known = api.ctx().chat.length;
    wasBottom = true;
}

// 지키는 동안 다른 확장이 채팅 칸을 옮기면: 새 답 첫머리 자리면 same, 다른 자리를 두 번 넘게 쓰면 clash
function watchOthers(message) {
    watchWrites?.stop();
    // 그 답 첫머리를 맨 위에 두는 scrollTop
    const startOf = (mes) => chat.scrollTop + (mes.getBoundingClientRect().top - chat.getBoundingClientRect().top);
    // 조금만 옮기는 쓰기(제자리 맞추기)는 lib/scroll-rival.js 가 뺌
    watchWrites = watchScrollRival(chat, {
        ms: HOLD_MS,
        spot: () => { const mes = !resting.on && mesOf(message); return mes ? (jumpedTo ?? startOf(mes)) : undefined; },
        aim: (value) => {
            if (typeof value === 'number') return value;
            const mes = mesOf(message);
            if (!mes) return undefined;
            return value instanceof Element ? (mes.contains(value) || value.contains(mes) ? startOf(mes) : NaN) : Number(value?.top);
        },
        close: (v, spot) => Math.abs(v - spot) < AT_BOTTOM + 1,
        onSame: (who) => { resting.rest('same', { saw: '답이 끝난 뒤 다른 확장도 채팅을 새 답 첫머리로 옮겨요', who }); endHold(); },
        onClash: (who) => { resting.rest('clash', { saw: '답이 끝난 뒤 breeze가 새 답 첫머리로 옮기는 동안 다른 확장이 채팅을 다른 자리로 거듭 옮겼어요', who }); endHold(); },
    });
}

function endHold() {
    watchWrites?.stop(); watchWrites = null;
    if (!hold) return;
    clearTimeout(hold.timer);
    cancelAnimationFrame(hold.raf);
    hold.grow?.disconnect();
    hold.size?.disconnect();
    chat.removeEventListener('scroll', hold.onScroll);
    hold = null;
}

function onEnded() {
    // 답을 아직 받는 중인데 끝 신호가 왔으면(다른 요청의 끝) 기다림
    const p = api.ctx().streamingProcessor;
    if (p && !p.isFinished && !p.isStopped) { if (armed || follow) log('끝 신호가 왔지만 아직 받는 중 → 기다림'); return; }
    const ours = Boolean(armed || follow || paused);
    stopFollow();
    const run = armed, wasPaused = paused;
    paused = null; touched = false;
    if (!run) { if (ours) log(wasPaused ? '답 끝: 안 옮김(화면 1/3 넘게 올려 읽는 중)' : '답 끝: 안 옮김(시작 때 맨 아래가 아니었음)'); return; }
    // 실리태번의 맨 아래 내리기는 다음 화면 직전에 돌므로 그 뒤에 옮김.
    // 멈춤을 누르면 끝 신호 바로 뒤에 멈춤 신호가 와서 armed 가 비므로 여기서 걸러짐
    // 답 메시지는 끝 신호 때 바로 잡아 둠: 두 화면 뒤에 찾으면 그사이 QR 이 보낸 말을 지워 번호가 당겨져 못 찾았음(2026-12-09 자동사냥, 8001)
    const early = replyOf(run);
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (armed !== run) return log('답 끝: 안 옮김(그사이 멈춤, 만짐, 새 요청)');
        armed = null;
        const message = (early && api.ctx().chat.includes(early) ? early : null) ?? replyOf(run);
        if (!message) { lateUntil = Date.now() + LATE_MS; return log('답 끝: 답 메시지가 아직 없음 → 새 답 칸이 붙으면 옮김'); }
        if (chat.querySelector('#curEditTextarea')) return log('답 끝: 안 옮김(수정 칸 열림)');
        jumpAndHold(message, '답 끝');
    }));
}

export function start(a) {
    api = a;
    chat = document.getElementById('chat');
    if (!chat) return;
    const ev = events = eventGroup(a.ctx());
    ev.on('GENERATION_STARTED', onStarted);
    ev.on('GENERATION_ENDED', onEnded);
    ev.on('GENERATION_STOPPED', disarm);
    ev.on('CHAT_CHANGED', onChatChanged);
    // 메시지가 지워지면 본 개수도 줄임: QR 이 보낸 말을 지운 뒤 다시 붙는 답 칸이 '이미 본 번호'로 걸려 새 답으로 안 셌음(2026-12-09 자동사냥)
    ev.on('MESSAGE_DELETED', () => { known = Math.min(known, api.ctx().chat.length); });
    ev.on('CHARACTER_MESSAGE_RENDERED', onRendered);
    known = a.ctx().chat?.length ?? 0;
    openedChat = a.ctx().getCurrentChatId?.() ?? null;
    added = new MutationObserver(onAdded);
    added.observe(chat, { childList: true });
    chat.addEventListener('scroll', onChatScroll, { passive: true });
    for (const g of GESTURES) chat.addEventListener(g, onGesture, { capture: true, passive: true });
    document.addEventListener('keydown', onGesture, { capture: true, passive: true });
}

export function stop() {
    events?.off(); events = null;
    for (const g of GESTURES) chat?.removeEventListener(g, onGesture, true);
    document.removeEventListener('keydown', onGesture, true);
    added?.disconnect(); added = null;
    chat?.removeEventListener('scroll', onChatScroll);
    disarm();
    resting.reset();
}
