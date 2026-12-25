// 형광펜과 책갈피가 QR 답을 따라다니게: 치울 때 기록에 담고, 채팅에 넣을 때 새 번호로 되돌리고, 밀린 번호를 맞춤
//   SillyTavern-Highlighter 는 형광펜과 책갈피를 메시지가 아니라 설정에 '채팅 파일, 메시지 번호, 스와이프 번호'로 적고,
//   메시지가 빠지거나 끼워져도 번호를 고치지 않는다. 다른 확장은 글이나 보낸 시각으로 메시지를 다시 찾으므로 여기서 건드리지 않는다.
// 기록 속 메시지에는 qrShelfMarks = { highlights, bookmarks } 로 담는다(번호는 넣을 때 새로 적음)
import { ctx, LOG } from './state.js';

const EXT = 'SillyTavern-Highlighter';
const KINDS = ['highlights', 'bookmarks'];
const PAINTER = `/scripts/extensions/third-party/${EXT}/src/highlight-dom.js`;
const store = () => ctx().extensionSettings?.[EXT];
const swipeOf = it => it.swipeId ?? 0;

/** 지금 채팅의 주인을 그 확장이 적는 이름들(단체, 캐릭터 그림 파일, 옛 판의 만든 날) */
function ownerKeys() {
    const c = ctx();
    if (c.groupId) return [`group_${c.groupId}`];
    const card = c.characters?.[c.characterId];
    return card ? [card.avatar, String(card.date_added)] : [];
}
/** 지금 채팅의 형광펜이나 책갈피 목록. make 면 없을 때 새로 만듦 */
function listOf(kind, make = false) {
    const all = store(), file = ctx().getCurrentChatId?.(), keys = ownerKeys();
    if (!all || !file || !keys.length) return null;
    for (const key of keys) {
        const list = all[kind]?.[key]?.[file]?.[kind];
        if (Array.isArray(list)) return list;
    }
    if (!make) return null;
    const byChat = (all[kind] ??= {})[keys[0]] ??= {};
    byChat[file] = { ...byChat[file], lastModified: Date.now(), [kind]: [] };
    return byChat[file][kind];
}
/** 번호와 이름표('이름#번호')를 새 번호로. 바뀌었으면 true */
function renumber(it, id) {
    if (it.mesId === id) return false;
    it.mesId = id;
    if (typeof it.label === 'string') it.label = it.label.replace(/#\d+$/, `#${id}`);
    return true;
}
/** k 번째 스와이프 하나짜리가 될 메시지의 것만. 책갈피는 메시지에 단 것이라 나머지 답이 남는 쪽에 둠 */
export function onlySwipe(marks, k) {
    const highlights = (marks?.highlights ?? []).filter(h => swipeOf(h) === k).map(h => ({ ...h, swipeId: 0 }));
    return highlights.length ? { highlights } : undefined;
}
/** k 번째 스와이프가 빠진 뒤: 그 답의 것은 빼고 뒤 스와이프 번호를 당김 */
export function withoutSwipe(marks, k) {
    if (!marks?.highlights) return marks;
    const highlights = marks.highlights.filter(h => swipeOf(h) !== k).map(h => (swipeOf(h) > k ? { ...h, swipeId: swipeOf(h) - 1 } : h));
    return { ...marks, highlights };
}

// ---------- 치우기 ----------
/** 채팅 index 번 메시지의 것을 기록용 사본(line)에 담음. swipe 를 주면 그 스와이프 것만.
 *  그 확장의 목록에서는 메시지가 실제로 빠진 뒤에(followCut, dropSwipeMarks) 뺌: 못 빼면 그대로 남게 */
export function carryMarks(line, index, swipe = null) {
    const marks = {};
    for (const kind of KINDS) {
        const own = (listOf(kind) ?? []).filter(it => it?.mesId === index);
        if (own.length) marks[kind] = own;
    }
    const kept = swipe === null ? marks : onlySwipe(marks, swipe);
    if (!kept || !Object.keys(kept).length) return line;
    line.qrShelfMarks = structuredClone(kept);
    return line;
}
/** 채팅 메시지에 다른 스와이프가 남고 k 번째만 빠질 때(그 답의 것은 기록에 담긴 뒤) */
export function dropSwipeMarks(index, k) {
    const list = listOf('highlights');
    if (!list) return;
    let changed = false;
    for (const it of list.filter(h => h?.mesId === index)) {
        if (swipeOf(it) === k) list.splice(list.indexOf(it), 1);
        else if (swipeOf(it) > k) it.swipeId = swipeOf(it) - 1;
        else continue;
        changed = true;
    }
    if (changed) ctx().saveSettingsDebounced();
}
/**
 * a~b 번 메시지를 빼는 동안 번호를 따라 맞춤. 빼기 전에 부르고, 돌려받은 함수를 메시지가 빠질 때마다, 그리고 다 뺀 뒤 부름.
 * 빼기 전에 적어 둔 메시지로 자리를 찾으므로 여러 번 불러도 같다. 그사이 채팅을 다시 읽어 메시지가 모두 새 객체가 됐으면 뺀 개수로 셈
 */
export function followCut(a, b) {
    const before = [...ctx().chat], chatId = ctx().getCurrentChatId?.(), n = b - a + 1;
    const marks = KINDS.flatMap(kind => (listOf(kind) ?? [])
        .filter(it => Number.isInteger(it?.mesId) && before[it.mesId])
        .map(it => ({ kind, it, id: it.mesId })));
    return () => {
        const c = ctx();
        if (!marks.length || c.getCurrentChatId?.() !== chatId) return;
        const at = new Map(c.chat.map((m, i) => [m, i]));
        const same = before.some(m => at.has(m));
        if (!same && c.chat.length !== before.length - n) return;   // 어디로 갔는지 알 수 없으면 그대로 둠
        const byCount = id => (id < a ? id : id > b ? id - n : undefined);
        let changed = 0;
        for (const { kind, it, id } of marks) {
            const now = same ? at.get(before[id]) : byCount(id);
            if (now !== undefined) { if (renumber(it, now)) changed++; continue; }
            // 빠진 메시지의 것은 목록에서도 뺌(기록에 담지 않는 내 메시지나 지시 것도): 두면 그 번호에 온 다음 메시지에 붙음
            if (id < a || id > b) continue;
            const list = listOf(kind), i = list?.indexOf(it) ?? -1;
            if (i >= 0) { list.splice(i, 1); changed++; }
        }
        if (changed) c.saveSettingsDebounced();
    };
}

// ---------- 채팅에 넣기 ----------
/** 같은 id 가 어느 채팅에든 있나. 분기 채팅은 기록도 복사해 가서 양쪽에서 꺼내면 id 가 겹치고, 그 확장은 id 로 찾아 엉뚱한 채팅 것을 고침 */
const idTaken = (kind, id) => Object.values(store()[kind] ?? {}).some(byChat => Object.values(byChat ?? {}).some(d => d?.[kind]?.some(x => x.id === id)));
/** msgs 를 at 번 자리에 넣은 뒤: 뒤로 밀린 메시지의 것을 밀고(middle), 담아 둔 것을 새 번호로 되돌림 */
export function insertMarks(at, msgs, middle) {
    if (!store()) return;   // 그 확장을 쓰지 않으면 메시지에 담긴 채로 둠
    let changed = 0;
    if (middle) for (const kind of KINDS) for (const it of listOf(kind) ?? []) if (Number.isInteger(it?.mesId) && it.mesId >= at && renumber(it, it.mesId + msgs.length)) changed++;
    msgs.forEach((msg, j) => {
        for (const kind of KINDS) {
            const own = msg.qrShelfMarks?.[kind];
            const list = own?.length ? listOf(kind, true) : null;
            if (!list) continue;
            for (const it of own) {
                const back = structuredClone(it);
                if (idTaken(kind, it.id)) back.id = `${it.id}-r${Date.now().toString(36)}${changed}`;
                renumber(back, at + j);
                list.push(back);
                changed++;
            }
        }
        delete msg.qrShelfMarks;
    });
    if (changed) { ctx().saveSettingsDebounced(); console.info(LOG, `형광펜, 책갈피 ${changed}개의 메시지 번호를 맞췄어요`); }
}

// ---------- 칠하기 ----------
// 찾아 칠하기는 그 확장의 함수를 그대로 씀(색 설정, 줄바꿈 맞추기가 채팅과 같게). 꺼져 있거나 없으면 아무 일도 안 함
/** 기록 창의 답(box)에 그 스와이프의 형광펜을 칠함 */
export async function paintSaved(box, pg) {
    const own = (pg?.m?.qrShelfMarks?.highlights ?? []).filter(h => swipeOf(h) === pg.k);
    if (!own.length || !store()) return;
    try {
        const { highlightTextInElement } = await import(PAINTER);
        if (!box.isConnected) return;
        for (const h of own) [...box.querySelectorAll('.mes_text')].some(el => highlightTextInElement(el, h));
    } catch (e) { console.warn(LOG, '형광펜을 칠하지 못했어요', e); }
}
/** 채팅 메시지를 다시 그려 칠이 지워졌을 때 */
export async function repaintChat() {
    if (!listOf('highlights')?.length) return;
    try { (await import(PAINTER)).restoreHighlightsInChat(); } catch (e) { console.warn(LOG, '형광펜을 다시 칠하지 못했어요', e); }
}
