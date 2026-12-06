// 번역 이어 받기를 켠 채 채팅 전부 번역이 도는 동안의 셈(어느 채팅, 차례, 센 수). 새로고침하면 그 채팅이 열려 있을 때 이어 간다(job/resume.js).
// 브라우저 저장소(localStorage)에 하나만 둔다: 채팅 전부 번역은 한 번에 하나만 돈다. 끝나거나 멈추면 지운다.
// 탭 둘이 같은 셈을 같이 이어 가지 않게, 적은 탭의 이름(tabOwner: 새로고침해도 같은 탭이면 같다)과 시각을 같이 적는다.

import { newId, pause } from '../../lib/util.js';

const KEY = 'breeze.translator.heldBatch';
const TAB_KEY = 'breeze.translator.holdTab';
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
// 다른 탭이 이 시간 안에 적었으면 그 탭이 돌리는 중으로 본다. 도는 탭은 BEAT_MS 마다 시각을 고친다(app.js): 그래서 BUSY_MS 가 BEAT_MS 보다 넉넉히 길어야 한다
const BUSY_MS = 60 * 1000;
export const BEAT_MS = 20 * 1000;
const SETTLE_MS = 300;   // 맡겠다고 적은 뒤 다른 탭이 같이 적었는지 다시 읽기까지

/** 이 탭의 이름. 새로고침해도 같은 탭이면 같다(sessionStorage), 다른 탭과는 다르다: 다시 붙을 일을 탭 하나만 맡게(send/held.js 도 쓴다) */
export function tabOwner() {
    try {
        let id = sessionStorage.getItem(TAB_KEY);
        if (!id) { id = newId('t', 8); sessionStorage.setItem(TAB_KEY, id); }
        return id;
    } catch { return (tabOwner.fallback ??= newId('t', 8)); }
}

function read() {
    try {
        const data = JSON.parse(localStorage.getItem(KEY) || 'null');
        return data && typeof data === 'object' ? data : null;
    } catch { return null; }
}
function write(data) {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* 못 적으면 새로고침 뒤 이어 가지 못할 뿐 */ }
}

/** 도는 중인 셈을 적는다. chat: job/away.js chatName, snap: job/batch.js snapshot */
export function saveBatch(chat, snap) {
    if (snap) write({ chat, ...snap, owner: tabOwner(), at: Date.now() });
}

export function clearBatch() {
    try { localStorage.removeItem(KEY); } catch { /* 없음 */ }
}

/**
 * 이 채팅의 적어 둔 셈을 이 탭이 맡는다. 다른 탭이 돌리는 중이거나 이 채팅 것이 아니면 null.
 * 두 탭이 거의 같이 맡으려 하면 나중에 적은 쪽만 남는다: 적고 잠깐 기다렸다 다시 읽어 내 이름이 남았을 때만 맡는다
 */
export async function claimBatch(chat) {
    const now = Date.now(), saved = read();
    if (!saved || saved.chat !== chat) return null;
    if (now - (saved.at || 0) > KEEP_MS) { clearBatch(); return null; }
    const me = tabOwner();
    if (saved.owner !== me && now - (saved.at || 0) < BUSY_MS) return null;
    write({ ...saved, owner: me, at: now });
    await pause(SETTLE_MS);
    const after = read();
    return after?.owner === me && after.chat === chat ? after : null;
}
