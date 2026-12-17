// 프롬프트 그룹: 다시 입히기 예약과 토글 줄 모양 재기
import { LIST_ID, appHooks } from './core.js';

const apply = () => appHooks.apply();

let applyTimer = null;

// ---------------- 감시 ----------------

function scheduleApply() {
    if (!appHooks.isLive()) return;
    clearTimeout(applyTimer);
    applyTimer = setTimeout(() => { apply(); syncRowMetrics(true); }, 30);
}

/** 그룹 머리 줄 높이를 테마의 프롬프트 줄(한 줄짜리) 높이에 맞춤: 테마마다 31~51px 로 달라서 고정 34px 이면 튀었음 */
const rowWatched = new WeakSet();
let rowTimer = null;
// 마지막으로 잰 줄 모양(목록에 건 --etk-pg-* 값): 목록을 다시 그릴 때마다 처음부터 재면(강제 배치 계산 · :has 검색) 채팅을 열 때 매번 수십 ms.
// 테마 · 폭이 바뀌면 그쪽 이벤트가 다시 재므로, 다시 그리기만 했을 땐 잰 값을 그대로 씀
let rowLookCache = null, rowLookSig = '';
// 줄 모양을 바꿀 수 있는 것: 테마 CSS 글 · <html> 의 테마 변수(색 · 글꼴 · 크기). 채팅을 열 때도 <html> style 이 바뀌는데(배경 등) 그건 줄 모양과 상관없음
function lookSig() {
    const css = document.getElementById('custom-style')?.textContent || '';
    const st = document.documentElement.style;
    const vars = [...st].filter(k => /^--(SmartTheme|main|font|blur|shadow)|font/i.test(k)).map(k => k + ':' + st.getPropertyValue(k)).join(';');
    return css.length + '|' + css.slice(0, 200) + css.slice(-200) + '|' + vars;
}
// 잰 값은 브라우저 저장소에도 둠: 메모리에만 두면 새로고침할 때마다 창을 처음 열며 화면 전체 계산을 한 번 치렀음.
// 휴대폰 폭에선 테마가 줄 모양을 따로 정할 수 있어서 폭 구분도 같이 맞춤
const LOOK_KEY = 'promptFolders.rowLook.breeze.v2';   // 잰 값을 고르는 기준이 예전 저장분과 달라(안 보이는 토글 값을 뺌) 키를 따로 둔다
const storedSig = () => lookSig() + '|' + (window.innerWidth <= 1000 ? 'narrow' : 'wide');
function loadStoredLook() {
    if (rowLookCache) return;
    try {
        const v = JSON.parse(localStorage.getItem(LOOK_KEY) || 'null');
        if (!v?.vars || v.sig !== storedSig()) return;
        rowLookCache = new Map(Object.entries(v.vars));
        rowLookSig = lookSig();
    } catch { /* 없으면 새로 잼 */ }
}
function saveStoredLook() {
    try { localStorage.setItem(LOOK_KEY, JSON.stringify({ sig: storedSig(), vars: Object.fromEntries(rowLookCache) })); } catch { /* 저장 못 해도 다음에 다시 잴 뿐 */ }
}
/** 테마 · 패널 이벤트에서 부름: 줄 모양을 바꿀 것이 그대로면 잰 값을 그대로 둠 */
function syncRowMetricsIfChanged() {
    if (!appHooks.isLive()) return;
    loadStoredLook();
    if (rowLookCache && lookSig() === rowLookSig) return syncRowMetrics(true);
    syncRowMetrics();
}
function syncRowMetrics(reuse = false) {
    const list = document.getElementById(LIST_ID);
    if (!list) return;
    // 테마를 바꿀 때 프롬프트 창이 닫혀 있으면 잴 줄이 없음 → 목록이 보이거나 크기가 바뀌면 다시 잼 (실리태번이 목록을 새로 만들 수 있어 목록마다 한 번 붙임)
    if (window.ResizeObserver && !rowWatched.has(list)) {
        rowWatched.add(list);
        // 폭이 바뀔 때(테마 · 패널 크기)만 다시 잼: 그룹을 열고 닫아 높이만 바뀔 때 다시 재면
        // 새로 보이는 줄 때문에 값이 1px 오가며 위 그룹 머리들이 한 박자 늦게 움직였음(‘뚜둑’)
        let lastW = -1, first = true;
        new ResizeObserver(([e]) => {
            const w = Math.round(e.contentRect.width);
            // 처음 붙일 때 오는 이벤트: 실리태번이 목록을 새로 만든 것뿐이면(잰 값이 있으면) 다시 재지 않음
            if (first) { first = false; if (reuse && rowLookCache) { lastW = w; return; } }
            if (w === lastW && list.style.getPropertyValue('--etk-pg-row-h')) return;
            // 닫혀 있던 창이 열린 것(폭 0 → 생김)은 크기가 바뀐 게 아님: 잰 값(저장해 둔 것 포함)이 지금 테마와 맞으면 그대로 씀
            if (lastW <= 0 && w > 0) {
                loadStoredLook();
                if (rowLookCache && lookSig() === rowLookSig) { lastW = w; syncRowMetrics(true); return; }
            }
            lastW = w;
            clearTimeout(rowTimer); rowTimer = setTimeout(syncRowMetrics, 80);
        }).observe(list);
    }
    if (reuse && rowLookCache) {
        for (const [k, v] of rowLookCache) if (list.style.getPropertyValue(k) !== v) list.style.setProperty(k, v);
        return;
    }
    // 프롬프트 창이 닫혀 있으면 잴 줄이 없어(잰 값도 안 남아) 채팅을 열 때마다 처음부터 재며 화면 전체 계산을 치렀음 → 닫혀 있으면 안 잼.
    // 창이 열려 목록 크기가 생기면 위 ResizeObserver 가 다시 부름
    const panel = list.closest('.drawer-content');
    if (panel && !panel.classList.contains('openDrawer')) return;
    const heights = [];
    for (const row of list.querySelectorAll('li.completion_prompt_manager_prompt:not(.completion_prompt_manager_list_head)')) {
        if (!row.offsetParent) continue;   // 접힌 그룹 안 줄
        let h = row.offsetHeight;
        // 이름이 좁은 칸에서 두 줄로 꺾인 줄은 한 줄짜리 높이로 바꿔 잼(폰에서 모든 줄이 꺾이면 그룹 머리가 두 줄 높이가 되던 것)
        const name = row.querySelector('.completion_prompt_manager_prompt_name');
        const lh = name ? parseFloat(getComputedStyle(name).lineHeight) : NaN;
        if (name && lh > 0) {
            const lines = Math.round(name.offsetHeight / lh);
            if (lines > 1) h -= (lines - 1) * lh;
        }
        if (h) heights.push(Math.round(h));
        if (heights.length >= 12) break;
    }
    syncRowLook(list);   // 모양은 숨긴 원래 줄로도 잴 수 있어서 그룹이 다 접혀 있어도 잼
    if (!heights.length) return;   // 모두 접혀 있으면 지난 값 그대로
    const rowH = Math.min(...heights) + 'px';
    if (list.style.getPropertyValue('--etk-pg-row-h') !== rowH) list.style.setProperty('--etk-pg-row-h', rowH);
    rowLookSig = lookSig();
    rowLookCache = new Map([...list.style].filter(k => k.startsWith('--etk-pg-')).map(k => [k, list.style.getPropertyValue(k)]));
    saveStoredLook();
}

// 테마가 프롬프트 줄을 상자(테두리 · 바탕 · 둥근 모서리)로 그리면 그룹 머리도 같은 상자로: 안쪽 줄만 테마를 따르고 그룹 머리는 맨글로 보였음
function syncRowLook(list) {
    // 켜진 줄만 칠하는 테마(켜짐 표시)도 있어서, 켜진 줄 · 꺼진 줄에 같이 있는 모양만 따름: 그룹 머리가 ‘켜진 토글’처럼 보이지 않게
    // 보이는 줄이 없으면(그룹이 다 접힘) 접힌 그룹 안 줄로: 숨겨져 있어도 테마 색 · 테두리 값은 같음
    const pick = (q) => {
        // 마우스가 올라간 줄은 ‘올림’ 색이라 빼고 잼
        const rows = [...list.querySelectorAll('li.completion_prompt_manager_prompt:not(.completion_prompt_manager_list_head)' + q)].filter(e => !e.matches(':hover, :focus-within'));
        return rows.find(e => e.offsetParent) || rows[0];
    };
    const on = pick(':not(.completion_prompt_manager_prompt_disabled):has(.prompt-manager-toggle-action)');
    const off = pick('.completion_prompt_manager_prompt_disabled:has(.prompt-manager-toggle-action)');
    if (!on && !off) return;
    const c = getComputedStyle(on || off);
    const d = getComputedStyle(off || on);
    const clear = (bg) => /^(transparent|rgba\(0, 0, 0, 0\))$/.test(bg);
    const boxed = parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== 'none' && !clear(c.borderTopColor)
        && parseFloat(d.borderTopWidth) > 0 && d.borderTopStyle !== 'none';   // 테두리는 켜짐 · 꺼짐 둘 다 있으면(선 모양은 달라도) 켜진 줄 모양으로
    const filled = !clear(c.backgroundColor) && c.backgroundColor === d.backgroundColor;
    // 읽기를 모두 끝낸 뒤 바뀐 값만 한 번에 씀: 읽기 · 쓰기를 번갈아 하면 쓸 때마다 화면 배치를 처음부터 다시 계산해서
    // 긴 채팅이 열려 있을 때 토글 하나 누를 때마다 1초 넘게 멈췄음
    const vals = new Map();
    const set = (k, v) => vals.set(k, v);
    set('--etk-pg-row-border', boxed ? `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}` : null);
    set('--etk-pg-row-radius', boxed || filled ? c.borderTopLeftRadius : null);
    set('--etk-pg-row-bg', filled ? c.backgroundColor : null);
    set('--etk-pg-row-shadow', (boxed || filled) && c.boxShadow !== 'none' ? c.boxShadow : null);
    set('--etk-pg-row-gap', boxed || filled ? c.marginBottom : null);
    // 그룹 스위치 · ⋮ 도 그 테마의 토글 줄 아이콘(스위치 · 연필)과 같은 색 · 옅기 · 크기 · 그림자로: 그룹 아이콘만 진하고 또렷했음
    // 고정 자리(마커) 줄엔 스위치 · 연필이 없어서, 그 아이콘이 있는 줄에서 잼
    const icon = (state, sel, key) => {
        const e = pick(state + ':has(' + sel + ')')?.querySelector(sel);
        const k = e && getComputedStyle(e);
        // 테마가 토글 글자를 투명 · 글자 크기 0 으로 숨기고 ::before 로 따로 그리면 잰 값을 따라간 그룹 스위치도 안 보여서, 그런 값은 따르지 않고 기본 모양으로 둠
        set(`--etk-pg-${key}-color`, k && !clear(k.color) ? k.color : null);
        set(`--etk-pg-${key}-op`, k && parseFloat(k.opacity) > 0 ? k.opacity : null);
        set(`--etk-pg-${key}-size`, k && parseFloat(k.fontSize) > 0 ? k.fontSize : null);
        set(`--etk-pg-${key}-filter`, k && k.filter !== 'none' ? k.filter : null);
    };
    icon(':not(.completion_prompt_manager_prompt_disabled)', '.prompt-manager-toggle-action', 'tg-on');
    icon('.completion_prompt_manager_prompt_disabled', '.prompt-manager-toggle-action', 'tg-off');
    icon('', '.prompt-manager-edit-action', 'ic');
    // 꺼진 토글 줄의 흐림(이름 색 · 줄 · 이름 칸 옅기): 다 꺼진 그룹 머리에 같은 흐림
    // 테마가 꺼진 줄을 켜진 줄과 다르게(흐리게) 그릴 때만: 같으면 그룹도 그대로
    const look = (row) => {
        const name = row?.querySelector('.completion_prompt_manager_prompt_name .prompt-manager-inspect-action');
        const block = row?.querySelector('.completion_prompt_manager_prompt_name');
        return name ? { color: getComputedStyle(name).color, op: +getComputedStyle(row).opacity * +getComputedStyle(block).opacity } : null;
    };
    const offLook = look(off), onLook = look(on);
    const dims = offLook && (!onLook || offLook.color !== onLook.color || offLook.op !== onLook.op);
    set('--etk-pg-off-name', dims ? offLook.color : null);
    set('--etk-pg-off-op', dims ? String(offLook.op) : null);
    for (const [k, v] of vals) {
        const cur = list.style.getPropertyValue(k);
        if (v == null) { if (cur) list.style.removeProperty(k); } else if (cur !== String(v)) list.style.setProperty(k, v);
    }
}

export { applyTimer, scheduleApply, rowTimer, syncRowMetricsIfChanged, syncRowMetrics };
