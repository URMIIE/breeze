// QR 책장(breeze 기능): 책장 창에서 QR 을 고르고 실행. 책장에서 돌린 QR 답은 다음 메시지를 보낼 때 채팅에서 빠져
// 이 채팅의 QR 기록(chat_metadata.qrShelfArchive, 쓴 자리 · 시간 · 번역과 원문)으로 감.
// 실리태번 기본 빠른 답장(Quick Reply) 확장이 켜져 있어야 함(그 QR 바만 숨김).
// 켜고 끄기는 ../features/qr_shelf.js 가 함: init() 으로 켜고, 이벤트 · 명령을 실리태번에 달아서 끄려면 새로고침.
// 이 파일: 켜기(이벤트 달기)와 파일 사이 연결. 본체는 state · data · messages · add-qr · organize · run · drawer · transfer · sheets · archive-panel · chat-decor
import { lateRuns, ctx, S, isGenerating, MODULE, DEFAULTS, LOG, shelfState, shelfHooks } from './state.js';
import { loadApi } from './data.js';
import { boxMessage, mesElement, applyHiddenFlags, foldPending, dropPendingFromPrompt, onDeletedFirst, onDeletedLast, endHold } from './messages.js';
import { healRerunHide, scheduleSettle, SENT_KEY, producing, runOfCtrl, tagFor, watchInputs, watchCommands, watchSwipes, runQr } from './run.js';
import { buildRoot, applyLayout, renderDrawer, openDrawer, closeDrawer, filterItems, tabsFor, renderFavStrip } from './drawer.js';
import { autoImport } from './transfer.js';
import { openSettingsSheet, openSubmenu, openSheet, openTargetSheet, openQuickEdit, deleteQr } from './sheets.js';
import { keepEntryRegex, openPanel } from './archive-panel.js';
import { sentReady, decorateChat, decorateMessage, watchKeptBars } from './chat-decor.js';

// 아래 파일이 shelfHooks 로 부르는 함수들
Object.assign(shelfHooks, { openSubmenu, closeDrawer, decorateChat, keepEntryRegex, runQr, openSheet, openTargetSheet, openPanel, openSettingsSheet, renderDrawer, filterItems, tabsFor, openQuickEdit, deleteQr, renderFavStrip });
export { dropPendingFromPrompt };

// ---------- init ----------
// 기본 빠른 답장 확장은 breeze 보다 늦게 올라올 수 있어 0.5초마다 30초까지 기다림
const QR_WAIT_TRIES = 60, QR_WAIT_MS = 500;
async function waitForQuickReply() {
    for (let i = 0; i < QR_WAIT_TRIES; i++) {
        await loadApi();
        if (shelfState.qrApi?.settings && shelfState.qrApi.listSets) return true;
        await new Promise(r => setTimeout(r, QR_WAIT_MS));
    }
    return false;
}

// 끊긴 QR 뒷정리(settleSent)를 미루는 때: 답이 이미 와 있으면 곧, 채팅을 막 열었으면 답 채우기가 끝날 만큼,
// 어느 실행 것도 아닌 답이 오면 답을 붙이는 쪽의 그리기 · 저장이 끝난 다음
const SETTLE_SOON_MS = 300, SETTLE_OPEN_MS = 2500, SETTLE_ORPHAN_MS = 8000;
// 다음 메시지를 보낸 뒤 자동 치우기: 처음 0.4초 뒤, 생성 중이면 0.5초마다 2분까지 기다림
const ARCHIVE_FIRST_MS = 400, ARCHIVE_TICK_MS = 500, ARCHIVE_TRIES = 240;

/** 책장이 메시지에 붙인 '기록으로' 버튼 */
function onChatClick(e) {
    const b = e.target.closest('.qsp-tobox');
    if (!b) return;
    e.stopPropagation();
    const id = Number(b.closest('.mes')?.getAttribute('mesid'));
    if (Number.isInteger(id)) void boxMessage(id);
}
/** 채팅을 바꿈: 끊긴 실행 정리 예약, 탭 · 자동 치우기 기억 비우기, 책장 다시 붙이고 맞추기, 채팅 꾸밈, 열려 있으면 책장 다시 그림 */
function onChatChanged() {
    healRerunHide();
    scheduleSettle(sentReady() ? SETTLE_SOON_MS : SETTLE_OPEN_MS);
    shelfState.currentTab = null;
    shelfState.needArchive = false;
    buildRoot();
    applyLayout();
    decorateChat();
    if (!document.getElementById('qrs_drawer')?.classList.contains('qrs-hidden')) renderDrawer();
}
// 답이 다 그려진 뒤가 정리하기 안전한 때(그 전에 내 메시지를 지우면 답을 붙이는 쪽이 자리를 놓침)
// 답이 그려진 뒤 곧바로 정리(1.5초는 지워질 때까지 내 메시지가 보여 느려 보였음)
function onCharacterRendered() {
    if (!shelfState.busy && !lateRuns.size && ctx().chat.some(x => x?.extra?.[SENT_KEY])) scheduleSettle(SETTLE_SOON_MS);
}
// 깜빡임 없이 바로 숨김(decorateChat 은 조금 뒤에 돎)
function onUserRendered(id) {
    if (ctx().chat[Number(id)]?._qrsSent) mesElement(Number(id))?.classList.add('qrs-sent-hide');
}
/** 답을 받는 순간(기억 확장보다 먼저): 어느 실행의 답인지 적고, 곁가지 QR 답이면 기억에서 숨김 */
function onReceivedFirst(id) {
    const idx = Number(id);
    // 답을 만드는 명령(/sendas · /trigger)이 도는 중이면 그 명령을 돌린 실행의 답
    let r = producing.length ? runOfCtrl(producing[producing.length - 1]) : null;
    // 제어기를 못 잡은 실행: 뒤로 넘어간 것은 명령이 만든 답만, 도는 중인 것은 그동안 온 답
    if (!r && producing.length) r = [...lateRuns].find(x => !x.ctrl) ?? null;
    if (!r && !producing.length && shelfState.busy && shelfState.curRun && !shelfState.curRun.ctrl) r = shelfState.curRun;
    // 실행 전부터 있던 자리(뒤에서 채워진 옛 답) · 다른 채팅은 이 실행 것이 아님
    if (r && (idx < (r.start ?? 0) || ctx().getCurrentChatId() !== r.chatId)) r = null;
    // 어느 실행 것도 아닌 답: 실행이 끊긴 뒤(채팅을 닫았다 다시 연 뒤) 온 답이면 조금 뒤에 정리(답을 붙이는 쪽의 그리기 · 저장이 끝난 다음)
    if (!r) { if (!shelfState.busy && ctx().chat.some(x => x?.extra?.[SENT_KEY])) scheduleSettle(SETTLE_ORPHAN_MS); return; }
    const m = ctx().chat[idx];
    if (!m || m.is_user) return;
    // 받는 순간 어느 QR 답인지 적어 둠: 실행이 끝난 뒤 표시(markRun)가 어떤 이유로 빠져도 이름이 남게
    if (!m.extra?.qrShelf) tagFor(m, r);
    if (r.aside && S().hideFromMemory) applyHiddenFlags(m, true);
}
/** 메시지를 보낸 순간(기억 확장보다 먼저): QR 스크립트가 올린 내 메시지를 적어 두고, 곁가지 QR 의 지시문은 요약에서 빼게 표시 */
function onSentFirst(id) {
    // 스크립트가 도는 동안 올라온 것만(늦은 답을 기다리는 사이 내가 직접 친 메시지는 빼고)
    const rr = shelfState.busy ? shelfState.curRun : null;
    const sm = ctx().chat[Number(id)];
    if (rr?.sent && sm?.is_user && ctx().getCurrentChatId() === rr.chatId) {
        rr.sent.push(sm); sm._qrsSent = true;
        // 채팅 파일에도 적어 둠: 답이 오기 전에 채팅을 닫아(답이 백그라운드로 넘어가) 이 실행이 끊겨도
        // 다시 열었을 때 어느 QR 이 올린 메시지인지 알 수 있게(settleSent)
        const it = rr.item;
        sm.extra ??= {};
        sm.extra[SENT_KEY] = { run: rr.run, key: it.key, label: it.qr.label, name: it.meta?.name ?? '', set: it.set.name, ts: Date.now(), ...(rr.aside ? { aside: true } : {}), ...(rr.inputs?.length ? { inputs: [...rr.inputs] } : {}) };
    }
    if (!shelfState.busy || !shelfState.runAside || !S().hideFromMemory) return;
    // send mode: the instruction must stay in the prompt for this run's /trigger, so it is only
    // flagged for summarizers now and fully hidden when the run ends (markRun)
    const m = ctx().chat[Number(id)];
    if (!m) return;
    m._userHidden = true;
    m.extra ??= {};
    if (!m.extra.lm_qr) { m.extra.lm_qr = 'aside'; m._qrsLmQr = true; }
    shelfState.runInstructions.push(m);
}
/** 내가 직접 보낸 메시지: 다음 답이 끝나면 책장 답을 기록으로 치움(자동 치우기) */
function onSentArchive() {
    if (!shelfState.busy && S().autoArchive) shelfState.needArchive = true;
}
/** 답이 끝난 이벤트(받음 · 생성 끝): 치울 것이 있으면 생성이 다 끝난 뒤 한 번만 치움 */
function tryArchive() {
    if (!shelfState.needArchive || shelfState.busy) return;
    let tries = 0;
    const tick = async () => {
        if (shelfState.busy) return;
        if (isGenerating() && tries++ < ARCHIVE_TRIES) { setTimeout(tick, ARCHIVE_TICK_MS); return; }
        // two end signals (message received · generation ended) each schedule a tick: only the first one folds
        if (!shelfState.needArchive) return;
        // 다른 치우기나 QR 뒷정리가 도는 중이면 끝난 뒤 다시(전에는 그냥 넘어가 다음 답까지 안 치워짐)
        if (shelfState.folding || shelfState.tidying > 0) { if (tries++ < ARCHIVE_TRIES) setTimeout(tick, ARCHIVE_TICK_MS); return; }
        shelfState.needArchive = false;
        shelfState.folding = true;
        try { await foldPending(); } finally { shelfState.folding = false; }
    };
    setTimeout(tick, ARCHIVE_FIRST_MS);
}

export async function init() {
    const c = ctx();
    c.extensionSettings[MODULE] = Object.assign(structuredClone(DEFAULTS), c.extensionSettings[MODULE] ?? {});
    if (S().openMode === 'both') S().openMode = 'handle'; // older builds offered both at once
    watchInputs();
    watchCommands();
    import('/scripts/slash-commands.js').then(m => { shelfState.slashMod = m; }).catch(() => { /* 없으면 제어기 대조 없이 */ });
    watchSwipes();
    const ok = await waitForQuickReply();
    if (!ok) {
        console.warn(LOG, 'Quick Reply API not found');
        toastr.warning('Quick Reply 확장을 찾지 못했어요. 꺼져 있으면 켠 뒤 새로고침해 주세요.', 'QR 책장');
        return;
    }
    buildRoot();
    decorateChat();
    void autoImport();
    document.getElementById('chat')?.addEventListener('click', onChatClick);

    const ev = c.eventTypes;
    const on = (e, fn) => { if (e) c.eventSource.on(e, fn); };
    watchKeptBars();
    on(ev.CHAT_CHANGED, onChatChanged);
    on(ev.CHARACTER_MESSAGE_RENDERED, onCharacterRendered);
    on(ev.USER_MESSAGE_RENDERED, onUserRendered);
    // 메시지 id 를 주는 이벤트는 그 메시지만, 지움(남은 수를 줌) · 더 불러오기 · 생성 끝은 전부
    for (const e of [ev.CHARACTER_MESSAGE_RENDERED, ev.USER_MESSAGE_RENDERED, ev.MESSAGE_SWIPED, ev.MESSAGE_UPDATED, ev.MESSAGE_EDITED]) on(e, decorateMessage);
    for (const e of [ev.MESSAGE_DELETED, ev.MORE_MESSAGES_LOADED, ev.GENERATION_ENDED]) on(e, () => decorateChat());
    // While a shelf QR runs, hide its output before memory/summary extensions see it.
    // makeFirst puts our listener ahead of memory extensions that record on MESSAGE_RECEIVED.
    const first = (e, fn) => (typeof c.eventSource.makeFirst === 'function' ? c.eventSource.makeFirst(e, fn) : c.eventSource.on(e, fn));
    first(ev.MESSAGE_RECEIVED, onReceivedFirst);
    if (ev.MESSAGE_DELETED && typeof c.eventSource.makeLast === 'function') {
        first(ev.MESSAGE_DELETED, onDeletedFirst);
        const last = () => c.eventSource.makeLast(ev.MESSAGE_DELETED, onDeletedLast);
        last();
        on('EXTENSION_LLM_TRANSLATE_DONE', endHold);
        on(ev.CHAT_CHANGED, last);   // 나중에 켜진 확장이 뒤에 붙었어도 맨 뒤로
    }
    first(ev.MESSAGE_SENT, onSentFirst);
    on(ev.MESSAGE_SENT, onSentArchive);
    on(ev.MESSAGE_RECEIVED, tryArchive);
    on(ev.GENERATION_ENDED, tryArchive);
    console.log(LOG, 'ready');
}

// 기본 QR 바를 되도록 일찍 숨김(새로고침 때 잠깐 비치지 않게)
export function hideQrBarEarly() {
    try {
        if (ctx().extensionSettings?.[MODULE]?.hideQrBar !== false) document.body.classList.add('qrs-hide-qrbar');
    } catch { /* applyLayout() 이 맞춤 */ }
}

/** breeze 설정 칸의 '책장 설정 열기': 책장을 열고 정리 · 설정 시트를 띄움 */
export function openShelfSettings() {
    if (!document.getElementById('qrs_drawer')) return false;
    openDrawer();
    openSettingsSheet();
    return true;
}
