// 메시지 고치기가 막히는 두 경우를 푼다.
// ① 삭제 모드에서 지우기를 누르면 실리태번은 채팅 저장과 '메시지 지움' 알림이 다 끝난 뒤에야 삭제 모드를 끝낸다.
//    그사이 누른 고치기(연필)는 삭제 모드라서 아무 일도 안 한다(긴 채팅일수록 저장이 길어 자주 걸림).
//    → 그 사이 누른 연필은 우리가 바로 고치는 칸을 연다. 저장이 끝나면 실리태번이 채팅을 맨 아래로 내리므로, 고치던 메시지를 보던 자리로 돌려 둔다.
// ② 고치는 칸이 열린 채 보내기 · 이어 쓰기 · 다시 만들기를 누르면, 실리태번은 칸 안의 고친 글을 채팅에 넣지 않은 채 요청을 보내거나
//    (보내기 · 다른 메시지 다시 만들기), 마지막 메시지를 고치는 중이면 '고치기를 먼저 끝내라'며 거절한다.
//    → 누른 것을 잠깐 붙잡고 고치는 칸의 확인을 대신 눌러 고친 글을 넣은 뒤, 누른 것을 그대로 다시 누른다.
// 끄면 붙인 감시를 모두 떼어 실리태번 원래 동작으로 돌아간다.
import { messageEdit, setEditedMessageId } from '../../../../../script.js';
import { shouldSendOnEnter } from '../../../../RossAscends-mods.js';
import { Popup } from '../../../../popup.js';

// 고친 글 확인이 끝나기를 기다리는 한도(안 잰 값). 넘으면 누른 것을 버린다(고친 글이 빠진 채 보내지 않게)
const COMMIT_WAIT = 10000;
const SEND_TARGETS = '#send_but, #option_regenerate, #option_continue, #mes_continue';

let api = null, chat = null, listeners = [];
let live = false, deleting = false, editHeld = null, committing = false, replaying = false;

const openEditor = () => chat?.querySelector('#curEditTextarea');
const offsetOf = (mes) => mes.getBoundingClientRect().top - chat.getBoundingClientRect().top;
// jQuery 가 .trigger('click') 끝에 원래 click() 을 한 번 더 부르는 순간(그 버튼의 처리는 이미 돌았음)
const jqueryDefaultClick = () => window.jQuery?.event?.triggered === 'click';

function again(fn) {
    replaying = true;
    try { fn(); } finally { replaying = false; }
}

// ① 지우는 사이 누른 연필
function onDeleteOk() {
    // 지울 메시지를 고르지 않고 누르면 실리태번이 그 자리에서 삭제 모드를 끝냄 → 기다릴 일이 없음
    deleting = !!chat.querySelector(':scope > .mes.selected');
    editHeld = null;
}

function editWhileDeleting(e, pencil) {
    // 이미 열린 칸이 있으면 손대지 않음: 앞 칸 확인과 새 칸 열기가 겹치면 고친 글이 다른 메시지로 들어갈 수 있음(실리태번처럼 무시됨)
    if (openEditor()) return;
    const mes = pencil.closest('.mes');
    const id = Number(mes?.getAttribute('mesid'));
    if (!Number.isInteger(id)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    editHeld = { id, offset: offsetOf(mes) };
    messageEdit(id);
}

// 저장이 끝나 실리태번이 맨 아래로 내린 직후(같은 차례, 화면에 나가기 전) 고치던 메시지를 보던 자리로
function onDeleted() {
    deleting = false;
    const held = editHeld;
    editHeld = null;
    const mes = held && chat.querySelector(`:scope > .mes[mesid="${held.id}"]`);
    if (!mes?.querySelector('#curEditTextarea')) return;
    chat.scrollTop += offsetOf(mes) - held.offset;
}

// 기다리는 동안 사람이 굴리면 그 자리를 새 기준으로(맨 아래로 내리는 실리태번 스크롤의 신호는 돌려 둔 뒤에 옴)
function onChatScroll() {
    if (!deleting || !editHeld) return;
    const mes = chat.querySelector(`:scope > .mes[mesid="${editHeld.id}"]`);
    if (mes) editHeld.offset = offsetOf(mes);
}

// ② 고치는 칸을 확인하고 끝나기를 기다림
function commitEdit() {
    const mes = openEditor()?.closest('.mes');
    const done = mes?.querySelector('.mes_edit_done');
    const id = Number(mes?.getAttribute('mesid'));
    if (!done) return Promise.resolve(false);
    const { eventSource, eventTypes } = api.ctx();
    return new Promise((resolve) => {
        let timer = 0;
        const onUpdated = (updated) => {
            if (Number(updated) !== id) return;
            // 실리태번은 이 알림을 받는 쪽이 다 끝난 뒤에야 '고치는 중' 표시를 지움. 받는 쪽이 오래 걸리면
            // 다시 누른 이어 쓰기 · 다시 만들기가 '고치는 중'으로 거절되므로, 칸은 이미 닫혔으니 표시를 먼저 지움
            setEditedMessageId(undefined);
            finish(true);
        };
        const finish = (ok) => {
            clearTimeout(timer);
            eventSource.removeListener(eventTypes.MESSAGE_UPDATED, onUpdated);
            resolve(ok);
        };
        timer = setTimeout(() => finish(false), COMMIT_WAIT);
        eventSource.on(eventTypes.MESSAGE_UPDATED, onUpdated);
        done.click();
    });
}

async function commitThen(e, replay) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (committing) return;
    committing = true;
    try {
        // 기다리는 사이 이 기능을 껐으면 다시 누르지 않음(실리태번 원래 동작으로)
        if (await commitEdit() && live) again(replay);
    } finally {
        committing = false;
    }
}

function onClick(e) {
    const t = e.target instanceof Element ? e.target : null;
    if (!t || replaying || jqueryDefaultClick()) return;
    if (t.closest('#dialogue_del_mes_ok')) return onDeleteOk();
    const pencil = deleting && t.closest('#chat .mes_edit');
    if (pencil) return editWhileDeleting(e, pencil);
    const action = t.closest(SEND_TARGETS);
    if (action && openEditor()) commitThen(e, () => action.click());
}

// 입력칸에서 Enter 로 보내기(실리태번과 같은 조건일 때만)
function onKey(e) {
    if (replaying || e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey) return;
    if (e.target?.id !== 'send_textarea' || !openEditor()) return;
    if (Popup.util.isPopupOpen() || !shouldSendOnEnter()) return;
    commitThen(e, () => document.getElementById('send_but')?.click());
}

function onChatChanged() {
    deleting = false;
    editHeld = null;
}

export function start(a) {
    api = a;
    chat = document.getElementById('chat');
    if (!chat) return;
    live = true;
    const { eventSource, eventTypes: ev } = a.ctx();
    const first = eventSource.makeFirst ? eventSource.makeFirst.bind(eventSource) : eventSource.on.bind(eventSource);
    first(ev.MESSAGE_DELETED, onDeleted);
    eventSource.on(ev.CHAT_CHANGED, onChatChanged);
    listeners = [[ev.MESSAGE_DELETED, onDeleted], [ev.CHAT_CHANGED, onChatChanged]];
    // 창 맨 바깥 잡기 단계: 실리태번의 문서 처리(jQuery)보다 먼저 받음
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey, true);
    chat.addEventListener('scroll', onChatScroll, { passive: true });
}

export function stop() {
    live = false;
    const { eventSource } = api.ctx();
    for (const [n, fn] of listeners) eventSource.removeListener?.(n, fn);
    listeners = [];
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('keydown', onKey, true);
    chat?.removeEventListener('scroll', onChatScroll);
    deleting = false;
    editHeld = null;
}
