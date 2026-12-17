// 메시지마다의 뺄 글 규칙과 매크로를 푼 원문. 번역 재료와 화면의 문단 짝이 같은 규칙으로 글을 나누게 한 곳에서 만든다.

import { readSettings } from '../store/settings.js';
import { PRESET_REGEX_KEEP } from '../../lib/shared-keys.js';
import { holdRules } from './hold.js';
import { keptRules } from './kept.js';
import { frameRules } from './frame.js';
import { spacerRules } from './spacer.js';

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {() => object[]} deps.regexScripts 지금 켜진 화면용 정규식 목록(getRegexScripts({ allowedOnly: true }))
 */
export function createMessageRules(deps) {
    const { context } = deps;

    /** 그 메시지에 걸리는 화면용 정규식: 그 메시지를 만들 때 켜져 있던 목록을 아는 기능이 있으면 그것, 없으면 지금 켜진 목록 */
    const scriptsFor = id => globalThis[Symbol.for(PRESET_REGEX_KEEP)]?.scriptsFor?.(id) ?? deps.regexScripts();

    /**
     * 그 메시지의 뺄 글 규칙: 설정의 규칙에, 사용자가 '원문으로 볼 정규식' · '통째로 가릴 정규식'으로 골라 둔 화면용 정규식의 블록(rules/kept.js)과
     * 화면용 정규식의 프레임(rules/frame.js)을 더한다.
     * 번역 재료와 화면의 문단 짝이 같은 규칙으로 글을 나누게 둘 다 이것을 쓴다.
     */
    function skipRulesFor(message) {
        const c = context();
        return skipRulesIn(c, scriptsFor(c.chat?.indexOf(message) ?? -1), message);
    }

    /** 그 채팅(c)의 그 답에 걸리는 화면용 정규식 목록(scripts)으로 만든 뺄 글 규칙. 붙잡아 둔 채팅의 답에도 같은 것을 쓴다(job/translate-flow.js pinOpenChat) */
    function skipRulesIn(c, scripts, message) {
        const source = sourceOf(message, c);
        const picked = keptRules(c.extensionSettings, scripts, source);
        // 그 답을 그리는 정규식이 글자 그대로 찾는 프레임 · 칸 이름 · 【…】(rules/frame.js)
        const frame = frameRules(c.extensionSettings, scripts, source);
        return holdRules(readSettings(c.extensionSettings), c, [...picked, ...frame]);
    }

    /** 그 답을 그리는 정규식 가운데 띄어쓰기 대신 쓴 글자를 띄어쓰기로 되돌리는 것(rules/spacer.js) */
    const spacersFor = message => spacerRules(scriptsFor(context().chat?.indexOf(message) ?? -1));

    /** 매크로를 푼 원문. c: 붙잡아 둔 채팅의 답이면 그 채팅의 context(안 주면 지금 채팅) */
    function sourceOf(message, c = context()) {
        return c.substituteParams(message.mes, c.name1, message.name);
    }

    return { scriptsFor, skipRulesFor, skipRulesIn, spacersFor, sourceOf };
}
