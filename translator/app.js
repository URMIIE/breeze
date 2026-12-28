// 새 번역기가 시작하는 곳. 부분들을 묶는다: 저장(store/hands.js), 일 줄(job), 메시지 버튼과 보기 방식(ui/message), 패널과 아래 한 줄(ui/panel).
// 저장하는 손은 여기서 한 번 만들어 번역 일과 화면에 넘겨준다(화면은 저장에 직접 닿지 않는다).
// 여기에는 시작, 실리태번 이벤트 잇기, 메시지 버튼만 둔다. 번역은 job/translate-flow.js, 다시 그리기는 job/redraw.js,
// 진행 표시는 job/progress-display.js, 메시지 바뀜은 job/message-updates.js, 다시 번역은 job/redo-link.js, 뺄 글 규칙은 rules/message-rules.js.
// features/translator.js 가 불러온다.

import { createQueue } from './job/queue.js';
import { createGuards } from './job/guard.js';
import { createTranslateFlow } from './job/translate-flow.js';
import { createRedoLink } from './job/redo-link.js';
import { createProgressDisplay } from './job/progress-display.js';
import { createClear } from './job/clear.js';
import { remembered, offerPrior } from './job/engine.js';
import { prepare, translateOnce, refusalFilter } from './job/run.js';
import { priorFor } from './store/edited.js';
import { prefillSender } from './send/prefill.js';
import { createRedraw } from './job/redraw.js';
import { createMessageUpdates } from './job/message-updates.js';
import { createBooking } from './job/reply-booking.js';
import { createOtherTranslatorGuards } from './job/other-translators.js';
import { linkBatch } from './job/batch-link.js';
import { createLater } from './store/later.js';
import { holdAvailable } from './send/held.js';
import { createHands } from './store/hands.js';
import { viewOf, showOriginal, showTranslation, detach } from './store/message.js';
import { install as installWordReplacements } from './store/word-replacements.js';
import { createMessageRules } from './rules/message-rules.js';
import { mountButtons } from './ui/message/buttons.js';
import { mountShow } from './ui/message/show.js';
import { install as installUnderscore } from './ui/message/underscore.js';
import * as bar from './ui/panel/progress.js';
import * as panels from './ui/panel/open.js';
import { createPlace } from '../lib/keep-place.js';
import { onChatAdded } from '../lib/chat-added.js';
import { getStringHash } from '/scripts/utils.js';
import { getRegexScripts } from '/scripts/extensions/regex/engine.js';

const context = () => SillyTavern.getContext();
const store = createHands(context);
const { layers, memory } = store;
const queue = createQueue();
const guards = createGuards(context);
let ui = null, show = null;
let screen = null;   // 상태창 번역(screen/start.js startScreen 이 내준 것). 켜지 못했으면 null
let api = null;   // 번역 끝 이벤트(api.js). 켠 뒤에 채운다
const later = createLater();   // 다른 채팅에 있는 동안 받아, 그 채팅을 열면 붙일 답(store/later.js)
const regexScripts = () => getRegexScripts({ allowedOnly: true });   // 지금 켜진 화면용 정규식 목록

const NOTICE_MS = 3500;   // 알림이 떠 있는 시간
const notice = (text, kind = 'info') => globalThis.toastr?.[kind]?.(text, '', { timeOut: NOTICE_MS });

function loadStyle() {
    for (const [id, path] of [['btr-style', './style.css'], ['btr-view-style', './ui/message/view.css'], ['btr-edit-style', './ui/message/edit.css']]) {
        if (document.getElementById(id)) continue;
        document.head.append(Object.assign(document.createElement('link'), { id, rel: 'stylesheet', href: new URL(path, import.meta.url).href }));
    }
}

// ── 맨 앞 버튼의 상태 ──

function stateOf(id) {
    const message = context().chat?.[id];
    if (!message) return 'none';
    if (queue.find(message) || booking.has(message)) return 'busy';
    return viewOf(message);
}

// ── 뺄 글 규칙과 다시 그리기(rules/message-rules.js, job/redraw.js) ──

const rules = createMessageRules({ context, regexScripts });
const { scriptsFor, skipRulesFor, sourceOf } = rules;
const redraw = createRedraw({ context, layers, ui: () => ui, show: () => show, guardOthers: () => others.guard() });
const { paintMessage, paintAll, redrawMessage, sourceEditingNow, readView } = redraw;

// ── 답이 써지는 중에 누른 번역과 새 답 자동 번역(job/reply-booking.js) ──

const booking = createBooking({ context, queue, translate: message => translate(message), paint: id => paintMessage(id), notice });
const writing = (id, message) => booking.writing(id, message);

/** 함께 켠 다른 번역 확장 감싸기와 지워진 우리 번역 되살리기(job/other-translators.js) */
const others = createOtherTranslatorGuards({ context, hash: getStringHash, sourceOf: message => sourceOf(message), redraw: id => redrawMessage(id) });

/** 메시지가 바뀌었다는 이벤트와 실리태번 메시지 수정(job/message-updates.js) */
const updates = createMessageUpdates({ context, queue, hash: getStringHash, sourceOf, skipRulesFor, paintMessage, redrawMessage, redrawReasoning: redraw.redrawReasoning });

// ── 번역(job/translate-flow.js) ──

const flow = createTranslateFlow({
    context, layers, memory, queue, guards, later, rules, booking, hash: getStringHash, regexScripts,
    screen: () => screen, batch: () => batch, writing, drawPlaced: redraw.drawPlaced,
    noteShown: updates.noteShown, redrawMessage, signalCached: id => api?.signalCached(context(), id),
});
const { translate, planFor, serverResumeOn, resumer, forgetMemory, rememberEdit, attachReturned } = flow;

/**
 * 채팅 칸만 스크롤한다(scrollIntoView 는 채팅을 감싼 칸까지 스크롤해 화면이 밀린다).
 * 아직 안 받은 첫 문단(live.js 의 btr-live-wait)이 그려져 있으면 그 문단으로 가고, 그 문단 머리가 이미 채팅 칸 안에 보이면 스크롤하지 않는다.
 * 그런 문단이 없으면 답 머리로 간다.
 */
function scrollChatTo(mes) {
    if (!mes) return;
    const chat = document.getElementById('chat'), box = chat.getBoundingClientRect();
    const wait = mes.querySelector('.btr-live-wait');
    const top = (wait ?? mes).getBoundingClientRect().top;
    if (wait && top >= box.top && top < box.bottom) return;
    chat.scrollTo({ top: chat.scrollTop + top - box.top, behavior: 'smooth' });
}

function jumpTo(job) {
    const id = job.guard.index();
    scrollChatTo(document.querySelector(`#chat > .mes[mesid="${id}"]`));
}

// ── 진행 표시(job/progress-display.js) ──

const progress = createProgressDisplay({
    queue, bar, notice, translate: message => translate(message), openRedoPanel: (message, again) => panels.openRedo(message, { again }),
    batch: () => batch, batchShown: () => batchShown(), jumpTo, noteShown: updates.noteShown,
    attachReturned: () => attachReturned(), paintMessage, paintAll,
});

// ── 채팅 전부 번역 ──

/** 채팅 전부 번역과 이어 받기 셈(job/batch-link.js) */
const { batch, shown: batchShown } = linkBatch({
    context, queue, translate: (message, pin) => translate(message, pin), pin: flow.pinOpenChat,
    gather: flow.gathered, prepare: planFor, known: remembered, using: flow.usingNow,
    resumeOn: serverResumeOn, releaseResume: () => resumer.release(),
    showRunning: shown => bar.showRunning(shown),
    jumpTo: message => scrollChatTo(document.querySelector(`#chat > .mes[mesid="${context().chat.indexOf(message)}"]`)),
    onEnded: progress.batchEnded,
});

// ── 다시 번역(job/redo-link.js) ──

const redo = createRedoLink({
    context, layers, queue, guards, notice, hash: getStringHash, planFor, gathered: flow.gathered, saveSpeech: flow.saveSpeech,
    spacersFor: rules.spacersFor, redrawMessage, paintAll, openPanel: (message, options) => panels.openRedo(message, options),
});

// ── 버튼 ──

let swapPlace = null;   // 원문과 번역을 바꿀 때 읽던 자리 지키기(lib/keep-place.js). 처음 바꿀 때 만든다

/** 원문과 번역 바꾸기: 요청을 보내지 않는다 */
function swap(id, message) {
    if (sourceEditingNow(id)) { notice('메시지 수정을 먼저 끝내 주세요.'); return; }
    // 번역 수정 창이 열린 채 바꾸면 본문이 가려져 있어 바뀐 것도 안 보이고, 저장할 때 '그사이 메시지가 바뀌어서' 고친 글이 버려진다
    if (show?.editingId() === id) { notice('번역 수정을 먼저 끝내 주세요.'); return; }
    const done = viewOf(message) === 'shown' ? showOriginal(message, sourceOf(message)) : showTranslation(message);
    if (!done) return;
    // 본문을 통째로 다시 그려 높이가 바뀌고 코드 블록은 그 뒤에 늦게 커진다: 화면 맨 위 문단이 같은 자리에 있게 맞춘다
    swapPlace ??= createPlace(document.getElementById('chat'));
    const from = swapPlace.capture();
    redrawMessage(id, message);
    if (from) swapPlace.restore(from);
}

function pressFirst(id) {
    const message = context().chat?.[id];
    if (!message) return;
    // 번역하는 중이면 멈추기만 한다. 곧바로 다시 요청하지 않는다(끊은 요청을 공급자가 처리 중이면 두 번 청구된다)
    if (queue.stop(message)) return;
    if (booking.has(message)) { booking.release(message); notice('번역 예약을 취소했어요.'); return; }
    if (writing(id, message)) { booking.book(id, message); return; }
    if (viewOf(message) !== 'none') { swap(id, message); return; }
    translate(message);
}

async function erase(id) {
    const c = context(), message = c.chat?.[id];
    if (!message) return;
    if (queue.find(message)) { notice('번역하는 중에는 지울 수 없어요.'); return; }
    if (viewOf(message) === 'none') { notice('지울 번역이 없어요.'); return; }
    if (show && !(await show.mayLeave())) return;
    show?.closeEdit();
    await forgetMemory(message);
    detach(message);
    redrawMessage(id, message);
    await c.saveChat();
}

/** 이 채팅 번역 모두 지우기(job/clear.js). 번역 기억은 그대로 둔다: 설정 패널의 '이 채팅 것 비우기'가 따로 있다 */
const clearAll = createClear({
    chat: () => context().chat,
    busy: () => queue.size() > 0 || Boolean(batch.running()) || booking.any(),
    redraw: redraw.redrawCleared,
    save: () => context().saveChat(),
});

// ── 보기 방식과 수정 화면 ──

// 원문 칸에 살려 둘 글자 꾸밈 태그(굵게, 기울임, 밑줄, 인용, 줄바꿈). 그 밖의 태그는 글자만 남긴다
const TEXT_TAGS = ['b', 'strong', 'i', 'em', 'u', 's', 'q', 'br', 'span'];
const cleanHtml = html => globalThis.SillyTavern?.libs?.DOMPurify?.sanitize(html, { ALLOWED_TAGS: TEXT_TAGS, ALLOWED_ATTR: [] }) ?? '';

function mountMessages() {
    ui = mountButtons({ stateOf, on: { first: pressFirst, edit: id => show.edit(id), erase, settings: () => panels.openSettings() } });
    show = mountShow({
        context, guards, scripts: scriptsFor, clean: cleanHtml,
        view: redraw.view,
        hold: skipRulesFor, hash: getStringHash,
        busy: message => Boolean(queue.find(message)),
        blocksOf: id => screen?.shownBlocks(id) ?? null, redraw: id => screen?.redraw(id),
        onRedo: redo.openRedo, onErase: forgetMemory, onEdited: rememberEdit,
        onSaved: id => ui.paint(document.querySelector(`#chat > .mes[mesid="${id}"]`)),
    });
}

// ── 실리태번 이벤트 ──

/** 쓰는 곳 셋을 다 읽은 뒤: 보기 설정을 읽고 메시지들을 다시 그린다 */
const showAgain = () => { readView(); paintAll(); };
/**
 * 코드 블록 안의 글을 번역이나 원문으로 바꿨을 때: 스크립트가 제 자료를 읽어 그린 화면(iframe)은 조각을 바꿔도 화면 글이 그대로다.
 * iframe 이 든 메시지만 다시 그린다(그려질 때 고른 쪽으로 나온다)
 */
function redrawFrames(was, now) {
    const side = view => (view?.main === 'src' && view?.html === 'src' ? 'src' : 'tr');
    if (side(was) === side(now)) return;
    const ids = new Set([...document.querySelectorAll('#chat > .mes[mesid] .mes_text iframe')].map(frame => Number(frame.closest('.mes').getAttribute('mesid'))));
    for (const id of ids) redrawMessage(id);
}

/**
 * 번역이 붙은 메시지가 채팅에 들어오는 순간(화면에 나가기 전) 그 메시지의 버튼과 보기 방식을 그린다.
 * 실리태번은 채팅을 열거나 앞 메시지를 더 불러올 때 메시지를 먼저 다 그려 놓고, 한참 뒤에야 다른 확장들을 하나씩 기다리며 알린다:
 * 알림을 기다리면 그동안 번역이 안 보였다. 뒤에 오는 알림에서는 그대로인 것을 건너뛴다(ui/message/view.js fresh)
 */
function onMessagesAdded(records) {
    const { chat } = context(), ids = [];
    for (const { target, addedNodes } of records) {
        if (target.id !== 'chat') continue;
        for (const node of addedNodes) {
            if (!node.isConnected || !node.classList?.contains('mes')) continue;
            const id = Number(node.getAttribute('mesid'));
            if (chat?.[id] && viewOf(chat[id]) === 'shown') ids.push(id);
        }
    }
    if (!ids.length) return;
    readView();   // 채팅을 막 연 때면 그 채팅의 보기 설정으로
    ids.forEach(paintMessage);
    show?.flush();
}

/**
 * 채팅이 바뀌면 다른 확장들보다 먼저 한 번 그린다: 실리태번은 채팅이 바뀐 알림의 처리기를 하나씩 끝날 때까지 기다리며 돌려서,
 * 뒤에 서면 앞 처리기들이 다 끝나고 캐릭터 파일까지 받은 뒤에야 원문 칸이 붙었다.
 * 보기 설정은 캐릭터 파일을 받기 전 값으로 읽는다. 원래 자리(onChatChanged)에서 파일을 받은 뒤 한 번 더 부르지만,
 * 붙인 칸이 그대로면 건너뛰고(ui/message/view.js fresh) 그 사이 지워졌거나 보기가 바뀌었을 때만 다시 그린다.
 */
function onChatChangedFirst() {
    show?.closeEdit();
    showAgain();
}

function onChatChanged() {
    show?.closeEdit();
    others.guard();
    try { others.heal(); } catch (error) { console.warn('[번역] 지워진 번역을 되살리지 못했어요', error); }
    // 쓰는 곳 셋(이 채팅의 보기 설정)을 다 읽은 뒤에 보기 방식을 그린다
    layers.ready().then(showAgain);
    // 이 채팅에 남은 옛 상태창 번역을 캐릭터의 기록에 보태고(없는 줄만, 채팅 파일은 저장하지 않는다) 상태창 번역이 바로 쓰게 넘긴다
    store.takeChat().then(added => added && screen?.takeChat()).catch(error => console.warn('[번역] 이 채팅의 옛 상태창 번역을 받아 오지 못했어요', error));
    if (!guards.chatChanged()) return;
    booking.unbook();
    // 번역은 다른 채팅으로 가도 계속 받는다: 진행 표시와 멈추기 버튼을 그대로 둔다
    if (!batch.running() && !queue.size()) bar.hide();
    else if (queue.running()?.guard?.away?.()) notice('번역은 계속되고 있어요. 그 채팅을 다시 열면 번역이 보여요. 멈추려면 \'멈추기\'를 눌러 주세요.');
    attachReturned();
    resumer.run();   // 새로고침 전에 이 채팅에서 받던 번역(번역 이어 받기)
}

function listen() {
    const { eventSource, eventTypes } = context();
    const repaint = id => paintMessage(Number(id));
    onChatAdded(onMessagesAdded);
    if (eventSource.makeFirst) eventSource.makeFirst(eventTypes.CHAT_CHANGED, onChatChangedFirst);
    eventSource.on(eventTypes.CHAT_CHANGED, onChatChanged);
    eventSource.on(eventTypes.MESSAGE_EDITED, id => { guards.messageChanged(id); repaint(id); });
    // 스와이프로 넘긴 것은 번역을 끊지 않는다: 번역하던 스와이프의 글이 그대로인지는 붙잡은 쪽이 스스로 본다(job/guard.js otherSwipe)
    eventSource.on(eventTypes.MESSAGE_SWIPED, id => { if (show?.editingId() === Number(id)) show.closeEdit({ back: false }); repaint(id); });
    eventSource.on(eventTypes.MESSAGE_UPDATED, id => { updates.onMessageUpdated(id); repaint(id); });
    for (const type of [eventTypes.MESSAGE_REASONING_EDITED, eventTypes.MESSAGE_REASONING_DELETED]) if (type) eventSource.on(type, updates.onReasoningChanged);
    eventSource.on(eventTypes.STREAM_TOKEN_RECEIVED, booking.onStreamToken);
    eventSource.on(eventTypes.MESSAGE_RECEIVED, booking.onReplyReceived);
    others.guard();
    // 이어 쓰기는 글이 늘어도 MESSAGE_UPDATED 를 내지 않는다: 여기서 원문이 바뀐 것으로 다뤄야 옛 번역이 다 된 번역처럼 남지 않는다
    const CONTINUED = new Set(['continue', 'append', 'appendFinal']);
    for (const type of [eventTypes.CHARACTER_MESSAGE_RENDERED, eventTypes.USER_MESSAGE_RENDERED]) eventSource.on(type, (id, how) => { updates.dropStaleReasoning(id); if (CONTINUED.has(how)) updates.onMessageUpdated(id); repaint(id); });
    // 메시지를 지우면 번호가 밀린다: 열어 둔 번역 수정 창이 다른 메시지 칸에 그려지지 않게 닫는다
    eventSource.on(eventTypes.MESSAGE_DELETED, () => { show?.closeEdit({ back: false }); paintAll(); });
    eventSource.on(eventTypes.MORE_MESSAGES_LOADED, paintAll);
    // 답을 멈추면 예약한 번역도 푼다. 다른 확장이 자기 생성을 멈춘 것은 걸러낸다(job/reply-booking.js)
    eventSource.on(eventTypes.GENERATION_STOPPED, booking.onGenerationStopped);
    eventSource.on(eventTypes.GENERATION_STARTED, booking.onGenerationStarted);
    eventSource.on(eventTypes.GENERATION_ENDED, updates.dropAllStaleReasoning);
    // 실리태번 메시지 수정(연필)에 들어가는 것: 잡는 단계에서 번호만 적는다(job/message-updates.js onMessageUpdated 가 읽는다)
    document.getElementById('chat')?.addEventListener('click', event => {
        const mes = event.target.closest?.('.mes_edit') && event.target.closest('.mes');
        if (mes) updates.editStarted(Number(mes.getAttribute('mesid')));
        // 수정 취소: 실리태번은 원문을 그려 놓는다. 번역이 붙은 답이면 번역 보기로 다시 그린다(수정 중에 도착한 번역도 여기서 보인다)
        const cancelled = event.target.closest?.('.mes_edit_cancel') && event.target.closest('.mes');
        if (cancelled) {
            const id = Number(cancelled.getAttribute('mesid'));
            setTimeout(() => updates.editCancelled(id), 0);
        }
    }, true);
    // 캐릭터 이름을 바꾸면 캐릭터 파일 이름이 바뀐다: 그 이름으로 묶인 번역 자료를 새 이름으로도 적는다(다 적은 뒤에 실리태번이 새 이름으로 다시 연다)
    if (eventTypes.CHARACTER_RENAMED) eventSource.on(eventTypes.CHARACTER_RENAMED, (from, to) => store.renamed(String(from ?? ''), String(to ?? '')));
}

/** 내 글 번역(보낼 때 번역해 보내기, 입력창 옆 버튼으로 입력창 글 번역: ui/input/start.js)을 켠다. 못 켜도 답 번역은 돈다 */
function startInput() {
    import('./ui/input/start.js')
        .then(input => input.install({ context, guards, layers, translate, hash: getStringHash }))
        .catch(error => console.warn('[번역] 내 글 번역을 켜지 못했어요', error));
}

async function start() {
    loadStyle();
    store.startFromOrigin();   // 원작 확장의 설정만 있는 설치본이면 그 설정으로 시작한다(store/migrate.js)
    installWordReplacements(context());   // 번역문에서 바꿀 낱말 목록을 번역문 붙이는 길에 잇는다(store/word-replacements.js). 목록은 쓸 때마다 설정에서 읽는다
    installUnderscore(context);   // 번역문의 낱말 사이 밑줄을 글자로 보이기(ui/message/underscore.js)
    panels.usePanels({ layers, memory, status: store.status, books: store.books, batch, redo: redo.redoFor, clearAll, onView: () => { const was = redraw.view(); readView(); show?.refresh(); screen?.showSide?.(); redrawFrames(was, redraw.view()); } });
    mountMessages();
    queue.listen(progress.onQueue);
    import('./api.js').then(module => { api = module; api.start({ queue, context, layers, inBatch: () => Boolean(batch.running()), holdFor: skipRulesFor }); import('./ui/message/jump-top.js').then(m => m.startJumpTop({ context, wait: module.waitScreen }), error => console.warn('[번역] 번역 끝나면 첫 줄로를 켜지 못했어요', error)); }, error => console.warn('[번역] 번역 끝 신호를 켜지 못했어요', error));   // 다른 기능이 듣는 번역 끝 이벤트(api.js). 못 켜도 번역은 돈다
    import('./screen/start.js').then(module => { screen = module.startScreen({ queue, context, layers, status: store.status }); }, error => console.warn('[번역] 상태창 번역을 켜지 못했어요', error));   // 상태창 번역과 카드 한글 글꼴(screen/start.js). 못 켜도 본문 번역은 돈다
    import('./ui/rename.js').then(rename => rename.startRename({ context, hash: getStringHash, hold: skipRulesFor }), error => console.warn('[번역] 채팅 기록 이름 바꾸기를 켜지 못했어요', error));   // 채팅 글 속 이름 바꾸기(ui/rename.js). 못 켜도 번역은 돈다
    import('./screen/held.js').then(held => held.startHeld({ context, viewOf }), error => console.warn('[번역] 스크립트가 그리는 덩이 번역을 켜지 못했어요', error));   // 프리셋 스크립트가 원문에서 그리는 덩어리를 번역 보기에서도(screen/held.js)
    import('./store/mirror.js').then(mirror => mirror.mirrorStyles(layers, context), error => console.warn('[번역] 옛 자리에 말투를 같이 적는 것을 켜지 못했어요', error));   // 사람의 말투를 옛 자리에도 같이 적기(store/mirror.js)
    startInput();
    listen();
    layers.ready().then(showAgain);
    attachReturned();   // 새로고침 전에 다른 채팅에 있는 동안 받아 둔 번역
    if (serverResumeOn()) { holdAvailable(); resumer.run(); }   // 번역 이어 받기: 서버에 물어 두고, 이미 열린 채팅이면 다시 붙는다
    console.info('[번역] 새 번역기를 켰어요');
}

/**
 * 번역 설정 첫 화면을 넘겨받은 칸에 그린다(breeze 설정 창의 번역 칸, 확장 창의 '번역' 줄).
 * 떠 있는 패널을 열지 않고 그 자리에서 고친다. 칸이 화면에 보일 때 그린다(ui/panel/open.js mountInline).
 * @param {HTMLElement} host  @returns {{ close(): void }}
 */
export function fillOptions(host) {
    return panels.mountInline(host);
}

/**
 * 밖의 기능이 그 답의 번역을 다시 시작한다(문단 재생성이 고친 문단을 넣은 뒤).
 * 번역 버튼과 같은 길이라, 원문이 바뀐 답이면 글이 그대로인 문단은 붙어 있던 번역을 쓰고 바뀐 문단만 보낸다(store/edited.js priorFor).
 * @returns {boolean} 줄에 세웠으면 true(이미 번역하는 중이면 false)
 */
export function translateAgain(message) {
    if (!message || queue.find(message)) return false;
    translate(message);
    return true;
}

/**
 * 밖의 기능이 그 답을 다른 글(mes)로 바꾼 모습의 번역을 미리 받는다(문단 재생성이 받은 새 문단을 넣기 전에 보일 때).
 * 답에 붙이지 않고 돌려준다. 번역 버튼과 같은 재료(프롬프트, 사람, 용어, 내 규칙, 번역 기억)를 쓰고,
 * 글이 그대로인 문단은 지금 붙은 번역을 쓰고(store/edited.js priorFor) 바뀐 문단만 보낸다.
 * @param {object} message 지금 답  @param {string} mes 바꾼 글
 * @param {{ profileId?: string, signal?: AbortSignal }} [o] profileId: 이번에만 쓸 연결 프로필 id(빈 글이면 번역기 설정대로)
 * @returns {Promise<{ text: string, pairs: object | null, hash: string, failed: number } | null>} 옮길 글이 없으면 null
 */
export async function translateDraft(message, mes, { profileId = '', signal } = {}) {
    await layers.ready();
    const c = context(), picked = flow.gathered();
    const settings = profileId ? { ...picked.settings, profileId, model: '' } : picked.settings;
    const plan = prepare({ context: c, settings, message, picked: { ...picked, settings }, memory, holdFor: skipRulesFor, mes });
    if (!plan) return null;
    offerPrior(plan.hold, priorFor(message, mes, plan.hold));
    const send = refusalFilter(prefillSender(c, settings));
    const out = await translateOnce(plan, { send, signal, notify: () => {}, stallRetries: settings.stallRetries });
    return { text: out.text, pairs: out.pairs, hash: String(getStringHash(plan.original)), failed: out.failed.length };
}

/** 시작이 끝나면 풀리는 약속 */
export const ready = start();