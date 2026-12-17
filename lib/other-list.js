// 겹침 보기: breeze 가 목록 창을 여는 그 순간 다른 쪽도 같은 것(프리셋 이름 등)을 늘어놓은 창을 띄우는지.
// 여는 순간부터 ms 동안만 body 아래에 새로 붙는 요소를 모았다가, 끝날 때 아직 붙어 있고 breeze 것이 아닌 것 중
// 이름이 MIN_HITS 개 넘게 글로 들어 있는 것을 찾음(이름이 적으면 그 수만큼). 평소엔 아무것도 돌지 않음.
// 같은 누름을 다른 쪽이 breeze 보다 먼저 받아 이미 창을 붙였으면 관찰자로는 못 보므로, 시작할 때 body 맨 끝 자식 몇 개도 후보로 넣음
// (새로 띄우는 창은 body 끝에 붙음). 원래 화면에 있던 칸(프리셋 칸)을 품은 것은 skip 으로 뺌
const MIN_HITS = 3;
// breeze 것: 그 요소나 안쪽, 또는 body 아래 조상에 etk- 표시(body, html 에도 breeze 가 etk- 클래스를 달아서 거기까지는 안 봄)
const OWN = '[class*="etk-"], [id^="etk-"]';
const ours = (el) => { const up = el.closest(OWN); return (up && up !== document.body && up !== document.documentElement) || !!el.querySelector(OWN); };

/**
 * names: 찾을 이름 목록, isMine(el): breeze 가 띄운 창 안이면 true, onFound(el): 찾은 남의 창, ms: 볼 시간,
 * skip: 이것을 품은 요소는 후보에서 뺌(이름이 원래 들어 있는 실리태번 칸)
 * 돌려주는 것: 그만 보기
 */
/** el 안에서 실제로 보이는 글에 든 이름 수(need 개를 찾으면 멈춤). 숨은 창과 고르는 칸(select)의 선택지는 목록을 띄운 것이 아니라서 세지 않음 */
// within 을 주면 창이 닫혀 있어도(그려지지 않아도) 창을 열면 보일 글을 셈: within 까지 올라가며 display none, visibility hidden 이 없으면 보이는 것
export const shownInside = (el, within) => { for (let n = el; n && n !== within.parentElement; n = n.parentElement) { if (n === within) return true; const cs = getComputedStyle(n); if (cs.display === 'none' || cs.visibility === 'hidden' || n.hidden) return false; } return true; };
export function namesShown(el, names, need = Infinity, within = null) {
    const all = el.textContent || '';
    if (names.filter(n => all.includes(n)).length < Math.min(need, names.length)) return 0;   // 보이는지 재기 전에 글자로 먼저 거름
    const hit = new Set(), walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const text = walker.currentNode.nodeValue, up = walker.currentNode.parentElement;
        const found = names.filter(n => !hit.has(n) && text.includes(n));
        if (!found.length || !up || up.closest('select, datalist, script, style') || (within ? !shownInside(up, within) : (!up.getClientRects().length || getComputedStyle(up).visibility === 'hidden'))) continue;
        for (const n of found) hit.add(n);
        if (hit.size >= need) break;
    }
    return hit.size;
}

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
            if (namesShown(el, want, need) >= need) { onFound(el); return; }
        }
    }, ms);
    return () => { clearTimeout(timer); observer.disconnect(); };
}
