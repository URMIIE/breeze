// QR 답 메시지 표시: 출처 표시, 숨기기, 답을 QR 기록으로 옮기기 · 되살리기, 다음 요청에서 빼기
import { removeOnPurpose } from '../lib/planned_removal.js';
import { ctx, SRC_FALLBACK_KEY, LOG, isGenerating, keyOf, S, shelfHooks, shelfState } from './state.js';
import { shelfItemOf } from './data.js';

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
    // /cut 이 바로 채팅을 저장하는데, 그 저장은 서버의 마지막 메시지가 빠지는 꼴이라 저장 앞 보관 검사가 덮어쓰기로 보고 사본을 남겼다.
    // 그래서 빼는 메시지를 알리고 그 /cut 동안만 그 검사가 이 메시지들은 건너뛰게 한다
    for (const [a, b] of ranges) {
        const doomed = ctx().chat.slice(a, b + 1);
        await removeOnPurpose(doomed, () => ctx().executeSlashCommandsWithOptions(`/cut ${a === b ? a : `${a}-${b}`}`, { handleParserErrors: true }));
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
let selfEmit = 0;
/** Lets renderers (helper iframes, translators, regex HTML) redo a message we redrew. */
async function emitRenderEvent(id) {
    const c = ctx();
    const msg = c.chat[id];
    if (!msg || !mesElement(id)) return;
    const type = renderOriginOf(msg) === 'user' ? c.eventTypes.USER_MESSAGE_RENDERED : c.eventTypes.CHARACTER_MESSAGE_RENDERED;
    selfEmit++;
    try { await c.eventSource.emit(type, id, 'qrshelfplus'); } catch (e) { console.warn(LOG, 'emit', e); } finally { selfEmit--; }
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
        // 하나도 못 지웠으면 기록에 넣은 것도 되돌림 — 채팅에 남은 답을 다음에 치울 때 기록에 두 번 들어가지 않게
        if (left.length === doomed.length) for (const e of pushed) { const i = store.indexOf(e); if (i >= 0) store.splice(i, 1); }
        throw failed ?? new Error(`메시지 ${left.length}개를 채팅에서 지우지 못했어요`);
    }
}

/** 치우기를 눌렀을 때: 그 실행의 답에 스와이프가 여럿이면 '보고 있는 답만'과 '전부' 가운데 물음(사용자 2026-12-08, 자동 치우기, '다시'는 묻지 않고 전부).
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
 * 채팅 메시지(dropViewedSwipe)와 QR 기록 속 메시지(archive-panel.js dropPage)가 같이 씀
 */
export function dropSwipe(m, k) {
    const sw = m.swipes, cur = Math.min(Math.max(m.swipe_id ?? 0, 0), sw.length - 1);
    sw.splice(k, 1);
    m.swipe_info?.splice(k, 1);
    m.swipe_id = Math.min(cur > k ? cur - 1 : cur, sw.length - 1);
    m.mes = sw[m.swipe_id];
    return m.swipe_info?.[m.swipe_id];
}
/** 채팅 메시지에서 보고 있는 스와이프를 빼고 이웃 스와이프를 펼침 */
function dropViewedSwipe(m, q) {
    const info = dropSwipe(m, Math.min(Math.max(m.swipe_id ?? 0, 0), m.swipes.length - 1));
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

/** only: 스와이프가 여럿인 답은 보고 있는 답만 기록으로 옮기고 나머지는 채팅에 둠(그 실행의 다른 메시지도 함께 남고 새 실행 번호를 받음) */
export async function foldPending(onlyRun = null, only = false) {
    if (isGenerating()) { toastr.info('생성이 끝난 뒤에 치울게요.'); return false; }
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
            anchor: { at: -1, date: ref?.send_date ?? '' }, msgs: keep.map(m => stay.includes(m) ? oneSwipeLine(m) : lineMsg(m)),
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
    if (m.is_user) { toastr.info('내 메시지는 치우지 않아요.', 'QR 책장'); return; }
    if (m.extra?.qrShelf?.state === 'boxed') return;
    // 스와이프가 여럿이면 '보고 있는 답만'과 '전부' 가운데 물음(치우기 버튼과 같음)
    const pick = await askFoldPick(m);
    if (!pick) return;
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
            toastr.info('다시 치우기 전으로 돌렸어요.');
        },
    });
}

export async function rerun(run) {
    const c = ctx();
    const m = c.chat.find(x => x?.extra?.qrShelf?.run === run);
    const key = m?.extra?.qrShelf?.key;
    const found = findItemAnySection(key);
    const item = found && (shelfItemOf(found.set, found.qr) ?? found);
    await foldPending(run);
    if (item) await shelfHooks.runQr(item); else toastr.warning('원래 QR을 찾지 못했어요.');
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
 *  only=true 면 그 답 하나만(스와이프 하나짜리 메시지로) 넣고 항목은 기록에 남김(그 답을 빼는 일은 부른 쪽이).
 */
export async function restoreEntry(entry, pos, pick = null) {
    if (shelfState.busy || isGenerating()) { toastr.info('생성이 끝난 뒤에 해 주세요.'); return false; }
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
        applyHiddenFlags(msg, false);
        // 답 하나만 넣을 때: 남은 스와이프 기록도 그 답 것 하나로(표시를 다 고친 뒤의 extra 를 그대로)
        return one ? asOneSwipe(msg) : msg;
    });
    const at = S().restoreAtUse && Number.isInteger(pos) ? Math.max(0, pos + 1) : c.chat.length;
    const middle = at < c.chat.length;
    if (middle) c.chat.splice(at, 0, ...msgs);
    else for (const msg of msgs) { c.chat.push(msg); c.addOneMessage(msg); }
    const store = c.chatMetadata.qrShelfArchive ?? [];
    const i = pick?.only ? -1 : store.indexOf(entry);
    if (i >= 0) store.splice(i, 1);
    if (middle) shiftOtherIds(at, msgs.length);
    await c.saveChat();
    await c.saveMetadata();
    if (middle) await c.reloadCurrentChat();
    // 끝에 붙인 것은 addOneMessage 로 그리기만 해서 '다 그려짐' 신호가 없음 → 그 신호로 HTML 을 그리는 확장(태번 헬퍼 등)이
    // 답을 몰라 코드가 그대로 보였음(사용자 2026-12-08). 실리태번이 답을 받을 때처럼 하나씩 알림
    else for (const msg of msgs) await emitRenderEvent(c.chat.indexOf(msg));
    shelfHooks.decorateChat();
    showFromTop(msgs[0]);
    toastr.success(middle ? `#${at} 자리에 넣었어요.` : '채팅으로 꺼냈어요.');
    return true;
}

/** 넣은 답을 첫머리부터 보이게(실리태번은 끝에 붙이면 맨 아래로 내림, 사용자 2026-12-08 '맨 밑 아니고 맨 위').
 *  그 내림은 다음 화면 직전에 돌아서 두 화면 뒤에 옮김 */
function showFromTop(msg) {
    requestAnimationFrame(() => requestAnimationFrame(() => {
        const chat = document.getElementById('chat');
        const el = mesElement(ctx().chat.indexOf(msg));
        if (!chat || !el) return;
        chat.scrollTop += el.getBoundingClientRect().top - chat.getBoundingClientRect().top;
    }));
}

/**
 * 중간에 끼우면 그 뒤 메시지 번호가 n 씩 밀린다. 번호로만 기억하는 다른 확장의 기록을 같이 민다.
 * - SillyTavern-Highlighter: 형광펜 · 책갈피를 채팅 파일마다 mesId 로 저장(extension_settings, 그 확장의 state.settings 와 같은 객체).
 * ST-memoria 는 채팅을 다시 열 때 글 해시로 번호를 다시 찾아서(reconcileWithChat) 따로 할 일이 없다.
 */
function shiftOtherIds(from, n) {
    const c = ctx();
    const hl = c.extensionSettings?.['SillyTavern-Highlighter'];
    const file = c.getCurrentChatId?.();
    if (!hl || !file) return;
    let moved = 0;
    const shift = list => {
        for (const it of list ?? []) {
            if (!Number.isInteger(it?.mesId) || it.mesId < from) continue;
            it.mesId += n;
            if (typeof it.label === 'string') it.label = it.label.replace(/#\d+$/, `#${it.mesId}`);
            moved++;
        }
    };
    for (const byChat of Object.values(hl.highlights ?? {})) shift(byChat?.[file]?.highlights);
    for (const byChat of Object.values(hl.bookmarks ?? {})) shift(byChat?.[file]?.bookmarks);
    if (moved) { c.saveSettingsDebounced(); console.info(LOG, `형광펜, 책갈피 ${moved}개의 메시지 번호를 ${n}씩 밀었어요`); }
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
