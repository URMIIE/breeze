// 스스로 시험(self-check.js)이 '다른 쪽이 앞 결과를 대신 내준다'고 보면: 누가 내주는지 찾고, 다른 프리셋으로 그릴 메시지에서만 그 쪽을 건너뛴다.
// 메시지 꾸미기 훅(MessageFormatter) 목록을 읽는 자리와 훅을 건너뛰는 자리는 서버 플러그인이 넣는다(client-patches.mjs format_hooks).
// 누가: 따로 깐 확장의 훅을 확장마다 묶어, 한 묶음씩 빼고 스스로 시험을 다시 돌린다. 빼서 시험이 통과하는 묶음이 내주는 쪽.
// 건너뛰기: 그 묶음의 훅 전부(앞 단계에서 적은 것을 뒤 단계가 쓰므로 같이 뺌)를, breeze 가 지금과 다른 정규식 목록으로 그리는 메시지에서만.
//   나머지 메시지는 그쪽 저장 모양을 그대로 써서 빠른 그리기는 남는다.
import { chat } from '../../../../../../script.js';
import { getRegexScripts } from '../../../../regex/engine.js';
import { formatting_stage } from '../../../../../message-formatter.js';
import { fromSource, isOther } from '../../lib/who.js';
import { AI_OUTPUT } from './common.js';
import { provider, setFormattingId } from './scripts.js';
import { listReachesScreen } from './self-check.js';

const SKIP = Symbol.for('breeze.formatHookSkip');

/**
 * 앞 결과를 대신 내주는 확장과 그 훅들.
 * @returns {Promise<{ who: object, fns: Set<Function> }|null|undefined>} 찾으면 그 쪽, 못 찾으면 null, 훅 목록을 읽을 자리가 없으면(옛 서버 플러그인) undefined
 */
export async function findServingHooks(c) {
    const hooks = c?.messageFormatter?.breezeHooks?.();
    if (!Array.isArray(hooks)) return undefined;
    const groups = new Map();   // 확장 폴더 → { who, fns }
    for (const h of hooks) {
        const who = await fromSource(h.fn).catch(() => null);
        if (!isOther(who)) continue;
        const key = who.folder || who.name;
        if (!groups.has(key)) groups.set(key, { who, fns: new Set() });
        groups.get(key).fns.add(h.fn);
    }
    for (const g of groups.values()) {
        const before = globalThis[SKIP];
        globalThis[SKIP] = (fn) => g.fns.has(fn);
        let ok = null;
        try { ok = listReachesScreen(c); } finally { globalThis[SKIP] = before; }   // 시험은 한 동기 흐름이라 그 사이 다른 그리기가 끼지 않음
        if (ok === true) return g;
    }
    return null;
}

// 정규식 목록 견주기: 같은 정규식이 같은 설정이면 같은 목록
const sig = (list) => (list || []).map(s => [s.id, s.disabled ? 0 : 1, s.minDepth ?? '', s.maxDepth ?? '', s.findRegex, String(s.replaceString ?? '').length].join('\u0001')).join('\u0002');

/** breeze 가 이 메시지를 지금과 다른 정규식 목록으로 그리는지 */
function listDiffers(i) {
    const base = getRegexScripts({ allowedOnly: true });
    setFormattingId(i);
    const mine = provider(base, String(chat[i]?.mes ?? ''), AI_OUTPUT, { isMarkdown: true, isPrompt: false, isEdit: false, depth: undefined });
    return !!mine && sig(mine) !== sig(base);
}

/** 그 훅들을 다른 목록으로 그릴 메시지에서만 건너뛴다. 끄는 함수를 돌려준다 */
export function skipWhereListDiffers(fns) {
    let lastId = null, lastDiff = false;
    const skip = (fn, stage, ctx) => {
        if (!fns.has(fn)) return false;
        const i = ctx?.messageId;
        if (!Number.isInteger(i) || i < 0 || !chat[i]) return false;
        if (stage === formatting_stage.BEFORE_REGEX || i !== lastId) {   // 메시지마다 첫 단계에서 한 번 정하고 뒤 단계는 같은 답
            lastId = i;
            lastDiff = listDiffers(i);
            if (stage !== formatting_stage.BEFORE_REGEX) setFormattingId(null);   // 정규식 단계가 끝난 뒤면 비워 둠(원래 상태)
        }
        return lastDiff;
    };
    globalThis[SKIP] = skip;
    return () => { if (globalThis[SKIP] === skip) delete globalThis[SKIP]; };
}

/** 화면에 있는 메시지 가운데 다른 목록으로 그릴 것만 다시 그린다(이미 저장 모양으로 그려진 것) */
export function redrawDiffering(c) {
    let n = 0;
    try {
        for (const el of document.querySelectorAll('#chat > .mes[mesid]')) {
            const i = Number(el.getAttribute('mesid'));
            if (!Number.isInteger(i) || !chat[i] || !listDiffers(i)) continue;
            c.updateMessageBlock(i, chat[i]);
            // 실리태번의 메시지 다시 그리기는 알림을 내지 않는다: 코드 블록을 iframe 으로 그리는 쪽이 다시 그리게 알린다
            c.eventSource.emit(c.eventTypes.MESSAGE_UPDATED, i);
            n++;
        }
    } finally { setFormattingId(null); }
    return n;
}
