// 함께 켠 다른 번역 확장이 우리 번역을 지우지 않게 그 확장의 알림 받는 함수를 한 겹 싸고, 이미 지워진 우리 번역은 채팅을 열 때 되살린다.
// 그 함수는 글(toString)로 찾는다. 실리태번 모듈을 직접 불러오지 않는다: getContext 와 해시 · 원문 · 다시 그리기 함수를 넘겨받는다.

import { owned, heal } from '../store/message.js';

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {(text: string) => string | number} deps.hash 원문 해시(getStringHash)
 * @param {(message: object) => string} deps.sourceOf 매크로를 푼 원문
 * @param {(id: number) => any} deps.redraw 그 메시지를 다시 그린다
 * @returns {{ guard(): void, heal(): void }}
 */
export function createOtherTranslatorGuards({ context, hash, sourceOf, redraw }) {
    /** 우리 번역이 붙어 있고, 원문이 번역한 때 그대로다 */
    function ownedAsTranslated(message) {
        if (!owned(message)) return false;
        return String(message.extra.original_text_hash) === String(hash(sourceOf(message)));
    }

    /**
     * 그 알림을 받는 남의 함수 가운데 글이 match 에 맞는 것을 한 겹 싸서, skip 이 참인 메시지에서는 부르지 않게 한다.
     * 알림을 낼 때마다 불려서, 한 번 글을 읽어 맞지 않은 함수는 seen 에 적어 두고 다시 읽지 않는다(새로 붙은 함수만 읽는다).
     * @returns {boolean} 싸 두었나(못 찾으면 false, 다음에 다시 찾는다)
     */
    function wrapListener(eventName, match, skip, seen) {
        const list = context().eventSource?.events?.[eventName];
        if (!Array.isArray(list)) return false;
        const at = list.findIndex((fn) => {
            if (typeof fn !== 'function' || fn.breezeGuard || seen.has(fn)) return false;
            if (match(Function.prototype.toString.call(fn))) return true;
            seen.add(fn);
            return false;
        });
        if (at < 0) return false;
        const inner = list[at];
        const guard = function (id) {
            if (skip(context().chat?.[Number(id)])) return undefined;
            return inner.apply(this, arguments);
        };
        guard.breezeGuard = true;
        list[at] = guard;
        return true;
    }

    /** 감쌀 것 하나: 찾을 때까지 알림마다 다시 찾고, 처음 못 찾았을 때 한 번만 적는다(그 확장을 안 켰으면 늘 못 찾는다) */
    function target(name, eventKey, match, skip) {
        const seen = new WeakSet();
        let done = false, told = false;
        return () => {
            if (done) return;
            done = wrapListener(context().eventTypes[eventKey], match, skip, seen);
            if (!done && !told) { told = true; console.debug(`[번역] 함께 켠 번역 확장의 알림 함수를 아직 못 찾았어요(${name}). 그 확장이 꺼져 있으면 그대로예요`); }
        };
    }

    const targets = [
        // ── 실리태번 기본 번역 확장(translate)과 같이 켜 둔 경우 ──
        // 그 확장은 '메시지 갱신' 알림을 받으면 자동 번역이 '없음'일 때 그 메시지의 display_text 를 지우고 원문으로 다시 그린다
        // (public/scripts/extensions/translate/index.js:628 translateMessageEdit). 우리는 번역을 붙일 때마다 그 알림을 내므로
        // 번역이 끝나자마자 원문으로 돌아갔다(제보 2026-12-05). 그 확장의 알림 받는 함수를 한 겹 싸서, 우리 번역이 붙은 메시지는 건너뛰게 한다.
        // 남의 번역(해시 없는 display_text)과 번역 없는 메시지는 그 확장이 하던 대로 한다. 그 함수를 못 찾으면(꺼져 있거나 꼴이 바뀜) 아무것도 안 한다.
        target('기본 번역 · 메시지 갱신', 'MESSAGE_UPDATED',
            text => /shouldTranslateFunction\s*\(\s*\)/.test(text) && /translateFunction\s*\(/.test(text),
            message => owned(message)),
        // ── 다른 번역 확장 llm-translator-custom 과 같이 켜 둔 경우 ──
        // 그 확장은 '메시지 갱신' 알림을 메시지 수정으로 보고, 자기가 적은 원문(original_text_for_translation)과 같지 않으면 display_text 를 지운다.
        // 우리 번역에는 그 원문이 없어서 번역을 붙여 알림을 낼 때마다 지워졌다(제보 2026-12-06, 진단 결과 handleMessageEdit).
        // 스와이프 알림에서도 display_text 를 무조건 지워, 번역해 둔 스와이프로 돌아가도 원문으로 보였다.
        // 두 함수를 한 겹 싸서, 우리 번역이 붙어 있고 원문이 번역한 때와 같은 메시지는 건너뛰게 한다.
        // 원문을 실제로 고친 메시지(해시가 다름), 그 확장이 붙인 번역, 번역 없는 메시지는 그 확장이 하던 대로 한다.
        target('같은 뿌리 번역 · 메시지 갱신', 'MESSAGE_UPDATED',
            text => text.includes('original_text_for_translation') && text.includes('display_text'),
            ownedAsTranslated),
        target('같은 뿌리 번역 · 스와이프', 'MESSAGE_SWIPED',
            text => text.includes('display_text') && text.includes('showing-original'),
            ownedAsTranslated),
    ];

    return {
        /** 함께 켠 번역 확장들이 우리 번역을 지우지 않게 한다. 그 확장들이 나중에 켜질 수 있어 알림을 낼 때와 채팅을 열 때마다 부른다(찾은 뒤엔 바로 끝) */
        guard() { for (const run of targets) run(); },
        /** 이 채팅에서 기본 번역 확장이 지워 둔 우리 번역을 되살린다(store/message.js heal). 채팅을 열 때 한 번 */
        heal() {
            const c = context();
            const healed = [];
            (c.chat || []).forEach((message, id) => { if (heal(message, () => String(hash(sourceOf(message))))) healed.push(id); });
            if (!healed.length) return;
            for (const id of healed) if (document.querySelector(`#chat .mes[mesid="${id}"]`)) redraw(id);
            c.saveChat();
        },
    };
}
