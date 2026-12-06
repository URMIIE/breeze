// 상태창 번역 엔진(screen/live.js)과 상태창 번역 목록(ui/panel/status.js)이 같은 저장(store/status.js)을 쓰게 잇는다. 글만 다룬다.

import { keyOf } from './lines.js';
import { sentBodies } from '../core/request.js';
import { finish } from '../core/reply.js';

const openers = new WeakMap();   // 여는 손 → 캐릭터 열쇠마다 한 번만 여는 손

/**
 * 상태창 번역 저장을 여는 손(store/hands.js 의 status)을, 같은 캐릭터면 같은 기록을 돌려주게 감싼다.
 * 그 손은 부를 때마다 파일을 새로 읽어 새 기록을 만든다: 설정 판과 상태창 번역이 따로 열면 한쪽에서 고친 것을 다른 쪽이 모르고,
 * 나중에 저장한 쪽이 파일을 통째로 덮는다. 같은 손을 감싼 것끼리는 기록 하나를 나눠 쓴다.
 * @param {(key: string) => Promise<object>} status
 * @returns {(key: string) => Promise<object>}
 */
export function shared(status) {
    if (!openers.has(status)) {
        const byKey = new Map();
        openers.set(status, key => { if (!byKey.has(key)) byKey.set(key, status(key)); return byKey.get(key); });
    }
    return openers.get(status);
}

/**
 * 답은 왔는데 그 안에 없던 글을 '물었지만 못 받은 글'로 적는다(live.js 는 원문 그대로 돌아온 글과 표시가 안 맞는 답만 적고,
 * 답에서 아예 빠진 글은 적지 않아서 그 글이 번역할 때마다 다시 나갔다). 나중에 번역이 오면 기록이 그 표시를 스스로 지운다.
 * 요청이 실패했을 때(답이 없음)는 부르지 않는다: 그때는 다음에 다시 묻는 것이 맞다.
 * @param {object} rec store/status.js open 의 것  @param {string} prompt 보낸 요청 글  @param {string} raw 받은 답
 * @param {number} [from] 요청의 몇째 조각부터 상태창 글인가  @param {number} [to] 몇째 조각 앞까지 상태창 글인가
 *   (본문 요청에 같이 실어 보냈을 때: 그 밖은 본문 문단이라 적지 않는다. 상태창 글은 본문 뒤에도, 본문 앞에도 실린다)
 * @param {(text: string) => object | undefined} [place] 원문 → 원문이 있던 곳(store/status.js placer)
 * @returns {number} 적은 글 수
 */
export function markUnanswered(rec, prompt, raw, from = 0, to = Infinity, place = () => undefined) {
    const bodies = sentBodies(prompt), pieces = finish(raw, bodies.length).pieces;
    let count = 0;
    bodies.forEach((body, k) => {
        if (k < from || k >= to || pieces[k]) return;
        const parts = [...body.matchAll(/⟪\d+⟫([^⟪]*)/g)].map(m => m[1].trim());
        // 번호표가 없는 글은 줄인지 글 조각인지 여기서 알 수 없어 양쪽에 적는다. 줄에는 원문을 같이 넘긴다(저장에 원문이 적힌다)
        if (parts.length > 1) rec.gaveUp({ key: keyOf(parts.join('')), nodes: parts.map(nodeValue => ({ nodeValue })), text: parts.join(' ') }, place(parts.join(' ')));
        else { rec.gaveUp({ key: keyOf(body), nodes: [{ nodeValue: body }], text: body }, place(body)); rec.gaveUpString(body, place(body)); }
        count++;
    });
    return count;
}
