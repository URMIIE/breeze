// 프롬프트 목록 나중에 그리기: 끌기는 누를 때 붙이고, 창이 닫혀 있으면 다시 그리기 · 미리 계산을 창을 열 때로 미룸.
// 실리태번은 채팅을 열 때마다(프롬프트 목록을 다시 그릴 때마다) 목록에 '끌어서 순서 바꾸기'(jQuery UI sortable)를 새로 붙이고,
// 붙일 때 프롬프트 줄마다 위치를 재서 화면 전체 계산을 치름. 프롬프트가 많은 프리셋 · 긴 채팅에서 채팅 하나 열 때 약 0.5초.
// 끌기는 목록을 누를 때만 필요하므로, 다시 그릴 때는 표시만 해 두고 실제로 누르는 순간(mousedown · touchstart, 문서에서 먼저 받음)에 붙임.
// 그 누름이 목록까지 올라가기 전에 붙여서, 처음 누른 그 끌기도 그대로 됨. 이미 붙어 있는 같은 목록이면 다시 붙이지 않음.
// 또 채팅을 열 때마다(답을 받을 때 · 메시지를 고칠 때도) 프롬프트 목록을 다시 그리며 토큰 수를 보이려고 프롬프트를 한 번 다 만들어 봄(미리 계산, 0.3~0.5초).
// 목록 창이 닫혀 있으면 아무도 안 보는 계산이라, 닫혀 있을 땐 '다시 그려야 함'만 적어 두고 창이 열릴 때 한 번 그림. 실제로 답을 보낼 때의 계산은 따로라 그대로.
// 실리태번 프롬프트 관리자(openai.js 의 promptManager)의 makeDraggable · renderDebounced 만 바꾸고, 끄면 원래 것으로 되돌림.
// 다른 확장이 그 위에 또 감싸 두었으면 breeze 것은 맨 바깥이 아니라 뗄 수 없음: 떼지 못한 것은 남겨 두고(꺼진 동안엔 원래 함수를 그대로 부름) 새로고침해야 완전히 빠진다고 알림.
import { promptManager } from '../../../../openai.js';
import { main_api, is_send_press } from '../../../../../script.js';
import { overlapFor } from '../lib/overlap.js';
import { wrapMethod } from '../lib/wrap.js';
import { fromSource, isOther } from '../lib/who.js';
// 자리 안 적음: makeDraggable, renderDebounced(같은 함수를 감싸도 하는 일은 다를 수 있음. 같은 일은 아래 겹침 감지가 봄)
import { restOnce } from '../lib/rest-once.js';
// 겹침 감지:
//   ① 감싸기 전에 makeDraggable 이 이미 원형(PromptManager 의 것)과 다르면 우리 아래에 감싼 쪽이 있음 → 그 함수 글의 주인(lib/who.js fromSource)이 다른 확장이면 후보
//   ② 후보가 있을 때만, 목록을 눌러 우리가 원래 함수(아래 겹)를 불렀는데 끌기(sortable)가 안 붙어 있으면 아래 겹도 끌기를 미룸 → 같은 일 → 쉼
//   창이 닫힌 동안 다른 길로 목록이 다시 그려지는 것(③)은 누구를 보려면 닫힌 동안 내내 붙이기 함수를 거쳐야 해 비싸서 안 봄.
//   실리태번 자체나 breeze 것은 실리 기본으로 봄
//   ④ 감싸기 전에 renderDebounced 의 주인이 다른 확장이면 후보. 확장이 다 켜진 뒤 창이 닫혀 있으면 바로(아니면 창이 닫힌 동안 처음 온 다시 그리기 때) 한 번 아래 겹에 넘겨 보고,
//      목록이 RENDER_PROBE_MS 안에 안 바뀌면 아래 겹도 닫힌 동안 미룸 → 미리 계산 미루기만 쉼(끌기 미루기는 그대로, 'part').
//      바뀌면 아래 겹은 미루지 않는 쪽이라 후보에서 뺌
//   ⑤ 다른 확장이 우리 위에 감쌌으면(감싸는 차례는 새로고침마다 다름) 확장이 다 켜진 뒤 그쪽을 한 번 불러 보고,
//      우리까지 안 내려오고 목록도 안 바뀌면 그쪽이 미룸 → ④와 같이 'part'
// pm: 감싼 프롬프트 관리자, drag · render: makeDraggable · renderDebounced 를 감싼 것(lib/wrap.js)
let ov = null;   // 겹침 판정(lib/overlap.js): 확장이 다 켜진 뒤 한 번 봄
let api = null, pm = null, drag = null, render = null, onReady = null, dirty = false, panelWatch = null;
let under = null, underDragKnown = Promise.resolve(), dragReached = false;   // underDragKnown: 끌기 아래 겹 주인 찾기가 끝나면, dragReached: 위 겹을 불렀을 때 우리까지 내려왔나
let renderUnder = null, probing = false, reached = false, underKnown = Promise.resolve();   // underKnown: 아래 겹 주인 찾기가 끝나면(확장 파일을 많이 읽어 새로고침 때 몇 초 걸림)   // reached: ⑤에서 우리까지 내려왔나
const resting = restOnce(() => api);
const renderResting = restOnce(() => api);
const RENDER_PROBE_MS = 5000;   // 실리태번 미룸(1초) + 미리 계산(느린 폰 몇 초)
const RENDER_BACK = '{who}을 끄고 새로고침하면 겹치는 부분도 breeze가 해요.';
const active = () => !!drag?.active();

function listOf(pm) { return document.getElementById(`${pm.configuration.prefix}prompt_manager_list`); }

// on: 이 감싼 층이 아직 켜져 있는지(끄고 다시 켜면 못 뗀 옛 층은 그냥 통과해야 해서 층마다 따로 봄)
const lazyMakeDraggable = (original, on) => function (...args) {
    dragReached = true;
    if (!on() || resting.on) return original.apply(this, args);
    const list = listOf(this);
    if (!list) return;
    if (window.jQuery?.(list).sortable('instance')) return;   // 같은 목록에 이미 붙어 있음(끌 때 줄 위치는 sortable 이 그때 다시 잼)
    list.dataset.etkLazySort = '1';
};

// 누르는 순간: 표시해 둔 목록 안이면 원래 함수로 붙임
function onPress(e) {
    if (!active()) return;
    const list = e.target instanceof Element ? e.target.closest('[data-etk-lazy-sort]') : null;
    if (!list || list !== listOf(pm)) return;
    delete list.dataset.etkLazySort;
    try { drag.original.call(pm); } catch (err) { console.warn('[Breeze] 프롬프트 목록 끌기 붙이기', err); }
    if (under && !window.jQuery?.(list).sortable('instance')) {
        resting.rest('same', { saw: '프롬프트 목록에서 줄을 끌어서 옮길 수 없어요.', who: under });
        if (dirty) { dirty = false; try { render.original.call(pm); } catch { /* 다음 이벤트에서 그림 */ } }
    }
}

// 목록이 든 창(왼쪽 패널 등 .drawer-content)이 닫혀 있는지. 창 밖에 있거나 못 찾으면 연 것으로 봄(그대로 그림)
function panelOf(pm) { return document.getElementById(`${pm.configuration.prefix}prompt_manager`)?.closest('.drawer-content') || null; }
const isClosed = (panel) => !!panel && !panel.classList.contains('openDrawer') && !panel.classList.contains('pinnedOpen');
const lazyRenderDebounced = (original, on) => function (...args) {
    reached = true;
    if (!on() || resting.on || renderResting.on) return original.apply(this, args);
    const panel = panelOf(this);
    if (isClosed(panel)) {
        if (renderUnder && !probing && canDraw(this)) { probeUnder(this, original, args); return; }
        dirty = true; watchPanel(panel); return;
    }
    return original.apply(this, args);
};
// 지금 부르면 실리태번이 목록을 다시 그릴 수 있는 때인지(PromptManager.render 의 조건). 아니면 안 그려진 것을 남이 미룬 것으로 잘못 봄
const canDraw = (pm) => main_api === 'openai' && !is_send_press && !(pm.configuration?.promptOrder?.strategy === 'character' && pm.activeCharacter === null);
// 부른 뒤 RENDER_PROBE_MS 안에 목록이 다시 그려졌는지 done(그려졌나) 으로 알림.
// 실리태번은 다시 그릴 때 관리자 칸을 비우고 목록 칸을 새로 만들어 넣으므로, 목록 칸이 다른 요소로 바뀌었는지만 봄.
// 칸 안의 아무 변화나 세면 새로고침 직후 다른 기능이 칸을 손보는 것까지 '다시 그림'으로 보고 겹침을 놓쳤음(8001, 2026-12-17)
function watchDraw(self, call, done) {
    const before = listOf(self);
    let failed = false;
    try { call(); } catch { failed = true; }
    setTimeout(() => done(failed || listOf(self) !== before), RENDER_PROBE_MS);
}
const restRender = (who) => renderResting.rest('part', { saw: '창이 닫혀 있을 때는 프롬프트 목록 토큰 계산을 이미 미루고 있어요.', who, back: RENDER_BACK });
// ④ 아래 겹에 한 번 넘겨 보고 목록이 다시 그려지는지 봄
function probeUnder(self, original, args) {
    if (!listOf(self)) { renderUnder = null; dirty = true; watchPanel(panelOf(self)); return; }
    probing = true;
    watchDraw(self, () => original.apply(self, args), (changed) => {
        probing = false;
        if (!api || !renderUnder) return;
        if (changed) { renderUnder = null; return; }
        restRender(renderUnder);
        if (dirty) { dirty = false; try { render.original.call(pm); } catch { /* 아래 겹이 다음 이벤트에서 그림 */ } }
    });
}
// 쓰기 전에 미리 알리게: 확장이 다 켜지면 창이 닫혀 있을 때 한 번 봄(위에 감싼 쪽이 있으면 ⑤, 없으면 ④)
async function probeEarly() {
    await underKnown;   // 주인 찾기가 끝나기 전에 보면 아래 겹이 없는 것으로 보고 그냥 지나갔음(8001 새로고침에서 '일부 쉼'이 안 뜸)
    const ready = () => active() && !resting.on && !renderResting.on && !probing && isClosed(panelOf(pm)) && !!listOf(pm) && canDraw(pm);
    if (!ready()) return;
    if (!render.covered()) { if (renderUnder) pm.renderDebounced(); return; }
    const over = await fromSource(render.top());
    if (!isOther(over) || !ready()) return;
    reached = false;
    watchDraw(pm, () => pm.renderDebounced(), (changed) => { if (api && !changed && !reached && !renderResting.on && isClosed(panelOf(pm))) restRender(over); });
}
// ②도 쓰기 전에: 확장이 다 켜지면 목록을 누르기 전에 한 번, 누를 때 하던 것과 같이 봄.
// 아래 겹이 있으면 그 겹을 불러 끌기가 붙는지, 위에 남이 감쌌으면 맨 위를 불러 우리까지 내려오는지와 끌기가 붙는지.
// 붙으면 그 목록에 끌기가 먼저 붙을 뿐(다음에 다시 그린 목록부터 다시 미룸).
// 창이 닫혀 있으면 안 붙은 것이 '닫힌 동안 미룸'인지 '아예 못 끎'인지 가를 수 없어('끌어서 옮길 수 없어요'가 거짓이 될 수 있음)
// 창이 열린 뒤(끌기 전) 실리태번이 목록을 다시 그릴 틈을 두고 봄
let dragOpenWatch = null;
const DRAG_OPEN_WAIT_MS = 1500;
async function probeDrag() {
    await underDragKnown;
    if (!under && !drag?.covered()) return;
    const panel = panelOf(pm);
    if (isClosed(panel)) {
        if (dragOpenWatch || !active()) return;
        dragOpenWatch = new MutationObserver(() => {
            if (isClosed(panel)) return;
            dragOpenWatch?.disconnect(); dragOpenWatch = null;
            setTimeout(() => { if (active() && !isClosed(panel)) probeDragNow().catch(() => {}); }, DRAG_OPEN_WAIT_MS);
        });
        dragOpenWatch.observe(panel, { attributes: true, attributeFilter: ['class'] });
        return;
    }
    return probeDragNow();
}
async function probeDragNow() {
    const $ = window.jQuery;
    const ready = () => active() && !resting.on && canDraw(pm) && !!$ && !!listOf(pm) && !$(listOf(pm)).sortable('instance');
    if (!ready()) return;
    const sorted = (list) => listOf(pm) !== list || !!$(list).sortable('instance');
    if (drag.covered()) {
        const over = await fromSource(drag.top());
        if (isOther(over) && ready()) {
            const list = listOf(pm);
            dragReached = false;
            try { pm.makeDraggable(); } catch { return; }
            if (!dragReached && !sorted(list)) { resting.rest('same', { saw: '프롬프트 목록에서 줄을 끌어서 옮길 수 없어요.', who: over }); return; }
        }
    }
    if (!under || !ready()) return;
    const list = listOf(pm);
    try { drag.original.call(pm); } catch { return; }
    if (sorted(list)) { delete list.dataset.etkLazySort; return; }
    resting.rest('same', { saw: '프롬프트 목록에서 줄을 끌어서 옮길 수 없어요.', who: under });
}
// 창이 열리면(class 에 openDrawer) 미뤄 둔 다시 그리기를 한 번
function watchPanel(panel) {
    if (panelWatch?.panel === panel) return;
    panelWatch?.observer.disconnect();
    const observer = new MutationObserver(() => {
        if (!dirty || !active() || isClosed(panel)) return;
        dirty = false;
        render.original.call(pm);
    });
    observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
    panelWatch = { panel, observer };
}

function patch() {
    const p = promptManager;
    if (!p || typeof p.makeDraggable !== 'function' || typeof p.renderDebounced !== 'function') return false;
    if (active()) return true;
    pm = p;
    const base = Object.getPrototypeOf(p)?.makeDraggable;
    if (base && p.makeDraggable !== base) underDragKnown = fromSource(p.makeDraggable).then(w => { if (isOther(w)) under = w; }).catch(() => {});
    underKnown = fromSource(p.renderDebounced).then(w => { if (isOther(w)) renderUnder = w; }).catch(() => {});
    const d = drag = wrapMethod(pm, 'makeDraggable', (original) => lazyMakeDraggable(original, () => d.active()));
    const r = render = wrapMethod(pm, 'renderDebounced', (original) => lazyRenderDebounced(original, () => r.active()));
    return true;
}

export function start(a) {
    api = a;
    ov = overlapFor(a);
    ov.later(() => {
        probeEarly().catch(e => console.warn('[Breeze] 프롬프트 목록 겹침 보기', e));
        probeDrag().catch(e => console.warn('[Breeze] 프롬프트 목록 끌기 겹침 보기', e));
    });
    for (const t of ['mousedown', 'touchstart']) document.addEventListener(t, onPress, { capture: true, passive: true });
    // 프롬프트 관리자는 앱 준비 때 만들어짐 → 아직이면 그때
    if (!patch()) {
        const { eventSource, eventTypes } = a.ctx();
        onReady = () => { onReady = null; if (api) patch(); };
        eventSource.once?.(eventTypes.APP_READY, onReady);
    }
}

export function stop() {
    ov?.stop(); ov = null;
    for (const t of ['mousedown', 'touchstart']) document.removeEventListener(t, onPress, { capture: true });
    if (onReady) { api?.ctx().eventSource.removeListener?.(api.ctx().eventTypes.APP_READY, onReady); onReady = null; }
    let all = true;
    if (active()) {
        // 맨 바깥일 때만 되돌림. 아니면 남겨 두고 꺼진 동안 그냥 통과
        all = [drag.unwrap(), render.unwrap()].every(Boolean);
        panelWatch?.observer.disconnect(); panelWatch = null;
        if (dirty) { dirty = false; try { render.original.call(pm); } catch { /* 다음 이벤트에서 그림 */ } }
        // 표시만 해 두고 아직 안 붙인 목록이 있으면 지금 붙임(끈 뒤에도 끌 수 있게)
        const list = listOf(pm);
        if (list?.dataset.etkLazySort) { delete list.dataset.etkLazySort; try { drag.original.call(pm); } catch { /* 다음 다시 그리기에서 붙음 */ } }
    }
    api = null;
    under = null; underDragKnown = Promise.resolve(); resting.reset();
    dragOpenWatch?.disconnect(); dragOpenWatch = null;
    renderUnder = null; probing = false; renderResting.reset();
    return all;
}
