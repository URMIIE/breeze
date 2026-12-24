// 메시지가 바뀌었다는 이벤트 처리: 원문이 바뀐 답의 옛 번역 떼기, 실리태번 메시지 수정(연필) 들어감과 취소, 번역이 붙었을 때의 원문 적기.

import { viewOf, dropOldReasoning } from '../store/message.js';
import { noteAttached, sourceEdited } from '../store/edited.js';

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {object} deps.queue 번역 줄(job/queue.js)
 * @param {(text: string) => string | number} deps.hash 원문 해시(getStringHash)
 * @param {(message: object) => string} deps.sourceOf 매크로를 푼 원문
 * @param {(message: object) => object} deps.skipRulesFor 그 메시지의 뺄 글 규칙
 * @param {(id: number) => void} deps.paintMessage 그 메시지의 버튼과 보기 방식을 다시 그린다
 * @param {(id: number, message?: object) => boolean} deps.redrawMessage 그 메시지를 다시 그린다
 * @param {(id: number) => void} deps.redrawReasoning 그 메시지의 추론 칸만 다시 그린다
 */
export function createMessageUpdates(deps) {
    const { context, queue, hash } = deps;

    // 실리태번 메시지 수정에 들어간 메시지 번호. 수정을 끝내거나 취소하면 실리태번이 본문을 번역(display_text)이 아닌 원문(mes)으로 다시 그린다
    // (public/script.js messageEditCancel · messageEditDone). 원문이 그대로면 번역 보기로 되돌려야 해서 들어간 것을 적어 둔다
    const sourceEditing = new Set();

    /** 번역 일이 끝난 뒤: 번역이 붙어 있으면 그때의 원문을 적어 둔다(뒤에 그림 표시만 바뀐 것을 가리려고) */
    function noteShown(message) {
        if (message && viewOf(message) !== 'none') noteAttached(message, deps.sourceOf(message));
    }

    /**
     * 메시지가 바뀌었다는 이벤트: 번역이 붙은 답의 원문이 바뀌었으면 옛 글의 번역을 뗀다(그림 표시만 바뀌었으면 번역문의 그 자리만 바꾼다).
     * 뗀 번역은 store/edited.js 가 맡아 두고, 다시 번역할 때 글이 그대로인 문단에 쓴다.
     */
    function onMessageUpdated(id) {
        const c = context(), message = c.chat?.[Number(id)];
        const fromEdit = sourceEditing.delete(Number(id));
        if (!message || queue.find(message)) return;
        dropStaleReasoning(id);
        const source = deps.sourceOf(message);
        const done = sourceEdited(message, source, String(hash(source)), deps.skipRulesFor(message), hash);
        if (done === 'same') {
            if (fromEdit && viewOf(message) === 'shown') c.updateMessageBlock(Number(id), message);
            return;
        }
        c.updateMessageBlock(Number(id), message);
        deps.paintMessage(Number(id));
        // 편집 저장은 실리태번이 이 이벤트 뒤에 저장한다. 그림 표시만 바뀐 것, 수정 밖에서 원문이 바뀐 것(다른 확장이 낸 이벤트)은 여기서 저장한다
        if (done === 'pictures' || (done === 'kept' && !fromEdit)) c.saveChat();
    }

    /**
     * 지금 추론과 맞지 않는 추론 번역을 떼고 추론 자리를 다시 그린다. 저장은 하지 않는다.
     * 새 스와이프를 받은 뒤에도 부른다: 실리태번이 새 스와이프로 넘어갈 때 본문 번역만 지우고 추론 번역은 남긴다(public/script.js clearMessageData)
     * @returns {boolean} 뗐나
     */
    function dropStaleReasoning(id) {
        if (!dropOldReasoning(context().chat?.[Number(id)])) return false;
        deps.redrawReasoning(Number(id));
        return true;
    }

    /** 답 받기가 끝났다. 받다가 서버 오류로 끊긴 스와이프는 그렸다는 이벤트가 없어 여기서 뗀다. 중간 메시지의 스와이프일 수도 있어 채팅 전체를 본다(추론 번역이 있는 답만 견준다) */
    function dropAllStaleReasoning() {
        (context().chat ?? []).forEach((message, id) => dropStaleReasoning(id));
    }

    /** 추론을 고치거나 지웠다. 실리태번은 이 이벤트보다 먼저 저장하므로 뗀 것을 여기서 저장한다 */
    function onReasoningChanged(id) {
        if (dropStaleReasoning(id)) context().saveChat();
    }

    /** 실리태번 메시지 수정(연필)에 들어갔다: 번호만 적는다(onMessageUpdated 가 읽는다) */
    const editStarted = id => { sourceEditing.add(id); };

    /** 수정 취소 뒤: 실리태번은 원문을 그려 놓는다. 번역이 붙은 답이면 번역 보기로 다시 그린다(수정 중에 도착한 번역도 여기서 보인다) */
    function editCancelled(id) {
        const message = context().chat?.[id];
        sourceEditing.delete(id);
        if (message && viewOf(message) === 'shown') deps.redrawMessage(id, message);
    }

    return { noteShown, onMessageUpdated, onReasoningChanged, dropStaleReasoning, dropAllStaleReasoning, editStarted, editCancelled };
}
