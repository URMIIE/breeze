// 번역기 밖의 기능이 번역기에서 받아 쓰는 것을 내준다. 받는 쪽을 고치지 않아도 되게 이름과 형식은 옛 번역기와 같다.
// 일을 새로 하지 않는다: 일 줄(job/queue.js)이 알리는 끝을 이벤트로 옮기고, 설정은 번역이 쓰는 함수로 읽는다.
//
// 내주는 것
//   1. 번역 끝 이벤트  eventSource 'EXTENSION_LLM_TRANSLATE_DONE'
//        { by: 'llmt', messageId, chatId, type: 'translation' | 'retranslation', translator: { model, api?, profile? } | null,
//          cached?: true, stopped?: true, outcome?: 'error', batch?: true }
//        cached   요청을 하나도 보내지 않고 번역 기억에서 붙였다(새로 끝난 일이 아니다)
//        stopped  사용자가 멈췄다(번역은 붙지 않았다)
//        outcome  'error' = 못 받은 문단이 있는 채로 받은 데까지만 붙였다
//        batch    채팅 전부 번역의 한 답이다
//        translator 는 요청을 보내 새로 받았을 때만 싣는다(받는 쪽이 '이 답을 번역한 모델'로 적어 두므로, 기억에서 붙인 번역에는 지금 모델을 싣지 않는다)
//      이벤트를 내지 않는 끝: 번역할 글이 없음, 채팅이나 대상이 바뀌어 그만둠, 아무것도 붙이지 못한 오류.
//   2. 상태창 번역까지 끝났는지 기다리는 통로  globalThis[Symbol.for('llmt.screen-work')].wait(메시지 번호)
//        본문 번역 뒤에 이어지는 일(상태창의 글 번역)을 screenWork(번호, 약속)으로 적어 두면 wait 가 그것이 끝날 때까지 기다린다.
//        받는 쪽은 번역 끝 이벤트를 받자마자 wait 를 부른다. 그래서 이벤트는 일 줄의 끝 알림을 다른 부분들이 다 받은 뒤에 낸다:
//        이어지는 일을 일 줄의 끝 알림 안에서 바로 적으면(나중에 적으면 안 된다) 듣는 차례와 상관없이 wait 가 그것을 기다린다.
//   3. 메시지의 번역에 보내지 않는 글 규칙  holdOf(메시지) → 규칙 목록(번역기가 안 켜졌으면 [])
//        번역기가 짝 기록을 적을 때 쓴 규칙(app.js holdFor) 그대로다. 짝 기록(store/pairs.js match)으로 짝을 되찾는 쪽이 같은 규칙으로 글을 나누게.
//   4. 카드 한글 글꼴  dressFonts(상자) 채팅 밖에 그린 답에 끼운다, refreshFonts() 고른 글꼴이 바뀐 뒤 다시 끼운다(번역이 안 켜졌으면 아무 일도 하지 않는다)
//   5. 짝 기록과 번역 밑줄  match, mark(store/pairs.js), drawTranslation(ui/message/underscore.js) 그대로. 채팅 밖에 답을 그리는 QR 기록 창이 씀
//
// 내주지 않는 것: 옛 번역기의 기능 묶음(Symbol.for('llmt.api'))은 옛 번역기의 부분들만 썼고 밖에서 부르는 곳이 없어 만들지 않았다.

import { readSettings } from './store/settings.js';
import { gatherNow } from './job/sources.js';
import { modelOf } from './send/profile.js';
import { endOf } from './job/queue.js';
import { gate } from './gates.js';

export { match, mark } from './store/pairs.js';
export { drawTranslation } from './ui/message/underscore.js';
export const DONE = 'EXTENSION_LLM_TRANSLATE_DONE';
const SCREEN_WORK = gate('screen-work');

// ── 상태창 번역 기다리기 ──

const screenJobs = new Map();   // 메시지 번호 → 그 답에 이어지는 일의 약속

/** 본문 번역 뒤에 이어지는 일을 적어 둔다. 끝나면(실패해도) 스스로 지워진다. @returns 넘겨받은 약속 */
export function screenWork(id, promise) {
    const key = Number(id);
    const mine = Promise.resolve(promise).catch(() => { /* 실패도 끝난 것이다 */ }).finally(() => { if (screenJobs.get(key) === mine) screenJobs.delete(key); });
    screenJobs.set(key, mine);
    return promise;
}

/** 그 답에 이어지는 일이 다 끝날 때까지(기다리는 사이 새로 적힌 것도) */
export async function waitScreen(id) {
    for (let job; (job = screenJobs.get(Number(id)));) await job;
}

// ── 카드 한글 글꼴 ──

let fonts = null;   // 상태창 번역(screen/start.js)이 켜지며 넘긴 것. 그쪽을 여기서 불러오면 번역을 꺼 둔 때에도 번역 엔진까지 불러와진다

export function useFonts(hands) { fonts = hands; }
export function dressFonts(box) { fonts?.dress(box); }
export function refreshFonts() { fonts?.refresh(); }

// ── 번역 끝 이벤트 ──

/** 번역에 쓴 연결: 번역이 요청 때 쓰는 것과 같은 함수로 읽는다. 모델을 모르면 null */
function translatorInfo(context, layers) {
    const base = readSettings(context.extensionSettings);
    let settings = base;
    try { if (layers) settings = gatherNow(context, layers, base).settings; } catch { /* 쓰는 곳을 못 읽으면 기본 설정의 연결 */ }
    const model = modelOf(context, settings);
    if (!model) return null;
    const profile = context.extensionSettings?.connectionManager?.profiles?.find(p => p.id === settings.profileId);
    return { model, ...(profile?.api ? { api: String(profile.api) } : {}), ...(profile?.name ? { profile: String(profile.name) } : {}) };
}

/** 이벤트에 실을 것의 머리(맨 위 1번의 형식). 나머지 칸은 부르는 쪽이 더한다 */
function detailHead(context, messageId, type, translator) {
    return { by: 'llmt', messageId, chatId: context.getCurrentChatId?.() ?? context.chatId ?? '', type, translator };
}

/** 요청 없이 번역 기억에서 붙인 번역의 끝 이벤트를 낸다(다른 채팅에 있는 동안 받은 번역을 그 채팅을 열어 붙였을 때: app.js) */
export function signalCached(context, messageId) {
    context.eventSource.emit(DONE, { ...detailHead(context, messageId, 'translation', null), cached: true });
}

/**
 * 일 줄의 끝 알림 → 이벤트에 실을 것. 이벤트를 내지 않을 끝이면 null
 * @param {object} context 실리태번 getContext()
 * @param {object} job 줄에 섰던 일({ guard, redo? })
 * @param {{ result?: object | null, error?: any }} outcome
 * @param {{ layers?: object, inBatch?: () => boolean }} [o]
 */
function detailOf(context, job, { result, error } = {}, { layers, inBatch } = {}) {
    const end = endOf({ result, error }), stopped = end === 'stopped';
    // 멈추면서 그만둔 것(cancelled 와 stopped 가 같이 선 오류)도 내지 않는다
    if (error?.cancelled || end === 'error') return null;
    if (!error && !result) return null;
    const messageId = context.chat?.indexOf(job?.guard?.target?.()) ?? -1;
    if (messageId < 0) return null;
    const done = error?.kept ?? result;
    const cached = !stopped && done?.requests === 0;
    const detail = detailHead(context, messageId, job.redo ? 'retranslation' : 'translation', stopped || cached ? null : translatorInfo(context, layers));
    if (stopped) detail.stopped = true;
    if (cached) detail.cached = true;
    if (end === 'partial' || end === 'failed') detail.outcome = 'error';
    if (inBatch?.()) detail.batch = true;
    return detail;
}

let stop = null;
let hold = null;   // 켤 때 시작하는 곳이 넘긴 메시지 → 규칙 함수

/** 그 메시지의 번역에 보내지 않는 글 규칙(맨 위 3번). 번역기가 안 켜졌으면 [] */
export function holdOf(message) {
    return hold && message ? hold(message) : [];
}

/**
 * 켠다(한 번만). 시작하는 곳(app.js)이 자기가 만든 것을 넘긴다.
 * @param {object} o
 * @param {{ listen: (fn: Function) => (() => void) }} o.queue 번역 일 줄(job/queue.js)
 * @param {() => object} o.context 실리태번 getContext
 * @param {object} [o.layers] 쓰는 곳 셋(store/layers.js). 있으면 채팅 · 캐릭터마다 고른 연결을 이벤트에 싣는다
 * @param {() => boolean} [o.inBatch] 채팅 전부 번역이 도는 중인가
 * @param {(message: object) => object[]} [o.holdFor] 메시지의 번역에 보내지 않는 글 규칙(맨 위 3번)
 * @returns {() => void} 끄는 함수(시험용)
 */
export function start({ queue, context, layers, inBatch, holdFor }) {
    if (stop) return stop;
    hold = holdFor ?? null;
    globalThis[SCREEN_WORK] = Object.freeze({ wait: waitScreen });
    const unlisten = queue.listen(({ type, job, result, error }) => {
        if (type !== 'end') return;
        try {
            const c = context();
            const detail = detailOf(c, job, { result, error }, { layers, inBatch });
            // 한 박자 늦게 낸다: 같은 끝 알림을 듣는 다른 부분이 이어지는 일을 먼저 적게(맨 위 2번)
            if (detail) Promise.resolve().then(() => c.eventSource.emit(DONE, detail)).catch(e => console.warn('[번역] 번역 끝 신호를 받은 쪽의 오류', e));
        } catch (e) { console.warn('[번역] 번역 끝 신호를 내지 못했어요', e); }
    });
    stop = () => { unlisten(); delete globalThis[SCREEN_WORK]; hold = null; stop = null; };
    return stop;
}
