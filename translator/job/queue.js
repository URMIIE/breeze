// 번역 일을 한 줄로 세운다. 한 번에 하나만 돌고(요청이 겹쳐 나가지 않게), 진행을 알리고, 멈춘다.
// 메시지 번역은 전부 이 줄을 지난다: 그래서 진행 한 줄 · 멈추기가 어디서 시작한 번역이든 똑같이 된다.
// 실리태번을 모른다. 일은 { holds, run } 으로 받는다.

/**
 * @typedef {object} Job
 * @property {(item: any) => boolean} holds 이 일이 그 대상의 것인가(같은 대상에 일이 두 번 서지 않게, 멈출 일을 찾게)
 * @property {(signal: AbortSignal, notify: (info: object) => void) => Promise<any>} run
 */

/** 멈춤 오류: 줄의 멈추기와 창을 떠날 때 같은 형식으로 만든다 */
export const stopError = message => Object.assign(new Error(message), { name: 'AbortError', stopped: true });

/** 멈춘 것인가: 멈추기(stopped)와 끊긴 요청(AbortError)을 같이 본다 */
export const isStop = error => Boolean(error?.stopped || error?.name === 'AbortError');

/**
 * 줄이 알린 끝({ result, error })을 나눈다. 진행 표시(app.js) · 채팅 전부 번역(job/batch.js) · 번역 끝 이벤트(api.js)가 같이 쓴다.
 * @returns {'stopped' | 'cancelled' | 'partial' | 'error' | 'failed' | 'done'}
 *   stopped 멈춤 · cancelled 대상이나 연결이 바뀌어 그만둠 · partial 오류지만 받은 데까지 붙임(error.kept) · error 아무것도 못 붙인 오류
 *   failed 붙였지만 못 받은 문단이 있음 · done 다 붙임(번역할 글이 없어 결과가 없는 것도)
 */
export function endOf({ result, error } = {}) {
    if (isStop(error)) return 'stopped';
    if (error?.cancelled) return 'cancelled';
    if (error?.kept) return 'partial';
    if (error) return 'error';
    if (result?.failed) return 'failed';
    return 'done';
}

export function createQueue() {
    const waiting = [], listeners = new Set();
    let running = null;   // { job, resolve, done, controller }

    const tell = (type, job, info = {}) => {
        for (const fn of listeners) {
            try { fn({ type, job, ...info }); } catch (error) { console.warn('[번역] 진행 알림 오류', error); }
        }
    };

    async function next() {
        if (running || !waiting.length) return;
        const entry = waiting.shift(), { job, resolve } = entry;
        const controller = new AbortController();
        running = { ...entry, controller };
        tell('start', job);
        let outcome;
        try {
            outcome = { result: await job.run(controller.signal, info => tell('progress', job, { info })) };
        } catch (error) {
            outcome = { error };
        }
        running = null;
        tell('end', job, outcome);
        resolve(outcome);
        next();
    }

    return {
        /** 줄에 세운다. 같은 대상의 일이 이미 있으면 그 일의 결과를 기다린다. @returns {Promise<{ result?: any, error?: any }>} */
        add(job, item) {
            const same = [running, ...waiting].find(entry => entry && entry.job.holds(item));
            if (same) return same.done;
            let resolve;
            const done = new Promise(r => { resolve = r; });
            waiting.push({ job, resolve, done });
            tell('wait', job);
            next();
            return done;
        },
        /** 그 대상의 일을 멈춘다: 돌고 있으면 끊고, 기다리는 중이면 줄에서 뺀다. @returns {boolean} 멈춘 일이 있었나 */
        stop(item, reason = stopError('번역을 멈췄어요.')) {
            if (running?.job.holds(item)) { running.controller.abort(reason); return true; }
            const at = waiting.findIndex(entry => entry.job.holds(item));
            if (at < 0) return false;
            const [entry] = waiting.splice(at, 1);
            tell('end', entry.job, { error: reason });
            entry.resolve({ error: reason });
            return true;
        },
        /** 그 대상의 일(돌거나 기다리는 것) */
        find: item => (running?.job.holds(item) ? running.job : waiting.find(entry => entry.job.holds(item))?.job ?? null),
        running: () => running?.job ?? null,
        size: () => waiting.length + (running ? 1 : 0),
        /** @returns {() => void} 듣기를 그만두는 함수 */
        listen(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    };
}
