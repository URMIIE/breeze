// QR 답 메시지 표시: 출처 표시, 숨기기, 답을 QR 기록으로 옮기기 · 되살리기, 다음 요청에서 빼기
import { replyShare } from '../lib/reply-share.js';
import { frameTail } from '../lib/frame-tail.js';
import { removeOnPurpose } from '../lib/planned_removal.js';
import { ctx, SRC_FALLBACK_KEY, LOG, isGenerating, keyOf, S, shelfHooks, shelfState } from './state.js';
import { shelfItemOf } from './data.js';
import { carryMarks, dropSwipeMarks, followCut, insertMarks, onlySwipe, repaintChat, withoutSwipe } from './marks.js';

export function pendingGroups() {
    const groups = new Map();
    ctx().chat.forEach((m, i) => {
        const q = m?.extra?.qrShelf;
        if (q?.state !== 'pending') return;
        if (!groups.has(q.run)) groups.set(q.run, []);
        groups.get(q.run).push(i);
    });
    return groups;
}

export async function cutIndices(indices) {
    const sorted = [...new Set(indices)].sort((a, b) => b - a);
    // cut contiguous ranges from the bottom up so earlier indices stay valid
    const ranges = [];
    for (const i of sorted) {
        const last = ranges[ranges.length - 1];
        if (last && last[0] === i + 1) last[0] = i; else ranges.push([i, i]);
    }
    // 책장이 메시지를 빼는 일(내 메시지 지우기 · 답을 기록으로 옮기기 · 흔적 정리)은 모두 여기를 지난다.
    // /cut 이 바로 채팅을 저장하는데, 그 저장은 서버의 마지막 메시지가 빠지는 형식이라 저장 앞 보관 검사가 덮어쓰기로 보고 사본을 남겼다.
    // 그래서 빼는 메시지를 알리고 그 /cut 동안만 그 검사가 이 메시지들은 건너뛰게 한다
    // 보던 자리를 지킴: 메시지가 지워지면 다른 확장이 채팅을 다시 그리고 맨 아래로 내림.
    // 긴 채팅에서는 몇 초 걸려 그사이 번역을 누르면 맨 아래로 갔음
    const hold = ranges.length ? holdDuringCut(new Set(sorted.map(i => ctx().chat[i]))) : null;
    cutting++;
    try { await cutRanges(ranges); } finally { cutting--; hold?.done(); }
}
let cutting = 0, deletedHold = null, followMarks = null;
/** 책장을 거치지 않고 지워진 것(QR 스크립트 안의 /cut, 휴지통 등)도 같음: 지움 이벤트의 맨 앞에서 자리를 잡고, 다른 확장이 다 다시 그린 맨 뒤에서 놓음 */
export function onDeletedFirst() {
    followMarks?.();   // 다른 확장이 채팅을 다시 그리기 전에 형광펜 번호부터
    if (!cutting) deletedHold = holdDuringCut(new Set());
}
/** 번역이 끝나면 번역기가 그 답의 첫 줄로 옮기고 지키므로(translator/ui/message/jump-top.js) 여기선 그만둠 */
export const endHold = () => stopTopHold();
export function onDeletedLast() {
    deletedHold?.done();
    deletedHold = null;
}
async function cutRanges(ranges) {
    for (const [a, b] of ranges) {
        const doomed = ctx().chat.slice(a, b + 1);
        followMarks = followCut(a, b);
        try {
            await removeOnPurpose(doomed, () => ctx().executeSlashCommandsWithOptions(`/cut ${a === b ? a : `${a}-${b}`}`, { handleParserErrors: true }));
        } finally { followMarks(); followMarks = null; }
    }
}

// ---------- message tags ----------
export const SRC_KEY = 'qrboxSrc';
const ORIGIN_KEY = 'qrboxOrigin';

export function tagSource(msg, source) {
    if (!msg || !source) return;
    msg.extra ??= {};
    msg.extra[SRC_KEY] = { set: source.set, label: source.label };
    // ST rebuilds `extra` from swipe_info on every swipe, so mirror the tag there
    const info = msg.swipe_info?.[msg.swipe_id ?? 0];
    if (info) {
        info.extra ??= {};
        info.extra[SRC_KEY] = { set: source.set, label: source.label };
    }
}
function readSource(msg) {
    const direct = msg?.extra?.[SRC_KEY] ?? msg?.extra?.[SRC_FALLBACK_KEY]?.src;
    if (direct) return direct;
    for (const info of msg?.swipe_info ?? []) {
        const src = info?.extra?.[SRC_KEY] ?? info?.extra?.[SRC_FALLBACK_KEY]?.src;
        if (src) return src;
    }
    return null;
}
/** Which render event ST used for the message (is_system only means "hidden from the prompt"). */
function renderOriginOf(msg) {
    const recorded = msg?.extra?.[ORIGIN_KEY];
    if (recorded === 'user' || recorded === 'character') return recorded;
    if (msg?.is_user) return 'user';
    if (msg?.extra?.type === 'comment') return 'user';
    return 'character';
}
/** Sets the shelf state on the message and on every variant that carries a shelf record. */
function setShelfState(m, state) {
    if (m?.extra?.qrShelf) m.extra.qrShelf.state = state;
    for (const info of m?.swipe_info ?? []) if (info?.extra?.qrShelf) info.extra.qrShelf.state = state;
}
export function mesElement(id) {
    return document.querySelector(`#chat .mes[mesid="${id}"]`);
}
/** Redraws a message only if it is on screen (updateMessageBlock throws for unrendered ones). */
function refreshBlock(id, msg) {
    if (!Number.isInteger(id) || id < 0 || !msg || !mesElement(id)) return false;
    ctx().updateMessageBlock(id, msg);
    return true;
}
export function syncLastMesClass() {
    const nodes = document.querySelectorAll('#chat .mes');
    if (!nodes.length) return;
    const last = nodes[nodes.length - 1];
    if (last.classList.contains('last_mes') && document.querySelectorAll('#chat .mes.last_mes').length === 1) return;
    nodes.forEach(n => n.classList.remove('last_mes'));
    last.classList.add('last_mes');
}
/** Removes exactly this message (by identity) and checks that it really went. */
export async function removeMessage(msgObj) {
    const c = ctx();
    const id = c.chat.indexOf(msgObj);
    if (id < 0) throw new Error('메시지를 찾지 못했어요');
    const lenBefore = c.chat.length;
    if (id === c.chat.length - 1) {
        await c.deleteLastMessage();
        syncLastMesClass();
    } else {
        // deleteToolCalls=false: tool-call messages above it are not ours
        await c.deleteMessage(id, undefined, false, false);
    }
    if (c.chat.includes(msgObj) || c.chat.length !== lenBefore - 1) throw new Error('메시지가 지워졌는지 확인되지 않았어요');
}
/** Lets renderers (helper iframes, translators, regex HTML) redo a message we redrew. */
async function emitRenderEvent(id) {
    const c = ctx();
    const msg = c.chat[id];
    if (!msg || !mesElement(id)) return;
    const type = renderOriginOf(msg) === 'user' ? c.eventTypes.USER_MESSAGE_RENDERED : c.eventTypes.CHARACTER_MESSAGE_RENDERED;
    try { await c.eventSource.emit(type, id, 'qrshelfplus'); } catch (e) { console.warn(LOG, 'emit', e); }
}
export async function redrawBox(box) {
    const id = ctx().chat.indexOf(box);
    if (refreshBlock(id, box)) {
        mesElement(id)?.setAttribute('is_system', String(!!box.is_system));
        await emitRenderEvent(id);
    }
    shelfHooks.decorateChat();
}

/**
 * QR line: QR results leave the chat and go to the chat's QR line
 * (chatMetadata.qrShelfArchive, the old archive store), each with the point in the story
 * where it was made (anchor = the story message right above it).
 * Order: the line is saved first, then the messages are cut (worst case a duplicate, never a loss).
 */
export function anchorAbove(chat, idx) {
    for (let i = idx - 1; i >= 0; i--) {
        const m = chat[i];
        // the story message above: never another QR answer (it may leave the chat later)
        if (!m || m.extra?.qrShelf || m.extra?.qrboxSrc) continue;
        return m;
    }
    return null;
}
function lineMsg(m) {
    const x = structuredClone(m);
    applyHiddenFlags(x, false);
    x.extra ??= {};
    setShelfState(x, 'archived');
    return x;
}
function emptyMsg(m) {
    return !(m.swipes?.length ? m.swipes : [m.mes]).some(t => String(t ?? '').trim());
}
/** Saves the line, cuts the messages, then fixes each anchor's position. */
async function moveToLine(entries, cutIdx) {
    const c = ctx();
    const store = (c.chatMetadata.qrShelfArchive ??= []);
    // where each anchor will sit once the cut messages are gone (the anchors themselves stay)
    const gone = [...new Set(cutIdx)];
    const pushed = [];
    for (const { entry, ref } of entries) {
        const i = ref ? c.chat.indexOf(ref) : -1;
        entry.anchor.at = i < 0 ? -1 : i - gone.filter(x => x < i).length;
        await shelfHooks.keepEntryRegex(c.chatMetadata, entry);
        store.push(entry);
        pushed.push(entry);
    }
    // one save: /cut writes the chat file, and the metadata (the QR 기록) goes with it
    if (!cutIdx.length) { await c.saveMetadata(); return; }
    const doomed = gone.map(i => c.chat[i]).filter(Boolean);
    let failed = null;
    try { await cutIndices(cutIdx); } catch (e) { failed = e; }
    const left = doomed.filter(m => c.chat.includes(m));
    if (failed || left.length) {
        // 하나도 못 지웠으면 기록에 넣은 것도 되돌림: 채팅에 남은 답을 다음에 치울 때 기록에 두 번 들어가지 않게
        if (left.length === doomed.length) for (const e of pushed) { const i = store.indexOf(e); if (i >= 0) store.splice(i, 1); }
        throw failed ?? new Error(`메시지 ${left.length}개를 채팅에서 지우지 못했어요`);
    }
}

/** 치우기를 눌렀을 때: 그 실행의 답에 스와이프가 여럿이면 '보고 있는 답만'과 '전부' 가운데 물음(자동 치우기와 '다시'는 묻지 않고 전부).
 *  run: 실행 번호, 또는 메시지 하나(⋯ 메뉴의 치우기). 'only' | 'all' | null(취소) */
export async function askFoldPick(run) {
    const c = ctx();
    const m = typeof run === 'string' ? c.chat.find(x => x?.extra?.qrShelf?.run === run && x.extra.qrShelf.state === 'pending' && !x.is_user && Array.isArray(x.swipes) && x.swipes.length > 1) : run;
    if (!m || m.is_user || !Array.isArray(m.swipes) || m.swipes.length < 2) return 'all';
    const n = m.swipes.length, k = Math.min(Math.max(m.swipe_id ?? 0, 0), n - 1);
    const r = await c.Popup.show.confirm('QR 기록으로 치우기', `이 답은 스와이프가 ${n}개예요. 보고 있는 답(${k + 1}번째)만 치울까요, 전부 치울까요?`, { okButton: '보고 있는 답만', cancelButton: '취소', customButtons: ['전부'] });
    return r === 1 ? 'only' : r === 2 ? 'all' : null;
}
/** QR 실행 번호(실행 하나에서 나온 메시지를 묶음). run.js 와 같이 씀 */
export const newRunId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/** 메시지를 지금 보이는 스와이프 하나짜리로(스와이프 기록도 그 답 것 하나, 지금 extra 그대로) */
function asOneSwipe(x) {
    x.swipes = [x.mes];
    x.swipe_id = 0;
    x.swipe_info = [{ send_date: x.send_date, gen_started: x.gen_started, gen_finished: x.gen_finished, extra: structuredClone(x.extra) }];
    return x;
}
/** 보고 있는 스와이프 하나짜리 기록용 사본 */
const oneSwipeLine = (m) => asOneSwipe(lineMsg(m));
/**
 * 메시지에서 k 번째 스와이프를 빼고 펼칠 스와이프 번호를 맞춤(보던 것이 빠지면 그 자리 이웃). 펼친 스와이프의 기록(swipe_info)을 돌려줌.
 * 채팅 메시지(dropViewedSwipe)와 QR 기록 속 메시지(dropPage)가 같이 씀
 */
export function dropSwipe(m, k) {
    const sw = m.swipes, cur = Math.min(Math.max(m.swipe_id ?? 0, 0), sw.length - 1);
    sw.splice(k, 1);
    m.swipe_info?.splice(k, 1);
    if (m.qrShelfMarks) m.qrShelfMarks = withoutSwipe(m.qrShelfMarks, k);
    m.swipe_id = Math.min(cur > k ? cur - 1 : cur, sw.length - 1);
    m.mes = sw[m.swipe_id];
    return m.swipe_info?.[m.swipe_id];
}
/** Takes one answer (a message, or one swipe of it) out of a record entry. */
export function dropPage(en, pg) {
    const m = pg.m;
    const sw = Array.isArray(m.swipes) && m.swipes.length > 1 ? m.swipes : null;
    if (!sw) { en.msgs.splice(en.msgs.indexOf(m), 1); return; }
    const info = dropSwipe(m, pg.k);
    if (info?.extra) m.extra = structuredClone(info.extra);
}
/** 채팅 메시지에서 보고 있는 스와이프를 빼고 이웃 스와이프를 펼침 */
function dropViewedSwipe(m, q) {
    const k = Math.min(Math.max(m.swipe_id ?? 0, 0), m.swipes.length - 1);
    dropSwipeMarks(ctx().chat.indexOf(m), k);
    const info = dropSwipe(m, k);
    if (info) { m.extra = structuredClone(info.extra ?? {}); m.send_date = info.send_date ?? m.send_date; m.gen_started = info.gen_started; m.gen_finished = info.gen_finished; }
    m.extra ??= {};
    m.extra.qrShelf = q;
}
/** 다시 그리기가 안 고치는 개수 칸(실리태번과 다른 확장의 넘기기 칸)을 데이터대로 */
export function setSwipeCounter(m) {
    const t = mesElement(ctx().chat.indexOf(m));
    const n = Array.isArray(m.swipes) && m.swipes.length ? m.swipes.length : 1, cur = Math.min((m.swipe_id ?? 0) + 1, n);
    const counter = t?.querySelector('.swipes-counter');
    if (counter) counter.textContent = `${cur}\u200b/\u200b${n}`;
    const qa = t?.querySelector('.stqa_footer_count');
    if (qa) qa.textContent = `${cur}/${n}`;
}

// ---------- 답을 받는 동안 누른 치우기 ----------
const FOLD_WAIT_MS = 400;
const foldWaiting = new Set();   // 차례를 기다리는 메시지(같은 것을 두 번 누르면 한 번만)
/**
 * 답을 받는 중이면 다 받을 때까지 기다렸다가 fold 를 부름(받는 중이 아니면 바로).
 * 메시지는 번호가 아니라 메시지 자체로 기억함: 기다리는 사이 앞 메시지가 지워지면 번호가 당겨짐.
 * 채팅이 바뀌거나, 메시지가 없어지거나, 넘겨서 다른 답이 보이면 치우지 않고 알림
 */
export async function foldAfterReply(m, fold) {
    // 다른 치우기나 QR 뒷정리가 메시지를 자르는 중이면 그것이 끝난 뒤에(둘이 같이 자르면 번호가 당겨져 엉뚱한 메시지가 잘림)
    const cutting = () => shelfState.folding || shelfState.tidying > 0;
    if (!isGenerating() && !cutting()) {
        shelfState.folding = true;
        try { return await fold(m); } finally { shelfState.folding = false; }
    }
    const told = isGenerating();   // 자르기만 기다리는 것은 금방 끝나므로 알리지 않음
    if (foldWaiting.has(m)) { if (told) toastr.info('답을 다 받으면 치울게요.', 'QR 책장'); return; }
    const chatId = ctx().getCurrentChatId(), swipe = m.swipe_id ?? 0;
    const wasPending = m.extra?.qrShelf?.state === 'pending';
    foldWaiting.add(m);
    if (told) toastr.info('답을 다 받으면 치울게요.', 'QR 책장');
    try {
        // 두 번 이어서 한가해야 끝난 것으로 봄(QR 이 답을 잇달아 받는 사이의 짧은 틈에 치우지 않게)
        for (let calm = 0; calm < 2;) {
            await new Promise(r => setTimeout(r, FOLD_WAIT_MS));
            if (ctx().getCurrentChatId() !== chatId) { toastr.info('다른 채팅을 열어서 치우지 않았어요.', 'QR 책장'); return; }
            calm = isGenerating() || shelfState.busy || cutting() ? 0 : calm + 1;
        }
        // 채팅을 다시 읽으면 메시지가 새 객체가 됨 → 보낸 때와 글이 같은 것으로 다시 찾음
        const now = ctx().chat.includes(m) ? m : ctx().chat.find(x => x.send_date === m.send_date && x.mes === m.mes && !x.is_user);
        if (!now) {
            // 기다리던 QR 답은 자동 치우기가 먼저 기록으로 옮겼을 수 있음
            if (!wasPending) toastr.info('치우려던 메시지가 이미 채팅에 없어요.', 'QR 책장');
            return;
        }
        if ((now.swipe_id ?? 0) !== swipe) { toastr.info('그 메시지를 다른 답으로 넘겨서 치우지 않았어요.', 'QR 책장'); return; }
        shelfState.folding = true;
        try { await fold(now); } finally { shelfState.folding = false; }
    } finally { foldWaiting.delete(m); }
}

/** only: 스와이프가 여럿인 답은 보고 있는 답만 기록으로 옮기고 나머지는 채팅에 둠(그 실행의 다른 메시지도 함께 남고 새 실행 번호를 받음) */
export async function foldPending(onlyRun = null, only = false) {
    if (isGenerating()) { toastr.info('답을 다 받은 뒤에 다시 치워 주세요.'); return false; }
    const c = ctx();
    const chat = c.chat;
    const groups = pendingGroups();
    if (onlyRun) for (const r of [...groups.keys()]) if (r !== onlyRun) groups.delete(r);
    if (!groups.size) return false;
    const entries = [], cut = [], stays = [];
    for (const [run, idxs] of groups) {
        const keep = idxs.map(i => chat[i]).filter(m => m && !(m.is_user || m.extra?.qrShelf?.instr || m.extra?.isSmallSys || emptyMsg(m)));
        const stay = only ? keep.filter(m => Array.isArray(m.swipes) && m.swipes.length > 1) : [];
        if (stay.length) {
            // 남는 답이 있으면 그 실행의 내 메시지와 지시도 남김(답이 다 빠진 메시지만 자름)
            cut.push(...idxs.filter(i => keep.includes(chat[i]) && !stay.includes(chat[i])));
            stays.push({ idxs: idxs.map(i => chat[i]), stay, run: newRunId() });
        } else cut.push(...idxs);
        if (!keep.length) continue;
        const q = keep[0].extra.qrShelf;
        const ref = anchorAbove(chat, idxs[0]);
        entries.push({ ref, entry: {
            run, ts: q.ts || Date.now(), key: q.key || null, label: q.label || '', name: q.name || '', set: q.set || '',
            ...(q.inputs?.length ? { inputs: q.inputs } : {}),
            anchor: { at: -1, date: ref?.send_date ?? '' }, msgs: keep.map(m => stay.includes(m) ? carryMarks(oneSwipeLine(m), chat.indexOf(m), m.swipe_id ?? 0) : carryMarks(lineMsg(m), chat.indexOf(m))),
        } });
    }
    try {
        await moveToLine(entries, cut);
        if (stays.length) {
            for (const { idxs, stay, run } of stays) {
                for (const m of idxs) if (chat.includes(m) && m.extra?.qrShelf) m.extra.qrShelf = { ...m.extra.qrShelf, run };
                for (const m of stay) dropViewedSwipe(m, m.extra.qrShelf);
            }
            await c.saveChat();
            for (const { stay } of stays) for (const m of stay) { await redrawBox(m); setSwipeCounter(m); }
            await repaintChat();
        }
    } catch (e) {
        console.error(LOG, 'line', e);
        toastr.error(`QR 기록으로 옮기지 못했어요: ${e?.message ?? e}`);
        shelfHooks.decorateChat();
        return false;
    }
    shelfHooks.decorateChat();
    return true;
}

/** ⋯ menu button on every AI message: put that one message into a box, wherever it came from. */
const TOBOX_HTML = '<div class="mes_button qsp-tobox fa-solid fa-box-archive" title="QR 책장: 이 답을 채팅에서 치워 QR 기록에 두기"></div>';
/** ids: 이 메시지들만 봄(없으면 채팅 전부) */
export function addToBoxButtons(ids = null) {
    const tpl = document.querySelector('#message_template .extraMesButtons');
    if (tpl && !tpl.querySelector('.qsp-tobox')) tpl.insertAdjacentHTML('beforeend', TOBOX_HTML);
    const boxes = ids ? ids.map(i => mesElement(i)?.querySelector('.extraMesButtons')).filter(Boolean) : document.querySelectorAll('#chat .mes .extraMesButtons');
    boxes.forEach(box => {
        if (!box.querySelector('.qsp-tobox')) box.insertAdjacentHTML('beforeend', TOBOX_HTML);
    });
}
export async function boxMessage(id) {
    const c = ctx();
    const m = c.chat[id];
    if (!m) return;
    if (m.is_user) { toastr.info('내 메시지는 치울 수 없어요.', 'QR 책장'); return; }
    if (m.extra?.qrShelf?.state === 'boxed') return;
    // 스와이프가 여럿이면 '보고 있는 답만'과 '전부' 가운데 물음(치우기 버튼과 같음)
    const pick = await askFoldPick(m);
    if (pick) await foldAfterReply(m, now => boxNow(now, pick));
}
async function boxNow(m, pick) {
    const c = ctx();
    const src = readSource(m);
    const prev = m.extra?.qrShelf;
    m.extra ??= {};
    m.extra.qrShelf = {
        state: 'pending', run: newRunId(),
        key: prev?.key || '', label: prev?.label || src?.label || '어느 QR인지 기록 없음', name: prev?.name || '',
        set: prev?.set || src?.set || '', ts: prev?.ts || Date.now(),
    };
    if (await foldPending(m.extra.qrShelf.run, pick === 'only')) {
        // 보고 있는 답만 치웠으면 채팅에 남은 메시지는 원래 표시대로
        if (c.chat.includes(m)) {
            if (prev) m.extra.qrShelf = prev; else delete m.extra.qrShelf;
            await c.saveChat();
            shelfHooks.decorateChat();
        }
        toastr.success(pick === 'only' ? '보고 있는 답만 QR 기록으로 치웠어요.' : 'QR 기록으로 치웠어요.', 'QR 책장');
        return;
    }
    if (prev) m.extra.qrShelf = prev; else delete m.extra.qrShelf;
    shelfHooks.decorateChat();
}

export function findItemBySource(src) {
    const set = shelfState.qrApi?.getSetByName(src.set);
    const qr = set?.qrList.find(q => q.label === src.label);
    if (!qr) return null;
    const key = keyOf(set, qr);
    return shelfItemOf(set, qr) ?? { set, qr, key, meta: S().meta[key] ?? null, section: 'general' };
}

/**
 * Hide/unhide a message from the prompt and from memory extensions.
 * is_system: ST and most memory/summary extensions skip it. _userHidden: some summarizers read this one instead.
 * _qrsHidden remembers that we did the hiding, so unhiding never touches the user's own hides.
 */
export function setHidden(i, on) {
    const m = ctx().chat[i];
    if (!m) return;
    applyHiddenFlags(m, on);
    mesElement(i)?.setAttribute('is_system', String(!!m.is_system));
}
export function applyHiddenFlags(m, on) {
    if (on) {
        if (!m.is_system) { m.is_system = true; m._qrsHidden = true; }
        m._userHidden = true;
        // some memory extensions read this marker as "QR side activity, leave it out of memory"
        m.extra ??= {};
        if (!m.extra.lm_qr) { m.extra.lm_qr = 'aside'; m._qrsLmQr = true; }
    } else {
        if (m._qrsHidden) { m.is_system = false; delete m._qrsHidden; }
        delete m._userHidden;
        if (m._qrsLmQr) { delete m.extra?.lm_qr; delete m._qrsLmQr; }
    }
}

export async function keepRun(run) {
    const c = ctx();
    // keep the result in the story; a send-mode instruction stays hidden so it never reaches later prompts
    const before = [];
    c.chat.forEach((m, i) => { const q = m?.extra?.qrShelf; if (q?.run === run) { before.push([m, q.state, !!m.is_system]); q.state = 'kept'; if (!q.instr) setHidden(i, false); } });
    await c.saveChat();
    shelfHooks.decorateChat();
    toastr.success('채팅에 남겨 뒀어요.<br><b><u>되돌리기</u></b>', 'QR 책장', {
        timeOut: 10000, extendedTimeOut: 5000, escapeHtml: false,
        onclick: async () => {
            const cc = ctx();
            for (const [m, state, hidden] of before) {
                const i = cc.chat.indexOf(m);
                if (i < 0 || !m.extra?.qrShelf) continue;
                m.extra.qrShelf.state = state;
                if (hidden && !m.is_system) setHidden(i, true);
            }
            await cc.saveChat();
            shelfHooks.decorateChat();
            toastr.info('남기기 전으로 되돌렸어요.');
        },
    });
}

export async function rerun(run) {
    if (isGenerating()) { toastr.info('답을 다 받은 뒤에 눌러 주세요.'); return; }
    const c = ctx();
    const m = c.chat.find(x => x?.extra?.qrShelf?.run === run);
    const key = m?.extra?.qrShelf?.key;
    const found = findItemAnySection(key);
    const item = found && (shelfItemOf(found.set, found.qr) ?? found);
    await foldPending(run);
    if (item) await shelfHooks.runQr(item); else toastr.warning('답을 만든 QR을 찾지 못해서 다시 실행할 수 없어요. 답은 QR 기록에 있어요.');
}
export function findItemAnySection(key) {
    if (!key) return null;
    const [setName, id] = [key.slice(0, key.lastIndexOf('::')), Number(key.slice(key.lastIndexOf('::') + 2))];
    const set = shelfState.qrApi?.getSetByName(setName);
    const qr = set?.qrList.find(q => q.id === id);
    return qr ? { set, qr, key, meta: S().meta[key] ?? null, section: 'general' } : null;
}

/**
 * 기록의 답을 채팅으로 꺼냄. pos 는 그 QR 을 쓴 자리 바로 위 메시지 번호(기록창 연표의 #번호, -1 = #0 앞).
 * pos 가 있으면 그 메시지 바로 뒤에 끼우고(실리태번 /sendas at= 과 같은 길: 끼우고 저장한 뒤 채팅을 다시 그림),
 * 없거나 맨 끝이면 예전처럼 끝에 붙인다.
 */
/** 기록 속 메시지 사본을 k 번째 스와이프가 펼쳐진 채로(실리태번이 스와이프를 넘길 때처럼 지금 답의 extra 는 제자리에 적어 둠) */
function showSwipe(msg, k) {
    const sw = Array.isArray(msg.swipes) ? msg.swipes : null;
    if (!sw || k < 0 || k >= sw.length) return;
    const cur = Math.min(Math.max(msg.swipe_id ?? 0, 0), sw.length - 1);
    if (k === cur) return;
    msg.swipe_info ??= [];
    if (msg.swipe_info[cur]) msg.swipe_info[cur].extra = structuredClone(msg.extra ?? {});
    const info = msg.swipe_info[k];
    msg.swipe_id = k;
    msg.mes = sw[k];
    msg.extra = structuredClone(info?.extra ?? {});
    if (info) { msg.send_date = info.send_date ?? msg.send_date; msg.gen_started = info.gen_started; msg.gen_finished = info.gen_finished; }
}
/**
 * 기록 항목을 채팅에 넣음. 넣었으면 true.
 * pick({ msg, k, only }): msg 는 항목 속 메시지, k 는 그 스와이프 번호.
 *  only=false 면 항목을 통째로 넣되 그 메시지는 k 번째 답이 펼쳐진 채로,
 *  only=true 면 그 답 하나만(스와이프 하나짜리 메시지로) 넣고 항목에서도 그 답만 뺌(남은 답이 없으면 항목도).
 */
export async function restoreEntry(entry, pos, pick = null) {
    if (shelfState.busy || isGenerating()) { toastr.info('답을 다 받은 뒤에 눌러 주세요.'); return false; }
    const c = ctx();
    const picked = pick ? entry.msgs.indexOf(pick.msg) : -1;
    const src = pick?.only && picked >= 0 ? [entry.msgs[picked]] : entry.msgs;
    const msgs = src.map(m => {
        const msg = structuredClone(m);
        let one = false;
        if (picked >= 0 && m === entry.msgs[picked]) {
            showSwipe(msg, pick.k);
            one = pick.only && Array.isArray(msg.swipes) && msg.swipes.length > 1;
        }
        msg.extra ??= {};
        msg.extra.qrShelf = { ...msg.extra.qrShelf, state: 'kept' };
        // 넣은 말: 기록 속 답은 넣은 말이 보이는 스와이프의 기록(swipe_info)에만 있는 경우가 많아(실제 기록 15개 중 12개),
        // 메시지 extra 만 옮기면 꺼낸 답의 QR 줄에 넣은 말이 안 보이고, 다시 치우면 기록에서도 사라졌음 → 스와이프 기록, 그다음 기록 항목 것으로 채움
        if (!msg.extra.qrShelf.inputs?.length) {
            const inputs = msg.swipe_info?.[msg.swipe_id ?? 0]?.extra?.qrShelf?.inputs ?? entry.inputs;
            if (inputs?.length) msg.extra.qrShelf.inputs = inputs;
        }
        applyHiddenFlags(msg, false);
        // 답 하나만 넣을 때: 남은 스와이프 기록도 그 답 것 하나로(표시를 다 고친 뒤의 extra 를 그대로)
        if (!one) return msg;
        msg.qrShelfMarks = onlySwipe(msg.qrShelfMarks, pick.k);
        return asOneSwipe(msg);
    });
    const at = S().restoreAtUse && Number.isInteger(pos) ? Math.max(0, pos + 1) : c.chat.length;
    const middle = at < c.chat.length;
    if (middle) c.chat.splice(at, 0, ...msgs);
    else for (const msg of msgs) { c.chat.push(msg); c.addOneMessage(msg); }
    const store = c.chatMetadata.qrShelfArchive ?? [];
    // 저장과 다시 읽기보다 먼저 뺌: 다시 읽은 뒤에 빼면 옛 채팅 정보에서만 빠져 기록에 그 답이 남음
    if (pick?.only && picked >= 0) dropPage(entry, { m: pick.msg, k: pick.k });
    const left = pick?.only && entry.msgs.some(m => !m.is_user && !emptyMsg(m));
    const i = left ? -1 : store.indexOf(entry);
    if (i >= 0) store.splice(i, 1);
    insertMarks(at, msgs, middle);
    await c.saveChat();
    await c.saveMetadata();
    if (middle) {
        const chatId = c.getCurrentChatId();
        await c.reloadCurrentChat();
        // 새로 읽은 채팅 정보에도 같은 목록을 물림: 열려 있는 기록 창이 이 목록을 들고 있어, 갈라지면 그 뒤에 지우거나 되돌린 것이 저장되지 않음
        const fresh = ctx();
        if (fresh.getCurrentChatId() === chatId && fresh.chatMetadata?.qrShelfArchive) fresh.chatMetadata.qrShelfArchive = store;
    }
    // 끝에 붙인 것은 addOneMessage 로 그리기만 해서 '다 그려짐' 이벤트가 없음 → 그 이벤트로 HTML 을 그리는 확장(태번 헬퍼 등)이
    // 답을 몰라 코드가 그대로 보였음. 실리태번이 답을 받을 때처럼 하나씩 알림
    else for (const msg of msgs) await emitRenderEvent(c.chat.indexOf(msg));
    shelfHooks.decorateChat();
    const first = middle ? ctx().chat[at] : msgs[0];   // 중간에 끼우면 채팅을 다시 읽어 메시지가 새 객체가 됨
    if (first) showFromTop(first);
    toastr.success(middle ? `채팅의 #${at} 자리에 넣었어요.` : '채팅 맨 끝에 넣었어요.');
    return true;
}

/** 넣은 답을 첫머리부터 보이게(실리태번은 끝에 붙이면 맨 아래로 내림).
 *  그 내림보다 늦게 옮기는 법은 lib/frame-tail.js */
function showFromTop(msg) {
    // 넣은 뒤 잠깐 첫머리를 지킨다: HTML 칸이나 그림이 늦게 그려지며 실리태번 또는 다른 확장이 맨 아래로 다시 내리거나
    // 위 칸 높이가 바뀌어 자리가 밀려도 되돌림
    holdView({ msg, top: 0 });
}
let stopTopHold = () => {};
const TOP_HOLD_MS = 4000;
const TOP_HOLD_STOP = ['wheel', 'touchstart', 'touchmove', 'pointerdown'];
const MOVE_FREE_MS = 600, PRESS_FREE_MS = 1000, COAST_MS = 200;   // 빼는 중에 사람이 스크롤한 뒤, 버튼(맨 위로 같은 것)을 누른 뒤 자리를 새로 보는 시간
const NAV_KEYS = /^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/;
/** 메시지를 빼는 동안과 그 뒤 잠깐 보던 자리를 지킴. 답을 받기 시작하거나 다른 QR 이 돌기 시작하면 그만둠 */
function holdDuringCut(doomed) {
    if (replyShare.midRerun) return null;   // 자리는 run.js pinMidRerun 이 지키는 중
    const wasBusy = shelfState.busy;        // QR 실행 끝의 정리(dropSentMessages)는 실행 중에 부름
    return holdView(viewSpot(doomed), { doomed, quit: () => isGenerating() || (!wasBusy && shelfState.busy) });
}
/**
 * spot({ msg, top })의 메시지 위 끝을 채팅 칸 위에서 top px 자리에 잠깐(TOP_HOLD_MS) 붙잡음. quit 이 참이면 그만둠.
 * doomed 를 주면(메시지를 빼는 중) done() 을 부를 때까지 시간을 재지 않고, 그 뒤 시간이 다 될 때까지 사람이 스크롤하면 그만두는 대신 옮겨 간 자리를 새로 지킴(맨 아래로 내리는 일이 지움 이벤트보다 늦게 옴).
 * 그 밖에는 사람이 스크롤하거나 채팅을 만지면 그만둠
 */
function holdView(spot, { doomed = null, quit = () => false } = {}) {
    const chat = document.getElementById('chat');
    if (!chat) return { done() {} };
    stopTopHold();   // 앞서 붙잡던 것은 그만둠(둘이 서로 당기지 않게)
    let raf = 0, timer = 0;
    const follow = !!doomed;
    let freeUntil = 0, pressed = false, lastGap = Infinity;   // 사람이 옮기는 중인 때, 버튼을 누른 것인가, 바로 앞 화면의 맨 아래까지 거리
    const put = () => {
        if (quit()) { stop(); return; }
        const gap = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
        // 한 번에 맨 아래로 간 것은 사람이 아니라 다시 그린 쪽이 내린 것(직접 스크롤하는 중이면 화면 하나보다 멀 때만 그렇게 봄)
        const thrown = gap < 5 && lastGap - gap > (pressed ? 40 : chat.clientHeight);
        if (performance.now() < freeUntil && !thrown) {
            if (gap !== lastGap) freeUntil = Math.max(freeUntil, performance.now() + COAST_MS);   // 손을 뗀 뒤 관성으로 더 움직이는 동안
            spot = viewSpot(doomed);
            lastGap = gap;
            return;
        }
        // 첫 줄로가 답을 붙잡고 있으면 그 자리를 따름. 붙잡기는 여기보다 늦게 시작되기도 해서 그릴 때마다 봄:
        // 처음 잡은 자리를 고집하면 첫 줄로와 서로 당겨 화면이 계속 오르내림
        const held = replyShare.replyHold;
        if (follow && held && !doomed.has(held)) spot = replySpot(held, chat) ?? viewSpot(doomed);
        const el = spot && mesElement(ctx().chat.indexOf(spot.msg));
        if (!el) return;   // 맨 아래를 보고 있었거나 다시 그리는 사이
        const off = el.getBoundingClientRect().top - chat.getBoundingClientRect().top - spot.top;
        if (Math.abs(off) >= 1) chat.scrollTop += off;
        lastGap = chat.scrollHeight - chat.scrollTop - chat.clientHeight;
    };
    const tail = frameTail(put);
    const loop = () => { raf = requestAnimationFrame(loop); tail.poke(); };
    const moved = (ms, press = false) => {
        if (!follow) { stop(); return; }
        pressed = press;
        freeUntil = performance.now() + ms;
    };
    const onGesture = e => {
        if (e.type === 'touchstart') { if (!follow) stop(); return; }   // 빼는 중에는 손가락이 움직일 때(touchmove)만 봄
        if (e.type === 'pointerdown') moved(e.target === chat ? Infinity : PRESS_FREE_MS, e.target !== chat);   // 채팅 칸 자체 = 스크롤 막대
        else moved(MOVE_FREE_MS);
    };
    const onUp = () => { if (freeUntil === Infinity) freeUntil = performance.now() + MOVE_FREE_MS; };
    const onKey = e => {
        if (!NAV_KEYS.test(e.key) || e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
        if (e.key === 'End') stop(); else moved(MOVE_FREE_MS);   // End: 일부러 맨 아래로 감
    };
    // 채팅 밖의 버튼으로 다른 메시지에 가는 것(메시지 목록 같은 것)도 사람이 옮긴 것
    const onOutside = e => { if (follow && !chat.contains(e.target)) moved(PRESS_FREE_MS); };
    const stop = () => {
        cancelAnimationFrame(raf);
        tail.off();
        clearTimeout(timer);
        for (const g of TOP_HOLD_STOP) chat.removeEventListener(g, onGesture, true);
        document.removeEventListener('pointerdown', onOutside, true);
        document.removeEventListener('pointerup', onUp, true);
        document.removeEventListener('keydown', onKey, true);
        if (stopTopHold === stop) stopTopHold = () => {};
    };
    stopTopHold = stop;
    for (const g of TOP_HOLD_STOP) chat.addEventListener(g, onGesture, { capture: true, passive: true });
    document.addEventListener('pointerdown', onOutside, { capture: true, passive: true });
    document.addEventListener('pointerup', onUp, { capture: true, passive: true });
    document.addEventListener('keydown', onKey, { capture: true, passive: true });
    const done = () => {
        if (stopTopHold === stop) { clearTimeout(timer); timer = setTimeout(stop, TOP_HOLD_MS); }
    };
    if (!follow) done();
    put();
    if (stopTopHold === stop) loop();   // put 이 quit 을 보고 이미 그만뒀으면 돌지 않음
    return { done };
}
/** 첫 줄로가 붙잡은 답의 자리. 답이 통째로 보이면 첫 줄로도 옮기지 않으므로 null */
function replySpot(msg, chat) {
    const el = mesElement(ctx().chat.indexOf(msg));
    if (!el) return null;
    const r = el.getBoundingClientRect(), offset = replyShare.replyHoldOffset;
    const top = r.top - chat.getBoundingClientRect().top;
    const allSeen = top + offset >= 0 && top + r.bottom - r.top <= chat.clientHeight;
    return allSeen ? null : { msg, top: -offset };
}
/** 뺄 메시지(doomed)가 빠진 뒤에도 붙잡을 메시지와 자리. 맨 아래를 보고 있었거나 붙잡을 것이 없으면 null(맨 아래에 남음) */
function viewSpot(doomed) {
    const chat = document.getElementById('chat');
    if (!chat || chat.scrollHeight - chat.scrollTop - chat.clientHeight < 5) return null;
    const box = chat.getBoundingClientRect(), list = ctx().chat;
    let blank = null;   // 빠질 메시지만 보이면 그다음 메시지를 그 자리에
    for (const el of chat.querySelectorAll(':scope > .mes[mesid]')) {
        const r = el.getBoundingClientRect(), msg = list[Number(el.getAttribute('mesid'))];
        if (!msg || r.bottom <= box.top) continue;
        const top = r.top - box.top;
        if (!doomed.has(msg)) return { msg, top: r.top < box.bottom ? top : blank ?? 0 };
        if (r.top < box.bottom) blank ??= Math.max(0, top);
    }
    return null;
}

// 치우기 전 QR 답을 프롬프트에서 뺌(breeze 의 generate_interceptor 가 이 기능이 켜졌을 때만 부름)
export async function dropPendingFromPrompt(chat, _contextSize, _abort, type) {
    try {
        const s = S();
        if (!s?.excludePending) return;
        const real = ctx().chat;
        const last = real[real.length - 1]?.extra?.qrShelf;
        // When swiping/continuing the latest QR result, keep that run's messages.
        const keepRunId = (last?.state === 'pending' && ['swipe', 'regenerate', 'continue'].includes(type)) ? last.run : null;
        for (let i = chat.length - 1; i >= 0; i--) {
            const q = chat[i]?.extra?.qrShelf;
            if (q?.state === 'pending' && q.run !== keepRunId) chat.splice(i, 1);
        }
    } catch (e) {
        console.error(LOG, 'interceptor', e);
    }
}
