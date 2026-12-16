// 채팅 전부 번역(job/batch.js)을 번역 줄 · 진행 표시에 잇고, 번역 이어 받기를 켰으면 도는 동안의 셈을 적어 둔다(store/held-batch.js).
// 실리태번 모듈을 직접 불러오지 않는다: getContext 와 번역 · 표시 함수를 넘겨받는다.

import { createBatch } from './batch.js';
import { chatName, findAgain } from './away.js';
import { saveBatch, clearBatch, BEAT_MS } from '../store/held-batch.js';
import { holdLeaving } from '../send/held.js';

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {{ stop: (message: object) => boolean }} deps.queue 번역 일 줄
 * @param {(message: object, pin?: object) => Promise<any>} deps.translate 그 답을 줄에 세운 번역
 * @param {(messages: object[]) => object} deps.pin 시작할 때 이 채팅의 정보를 붙잡아 둔다
 * @param {() => object} deps.gather 어림 한 번에 한 번 모으는 재료
 * @param {(message: object, picked?: object) => object | null} deps.prepare 번역 재료
 * @param {(plan: object) => Promise<Set<string>>} deps.known 번역 기억에 있는 문단
 * @param {() => { prompt: string, model: string }} deps.using 시작 전 화면에 보일 프롬프트와 모델
 * @param {() => boolean} deps.resumeOn 번역 이어 받기를 켰나
 * @param {() => void} deps.releaseResume 쓰지 않고 남은 다시 붙을 일을 지운다(job/resume.js release)
 * @param {(shown: object) => void} deps.showRunning 진행 표시
 * @param {(message: object) => void} deps.jumpTo 그 답으로 채팅을 스크롤한다
 * @param {(event: object, label: string) => void} deps.onEnded 끝난 뒤 한 번 알린다
 * @returns {{ batch: ReturnType<typeof createBatch>, shown: () => object | null }}
 */
export function linkBatch(deps) {
    const { context } = deps;
    let label = '';   // 채팅 전부 번역을 시작한 채팅의 이름(끝 알림에 쓴다)
    let shown = null;   // 채팅 전부 번역 중 진행 표시에 줄 것: { answers: { at, total }, onStop, onJump }
    let home = '';   // 채팅 전부 번역을 시작한 채팅(job/away.js chatName): 이어 받기의 셈을 그 채팅 열쇠로 적는다
    let beat = null;   // 이어 받기를 켠 채 도는 동안 셈을 다시 적는 시계(다른 탭이 도는 중인 셈을 가져가지 않게: store/held-batch.js)

    /** 이어 받기를 켰으면 채팅 전부 번역의 셈을 적어 둔다(새로고침 뒤 그 채팅을 열면 이어 간다) */
    function noteBatch() {
        if (deps.resumeOn()) saveBatch(home, batch.snapshot());
    }

    function onBatch(event) {
        if (event.type === 'start') {
            label = context().groupId ? '' : context().name2 || '';
            home = chatName(context());
            clearInterval(beat);
            beat = setInterval(noteBatch, BEAT_MS);
        }
        if (event.type === 'start' || event.type === 'progress') noteBatch();
        if (event.type === 'end') {
            clearInterval(beat);
            beat = null;
            // 창을 떠나는 중에 끝난 것(받던 답을 서버에 맡기고 끊김)은 셈을 남긴다: 다시 열면 이어 간다
            if (!holdLeaving()) { clearBatch(); deps.releaseResume(); }
            shown = null;
            deps.onEnded(event, label);
            return;
        }
        if (event.type !== 'message') return;
        shown = { answers: { at: event.at, total: event.total }, onStop: () => batch.stop({ now: true }), onJump: () => deps.jumpTo(event.message) };
        deps.showRunning(shown);
    }

    const batch = createBatch({
        chat: () => context().chat,
        chatKey: () => String(context().getCurrentChatId?.() ?? ''),
        translate: message => deps.translate(message),
        stop: message => deps.queue.stop(message),
        pin: deps.pin,
        translateAway: (message, pin) => deps.translate(message, pin),
        locate: (message, index) => findAgain(context().chat, message, index),
        gather: deps.gather, prepare: deps.prepare, known: deps.known, using: deps.using, onEvent: onBatch,
    });

    return { batch, shown: () => shown };
}
