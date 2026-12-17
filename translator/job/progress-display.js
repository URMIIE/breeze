// 진행 표시: 번역 줄의 시작, 진행, 끝을 아래 한 줄과 알림으로 보이고 끝난 답을 다시 그린다. 채팅 전부 번역이 끝났을 때 알림도.

import { endOf } from './queue.js';
import { SHIFTED_NOTE } from './run.js';

/**
 * @param {object} deps
 * @param {object} deps.queue 번역 줄(job/queue.js)
 * @param {object} deps.bar 아래 한 줄(ui/panel/progress.js)
 * @param {(text: string, kind?: string) => void} deps.notice 알림
 * @param {(message: object) => any} deps.translate 번역
 * @param {(message: object, again?: object) => void} deps.openRedoPanel 다시 번역 패널을 연다(again: 지난번에 보낼 때 고른 것)
 * @param {() => object} deps.batch 채팅 전부 번역(job/batch-link.js)
 * @param {() => object | null} deps.batchShown 채팅 전부 번역이 보일 것(job/batch-link.js shown)
 * @param {(job: object) => void} deps.jumpTo 그 일의 답으로 채팅을 스크롤한다
 * @param {(message: object) => void} deps.noteShown 붙은 번역의 원문을 적는다(job/message-updates.js)
 * @param {() => any} deps.attachReturned 적어 둔 답을 붙인다(job/translate-flow.js)
 * @param {(id: number) => void} deps.paintMessage  @param {() => void} deps.paintAll
 */
export function createProgressDisplay(deps) {
    const { queue, bar, notice } = deps;

    /**
     * 문제 표시의 버튼이 할 일. 보통 번역은 같은 메시지를 다시 번역한다(받은 문단은 기억에 있어 나머지만 보낸다).
     * 다시 번역이 실패한 것이면 보통 번역을 부르지 않고 다시 번역 패널을 연다: 보통 번역은 고른 대사 · 이번 말투 · 바로잡은 주인을 모른다.
     */
    const again = job => () => {
        bar.hide();
        if (job.guard.away()) return;   // 그 답의 채팅이 지금 열려 있지 않다
        // 다시 번역은 보낼 때 고른 것(job.choice)을 패널에 다시 채워 연다(전에는 빈 패널이라 고른 문단과 부탁이 날아갔다)
        if (job.redo) deps.openRedoPanel(job.guard.target(), job.choice); else deps.translate(job.guard.target());
    };

    /** 끊겼거나 일부만 받은 것을 아래 한 줄에 보인다. 다시 번역은 '이어서'가 없다(패널을 다시 연다) */
    function showProblem(job, text, requests = 0) {
        bar.showProblem({ text, requests: job.redo ? 0 : requests, onAction: again(job) });
    }

    function onEnd(job, { result, error }) {
        if (deps.batch().running()) return;   // 채팅 전부 번역 중에는 답마다 알리지 않고 끝에 한 번 알린다
        if (result?.away) { bar.hide(); notice(result.failed ? `${result.failed}문단은 받지 못했어요. 그 채팅을 열면 받은 데까지 번역이 보여요.` : '번역이 끝났어요. 그 채팅을 열면 번역이 보여요.', result.failed ? 'warning' : 'info'); return; }
        if (result?.swiped) { bar.hide(); notice('번역이 끝났어요. 그 스와이프로 돌아가면 보여요.'); return; }
        const end = endOf({ result, error });
        if (error && end !== 'stopped' && job.guard.away()) { bar.hide(); notice(`다른 채팅의 번역을 끝내지 못했어요. ${error.message || ''}`.trim(), 'warning'); console.warn('[번역]', error); return; }
        if (end === 'stopped') { bar.hide(); notice('번역을 멈췄어요. 번역 버튼을 다시 누르면 남은 문단만 번역해요.'); return; }
        if (end === 'cancelled') { bar.hide(); notice(error.message); console.info(`[번역] 그만둠: ${error.reason}`); return; }
        if (end === 'partial') { console.warn('[번역]', error); showProblem(job, `${error.kept.failed}문단을 받지 못했어요${error.message ? `. ${error.message}` : ''}`, error.kept.retryRequests); return; }
        if (end === 'error') { console.warn('[번역]', error); showProblem(job, error.message || '번역하지 못했어요.'); return; }
        if (end === 'failed') { showProblem(job, result.shifted ? SHIFTED_NOTE : `${result.failed}문단을 받지 못했어요`, result.retryRequests); return; }
        bar.hide();
    }

    function onQueue({ type, job, info, result, error }) {
        // 채팅 전부 번역 중이면 멈추기 · 누르기는 채팅 전부 번역의 것(job/batch-link.js 가 적어 둔 것)이고, 몇 번째 답인지를 같이 보인다
        const running = progress => { const shown = deps.batchShown(); bar.showRunning(shown
            ? { ...progress, ...shown }
            : { ...progress, onStop: () => queue.stop(job.guard.target()), onJump: () => deps.jumpTo(job) }); };
        const alone = !deps.batch().running();
        if (alone && type === 'start') running({});
        if ((alone || deps.batchShown()) && type === 'progress' && info?.type === 'pieces') running({ done: info.done, total: info.total });
        if (type === 'progress' && info?.type === 'retry') notice(`번역이 멈춰서 남은 부분을 다시 요청해요 (${info.count}/${info.of})`);
        if (type === 'end') { deps.noteShown(job.guard.target()); onEnd(job, { result, error }); }
        // 받아서 적어 둔 답: 그새 그 채팅으로 돌아와 있으면 바로 붙인다(그 일이 줄에서 빠진 뒤라 지금 붙일 수 있다)
        if (type === 'end' && result?.away) deps.attachReturned();
        if (type !== 'progress') {
            const id = job.guard.index();
            if (id >= 0) deps.paintMessage(id); else deps.paintAll();
        }
    }

    /** 채팅 전부 번역이 끝난 뒤 한 번 알린다. 그 채팅이 열려 있지 않은 채 끝났으면 어느 채팅의 것인지와, 열면 붙는다는 것을 같이 알린다 */
    function batchEnded({ done, failed, left, end, away, kept }, label) {
        bar.hide();
        const missed = failed ? ` ${failed}개는 번역하지 못했어요.` : '';
        const where = away && label ? `'${label}' 채팅의 ` : '';
        const tail = kept ? ' 그 채팅을 열면 번역이 보여요.' : '';
        if (end === 'finished') notice(`${where}답 ${done - failed}개를 번역했어요.${missed}${tail}`);
        else notice(`${where}번역을 멈췄어요. 남은 답은 ${left}개예요.${missed}${tail}`);
        deps.paintAll();
        deps.attachReturned();
    }

    return { onQueue, batchEnded };
}
