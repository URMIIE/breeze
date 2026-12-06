// #chat 에 요소가 새로 붙는 것을 감시 하나로 보고, 그것이 필요한 기능에 나눠 준다.
// 기능마다 #chat 전체(subtree)를 따로 감시하면 답 글이 흘러 들어올 때마다 같은 변화 기록을 감시 수만큼 따로 훑었다.
// 붙은 요소가 있는 기록만 넘긴다(지우기만 한 기록 · 글자만 바뀐 기록은 아무 기능도 안 씀).

const subs = new Set();
let mo = null;

function deliver(records, skip = null) {
    const added = records.filter(r => r.addedNodes.length);
    if (!added.length) return;
    for (const fn of [...subs]) {
        if (fn === skip || !subs.has(fn)) continue;
        try { fn(added); } catch (e) { console.error('[Breeze] #chat 감시', e); }
    }
}

/** fn(records): #chat 안에 요소가 붙을 때마다. 돌려준 함수를 부르면 그만 받는다 */
export function onChatAdded(fn) {
    const chat = document.getElementById('chat');
    if (!chat) return () => {};
    subs.add(fn);
    if (!mo) {
        mo = new MutationObserver(records => deliver(records));
        mo.observe(chat, { childList: true, subtree: true });
    }
    return () => {
        subs.delete(fn);
        if (subs.size) return;
        mo?.disconnect();
        mo = null;
    };
}

/** fn 이 방금 스스로 옮긴 변화를 fn 에게 다시 주지 않는다: 아직 안 나눈 기록을 꺼내 fn 을 뺀 다른 기능에만 넘긴다 */
export function skipOwnChanges(fn) {
    const records = mo?.takeRecords();
    if (records?.length) deliver(records, fn);
}
