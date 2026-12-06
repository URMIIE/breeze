// 번역 이어 받기: 새로고침하거나 창을 닫았다 다시 열었을 때, 서버가 끝까지 받아 둔 번역에 다시 붙는다(send/held.js, 서버 translate-hold.mjs).
//
// 채팅을 열 때마다(새로고침 뒤 처음 열 때 포함) 서버의 일 목록에서 지금 채팅의 것만 본다. 다른 채팅의 일은 그 채팅을 열 때 한다.
//   - 그 답이 지워졌거나, 글 · 스와이프가 바뀌었거나, 이미 번역이 붙었으면 쓰지 않고 지운다(done).
//   - 멈춘 일, 실패한 일(본체가 오류를 돌려줌)도 지운다. 서버가 꺼져 끊긴 일(interrupted)은 받은 데까지 붙는다. 저절로 다시 보내지 않는다.
//   - 쓸 일은 이 탭이 맡은 뒤(claim, 다른 탭이 먼저 맡았으면 넘김) 보통 번역 줄에서 다시 번역한다. 요청을 만들 때 보낸 문단이 같으면
//     새 요청 대신 그 일에 다시 붙는다(send/profile.js). 그래서 받은 바이트는 처음부터 다시 읽히고, 아직 받는 중이면 이어서 온다.
//   - 채팅 전부 번역 중이었으면(store/held-batch.js) 그 셈으로 이어 간다. 받던 답은 채팅 전부 번역이 그 답에 왔을 때 다시 붙는다.
// 실리태번을 직접 부르지 않는다.

import { chatName } from './away.js';
import { viewOf } from '../store/message.js';
import { hashOf } from '../store/memory.js';
import { holdAvailable, heldJobs, claimHeld, doneHeld } from '../send/held.js';
import { claimBatch } from '../store/held-batch.js';

/** 붙을 만한 일인가: 받는 중이거나, 정상 답을 조금이라도 받아 둔 것 */
function usable(job) {
    if (job.state === 'running') return true;
    if (job.state === 'aborted' || !(job.bytes > 0)) return false;
    const status = Number(job.head?.status);
    return status >= 200 && status < 300;
}

/** 적어 둔 자리 · 보낸 날짜로 그 답을 찾는다(새로고침하면 채팅을 새로 읽어 객체가 바뀐다) */
function findRow(chat, row) {
    const list = chat || [];
    if (!row) return null;
    const at = list[row.index];
    return at && at.send_date === row.sent ? at : list.find(m => m && m.send_date === row.sent && !m.is_system) ?? null;
}

/**
 * @param {object} deps
 * @param {() => object} deps.context 실리태번 getContext
 * @param {() => boolean} deps.on 설정에서 켰나
 * @param {() => Promise<any>} deps.ready 쓰는 곳 셋을 다 읽기를 기다린다
 * @param {(message: object) => boolean} deps.busy 그 답을 지금 번역하는 중인가
 * @param {(message: object) => any} deps.translate 그 답을 보통 번역 줄에 세운다(다시 붙을 일은 take 로 꺼내 간다)
 * @param {(saved: object) => void} deps.startBatch 적어 둔 셈으로 채팅 전부 번역을 이어 간다
 */
export function createResume(deps) {
    const claimed = new Map();   // 답 → { id, fp }: 이 탭이 맡은, 다시 붙을 일
    let running = null, again = false;

    async function pass() {
        if (!deps.on() || !(await holdAvailable())) return;
        await deps.ready();
        const chat = chatName(deps.context());
        const jobs = (await heldJobs()).filter(job => job?.meta?.chat === chat);
        const singles = [], inBatch = [];
        for (const job of jobs) {
            if (chatName(deps.context()) !== chat) return;
            const row = job.meta.row, message = findRow(deps.context().chat, row);
            const same = message && hashOf(message.mes) === row.hash && (message.swipe_id ?? null) === row.swipe;
            if (!usable(job) || !same || viewOf(message) !== 'none') { doneHeld(job.id); continue; }
            if (deps.busy(message) || claimed.has(message)) continue;
            if (!(await claimHeld(job.id))) continue;
            claimed.set(message, { id: job.id, fp: String(job.meta.fp ?? '') });
            (job.meta.batch ? inBatch : singles).push(message);
        }
        if (chatName(deps.context()) !== chat) return;
        const saved = await claimBatch(chat);
        for (const message of singles) deps.translate(message);
        if (saved) deps.startBatch(saved);
        // 채팅 전부 번역의 답인데 이어 갈 셈이 없다(다른 탭이 맡았거나 지워짐): 그 답 하나만 마저 붙인다
        else for (const message of inBatch) deps.translate(message);
    }

    return {
        /** 지금 채팅의 일을 본다. 도는 중에 또 부르면 끝난 뒤 한 번 더 돈다 */
        run() {
            if (running) { again = true; return running; }
            running = (async () => {
                do { again = false; await pass(); } while (again);
            })().catch(error => console.warn('[번역] 새로고침 전에 받던 번역을 다시 붙이지 못했어요', error)).finally(() => { running = null; });
            return running;
        },
        /** 그 답에 다시 붙을 일을 꺼낸다(한 번만). 없으면 null */
        take(message) {
            const got = claimed.get(message) ?? null;
            claimed.delete(message);
            return got;
        },
        /** 쓰지 않고 남은 일을 지운다(채팅 전부 번역이 그 답까지 가기 전에 끝났을 때) */
        release() {
            for (const { id } of claimed.values()) doneHeld(id);
            claimed.clear();
        },
    };
}
