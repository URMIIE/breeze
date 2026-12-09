// 번역 이어 받기(설정 '번역 이어 받기', 기본 꺼짐): 번역 요청에 표시 칸(breeze_hold)을 실어, breeze 서버 플러그인이 브라우저와 상관없이 끝까지 받게 한다.
// 서버 쪽은 server-plugin/breeze-server/translate-hold.mjs. 여기서는 서버 상태 묻기, 일 id 만들기, 서버 주소 부르기, 요청마다 실을 표시 칸 고르기를 한다.
// 새로고침 뒤 같은 답을 다시 번역하면 요청 글이 같게 만들어진다(번역 기억은 요청이 끝나야 적힌다: job/engine.js remember).
//   그래서 보낸 문단의 지문이 같으면 새 요청 대신 서버에 모아 둔 답에 다시 붙는다(attach). 다르면 새 요청 없이 그만둔다.
// 실리태번 모듈을 직접 불러오지 않는다.

import { sentBodies } from '../core/request.js';
import { fingerprint } from '../store/memory.js';
import { newId } from '../../lib/util.js';
import { tabOwner } from '../store/held-batch.js';
import { pluginPost as post, pluginGet, pluginStatus } from '../../lib/plugin-api.js';

export const RESUME_MISS = '새로고침 전에 받던 번역을 쓸 수 없어요.';

let asking = null;
let known;   // undefined = 아직 모름, true · false
// 창을 닫거나 새로고침하는 중: 이때 끊긴 요청은 서버가 계속 받으므로 done · abort 를 보내지 않고, 받은 데까지를 붙이지도 않는다
let leaving = false;
globalThis.addEventListener?.('pagehide', () => { leaving = true; });
// 새로고침하면 pagehide 보다 먼저 번역 요청이 끊겨, 끊김을 받은 쪽이 서버 일을 멈추고 지웠다(abort, done. 2026-12-09 8001 에서 잡음).
// beforeunload 때부터 떠나는 중으로 본다. 떠나지 않고 남으면(창 닫기 취소 등) 1초 뒤 되돌린다: 떠난 페이지에서는 이 시계가 돌지 않는다
globalThis.addEventListener?.('beforeunload', () => { leaving = true; globalThis.setTimeout?.(() => { leaving = false; }, 1000); });
globalThis.addEventListener?.('pageshow', () => { leaving = false; });

/** 서버 플러그인에 이 기능이 있고 켜져 있나(답을 받으면 기억해 두고 다시 쓴다) */
export function holdAvailable() {
    asking ??= pluginStatus()
        .then(d => {
            if (!d) asking = null;   // 서버가 다시 켜지는 중 등으로 못 물었으면 기억하지 않고 다음에 다시 묻는다
            known = d?.features?.translate_hold === 'on' && !d?.paused;
            return known;
        });
    return asking;
}
/** 물어 본 결과(아직 모르면 undefined) */
export const holdKnown = () => known;
/** 지금 창을 떠나는 중인가 */
export const holdLeaving = () => leaving;

/** 서버에 남아 있는 일 목록 */
export async function heldJobs() {
    try {
        const res = await pluginGet('held/jobs');
        const data = res.ok ? await res.json() : null;
        return Array.isArray(data?.jobs) ? data.jobs : [];
    } catch { return []; }
}
/** 그 일을 이 탭이 맡는다. 다른 탭이 먼저 맡았으면 false */
export async function claimHeld(id) {
    try { return (await post(`held/claim/${encodeURIComponent(id)}`, { owner: tabOwner() })).ok; } catch { return false; }
}
/** 받는 중인 서버 요청을 끊는다 */
function abortHeld(id) {
    if (leaving) return;
    post(`held/abort/${encodeURIComponent(id)}`).catch(() => {});
}
/** 다 썼다: 서버가 그 일의 파일을 지운다(받는 중이면 끊는다) */
export function doneHeld(id) {
    if (leaving) return;
    post(`held/done/${encodeURIComponent(id)}`).catch(() => {});
}

/**
 * 메시지 번역 한 번에 쓰는 이어 받기 손잡이(job/run.js translateMessage 가 만들어 보내기 설정에 싣는다: send/profile.js).
 * @param {{ meta: object, resume?: { id: string, fp: string } | null }} o meta: 서버 일에 같이 적을 것(어느 채팅의 어느 답인지).
 *   resume: 새로고침 전에 보낸 요청(다시 붙을 일의 id 와 보낸 문단 지문)
 */
export function createHold({ meta, resume = null }) {
    const finished = new Set();
    let pending = resume ? { ...resume } : null;
    return {
        /**
         * 이번 요청에 실을 표시 칸. 다시 붙을 일이 있으면 첫 요청만 그 일과 견준다: 보낸 문단 지문이 같으면 attach, 다르면 miss(보내지 않는다)
         * @returns {{ id: string, attach: boolean, field: object } | { miss: true }}
         */
        open(prompt) {
            const fp = fingerprint(sentBodies(prompt).join('\u0000'));
            if (pending) {
                const was = pending;
                pending = null;
                if (was.fp === fp) return { id: was.id, attach: true, field: { v: 1, id: was.id, attach: true } };
                doneHeld(was.id);
                return { miss: true };
            }
            const id = newId('bh', 8);
            return { id, attach: false, field: { v: 1, id, meta: { ...meta, fp } } };
        },
        /** 끝까지 받은 요청: 번역을 붙인 뒤(finish) 서버 파일을 지운다 */
        received(id) { finished.add(id); },
        /** 끊기거나 실패한 요청: 바로 서버 요청을 끊고 파일을 지운다 */
        drop(id) { abortHeld(id); doneHeld(id); },
        /** 번역 일이 끝났다(붙였든 그만뒀든): 남은 일을 모두 지운다. 다시 붙을 일을 쓰지 않고 끝났으면(문단이 다 기억에 있었음) 그것도 */
        finish() {
            if (pending) doneHeld(pending.id);
            pending = null;
            for (const id of finished) doneHeld(id);
            finished.clear();
        },
    };
}
