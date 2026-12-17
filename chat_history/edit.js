// 채팅 기록 관리의 자료 고치기: 지우기, 되살리기, 옮기기, 넣기, 숨기기.
// 실리태번 deleteMessage(script.js)와 같은 차례로 고친다: chat 을 바꾸고 → 화면 칸을 지우거나 다시 그리고 → 칸 번호를 다시 매기고 → 저장 → 이벤트.
// 저장(채팅 전체)과 이벤트(다른 확장이 차례로 처리)는 긴 채팅에서 오래 걸린다. 그 전에 changed() 를 불러 창이 목록을 먼저 바꾸게 한다.
// 칸 번호: 실리태번은 채팅 끝부분만 그린다(불러올 메시지 수). 그 앞(화면 밖)에서 지우거나 넣으면 그려진 칸의 첫 번호가 그만큼 바뀌므로
//   바뀐 첫 번호를 계산해 updateViewMessageIds 에 직접 넘긴다. 넘기지 않으면 지금 칸의 첫 번호를 그대로 써서, 화면 밖 메시지를 지운 만큼
//   칸 번호가 chat 과 어긋나고, 어긋난 칸을 다시 그릴 때 없는 메시지를 읽다 오류가 난다.
// 다시 그리기는 내용이 바뀐 첫 칸부터 끝까지만 redisplayChat 으로(채팅 다시 열기는 무거워서 쓰지 않음).
import * as stScript from '../../../../../script.js';   // isGenerating 은 버전마다 있을 수도 없을 수도 있어서 이름공간으로
import { chat, chat_metadata, eventSource, event_types, saveChatConditional, updateViewMessageIds, getFirstDisplayedMessageId, redisplayChat, refreshSwipeButtons, system_avatar, name1, name2 } from '../../../../../script.js';
import { deleteItemizedPromptForMessage } from '../../../../itemized-prompts.js';
import { power_user } from '../../../../power-user.js';
import { getMessageTimeStamp } from '../../../../RossAscends-mods.js';
import { system_message_types } from '../../../../system-messages.js';

const NARRATOR_NAME = 'System';   // 실리태번 /sys 의 기본 이름(slash-commands.js NARRATOR_NAME_DEFAULT, 내보내지 않는 값)

/** 고칠 수 없는 때의 까닭. 고칠 수 있으면 '' */
export function busyReason() {
    const generating = typeof stScript.isGenerating === 'function' ? stScript.isGenerating() : stScript.is_send_press;
    if (generating) return '답을 받는 중이라 지금은 바꿀 수 없어요.';
    if (document.querySelector('#chat .mes .edit_textarea, #chat .mes .reasoning_edit_textarea')) return '편집 중인 메시지가 있어요. 편집을 끝낸 뒤 다시 눌러 주세요.';
    return '';
}

/** 채팅 안에 있는 번호만, 작은 것부터, 겹침 없이 */
export function cleanIds(ids) {
    return [...new Set(ids)].filter(i => Number.isInteger(i) && i >= 0 && i < chat.length).sort((a, b) => a - b);
}

/** 그려진 칸의 첫 번호. 그려진 칸이 없으면 null */
function firstDrawn() {
    const n = getFirstDisplayedMessageId();
    return Number.isFinite(n) ? n : null;
}

/**
 * chat 을 바꾼 뒤 화면을 맞춘다.
 * @param {number|null} first 바뀐 뒤 그려진 칸의 첫 번호(바꾸기 전에 그려진 칸이 없었으면 null)
 * @param {number} from 내용이 바뀐 첫 번호(번호만 밀렸으면 Infinity)
 */
async function redraw(first, from = Infinity) {
    const drawn = document.querySelector('#chat > .mes');
    if (!drawn || first === null) {
        // 그려진 칸이 다 지워졌거나 처음부터 없었음: 실리태번 printMessages 처럼 끝에서 불러올 메시지 수만큼
        if (!chat.length) return;
        document.querySelectorAll('#chat > .mes').forEach(n => n.remove());
        await redisplayChat({ startIndex: Math.max(0, chat.length - (power_user.chat_truncation || chat.length)), fade: false });
        return;
    }
    updateViewMessageIds(first);
    if (from < chat.length) await redisplayChat({ startIndex: Math.max(from, first), fade: false });
    refreshSwipeButtons();
}

/**
 * 메시지 여럿 지우기. 되살리기에 쓸 [{ id, message }](번호 작은 것부터)를 돌려준다.
 */
export async function removeMessages(ids, changed) {
    const list = cleanIds(ids);
    if (!list.length) return [];
    const first = firstDrawn();
    const removed = list.map(id => ({ id, message: chat[id] }));
    // 뒤에서부터 지워야 앞 번호가 그대로다. 칸 번호도 아직 옛 번호라 같은 번호로 찾는다
    for (const id of [...list].reverse()) {
        chat.splice(id, 1);
        document.querySelector(`#chat > .mes[mesid="${id}"]`)?.remove();
        deleteItemizedPromptForMessage(id);
    }
    chat_metadata.tainted = true;
    await redraw(first === null ? null : first - list.filter(id => id < first).length);
    changed?.();
    await saveChatConditional();
    await eventSource.emit(event_types.MESSAGE_DELETED, chat.length);
    return removed;
}

/** removeMessages 가 돌려준 것을 제자리에 되돌린다 */
export async function restoreMessages(removed, changed) {
    if (!removed?.length) return;
    let first = firstDrawn();
    // 작은 번호부터 넣으면 각자 원래 번호에 들어간다. 그려진 칸보다 앞에 들어간 만큼 칸 첫 번호가 밀림
    for (const { id, message } of removed) {
        chat.splice(id, 0, message);
        if (first !== null && id < first) first++;
    }
    chat_metadata.tainted = true;
    const from = first === null ? Infinity : (removed.find(r => r.id >= first)?.id ?? Infinity);
    await redraw(first, from);
    changed?.();
    await saveChatConditional();
}

/** 고른 것을 before 번호 앞으로 옮겨도 그대로인지(이어진 묶음을 자기 안이나 바로 앞뒤로) */
export function moveChangesNothing(ids, before) {
    const list = cleanIds(ids);
    if (!list.length) return true;
    const joined = list.at(-1) - list[0] === list.length - 1;
    return joined && before >= list[0] && before <= list.at(-1) + 1;
}

/**
 * 고른 메시지를 지금 차례 그대로 묶어 before 번호 메시지 앞으로 옮긴다(before = chat.length 면 맨 끝).
 * 떨어진 메시지를 골라도 고른 것만 옮긴다. 옮겼으면 true
 */
export async function moveMessages(ids, before, changed) {
    const list = cleanIds(ids);
    if (!list.length || !(before >= 0 && before <= chat.length) || moveChangesNothing(list, before)) return false;
    const picked = list.map(id => chat[id]);
    const at = before - list.filter(id => id < before).length;
    for (const id of [...list].reverse()) chat.splice(id, 1);
    chat.splice(at, 0, ...picked);
    chat_metadata.tainted = true;
    const from = Math.min(list[0], at);
    const to = Math.max(list.at(-1), at + list.length - 1);
    const first = firstDrawn();
    if (first !== null && to >= first) await redraw(first, from);
    changed?.();
    await saveChatConditional();
    return true;
}

export const isNarrator = (m) => m?.extra?.type === system_message_types.NARRATOR;
const isCharacter = (m) => m && !m.is_user && !m.extra?.type;

/** 그 자리 가까이(앞쪽 먼저)에서 조건에 맞는 메시지: 넣을 메시지의 이름과 그림을 이어받는다 */
function nearest(at, test) {
    for (let i = at - 1; i >= 0; i--) if (test(chat[i])) return chat[i];
    for (let i = at; i < chat.length; i++) if (test(chat[i])) return chat[i];
    return null;
}

/** role: 'user' | 'char' | 'narrator'. 실리태번 /send, /sendas, /sys 가 만드는 메시지와 같은 형식 */
function newMessage(at, role, text) {
    const base = { is_user: false, is_system: false, send_date: getMessageTimeStamp(), mes: text, extra: { api: 'manual' } };
    if (role === 'user') {
        const like = nearest(at, m => m?.is_user);
        return { ...base, name: like?.name ?? name1, is_user: true, ...(like?.force_avatar ? { force_avatar: like.force_avatar } : {}) };
    }
    if (role === 'narrator') {
        return { ...base, name: chat_metadata.narrator_name || NARRATOR_NAME, force_avatar: system_avatar, extra: { ...base.extra, type: system_message_types.NARRATOR } };
    }
    const like = nearest(at, isCharacter);
    const message = { ...base, name: like?.name ?? name2 };
    if (like?.force_avatar) message.force_avatar = like.force_avatar;
    if (like?.original_avatar) message.original_avatar = like.original_avatar;
    message.swipe_id = 0;
    message.swipes = [text];
    message.swipe_info = [{ send_date: message.send_date, gen_started: null, gen_finished: null, extra: { api: 'manual' } }];
    return message;
}

/** at 번호 자리에 새 메시지를 넣는다(at = chat.length 면 맨 끝). 실리태번이 메시지를 넣을 때와 같은 이벤트를 낸다 */
export async function insertMessage(at, role, text, changed) {
    if (!(at >= 0 && at <= chat.length) || !String(text).trim()) return false;
    const message = newMessage(at, role, String(text));
    let first = firstDrawn();
    chat.splice(at, 0, message);
    chat_metadata.tainted = true;
    if (first !== null && at < first) first++;
    await redraw(first, first !== null && at >= first ? at : Infinity);
    changed?.();
    await saveChatConditional();
    const shown = !!document.querySelector(`#chat > .mes[mesid="${at}"]`);
    if (role === 'char') {
        await eventSource.emit(event_types.MESSAGE_RECEIVED, at, 'extension');
        if (shown) await eventSource.emit(event_types.CHARACTER_MESSAGE_RENDERED, at, 'extension');
    } else {
        await eventSource.emit(event_types.MESSAGE_SENT, at);
        if (shown) await eventSource.emit(event_types.USER_MESSAGE_RENDERED, at);
    }
    return true;
}

/** 숨기기(hide 가 true)와 보이기. 실리태번 hideChatMessageRange 와 같은 일인데, 그 함수는 부를 때마다 채팅 전체를 저장해서 떨어진 메시지를 고르면 여러 번 저장한다. 여기선 한 번만 */
export async function setHidden(ids, hide, changed) {
    const list = cleanIds(ids);
    if (!list.length) return;
    for (const id of list) {
        chat[id].is_system = hide;
        document.querySelector(`#chat > .mes[mesid="${id}"]`)?.setAttribute('is_system', String(hide));
    }
    refreshSwipeButtons();
    changed?.();
    await saveChatConditional();
}
