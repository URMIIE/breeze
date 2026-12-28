// 번역을 받는 동안 다 받은 문단(닫힌 문단)을 화면 쪽에 알리는 길. 화면은 이것으로 받은 문단부터 번역으로 바꿔 보여 준다(ui/message/live.js).
// 엔진은 고치지 않는다: 보내기 함수를 한 겹 싸서, 엔진이 보는 것과 같은 답 글에서 닫힌 문단을 같은 풀이(core/reply.js feed)로 읽는다.
// 알리는 것은 화면에 그리는 데만 쓴다. 듣는 쪽이 없거나 듣는 쪽에서 오류가 나도 번역 결과는 그대로다.
//
// 알림 형식(id = 그 메시지의 번호, at = 번역에 보내는 문단 가운데 몇 번째인가)
//   { type: 'wait',  id, sources: string[], ats: number[], here }  요청을 보냄. sources 보내는 문단들의 원문 전부, ats 이번 요청으로 기다리는 문단,
//                                                             here() 지금 그 메시지의 번호(다른 채팅에 가 있거나 대상이 사라졌으면 -1)
//   { type: 'piece', id, at, text }                          그 문단을 다 받음
//   { type: 'end',   id }                                    번역이 끝남(붙었든 멈췄든 실패했든)

import { split, isSent } from '../core/split.js';
import { mask, unmask } from '../core/protect.js';
import { streamFeed } from '../run/translate.js';
import { sentBodies } from '../core/request.js';
import { isKorean } from '../core/lang.js';
import { replaceBanned } from '../core/banned.js';

const listeners = new Set();

/** 닫힌 문단 알림을 듣는다. @returns 듣기를 그만두는 함수 */
export function onClosed(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function tell(event) {
    for (const listener of listeners) {
        try { listener(event); } catch (error) { console.warn('[번역] 받는 중 화면 그리기를 건너뛰었어요', error); }
    }
}

/** 보내는 문단들: 엔진이 원문을 나누고 가리는 것과 같은 방법으로(run/translate.js plan) */
function sentParagraphs(plan) {
    const pieces = split(plan.original, { hold: plan.hold, skip: plan.keepKorean ? isKorean : undefined }).filter(isSent);
    return pieces.map(piece => ({ src: piece.src, masked: mask(piece) }));
}

/** 요청에 실린 글마다 그것이 몇 번째 문단인지(같은 글이 두 번 있으면 차례대로). 문단이 아닌 글(같이 실어 보낸 다른 글)은 -1 */
function placesOf(bodies, paragraphs) {
    const used = new Set();
    return bodies.map(body => {
        const at = paragraphs.findIndex((p, i) => !used.has(i) && p.masked.body === body);
        if (at >= 0) used.add(at);
        return at;
    });
}

/**
 * 보내기 함수를 싸서, 답이 오는 동안 닫힌 문단을 알린다.
 * @param {(prompt: string, o: object) => Promise<string>} send
 * @param {object} plan job/run.js prepare 의 값
 * @param {() => number} idOf 지금 그 메시지의 번호(대상이 사라졌으면 -1: 알리지 않는다)
 */
export function tellClosed(send, plan, idOf) {
    if (!listeners.size) return send;
    const paragraphs = sentParagraphs(plan), sources = paragraphs.map(p => p.src);
    // 기억에서 채운 문단(보내지 않는 문단): 요청을 알린 뒤 다 받은 문단으로 알린다. 안 그러면 받는 동안 그 문단만 원문으로 남았다
    let ready = [];
    const tellKept = id => {
        const used = new Set();
        for (const { src, text } of ready) {
            const at = paragraphs.findIndex((p, i) => !used.has(i) && p.src === src);
            if (at < 0 || typeof text !== 'string') continue;
            used.add(at);
            tell({ type: 'piece', id, at, text: replaceBanned(text) });
        }
        ready = [];
    };
    const wrapped = (prompt, o = {}) => {
        const bodies = sentBodies(prompt), places = placesOf(bodies, paragraphs);
        let told = 0;
        const closedOf = streamFeed(bodies.length);
        const onText = raw => {
            o.onText?.(raw);
            const id = idOf(), closed = id < 0 ? [] : closedOf(raw);
            for (; told < closed.length; told++) {
                const at = places[told];
                // 다 받은 뒤 붙일 때와 같은 낱말 바꾸기를 거쳐야 받는 동안 보이는 글과 끝난 뒤 글이 같다
                if (at >= 0) tell({ type: 'piece', id, at, text: replaceBanned(unmask(closed[told].text, paragraphs[at].masked).text) });
            }
        };
        const id = idOf();
        if (id >= 0) { tell({ type: 'wait', id, sources, ats: places.filter(at => at >= 0), here: idOf }); tellKept(id); }
        return send(prompt, { ...o, onText });
    };
    /** 엔진이 번역을 시작할 때 기억에서 채운 문단을 넘긴다(run/translate.js 의 start 알림) */
    wrapped.keep = list => { ready = Array.isArray(list) ? list : []; };
    return wrapped;
}
