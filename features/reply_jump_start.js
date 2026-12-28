// 답이 끝나면 새 답의 첫머리가 화면에 오게.
// 까닭: 실리태번은 답을 받는 동안(그리고 다 받은 뒤) 채팅을 맨 아래로 내린다. 긴 답은 끝부분만 보여서 첫머리까지 거슬러 올라가 읽어야 한다.
// 하는 일: 답 받기(보내기, 다시 만들기, 스와이프)가 끝나면 새 답 메시지의 첫머리가 화면 위쪽에 오게 한 번 옮긴다.
//          받는 동안 어디를 보고 있었든 옮긴다(다른 메시지를 보고 있어도 받은 답 처음으로.
//          전에는 맨 아래를 보고 있을 때만 옮기고, 화면 1/3 넘게 올려 읽는 중이면 그 자리에 뒀음).
//          메시지가 통째로 보이거나, 멈춤을 눌렀거나, 고치는 칸이 열려 있으면 옮기지 않는다.
//          받는 동안 사람이 채팅을 만지면 맨 아래로 맞추기(follow)만 멈추고, 맨 아래로 돌아오면 다시 맞춘다.
// 답이 끝난 직후 실리태번 · 다른 코드가 맨 아래로 다시 내리면 잠깐 동안은 내릴 때마다 첫머리로 돌린다(사람이 만지거나 새로 보내면 그만).
// 그 사이 스크립트가 앞 메시지를 지우면 메시지 번호가 당겨지므로, 답은 번호가 아니라 채팅 배열의 메시지 자체로 기억한다.
// 답을 받는 동안 사람이 채팅을 만지지 않았으면 글이 바뀔 때마다 바로 맨 아래로 맞춘다(follow).
//   까닭: 다른 확장이 다음 화면 직전에 '맨 아래인가'를 재는데, 글이 막 늘어난 순간이라 아니라고 보고
//   맨 위 메시지를 붙잡음 → 그 스크롤에 실리태번도 따라 내리기를 멈춰 화면이 앞 답에 남았다.
//   글이 바뀐 즉시(MutationObserver, 다음 화면보다 먼저) 맨 아래로 두면 그 확장도 맨 아래로 보고 같이 내려간다.
// 중간 메시지를 다시 받을 때(스와이프, QR 책장의 다시 돌리기): 받는 동안은 본체와 QR 책장이 보던 자리를 지키므로 손대지 않고,
//   다 받으면 그 답의 첫머리로 옮긴다(toFirstLine). 받는 동안 사람이 스크롤했거나 멈췄으면 옮기지 않는다.
// 스크롤은 scrollTop 에 값을 넣는 것만 쓴다(부드러운 스크롤은 안 씀).
// 이어 쓰기: 시작할 때 그 메시지의 글이 어디서 끝났는지(메시지 위에서부터의 높이)를 적어 두고, 끝나면 그 자리가 화면 위쪽에 오게 옮긴다(앞 글 몇 줄은 남김).
//   전에는 이어 쓰기를 보지 않아, 끝나면 맨 아래에 있고 어디서부터 이어졌는지 거슬러 올라가 찾아야 했음. 이어진 글이 통째로 보이면 옮기지 않는다.
// 그룹 채팅에서 여러 캐릭터가 이어서 답하는 한 차례(round): 첫 답의 첫머리에 머문다.
//   전에는 다음 캐릭터가 답하기 시작하면 첫 답 지키기를 풀고 맨 아래로 맞춰서, 첫 답을 읽다가 끌려 내려가고 끝엔 마지막 답의 첫머리만 보였음.
//   사람이 채팅을 만진 차례는 남은 답에 손대지 않고, 답이 붙을 때마다 실리태번이 맨 아래로 내리는 것만 되돌려 읽던 자리에 둔다(stay).
// 다른 길로 붙은 답(스크립트의 /sendas, 백그라운드 답장, 그 밖의 확장): 실리태번이 직접 답을 받지 않으면 위의 시작 · 끝 이벤트가 없다.
//   그래서 채팅 맨 끝에 새 AI 메시지 칸이 생기는 것을 지켜본다(어디서 붙였든 같은 규칙). 생기면 첫머리로 옮기고, 잠깐 동안은 다른 코드가 맨 아래 · 가운데로 옮기면 다시 첫머리로 돌린다.
//   채팅을 열어 통째로 그릴 때(칸이 한꺼번에 여럿 생김)와 실리태번이 답을 받는 중(위의 길이 맡음)은 보지 않는다.
import { eventGroup } from '../lib/events.js';
import { watchScrollRival } from '../lib/scroll-rival.js';
import { restOnce } from '../lib/rest-once.js';
import { getNextMessageId } from '../../../../../script.js';
import { replyShare } from '../lib/reply-share.js';
import { frameTail } from '../lib/frame-tail.js';
import { watchPerson, watchSizes } from '../lib/hold-reply.js';
// 겹침 감지: 첫머리를 지키는 동안(이미 지켜보는 HOLD_MS)만 채팅 칸의 scrollTop 쓰기를 한 겹 거쳐 누가 썼는지 본다(lib/scroll-rival.js).
//   실리태번 자체의 맨 아래 내리기는 지금 되돌리는 대상이라 그대로. 다른 확장이 새 답 첫머리 자리(± AT_BOTTOM)로 옮기면 같은 일 → 쉼,
//   다른 자리로 두 번 넘게 다시 쓰면 되돌림 싸움 → 물러남. 실리태번 안 확장이나 breeze 가 쓴 것은 실리 기본으로 봄

const TYPES = new Set(['normal', 'regenerate', 'swipe']);
const AT_BOTTOM = 5;        // 실리태번이 '맨 아래'로 보는 거리(채팅 스크롤 처리와 같은 값)
const HOLD_MS = 3000;
// 지키는 동안 답 칸이 다시 그려지거나 자라면(답 끝 뒤 실리태번과 다른 확장이 칸을 늦게 다시 그림) 다시 맞추고 지키기를 HOLD_MS 늘림. 늘려도 이 한도까지
// 까닭: 문제 보고에서 본 것: 답 끝 직후 답 칸 높이가 171px(글 16000자)이라 '통째로 보임'으로 보고 안 옮김,
//   그 뒤 칸이 다시 그려져 길어졌는데(MESSAGE_RECEIVED 1.3초, 보낸 말 지운 뒤 다시 그림 1.1초) 3초 지키기가 끝나 맨 아래에 남았음
const HOLD_MAX = 15000;       // 끝난 뒤 맨 아래로 다시 내리는 것을 되돌리는 한도. 스크립트 끝의 메시지 지우기가 내린 것이 끝난 뒤 0.95초(PC에서 잼, 휴대폰은 안 잼)
const KEEP_ABOVE = 72;        // 이어 쓰기 뒤 이어진 곳 위로 남겨 보여 줄 앞 글 높이(세 줄쯤)
const GESTURES = ['wheel', 'touchmove', 'pointerdown'];
const NAV_KEYS = /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/;

let api = null, chat = null, events = null;
let armed = null, hold = null, follow = null;
let midSwipe = null;   // 다시 받는 중인 중간 메시지(사람이 스크롤하면 비움)
let touched = false;   // 받는 동안 사람이 만졌나
let jumpedTo = null;   // 우리가 마지막으로 첫머리로 옮겨 둔 scrollTop(다른 확장의 쓰기가 같은 자리인지 견줌)
let watchWrites = null;
let round = null;      // 그룹 채팅의 한 차례: { first: 첫 답 메시지, touched: 사람이 만졌나, over: 차례가 끝났나 }
let stay = null;       // 사람이 만진 차례에서 읽던 자리 지키기: { spot, watch, onScroll, timer }
let lastGesture = 0, pointerHeld = false;   // 스크롤 막대를 끄는 동안은 누른 채라 이벤트가 더 안 옴
const onPointerUp = () => { pointerHeld = false; lastGesture = Date.now(); };
const resting = restOnce(() => api);
let added = null, openedAt = 0, known = 0, openedChat = null;   // 다른 길로 붙은 답 지켜보기
const OPEN_MS = 8000;       // 채팅을 연 뒤 이 사이에 이미 있던 칸을 채운 답도 새 답으로 챙김(onRendered)

const atBottom = () => chat.scrollHeight - chat.scrollTop - chat.clientHeight < AT_BOTTOM;
const gap = () => Math.round(chat.scrollHeight - chat.scrollTop - chat.clientHeight);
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
    if (dryRun) return;
    if (round?.over) round = null;
    if (type !== 'continue' && !TYPES.has(type)) return;
    // 중간 메시지 스와이프(실리태번이 지난 메시지를 다시 만드는 경우): 답이 맨 끝에 붙지 않으니 맨 아래 따라가기와 첫머리로 옮기기를 모두 안 함
    //   까닭: 문제 보고에서 본 것: 본체의 '보던 자리 지키기'와 맨 아래 따라가기가 답 받는 2분 내내 화면을 오르내림.
    //   원래 실리태번에서는 스와이프 대상이 늘 마지막 메시지라 이 조건에 걸리지 않음
    // QR 책장이 중간 메시지의 QR 답을 다시 돌리는 중(그 답 받기는 normal 로 옴)도 같음: 화면은 qr_shelf/run.js 가 지킴
    if ((type === 'swipe' && getNextMessageId('swipe') !== api.ctx().chat.length - 1) || (type !== 'continue' && replyShare.midRerun)) {
        disarm();
        // QR 책장이 다시 돌리는 것은 답을 그 메시지로 옮긴 뒤 run.js 가 toFirstLine 을 부름
        if (!replyShare.midRerun) midSwipe = api.ctx().chat[getNextMessageId('swipe')] ?? null;
        log('답 받기 시작(중간 메시지 다시 만들기) → 받는 동안 손대지 않음');
        return;
    }
    // 그룹 채팅의 둘째 답부터: 사람이 만진 차례면 손대지 않고, 아니면 첫 답 첫머리를 그대로 지킴(맨 아래로 맞추지 않음)
    if (round?.touched) {
        endHold(); stopFollow();
        armed = { from: api.ctx().chat.length, type, skip: true, noFollow: true };
        return log('답 받기 시작(그룹 다음 답, 사람이 만진 차례) → 손대지 않음');
    }
    const first = round?.first && api.ctx().chat.includes(round.first) ? round.first : null;
    if (first) {
        stopFollow();
        touched = false;
        armed = { from: api.ctx().chat.length, type, keep: first, noFollow: true };
        log('답 받기 시작(그룹 다음 답) → 첫 답 첫머리에 머묾');
        return jumpAndHold(first, '그룹 다음 답', { stay: () => !!armed?.keep });
    }
    // 그룹 차례 안에서 실리태번이 스스로 이어 쓰는 것은 위에서 다음 답과 같게 다룸
    if (type === 'continue') return onContinue();
    endHold();
    touched = false;
    jumpedTo = null;
    armed = { from: api.ctx().chat.length, type };
    log(`답 받기 시작(${type}), 맨 아래에서 ${gap()}px → 끝나면 옮김`);
    startFollow();   // 실리태번도 답 받기를 시작할 때 맨 아래로 내린다(script.js generate 의 scrollLock = false)
}

// 방금 끝난 답 { message, offset, at }. 자동 이어 쓰기는 답이 끝나고 채팅을 저장한 뒤 바로 시작하므로,
// 이 시간 안에 사람이 아무것도 누르지 않았는데 같은 답을 이어 쓰면 자동으로 봄
const AUTO_CONTINUE_MS = 10000;
let lastEnd = null;
function autoContinued(message) {
    if (!api.ctx().powerUserSettings?.auto_continue?.enabled) return false;
    if (lastEnd?.message !== message || lastGesture > lastEnd.at) return false;
    return Date.now() - lastEnd.at < AUTO_CONTINUE_MS;
}

// 이어 쓰기 시작: 마지막 메시지의 글이 지금 끝나는 높이를 적어 둠(끝나면 그 자리로). 맨 아래 따라가기는 실리태번에 맡김
function onContinue() {
    const list = api.ctx().chat, message = list[list.length - 1];
    const mes = message && mesOf(message), body = mes?.querySelector('.mes_text');
    if (!body) return;
    endHold();
    touched = false;
    jumpedTo = null;
    // 답이 짧아 실리태번이 스스로 이어 쓰는 것(자동 이어 쓰기)은 받던 답의 계속이라, 끝나면 그 답을 옮기려던 자리로
    if (autoContinued(message)) {
        armed = { from: list.length, type: 'continue', offset: lastEnd.offset, noFollow: true };
        return log('자동 이어 쓰기 시작 → 끝나면 받던 답의 자리로');
    }
    const end = Math.round(body.getBoundingClientRect().bottom - mes.getBoundingClientRect().top);
    armed = { from: list.length, type: 'continue', offset: Math.max(0, end - KEEP_ABOVE), noFollow: true };
    log(`이어 쓰기 시작, 글 끝 ${end}px → 끝나면 그 자리로`);
}

// 사람이 만진 그룹 차례: 답이 붙을 때 실리태번이 맨 아래로 내린 것(한 번에 멀리, 사람이 방금 옮긴 것이 아님)만 읽던 자리로 되돌림
function startStay() {
    if (stay) return;
    const check = () => {
        if (!stay) return;
        const now = chat.scrollTop;
        // 맨 아래인지는 '맨 아래 가까이'로 봄: 내린 직후 받는 글이 늘어 딱 맨 아래가 아닐 때가 있음
        const byHand = pointerHeld || Date.now() - lastGesture < 400;
        if (!byHand && now - stay.spot > chat.clientHeight / 3 && gap() < chat.clientHeight * 1.5) { chat.scrollTop = stay.spot; log(`만진 차례: 맨 아래로 내려간 것을 읽던 자리로 되돌림(${Math.round(now - stay.spot)}px)`); return; }
        stay.spot = now;
    };
    stay = { spot: chat.scrollTop, watch: new MutationObserver(check), onScroll: check, timer: 0 };
    stay.watch.observe(chat, { childList: true, subtree: true, characterData: true });
    chat.addEventListener('scroll', check, { passive: true });
}
function endStay() {
    if (!stay) return;
    clearTimeout(stay.timer);
    stay.watch.disconnect();
    chat.removeEventListener('scroll', stay.onScroll);
    stay = null;
}

function disarm() { armed = null; midSwipe = null; touched = false; jumpedTo = null; endHold(); stopFollow(); }

function onGesture(e) {
    if (e.type === 'keydown' && (!NAV_KEYS.test(e.key) || e.target?.closest?.('input, textarea, select, [contenteditable]'))) return;
    lastGesture = Date.now();
    if (e.type === 'pointerdown') pointerHeld = true;
    if (stay) stay.spot = chat.scrollTop;
    // 누르기만 한 것은 스크롤이 아님(채팅 칸 자체를 누른 것 = 스크롤 막대)
    if (midSwipe) { if (e.type !== 'pointerdown' || e.target === chat) midSwipe = null; return; }
    // 답을 받는 동안: 맨 아래로 맞추기만 멈춤(끝나면 옮기는 것은 그대로)
    if (!hold && (armed || follow)) {
        if (!touched) log(`만짐(${e.type}) → 맨 아래로 맞추기 멈춤`);
        touched = true;
        stopFollow();
        return;
    }
    if (hold) log(`만져서 그만둠(${e.type})`);
    letGo();
}

/** 사람이 스크롤했으니 지키기를 그만둠 */
function letGo() {
    // 그룹 차례에서 첫 답을 본 뒤 만졌으면 남은 답은 읽던 자리에 둠
    if (round && !round.over && round.first && !round.touched) { round.touched = true; startStay(); }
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

// off: 메시지 위에서부터 이만큼 내려간 자리를 화면 위에 둠(이어 쓰기의 이어진 곳). 0 이면 첫머리
function jump(message, why, off = 0) {
    const mes = mesOf(message);
    if (!mes) return log(`${why}: 답 칸을 못 찾음`);
    const top = mes.getBoundingClientRect().top - chat.getBoundingClientRect().top + off;
    if (!offStart(top, mes.offsetHeight - off, chat.clientHeight)) { if (why !== '되돌림') log(`${why}: 안 옮김(통째로 보이거나 첫머리가 이미 위), 첫머리 ${Math.round(top)}px, 높이 ${mes.offsetHeight - off}, 화면 ${chat.clientHeight}`); return; }
    chat.scrollTop += top;
    jumpedTo = chat.scrollTop;
    hold?.person.settle();
    log(`${why}: ${Math.round(top)}px 옮김 → 첫머리 ${topOf(mes) + off}px, 맨 아래에서 ${gap()}px`);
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

/** 중간 메시지의 답을 다 받은 뒤 그 첫머리로. 옮기기를 맡았으면 true */
function toFirstLine(message) {
    if (resting.on || !mesOf(message) || chat.querySelector('#curEditTextarea')) return false;
    jumpAndHold(message, '중간 답 끝', { steady: true });
    return true;
}

/** steady: 되돌리기를 화면이 그려지기 직전에도 함(본체가 중간 스와이프 끝에 옛 자리를 다시 맞춰, 스크롤 이벤트만 보면 그 자리가 한 번 그려짐)
 *  첫머리로 옮기고, 잠깐 동안 다른 코드가 맨 아래 · 다른 자리로 옮기면 되돌린다(사람이 만지면 disarm 이 그만두게 함) */
function jumpAndHold(message, why, { offset = 0, stay: keepOn = null, steady = false } = {}) {
    if (resting.on) return log(`${why}: 안 옮김(다른 확장이 같은 일을 해서 쉼)`);
    message = shownReply(message);
    jump(message, why, offset);
    endHold();
    watchOthers(message, offset);
    const off = (mes) => { const top = mes.getBoundingClientRect().top - chat.getBoundingClientRect().top + offset; return atBottom() || offStart(top, mes.offsetHeight - offset, chat.clientHeight); };
    const person = watchPerson(chat, () => mesOf(message));
    const onScroll = () => {
        if (!hold) return;
        if (person.check()) { log('사람이 스크롤해서 그만둠'); lastGesture = Date.now(); letGo(); return; }
        const mes = mesOf(message);
        if (mes && off(mes)) jump(message, '되돌림', offset);
    };
    const begun = Date.now();
    // keepOn 이 참인 동안(그룹의 다음 답을 받는 중)은 시간이 다 돼도 지키기를 이어 감
    const done = () => { if (hold && keepOn?.()) { hold.timer = setTimeout(done, 1000); return; } const mes = mesOf(message); log(`지키기 끝(${((Date.now() - begun) / 1000).toFixed(1)}초): 첫머리 ${mes ? topOf(mes) : '?'}px, 맨 아래에서 ${gap()}px`); endHold(); };
    hold = { timer: setTimeout(done, HOLD_MS), onScroll, raf: 0, grow: null, size: null, person };
    replyShare.replyHold = message;   // QR 책장이 메시지를 뺄 때 같은 자리를 지키는 데 씀
    replyShare.replyHoldOffset = offset;
    chat.addEventListener('scroll', onScroll, { passive: true });
    if (steady) {
        hold.tail = frameTail(onScroll);
        const loop = () => { if (!hold) return; hold.tail.poke(); hold.loop = requestAnimationFrame(loop); };
        loop();
    }
    // 답이 다시 그려지거나 답과 그 위의 높이가 바뀜: 다음 화면에 한 번 다시 맞추고 지키기를 늘림(한도 HOLD_MAX)
    const recheck = () => {
        if (!hold) return;
        hold.raf = 0;
        const mes = mesOf(message);
        if (!mes) return;
        hold.size.follow(mes);
        if (off(mes)) jump(message, '다시 그려짐', offset);
        person.settle();
        clearTimeout(hold.timer);
        const left = HOLD_MAX - (Date.now() - begun);
        hold.timer = setTimeout(done, Math.max(0, Math.min(HOLD_MS, left)));
    };
    const later = () => { if (hold && !hold.raf) hold.raf = requestAnimationFrame(recheck); };
    hold.grow = new MutationObserver(later);
    hold.grow.observe(chat, { childList: true, subtree: true });
    hold.size = watchSizes(later);
    hold.size.follow(mesOf(message));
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
    if (id == null || armed || follow || replyShare.midRerun) return;
    const message = api.ctx().chat[id];
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!message || chat.querySelector('#curEditTextarea')) return;
        jumpAndHold(message, '새 칸');
    }));
}

/** 채팅을 연 뒤 이미 있던 마지막 AI 칸을 나중에 채운 답(백그라운드 답장 등): 새 칸이 붙지 않아 onAdded 가 못 봄.
 *  채운 뒤 그려졌다는 이벤트로 잡아 첫머리로 옮기고 지킨다(다른 코드가 가운데 · 맨 아래로 옮겨도 되돌림). */
const chatNow = () => api.ctx().getCurrentChatId?.() ?? null;
/** 채팅이 바뀌었는데 열림 이벤트(CHAT_CHANGED)가 아직 안 왔으면 지금을 연 때로 친다(답 채우기가 열림 이벤트보다 먼저 올 때가 있음) */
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

/** 받는 동안 올려 읽다가 맨 아래로 돌아오면 다시 맨 아래로 맞춤 */
function onChatScroll() {
    if (touched && armed && !armed.noFollow && !hold && !follow && atBottom()) startFollow();
}

function onChatChanged() {
    // 같은 채팅을 막 연 것으로 이미 쳤으면(답 채우기가 먼저 옴) 그때 건 첫머리 지키기는 두고, 연 때도 그대로
    if (chatNow() === openedChat && hold) { armed = null; midSwipe = null; stopFollow(); }
    else { disarm(); openedAt = Date.now(); }
    round = null; endStay();
    openedChat = chatNow();
    known = api.ctx().chat.length;
}

// 지키는 동안 다른 확장이 채팅 칸을 옮기면: 새 답 첫머리 자리면 same, 다른 자리를 두 번 넘게 쓰면 clash
function watchOthers(message, offset = 0) {
    watchWrites?.stop();
    // 그 답 첫머리(이어 쓰기는 이어진 곳)를 맨 위에 두는 scrollTop
    const startOf = (mes) => chat.scrollTop + (mes.getBoundingClientRect().top - chat.getBoundingClientRect().top) + offset;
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
        onSame: (who) => { resting.rest('same', { saw: '답이 끝나면 화면이 이미 새 답 첫 줄로 올라가 있어요.', who }); endHold(); },
        onClash: (who) => { resting.rest('clash', { saw: '답이 끝나고 첫 줄로 올라가는 동안 화면이 다른 곳으로 여러 번 스크롤돼요.', who }); endHold(); },
    });
}

function endHold() {
    watchWrites?.stop(); watchWrites = null;
    replyShare.replyHold = null;
    replyShare.replyHoldOffset = 0;
    if (!hold) return;
    clearTimeout(hold.timer);
    cancelAnimationFrame(hold.raf);
    cancelAnimationFrame(hold.loop);
    hold.tail?.off();
    hold.grow?.disconnect();
    hold.size?.stop();
    hold.person.stop();
    chat.removeEventListener('scroll', hold.onScroll);
    hold = null;
}

function onEnded() {
    // 답을 아직 받는 중인데 끝 이벤트가 왔으면(다른 요청의 끝) 기다림
    const p = api.ctx().streamingProcessor;
    if (p && !p.isFinished && !p.isStopped) { if (armed || follow) log('끝 신호가 왔지만 아직 받는 중 → 기다림'); return; }
    stopFollow();
    if (midSwipe) {
        const message = midSwipe;
        // 멈춤이나 새 요청이 바로 뒤에 오면 midSwipe 가 비므로 두 화면 뒤에 옮김
        requestAnimationFrame(() => requestAnimationFrame(() => { if (midSwipe !== message) return; midSwipe = null; toFirstLine(message); }));
        return;
    }
    const run = armed;
    touched = false;
    if (!run) return;
    // 실리태번의 맨 아래 내리기는 다음 화면 직전에 돌므로 그 뒤에 옮김.
    // 멈춤을 누르면 끝 이벤트 바로 뒤에 멈춤 이벤트가 와서 armed 가 비므로 여기서 걸러짐
    // 답 메시지는 끝 이벤트 때 바로 잡아 둠: 두 화면 뒤에 찾으면 그사이 QR 이 보낸 말을 지워 번호가 당겨져 못 찾았음
    const early = run.keep ? null : replyOf(run);
    if (early) lastEnd = { message: early, offset: run.offset || 0, at: Date.now() };
    // 그룹의 첫 답은 여기서 바로 기억함: 다음 캐릭터의 답 받기가 두 화면이 지나기 전에 시작되면 아래에서 기억할 틈이 없었음
    if (round && !round.first && run.type === 'normal' && early) round.first = early;
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (armed !== run) return log('답 끝: 안 옮김(그사이 멈춤, 새 요청)');
        armed = null;
        if (run.skip) return log('답 끝: 안 옮김(그룹 다음 답, 사람이 만진 차례)');
        const message = run.keep ? (api.ctx().chat.includes(run.keep) ? run.keep : null) : (early && api.ctx().chat.includes(early) ? early : null) ?? replyOf(run);
        if (!message) return log('답 끝: 답 메시지가 아직 없음 → 새 답 칸이 붙으면 옮김');
        if (chat.querySelector('#curEditTextarea')) return log('답 끝: 안 옮김(수정 칸 열림)');
        if (round && !round.first && run.type === 'normal') round.first = message;
        jumpAndHold(message, run.keep ? '그룹 다음 답 끝' : '답 끝', { offset: run.offset || 0, stay: () => !!armed?.keep });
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
    ev.on('GROUP_WRAPPER_STARTED', () => { round = { first: null, touched: false, over: false }; endStay(); });
    // 차례가 끝난 뒤에도 잠깐은 실리태번이 맨 아래로 내려서, 읽던 자리 지키기는 조금 더 둠
    ev.on('GROUP_WRAPPER_FINISHED', () => { if (round) round.over = true; if (stay) stay.timer = setTimeout(endStay, HOLD_MS); });
    // 메시지가 지워지면 본 개수도 줄임: QR 이 보낸 말을 지운 뒤 다시 붙는 답 칸이 '이미 본 번호'로 걸려 새 답으로 안 셌음
    ev.on('MESSAGE_DELETED', () => { known = Math.min(known, api.ctx().chat.length); });
    ev.on('CHARACTER_MESSAGE_RENDERED', onRendered);
    replyShare.toFirstLine = toFirstLine;
    known = a.ctx().chat?.length ?? 0;
    openedChat = a.ctx().getCurrentChatId?.() ?? null;
    added = new MutationObserver(onAdded);
    added.observe(chat, { childList: true });
    chat.addEventListener('scroll', onChatScroll, { passive: true });
    for (const g of GESTURES) chat.addEventListener(g, onGesture, { capture: true, passive: true });
    document.addEventListener('keydown', onGesture, { capture: true, passive: true });
    for (const t of ['pointerup', 'pointercancel']) window.addEventListener(t, onPointerUp, { capture: true, passive: true });
}

export function stop() {
    replyShare.toFirstLine = null;
    events?.off(); events = null;
    for (const g of GESTURES) chat?.removeEventListener(g, onGesture, true);
    document.removeEventListener('keydown', onGesture, true);
    for (const t of ['pointerup', 'pointercancel']) window.removeEventListener(t, onPointerUp, true);
    pointerHeld = false;
    added?.disconnect(); added = null;
    chat?.removeEventListener('scroll', onChatScroll);
    disarm();
    lastEnd = null;
    round = null; endStay();
    resting.reset();
}
