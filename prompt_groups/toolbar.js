// 프롬프트 그룹: 도구 줄 자리 정하기와 지키기
import { escapeHtml } from '../../../../utils.js';
import { tr, LIST_ID, CONTAINER_ID, settings, splitName, appHooks } from './core.js';

const apply = () => appHooks.apply();

// ---------------- 도구 줄 자리 ----------------
// 자리: top = 실리태번 단추 줄 바로 아래(목록 위) · head = ‘총 토큰’ 줄 안 · side = 목록 위에서 다른 확장 줄과 나란히 · bottom = 목록 맨 밑.
// ‘자동’이면 다른 확장이 우리 줄을 자꾸 치울 때(같은 자리를 서로 차지하려 할 때) 다음 자리로 비켜 감.
const BAR_SPOTS = ['top', 'head', 'side', 'bottom'];   // side = 다른 확장 줄과 나란히 (예전 'under' 는 side 로)
const BAR_SPOT_KEY = 'promptFolders.barSpot.v1';
const ownRemoved = new WeakSet();   // 우리가 치운 도구 줄: 다툼으로 세지 않음
let barKicks = [], barMoves = [], barQuietUntil = 0, sideFrame = 0;
function autoSpot() {
    try { const s = localStorage.getItem(BAR_SPOT_KEY); if (BAR_SPOTS.includes(s)) return s; } catch { /* 없으면 기본 */ }
    return 'top';
}
function barSpot() {
    const p = settings().barPos === 'under' ? 'side' : settings().barPos;
    return BAR_SPOTS.includes(p) ? p : autoSpot();
}
function placeBar(bar, list) {
    const wrap = list.parentElement;
    const spot = barSpot();
    bar.classList.toggle('etk-pg-bar-head', spot === 'head');
    bar.classList.toggle('pf-bar-head', spot === 'head');
    bar.classList.toggle('etk-pg-bar-bottom', spot === 'bottom');
    bar.classList.toggle('etk-pg-bar-sidespot', spot === 'side');
    bar.classList.remove('etk-pg-bar-side');
    const head = wrap?.querySelector(':scope > .completion_prompt_manager_header');
    const foot = wrap?.querySelector(':scope > .completion_prompt_manager_footer');
    if (spot === 'head' && head) (head.firstElementChild || head).after(bar);
    else if (spot === 'bottom') list.after(bar);
    else if (foot) foot.after(bar);
    else list.before(bar);
    sideBySide(bar);
    // 처음엔 칸이 닫혀 있어 잴 수 없으니 크기가 바뀔 때(칸을 열 때 · 폭이 바뀔 때) 다시
    // 잰 값은 우리 줄의 폭 · 단추 폭으로만 정해짐 → 우리 줄 폭이 바뀔 때만 다시(처음 붙일 때 오는 이벤트는 폭만 적어 둠)
    if (spot === 'side' && !bar._pfRo) {
        let lastW = null;
        bar._pfRo = new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (lastW !== null && w !== lastW) sideBySide(bar, true); lastW = w; });
        bar._pfRo.observe(bar);
    }
}
/**
 * 목록 위 · ‘총 토큰’ 줄 아래 자리에서 바로 다음에 다른 확장 줄(어떤 확장이든)이 있으면,
 * 우리 줄은 오른쪽에 그대로 두고 그 줄을 왼쪽 빈자리로 끌어올려 한 줄처럼 보이게 함: 자리(DOM)는 안 바꿈.
 * 그 줄이 남은 폭보다 넓으면 그 안에서 줄바꿈되고, 아주 좁으면(120px 아래) 원래대로 위아래.
 */
// 마지막으로 잰 이웃 줄: 이웃이 그대로면(목록을 다시 그리거나 그룹을 접었을 뿐) 다시 재지 않음.
// 자리 재기는 화면 배치를 강제로 다시 계산해서, 목록이 바뀔 때마다 재면 다시 그리기 한 번에 수십 ms 였음. 크기가 바뀌면 ResizeObserver 가 force 로 부름
let sideLast = null;
function sideBySide(bar, force = false) {
    if (!bar?.isConnected) return;
    const next = bar.nextElementSibling, wrap = bar.parentElement;
    // 도구 줄은 다시 그릴 때마다 새로 만들어지므로 견주는 건 자리(부모 · 이웃 · 자리 설정)만, 잰 결과(side)는 새 줄에 그대로 입힘
    // 줄 안 항목 수도 견줌: 다른 확장이 뒤늦게 우리 줄에 버튼을 넣으면 폭이 달라지므로 다시 잼
    if (!force && sideLast && sideLast.wrap === wrap && sideLast.next === next && sideLast.count === bar.childElementCount && sideLast.spot === bar.classList.contains('etk-pg-bar-sidespot')) {
        if (bar.classList.contains('etk-pg-bar-side') !== sideLast.side) bar.classList.toggle('etk-pg-bar-side', sideLast.side);
        return;
    }
    sideLast = { wrap, next, count: bar.childElementCount, spot: bar.classList.contains('etk-pg-bar-sidespot'), side: false };
    const foreign = bar.classList.contains('etk-pg-bar-sidespot') && !!next && next.id !== LIST_ID && !next.classList.contains('completion_prompt_manager_footer') && !next.classList.contains('etk-pg-toolbar') && !next.classList.contains('etk-pg-group') && !next.classList.contains('etk-pg-offer');
    let side = false;
    if (foreign) {
        const kids = [...bar.children].filter(k => k.offsetParent);
        if (kids.length) {
            const left = Math.min(...kids.map(k => k.getBoundingClientRect().left)), right = Math.max(...kids.map(k => k.getBoundingClientRect().right));
            const w = Math.ceil(right - left), room = bar.getBoundingClientRect().width - w;
            if (room >= 120) {
                side = true;
                const cs = getComputedStyle(bar), h = Math.ceil(bar.getBoundingClientRect().height + parseFloat(cs.marginBottom || 0) + parseFloat(getComputedStyle(next).marginTop || 0) * 0);
                if (wrap.style.getPropertyValue('--etk-pg-side-w') !== `${w}px`) wrap.style.setProperty('--etk-pg-side-w', `${w}px`);
                if (wrap.style.getPropertyValue('--etk-pg-side-h') !== `${h}px`) wrap.style.setProperty('--etk-pg-side-h', `${h}px`);
            }
        }
    }
    sideLast.side = side;
    if (bar.classList.contains('etk-pg-bar-side') !== side) bar.classList.toggle('etk-pg-bar-side', side);
}
/** 목록 칸이 바뀐 기록에서: 다른 확장이 우리 도구 줄을 치우면 다시 놓음. 3초 안에 3번째면 다툼으로 보고 (자동일 때) 다음 자리로 */
function guardBar(records) {
    // 자리 재기는 한 화면(프레임)에 한 번만: 바뀔 때마다 바로 재면 채팅을 열 때 프롬프트 목록을 다시 그리는 동안 레이아웃을 수십 번 다시 계산함(0.17초)
    if (!sideFrame) sideFrame = requestAnimationFrame(() => { sideFrame = 0; sideBySide(document.querySelector(`#${CONTAINER_ID} .etk-pg-toolbar`)); });
    if (document.querySelector(`#${CONTAINER_ID} .etk-pg-toolbar`)) return;   // 있으면 치운 게 아님: 목록을 다시 그릴 때 생기는 기록 수천 개를 훑지 않게
    const kicked = records.some(r => [...r.removedNodes].some(n => n.nodeType === 1 && n.classList?.contains('etk-pg-toolbar') && !ownRemoved.has(n) && !n.isConnected));
    if (!kicked) return;
    const now = Date.now();
    if (now < barQuietUntil) return;   // 너무 자주 치우면 잠깐 쉼 (서로 끝없이 다시 놓지 않게)
    barKicks = barKicks.filter(t => now - t < 3000);
    barKicks.push(now);
    if (barKicks.length >= 3) {
        barKicks = [];
        barMoves = barMoves.filter(t => now - t < 60000);
        if (settings().barPos === 'auto' && barMoves.length < BAR_SPOTS.length - 1) {
            barMoves.push(now);
            const cycle = BAR_SPOTS.filter(x => x !== 'side');   // side 는 목록 위와 같은 자리라 비켜 가는 곳이 못 됨
            const next = cycle[(cycle.indexOf(autoSpot()) + 1) % cycle.length];
            try { localStorage.setItem(BAR_SPOT_KEY, next); } catch { /* 이번 화면에서만 */ }
            toastr.info(tr`Another extension kept taking the toolbar's spot, so it moved to: ${spotLabel(next)}`, tr`Prompt Folders`);
        } else {
            // 자리를 다 옮겨 봐도(또는 자리를 직접 정했는데) 계속 치우면 1분 쉼: 서로 끝없이 다시 놓지 않게
            barQuietUntil = now + 60000;
            return;
        }
    }
    setTimeout(() => { if (!document.querySelector(`#${CONTAINER_ID} .etk-pg-toolbar`)) apply(); }, 30);
}
const spotLabel = s => ({ top: tr`above the list`, head: tr`next to the Prompts title`, side: tr`beside other extensions' rows`, bottom: tr`at the very bottom of the list` })[s] || s;
/** 프롬프트 목록 그룹 머리의 이름 칸 안쪽: 그림 문자 칸(같은 부모 아래 하나라도 그림 문자가 있으면 없는 이름도 빈 칸) + 나머지 */
function nameHtml(name, emoCell) {
    const { emo, sep, rest } = splitName(name);
    if (!emoCell) return escapeHtml(name);
    return `<span class="etk-pg-emo">${escapeHtml(emo + sep)}</span>${escapeHtml(rest)}`;
}

export { ownRemoved, placeBar, guardBar, nameHtml };
