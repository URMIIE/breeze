// 메시지별 정규식 유지가 화면에 실제로 먹는지 켤 때 스스로 시험한다.
// 이 기능은 정규식 단계에서 메시지마다 쓸 목록을 바꾼다. 그런데 다른 확장이 그리기 결과를 글로만 찾아 저장해 두고
// 정규식 단계 앞에서 대신 내주면, 같은 글의 메시지는 다른 프리셋 것이어도 먼저 저장된 모양으로 보인다.
// 확장 이름이나 그쪽 속사정은 보지 않고 결과만 본다: 저장하지 않는 시험 메시지를 같은 글로 두 번 그리되,
// 첫 번은 빈 목록, 둘째 번은 시험 낱말을 바꾸는 목록으로 그린다. 둘째 결과에 시험 낱말이 남아 있으면 앞 결과를 누가 대신 내준 것.
// 시험 메시지는 채팅 배열 끝에 잠깐 넣었다가 같은 동기 흐름 안에서 빼므로, 그 사이에 저장이나 다른 코드가 끼지 않는다.
import { chat } from '../../../../../../script.js';
import { regex_placement } from '../../../../regex/engine.js';
import { drawWith } from './scripts.js';

const WORD = 'breezeselfcheck';

function probeScript(token) {
    return {
        id: `breeze-self-check-${token}`,
        scriptName: '',
        findRegex: `/${WORD}${token}/g`,
        replaceString: 'ok',
        trimStrings: [],
        placement: [regex_placement.AI_OUTPUT],
        disabled: false,
        markdownOnly: true,
        promptOnly: false,
        runOnEdit: false,
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
    };
}

/**
 * 메시지마다 고른 정규식 목록이 화면 그리기에 먹는지.
 * @param {object} c 실리태번 getContext()
 * @returns {boolean|null} 먹으면 true, 다른 쪽이 앞 결과를 대신 내주면 false, 시험할 수 없으면 null
 */
export function listReachesScreen(c) {
    if (typeof c?.messageFormatting !== 'function' || !Array.isArray(chat)) return null;
    const token = Math.random().toString(36).slice(2, 10);
    const text = `${WORD}${token}`;
    const at = chat.length;
    const name = c.name2 || 'breeze';
    chat.push({ name, is_user: false, is_system: false, mes: text, extra: {}, swipe_id: 0, swipes: [text] });
    try {
        drawWith([], () => c.messageFormatting(text, name, false, false, at));
        const out = drawWith([probeScript(token)], () => c.messageFormatting(text, name, false, false, at));
        return !String(out).includes(text);
    } catch (e) {
        console.debug('[Breeze] 메시지별 정규식 유지 스스로 시험', e);
        return null;
    } finally {
        if (chat[at]?.mes === text) chat.splice(at, 1);
    }
}
