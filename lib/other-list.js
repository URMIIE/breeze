// 겹침 보기: breeze 가 목록 창을 여는 그 순간 다른 쪽도 같은 것(프리셋 이름, QR 이름 등)을 늘어놓은 창을 띄우는지.
// 여는 순간부터 ms 동안만 body 아래에 새로 붙는 요소를 모았다가, 끝날 때 아직 붙어 있고 breeze 것이 아닌 것 중
// 이름이 MIN_HITS 개 넘게 글로 들어 있는 것을 찾음(이름이 적으면 그 수만큼). 평소엔 아무것도 돌지 않음.
// 같은 누름을 다른 쪽이 breeze 보다 먼저 받아 이미 창을 붙였으면 관찰자로는 못 보므로, 시작할 때 body 맨 끝 자식 몇 개도 후보로 넣음
// (새로 띄우는 창은 body 끝에 붙음). 원래 화면에 있던 칸(프리셋 칸, QR 줄)을 품은 것은 skip 으로 뺌
const MIN_HITS = 3;
// breeze 것: 그 요소나 안쪽, 또는 body 아래 조상에 etk- 표시(body, html 에도 breeze 가 etk- 클래스를 달아서 거기까지는 안 봄)
const OWN = '[class*="etk-"], [id^="etk-"]';
const ours = (el) => { const up = el.closest(OWN); return (up && up !== document.body && up !== document.documentElement) || !!el.querySelector(OWN); };

/**
 * names: 찾을 이름 목록, isMine(el): breeze 가 띄운 창 안이면 true, onFound(el): 찾은 남의 창, ms: 볼 시간,
 * skip: 이것을 품은 요소는 후보에서 뺌(이름이 원래 들어 있는 실리태번 칸)
 * 돌려주는 것: 그만 보기
 */
export function watchOtherList(names, isMine, onFound, ms = 700, skip = []) {
    const want = [...new Set(names.map(n => String(n || '').trim()).filter(n => n.length >= 2))];
    const need = Math.min(MIN_HITS, want.length);
    if (!need || !document.body) return () => {};
    const added = new Set([...document.body.children].slice(-4));
    const observer = new MutationObserver((list) => {
        for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) added.add(n);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = setTimeout(() => {
        observer.disconnect();
        for (const el of added) {
            if (!el.isConnected || isMine(el) || ours(el) || skip.some(s => s && el.contains(s))) continue;
            const text = el.textContent || '';
            if (text.length < 4) continue;
            let hits = 0;
            for (const n of want) if (text.includes(n) && ++hits >= need) break;
            if (hits >= need) { onFound(el); return; }
        }
    }, ms);
    return () => { clearTimeout(timer); observer.disconnect(); };
}
