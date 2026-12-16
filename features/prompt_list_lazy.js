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
import { wrapMethod } from '../lib/wrap.js';
import { fromSource, isOther } from '../lib/who.js';
import { claimsFor } from '../lib/claims.js';
// 자리 장부(lib/claims.js): 프롬프트 관리자의 makeDraggable, renderDebounced 를 다른 쪽도 감싸면 겹침 알림(같은 일인지는 아래 감지가 가름)
import { restOnce } from '../lib/rest-once.js';
// 겹침 감지:
//   ① 감싸기 전에 makeDraggable 이 이미 원형(PromptManager 의 것)과 다르면 우리 아래에 감싼 쪽이 있음 → 그 함수 글의 주인(lib/who.js fromSource)이 다른 확장이면 후보
//   ② 후보가 있을 때만, 목록을 눌러 우리가 원래 함수(아래 겹)를 불렀는데 끌기(sortable)가 안 붙어 있으면 아래 겹도 끌기를 미룸 → 같은 일 → 쉼
//   창이 닫힌 동안 다른 길로 목록이 다시 그려지는 것(③)은 누구를 보려면 닫힌 동안 내내 붙이기 함수를 거쳐야 해 비싸서 안 봄.
//   실리태번 자체나 breeze 것은 실리 기본으로 봄
//   ④ 감싸기 전에 renderDebounced 의 주인이 다른 확장이면 후보. 창이 닫힌 동안 처음 온 다시 그리기 한 번을 아래 겹에 넘겨 보고,
//      목록이 RENDER_PROBE_MS 안에 안 바뀌면 아래 겹도 닫힌 동안 미룸 → 미리 계산 미루기만 쉼(끌기 미루기는 그대로, 'part').
//      바뀌면 아래 겹은 미루지 않는 쪽이라 후보에서 뺌
// pm: 감싼 프롬프트 관리자, drag · render: makeDraggable · renderDebounced 를 감싼 것(lib/wrap.js)
let api = null, pm = null, drag = null, render = null, onReady = null, dirty = false, panelWatch = null;
let under = null, claims = null;
let renderUnder = null, probing = false;
const resting = restOnce(() => api);
const renderResting = restOnce(() => api);
const RENDER_PROBE_MS = 5000;   // 실리태번 미룸(1초) + 미리 계산(느린 폰 몇 초)
const RENDER_BACK = '{who}을 끄고 새로고침하면 겹치는 부분도 breeze가 해요.';
const active = () => !!drag?.active();

function listOf(pm) { return document.getElementById(`${pm.configuration.prefix}prompt_manager_list`); }

// on: 이 감싼 층이 아직 켜져 있는지(끄고 다시 켜면 못 뗀 옛 층은 그냥 통과해야 해서 층마다 따로 봄)
const lazyMakeDraggable = (original, on) => function (...args) {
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
        if (dirty) { dirty = false; try { render.original.call(pm); } catch { /* 다음 신호에서 그림 */ } }
    }
}

// 목록이 든 창(왼쪽 패널 등 .drawer-content)이 닫혀 있는지. 창 밖에 있거나 못 찾으면 연 것으로 봄(그대로 그림)
function panelOf(pm) { return document.getElementById(`${pm.configuration.prefix}prompt_manager`)?.closest('.drawer-content') || null; }
const isClosed = (panel) => !!panel && !panel.classList.contains('openDrawer') && !panel.classList.contains('pinnedOpen');
const lazyRenderDebounced = (original, on) => function (...args) {
    if (!on() || resting.on || renderResting.on) return original.apply(this, args);
    const panel = panelOf(this);
    if (isClosed(panel)) {
        if (renderUnder && !probing) { probeUnder(this, original, args); return; }
        dirty = true; watchPanel(panel); return;
    }
    return original.apply(this, args);
};
// ④ 아래 겹에 한 번 넘겨 보고 목록이 다시 그려지는지 봄
function probeUnder(self, original, args) {
    const list = listOf(self);
    if (!list) { renderUnder = null; dirty = true; watchPanel(panelOf(self)); return; }
    probing = true;
    let changed = false;
    const observer = new MutationObserver(() => { changed = true; });
    observer.observe(list, { childList: true, subtree: true });
    try { original.apply(self, args); } catch { changed = true; }
    setTimeout(() => {
        observer.disconnect();
        probing = false;
        if (!api || !renderUnder) return;
        if (changed) { renderUnder = null; return; }
        renderResting.rest('part', { saw: '창이 닫혀 있을 때는 프롬프트 목록 토큰 계산을 이미 미루고 있어요.', who: renderUnder, back: RENDER_BACK });
        if (dirty) { dirty = false; try { render.original.call(pm); } catch { /* 아래 겹이 다음 신호에서 그림 */ } }
    }, RENDER_PROBE_MS);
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
    if (base && p.makeDraggable !== base) fromSource(p.makeDraggable).then(w => { if (isOther(w)) under = w; }).catch(() => {});
    fromSource(p.renderDebounced).then(w => { if (isOther(w)) renderUnder = w; }).catch(() => {});
    const dragPlace = claims?.fn(pm, 'makeDraggable', { saw: '프롬프트 목록을 그리거나 드래그해서 옮기는 방식이 이미 바뀌어 있어요.' });
    const renderPlace = claims?.fn(pm, 'renderDebounced', { saw: '프롬프트 목록을 그리거나 드래그해서 옮기는 방식이 이미 바뀌어 있어요.' });
    const d = drag = wrapMethod(pm, 'makeDraggable', (original) => lazyMakeDraggable(original, () => d.active()));
    const r = render = wrapMethod(pm, 'renderDebounced', (original) => lazyRenderDebounced(original, () => r.active()));
    dragPlace?.hook(d); renderPlace?.hook(r);
    return true;
}

export function start(a) {
    api = a;
    claims = claimsFor(a);
    for (const t of ['mousedown', 'touchstart']) document.addEventListener(t, onPress, { capture: true, passive: true });
    // 프롬프트 관리자는 앱 준비 때 만들어짐 → 아직이면 그때
    if (!patch()) {
        const { eventSource, eventTypes } = a.ctx();
        onReady = () => { onReady = null; if (api) patch(); };
        eventSource.once?.(eventTypes.APP_READY, onReady);
    }
}

export function stop() {
    claims?.stop(); claims = null;
    for (const t of ['mousedown', 'touchstart']) document.removeEventListener(t, onPress, { capture: true });
    if (onReady) { api?.ctx().eventSource.removeListener?.(api.ctx().eventTypes.APP_READY, onReady); onReady = null; }
    let all = true;
    if (active()) {
        // 맨 바깥일 때만 되돌림. 아니면 남겨 두고 꺼진 동안 그냥 통과
        all = [drag.unwrap(), render.unwrap()].every(Boolean);
        panelWatch?.observer.disconnect(); panelWatch = null;
        if (dirty) { dirty = false; try { render.original.call(pm); } catch { /* 다음 신호에서 그림 */ } }
        // 표시만 해 두고 아직 안 붙인 목록이 있으면 지금 붙임(끈 뒤에도 끌 수 있게)
        const list = listOf(pm);
        if (list?.dataset.etkLazySort) { delete list.dataset.etkLazySort; try { drag.original.call(pm); } catch { /* 다음 다시 그리기에서 붙음 */ } }
    }
    api = null;
    under = null; resting.reset();
    renderUnder = null; probing = false; renderResting.reset();
    return all;
}
