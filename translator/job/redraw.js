// 메시지 다시 그리기: 실리태번의 메시지 다시 그리기, 우리 버튼과 보기 방식, 바뀌었다고 알리기. 보기 설정도 여기 둔다.

import { DEFAULT_VIEW } from '../store/settings.js';

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {object} deps.layers 쓰는 곳 셋(store/layers.js)
 * @param {() => object | null} deps.ui 메시지 버튼(ui/message/buttons.js mountButtons 가 내준 것). 붙이기 전이면 null
 * @param {() => object | null} deps.show 보기 방식(ui/message/show.js mountShow 가 내준 것). 붙이기 전이면 null
 * @param {() => void} deps.guardOthers 함께 켠 다른 번역 확장 감싸기(job/other-translators.js guard)
 */
export function createRedraw(deps) {
    const { context, layers } = deps;

    // 보기 설정. 문단을 그릴 때마다 쓰는 곳 셋을 합쳐 읽지 않게 여기 두고, 채팅이 바뀌거나 설정 패널에서 바꿨을 때만 다시 읽는다
    let viewSetting = DEFAULT_VIEW;

    /** 그 메시지의 버튼과 보기 방식을 다시 그린다 */
    const paintMessage = id => {
        const el = document.querySelector(`#chat > .mes[mesid="${id}"]`);
        if (!el) return;
        deps.ui()?.paint(el);
        deps.show()?.paint(id);
    };

    const paintAll = () => { deps.ui()?.paint(); deps.show()?.paintAll(); };

    /**
     * 번역이 막 붙은 답을 화면에 한 번에 그린다(job/run.js place 가 부른다).
     * 원문 먼저 보기이고 본문이 아직 원문 그대로면 다시 그리지 않고 그 본문에 붙이기만 한다: 번역문으로 다시 그렸다가 문단을 원문으로 되돌리면
     *   글과 높이가 두 번 바뀌고, 카드 화면 프레임(iframe)도 새로 만들어져 출렁였다.
     * 그 밖에는 실리태번의 메시지 다시 그리기 뒤 같은 차례 안에서 보기 방식을 그리고 메시지가 바뀌었다고 알린다:
     *   실리태번의 메시지 다시 그리기는 알림을 내지 않아, 코드 칸에 든 카드 화면 프레임을 iframe 으로 그리는 쪽이 다음 알림까지 HTML 글을 그대로 두었다.
     */
    function drawPlaced(id, message, { fromSource }) {
        if (sourceEditingNow(id) || (fromSource && viewSetting.main === 'src' && deps.show()?.keepDrawn(id))) {
            // 본문은 그대로 두어도 같이 받은 추론 번역은 추론 칸에 그린다
            if (message.extra?.llmt_reasoning) redrawReasoning(id);
            return;
        }
        redrawMessage(id, message);
    }

    /**
     * 그 메시지를 다시 그린다: 실리태번의 메시지 다시 그리기 → 우리 버튼과 보기 방식 → 바뀌었다고 알림.
     * 실리태번 메시지 수정 중이면 본문은 건드리지 않고 버튼만 그린다(sourceEditingNow). 수정을 끝내거나 취소하면 그때 다시 그린다.
     * @returns {boolean} 본문까지 다시 그렸나
     */
    function redrawMessage(id, message = context().chat?.[id]) {
        const drawn = Boolean(message) && !sourceEditingNow(id);
        if (drawn) context().updateMessageBlock(id, message);
        const el = document.querySelector(`#chat > .mes[mesid="${id}"]`);
        if (el) deps.ui()?.paint(el);
        if (!drawn) return false;
        deps.show()?.paintNow(id);
        announce(id);
        return true;
    }

    /**
     * 그 메시지가 실리태번 메시지 수정(연필) 중인가. 수정 칸은 본문(.mes_text) 안에 있어서, 이때 메시지를 다시 그리면 수정 칸이 사라지고
     * 체크를 누를 때 화면에 그려진 번역문이 원문으로 저장된다. 수정을 끝내거나 취소하면 그때 다시 그린다(job/message-updates.js)
     */
    const sourceEditingNow = id => Boolean(document.querySelector(`#chat .mes[mesid="${id}"] .edit_textarea`));

    /** 그 메시지의 추론 칸만 다시 그린다. 화면에 올라와 있지 않은 메시지에 부르면 실리태번 함수가 오류를 낸다 */
    function redrawReasoning(id) {
        const el = document.querySelector(`#chat > .mes[mesid="${id}"]`);
        if (el) context().updateReasoningUI?.(el);
    }

    /** 다시 그린 메시지를 알린다: 실리태번의 메시지 다시 그리기는 알림을 내지 않아, 카드 상태창을 iframe 으로 그리는 쪽이 알림 전까지 스크립트를 글자로 둔다 */
    function announce(id) {
        const c = context();
        deps.guardOthers();
        c.eventSource.emit(c.eventTypes.MESSAGE_UPDATED, id);
    }

    /** 이 채팅의 번역을 지운 뒤: 화면에 올라와 있는 메시지만 다시 그린다 */
    function redrawCleared(ids) {
        deps.show()?.closeEdit();
        for (const id of ids) if (document.querySelector(`#chat > .mes[mesid="${id}"]`)) redrawMessage(id);
        paintAll();
    }

    const readView = () => { viewSetting = layers.view().settings.view ?? DEFAULT_VIEW; };

    return { paintMessage, paintAll, drawPlaced, redrawMessage, redrawReasoning, sourceEditingNow, redrawCleared, readView, view: () => viewSetting };
}
