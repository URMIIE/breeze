// 번역이 붙은 답의 원문이 바뀌었을 때 할 일. 글만 다룬다(화면 그리기와 저장은 부르는 쪽).
//
// 원문이 바뀌면(적어 둔 원문 해시가 지금 원문과 다르면) 붙어 있던 번역은 옛 글의 번역이다:
//   - 그림 표시만 바뀌었으면(그림 요청 태그 → 그림 태그) 번역문의 그 자리만 새 것으로 바꾸고 번역은 둔다.
//     그림만 바뀐 것인지는 번역을 붙였을 때의 원문을 알아야 가릴 수 있다. 이번에 화면을 연 뒤 붙인 번역만 안다.
//   - 그 밖에는 번역을 남긴다(원문을 고쳐도 번역은 그대로, 문단을 지우면 그 번역도 지운다, store/pairs.js carry).
//     더한 문단은 원문 그대로 그 자리에 보이고, 요청은 저절로 보내지 않는다.
//   - 문단 기록이 없어도 원문 맨 앞 덩어리만 빠진 것이면(해시로 확인) 번역문에서 그 앞부분만 떼고 번역을 둔다.
//   - 그 밖에 문단 기록이 없어 짝을 못 찾으면 옛 길대로 번역을 뗀다. 뗀 번역문과 문단 짝 기록은 여기 맡아 뒀다가, 다음 번역 때 글이 그대로인
//     문단의 번역으로 쓴다(그 문단은 다시 보내지 않는다). 맡아 두는 것은 화면이 떠 있는 동안뿐이다.

import { viewOf, translationOf, attach, detach, showOriginal } from './message.js';
import { reusableInOrder, withNewPictures, mark, carry } from './pairs.js';
import { picturesOnly, swapPictures } from '../core/picture.js';

const attachedTo = new WeakMap();   // 메시지 → 번역을 붙였을 때의 원문
const taken = new WeakMap();        // 메시지 → 원문이 바뀌어 뗀 { text 번역문, pairs 문단 짝 기록 }

/** 번역이 붙었다: 그때의 원문을 적고, 맡아 둔 옛 번역은 버린다 */
export function noteAttached(message, source) {
    attachedTo.set(message, source);
    taken.delete(message);
}

/** 그림 표시만 바뀐 글이면 번역문의 그림 표시를 바꿔 다시 붙인다. @returns {boolean} 그렇게 했으면 true */
function keepWithNewPictures(message, source, hash, hold) {
    const before = attachedTo.get(message);
    if (typeof before !== 'string' || viewOf(message) !== 'shown' || !picturesOnly(before, source)) return false;
    const was = message.extra.display_text, text = swapPictures(was, before, source);
    if (text === null) return false;
    // 문단 짝 기록도 새 그림에 맞춰 남긴다: 없으면 다음에 원문을 고칠 때 짝을 못 찾아 번역이 통째로 떨어진다
    const pairs = withNewPictures(message.extra.llmt_pairs, { source: before, text: was }, { source, text }, hold);
    attach(message, { text, pairs, hash });
    attachedTo.set(message, source);
    return true;
}

/**
 * 원문을 고쳤어도 번역을 남긴다(store/pairs.js carry). 보던 보기도 그대로: 원문을 보던 중이면 보이는 글만 새 원문으로.
 * 문단 기록이 없거나 옛 번역을 하나도 못 찾으면 false(옛 길대로 번역을 뗀다)
 */
function keepThrough(message, source, hash, hold) {
    const wasOriginal = viewOf(message) === 'original';
    const kept = carry(message.extra.llmt_pairs, translationOf(message), source, hold);
    if (!kept) return false;
    attach(message, { text: kept.text, pairs: kept.pairs, hash });
    if (wasOriginal) showOriginal(message, source);
    noteAttached(message, source);
    return true;
}

/**
 * 옛 원문 = 번역문 앞부분 + 지금 원문 이 되는 앞부분의 길이. 없으면 -1.
 * 번역하지 않은 덩어리(태그로 감싼 추론 블록 등)는 번역문에 원문 그대로 들어 있어, 원문 맨 앞에서 그 덩어리만 빠졌으면
 * 번역문의 같은 앞부분을 지금 원문 앞에 붙인 글의 해시가 옛 원문 해시와 같다. 덩어리 끝은 줄바꿈이나 '>' 뒤로 본다.
 */
function removedLead(text, source, was, hashOf) {
    for (let cut = 1; cut < text.length; cut++) {
        const before = text[cut - 1];
        if (before !== '\n' && before !== '>') continue;
        if (String(hashOf(text.slice(0, cut) + source)) === was) return cut;
    }
    return -1;
}

/**
 * 원문 맨 앞 덩어리만 빠졌으면(프리셋 스크립트가 덩어리를 원문 밖 칸으로 옮긴 경우) 번역문에서도 그 앞부분만 떼고 번역은 둔다.
 * 문단 기록이 없어 keepThrough 가 짝을 못 찾는 답도 이 경우는 나머지 원문이 그대로임이 해시로 확인된다.
 */
function keepWithoutLead(message, source, hash, hashOf) {
    if (typeof hashOf !== 'function') return false;
    const text = translationOf(message), wasOriginal = viewOf(message) === 'original';
    const cut = removedLead(text, source, String(message.extra.original_text_hash), hashOf);
    if (cut < 0) return false;
    attach(message, { text: text.slice(cut), pairs: null, hash });
    if (wasOriginal) showOriginal(message, source);
    noteAttached(message, source);
    return true;
}

/**
 * 메시지가 바뀌었다는 이벤트가 왔을 때 부른다.
 * @param {object} message  @param {string} source 지금 원문(매크로를 푼 글)  @param {string} hash 지금 원문의 해시
 * @param {RegExp[]} [hold] 그 답의 뺄 글 규칙(문단을 번역할 때와 같은 덩어리로 자르려고)
 * @param {(text: string) => string | number} [hashOf] 글의 해시(getStringHash). 원문 앞 덩어리만 빠졌는지 가릴 때 쓴다
 * @returns {'same' | 'pictures' | 'kept' | 'detached'} same: 번역이 없거나 원문이 그대로 · pictures: 그림 표시만 바꿈 · kept: 번역을 남김(store/pairs.js carry, 또는 앞 덩어리만 뗌) · detached: 번역을 떼어 맡아 둠
 */
export function sourceEdited(message, source, hash, hold = [], hashOf = null) {
    const was = message?.extra?.original_text_hash;
    if (!message || viewOf(message) === 'none' || was === undefined || String(was) === String(hash)) return 'same';
    if (keepWithNewPictures(message, source, hash, hold)) return 'pictures';
    if (keepThrough(message, source, hash, hold)) return 'kept';
    if (keepWithoutLead(message, source, hash, hashOf)) return 'kept';
    taken.set(message, { text: translationOf(message), pairs: message.extra.llmt_pairs ?? null });
    detach(message, { keepReasoning: true });
    return 'detached';
}

/**
 * 이 답을 번역할 때 그대로 쓸 번역: 문단 원문 지문 → 나온 차례대로 { 번역 글(못 찾았으면 undefined), 그 조각에 걸린 것(짝 기록에 적혀 있으면) }.
 * 번역한 뒤 원문을 고치지 않았으면 null(그때 누른 번역은 새 번역을 받으려는 것이다). 번역을 남긴 채 원문만 고친 기록에는 edited 가 적혀 있다(store/pairs.js markEdited). 번역문은 원문이 바뀌어 떼어 둔 것, 없으면 지금 붙어 있는 것.
 * 걸린 것은 엔진이 지금 설정과 견준다(job/engine.js fromPrior: 사람 · 말투 · 용어가 바뀐 문단은 그대로 쓰지 않는다).
 * @param {RegExp[]} hold 그 답의 뺄 글 규칙(번역문을 번역할 때와 같은 덩어리로 자르려고)
 * @returns {Map<string, { text?: string, depends?: any }[]> | null}
 */
export function priorFor(message, source, hold) {
    const kept = taken.get(message);
    const saved = kept?.pairs ?? message?.extra?.llmt_pairs, before = kept?.text ?? translationOf(message);
    if (!saved || !before || (saved.s === mark(source) && !saved.edited)) return null;
    // 기록이 다른 원문의 것이면 먼저 지금 원문에 맞춘다: 빠진 문단이 차례에 남으면 원문이 같은 뒤 문단이 그 번역을 받는다.
    // 맞춘 기록에 없는 문단(자리를 옮긴 문단)은 옛 기록에서 찾는다
    const moved = saved.s === mark(source) ? null : carry(saved, before, source, hold);
    const rows = [...reusableInOrder(saved, before, hold, source), ...(moved ? reusableInOrder(moved.pairs, moved.text, hold, source) : [])];
    const prior = new Map([...new Map(rows)].filter(([, list]) => list.some(row => row.text !== undefined)));
    return prior.size ? prior : null;
}
