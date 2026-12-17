// 테마 맞추기: 고른 칸 테두리 손잡이 끌기(옮기기 · 폭 · 높이 · 바깥 · 안 공간).
import { opts, setScreen, tidy } from './settings.js';
import { mode } from './session.js';
import { SIDE_PLAIN, isFlex, selectorFor, styleEntry } from './element-style.js';
import { live, liveEnd, refresh } from './area-css.js';
import { wideKey } from './element-walk.js';
import { commit, covers, fitMinH, guides, minBase, outline, paintBar, placeBeside, remember, snapLines } from './bar.js';
import { drawCard } from './card.js';

const CSSK = { pt: 'paddingTop', pr: 'paddingRight', pb: 'paddingBottom', pl: 'paddingLeft', mt: 'marginTop', mr: 'marginRight', mb: 'marginBottom', ml: 'marginLeft' };
const SIGN = { pt: [0, 1], pb: [0, -1], pl: [1, 0], pr: [-1, 0], mt: [0, -1], mb: [0, 1], ml: [-1, 0], mr: [1, 0] };
export function wireHandles(box) {
    const drag = (h, onMove, onUp) => h.addEventListener('pointerdown', (e) => {
        const el = mode?.el;
        if (!el) return;
        e.preventDefault(); e.stopPropagation();
        remember();
        const x0 = e.clientX, y0 = e.clientY, entry = styleEntry(el, true), p = entry.props, r = el.getBoundingClientRect(), start = { ...p, w: r.width, h: r.height, rect: r };
        h.setPointerCapture(e.pointerId);
        mode.dragging = true;
        // 마우스 · 손가락 이벤트가 한 프레임에 여러 번 와도 마지막 것만 계산(화면 주사율 · 입력 빈도가 높을수록 일이 몇 배로 늘었음)
        let last = null, raf = 0;
        // 채팅 화면처럼 큰 칸은 끄는 동안 실제로 바꾸면 긴 채팅 전체를 프레임마다 다시 배치해 뚝뚝 끊겼음 → 끄는 동안엔 선택 상자만 놓일 자리로 옮기고, 놓을 때 한 번 바꿈
        // 설정 패널처럼 안에 칸이 많은 칸도 같은 이유로 끊겨서, 화면의 1/5 넘게 차지하거나 안쪽 칸이 300개 넘으면 같은 방식으로
        const big = el.matches('#sheld, #chat') || r.width * r.height > innerWidth * innerHeight * 0.2 || el.getElementsByTagName('*').length > 300;
        const step = () => {
            raf = 0; const ev = last; if (!ev) return; last = null;
            const dx = ev.clientX - x0, dy = ev.clientY - y0;
            onMove(p, start, dx, dy, el, ev);
            if (big) { const q = start.preview || start.want || { left: r.left + dx, top: r.top + dy, width: r.width, height: r.height }; mode.previewRect = q; box._key = null; outline(el); return; }
            if (start.ghost) live(start.target, { sel: '', props: start.ghost }); else live(el, entry);
        };
        const mv = (ev) => { last = ev; raf ||= requestAnimationFrame(step); };
        const up = () => {
            h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up);
            if (raf) { cancelAnimationFrame(raf); step(); }
            mode.dragging = false; mode.previewRect = null; box._el = null; guides(null); onUp?.(p, start, el); tidy(); commit(); liveEnd(); start.after?.(); landAt(el, p, start); paintBar();
            // 옮기거나 키운 칸이 조절 칸 밑으로 들어가면 손잡이(칸 밖으로 조금 나와 있음)를 못 잡아서, 덮으면 옆으로 비켜 줌
            if (mode.card && mode.el === el) { drawCard(mode.card, el); if (covers(mode.card, el, 16)) { const c = mode.card.getBoundingClientRect(); placeBeside(mode.card, el, c.left, c.top); } }
        };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
    });
    // 놓은 뒤 실제 자리를 재서 끈 자리(want)와 다르면 위치로 맞춤: 테마가 칸을 화면 한쪽에 붙여 두거나(position fixed · left/right) 여백을 !important 로 막아 두면
    // 여백으로 옮겨도 안 움직이고, 폭을 늘리면 반대쪽으로 늘어났음
    const landAt = (el, p, s) => {
        const w = s.want;
        if (!w || !el.isConnected) return;
        const off = () => { const q = el.getBoundingClientRect(); return [Math.round(w.left - q.left), Math.round(w.top - q.top)]; };
        let [ox, oy] = off();
        if (Math.abs(ox) <= 1 && Math.abs(oy) <= 1) return;
        // 여백으로 옮겼는데 안 간 경우: 그 여백은 하는 일이 없으니 되돌리고 위치만으로
        if (s.kind === 'margin') { for (const k of ['mt', 'ml', 'mr']) { if (s[k] == null) delete p[k]; else p[k] = s[k]; } refresh(); [ox, oy] = off(); }
        if (Math.abs(ox) > 1) p.moveX = Math.round((p.moveX || 0) + ox);
        if (Math.abs(oy) > 1) p.moveY = Math.round((p.moveY || 0) + oy);
        tidy(); commit();
    };
    // 채팅 화면의 왼쪽 · 오른쪽 가장자리: 끄는 쪽 가장자리가 포인터를 따라가고 반대쪽은 그대로(폭은 채팅 폭으로, 어긋난 만큼 가로 위치로)
    const chatEdge = (s, dx, left) => {
        const sh = document.getElementById('sheld'), r0 = s.r0 ??= sh.getBoundingClientRect();
        // 화면 밖으로는 안 나가게(끄는 쪽 가장자리는 화면 끝까지)
        const w = Math.max(innerWidth * 0.25, Math.min(left ? r0.right : innerWidth - r0.left, r0.width + (left ? -dx : dx)));
        const want = left ? { left: r0.right - w, right: r0.right } : { left: r0.left, right: r0.left + w };
        s.preview = { left: want.left, top: r0.top, width: w, height: r0.height };
        box.dataset.name = `채팅 폭 ${Math.round(w)}px`;
        s.after = () => {
            setScreen('chat', Math.round(w / innerWidth * 1000) / 10); refresh();
            const e2 = styleEntry(sh, true), now = sh.getBoundingClientRect(), off = Math.round(want.left - now.left);
            if (Math.abs(off) > 1) { e2.props.moveX = Math.round((e2.props.moveX || 0) + off); }
            tidy(); commit();
        };
    };
    wireBands(box, drag, chatEdge);
    wireMove(box, drag);
    wireSize(box, drag, chatEdge);
}
/** 바깥 · 안 공간 띠 끌기 */
function wireBands(box, drag, chatEdge) {
    for (const band of box.querySelectorAll('.etk-tf-band')) {
        const k = band.dataset.k;
        drag(band, (p, s, dx, dy, el) => {
            // 채팅 화면의 왼쪽 · 오른쪽 가장자리: 여백 대신 채팅 폭을 바꿈(채팅 칸을 화면 오른쪽에 붙여 두는 테마는 바깥 여백을 바꿔도 칸이 안 넓어졌음:
            // 끄는 쪽으로 넓어지게, 왼쪽을 왼쪽으로 끌면 넓어지고 오른쪽을 오른쪽으로 끌면 넓어짐)
            if ((k === 'ml' || k === 'mr' || k === 'pl' || k === 'pr') && wideKey(el) === 'chat') { chatEdge(s, dx, k[1] === 'l'); return; }
            if (k === 'pt' || k === 'pb') minBase(el, styleEntry(el, true));
            s[k + '0'] ??= Math.round(parseFloat(getComputedStyle(el)[CSSK[k]]) || 0);
            let v = Math.round(s[k + '0'] + dx * SIGN[k][0] + dy * SIGN[k][1]);
            if (k[0] === 'p') v = Math.max(0, v);
            p[k] = v;
            if (k === 'pt' || k === 'pb') fitMinH(styleEntry(el, true));
            box.dataset.name = `${SIDE_PLAIN[k[1]]} 공간 ${v}px`;
        });
    }
}
// 처음 끌 때: 옮기는 방식(free, order, margin)과 처음 값을 정함
function startMove(s, el, ev) {
    // 떠 있는 칸(설정 패널처럼 position fixed · absolute)은 차례가 없어서 순서 바꾸기 · 여백으로는 안 움직였음 → 위치로 옮김
    const pos = getComputedStyle(el).position;
    s.kind = ev?.altKey || opts().freeMove || pos === 'fixed' || pos === 'absolute' ? 'free' : 'margin';
    // 옆에 보이는 칸이 없으면(아이콘을 골랐는데 그걸 감싼 칸에 그것뿐인 경우 등) 한 칸씩 바깥으로 올라가 옆 칸이 있는 곳에서 순서를 바꿈
    const shown = (k) => { const q = k.getBoundingClientRect(); return q.width > 0 && q.height > 0 && getComputedStyle(k).visibility !== 'hidden'; };
    let t = el, par = null, pc = null, sibs = [];
    for (let i = 0; i < 4 && t && s.kind !== 'free'; i++) {
        par = t.parentElement;
        while (par && par !== document.body && getComputedStyle(par).display === 'contents') par = par.parentElement;
        if (!par || par === document.body) break;
        pc = getComputedStyle(par);
        sibs = [...par.children].filter(k => k !== t && shown(k) && !k.closest('.etk-tf-bar, .etk-tf-card, .etk-tf-list, .etk-tf-box'));
        if (sibs.length) break;
        t = par;
    }
    if (s.kind !== 'free' && sibs.length && isFlex(pc)) {
        s.target = t; s.rect = t.getBoundingClientRect();
        s.kind = 'order'; s.row = /grid/.test(pc.display) ? false : !/column/.test(pc.flexDirection);
        const c = (r) => (s.row ? r.left + r.width / 2 : r.top + r.height / 2);
        s.sibs = sibs.map(k => ({ k, r: k.getBoundingClientRect() })).sort((a, b) => c(a.r) - c(b.r));
        s.from = s.sibs.filter(({ r }) => c(r) < c(s.rect)).length;
    }
    const cs = getComputedStyle(el);
    s.m0 = { mt: parseFloat(cs.marginTop) || 0, ml: parseFloat(cs.marginLeft) || 0, mr: parseFloat(cs.marginRight) || 0 };
}
// 순서 바꾸기: 놓일 자리에 선을 긋고 잡은 칸이 따라 보이게
function dragOrder(p, s, dx, dy) {
    // 순서: 잡은 칸은 손가락을 따라 보이기만 하고, 놓일 자리(옆 칸들 사이)에 선
    const at = s.row ? s.rect.left + s.rect.width / 2 + dx : s.rect.top + s.rect.height / 2 + dy;
    const before = s.sibs.filter(({ r }) => (s.row ? r.left + r.width / 2 : r.top + r.height / 2) < at);
    s.index = before.length;
    const prev = before[before.length - 1]?.r, next = s.sibs[before.length]?.r;
    const line = s.row ? (prev && next ? (prev.right + next.left) / 2 : prev ? prev.right + 2 : next.left - 2) : (prev && next ? (prev.bottom + next.top) / 2 : prev ? prev.bottom + 2 : next.top - 2);
    if (s.row) guides(line, null); else guides(null, line);
    s.ghost = { moveX: Math.round((p.moveX || 0) + dx), moveY: Math.round((p.moveY || 0) + dy) }; s.dd = [dx, dy];
}
// 여백으로 옮기기
function dragMargin(p, s, dx, dy) {
    // 여백으로: 아래로 끌면 위 여백이 늘고, 옆으로 끌면 왼쪽 여백을 늘린 만큼 오른쪽을 줄여 폭은 그대로
    if (Math.round(dy)) p.mt = Math.round(s.m0.mt + dy); else if (s.mt == null) delete p.mt; else p.mt = s.mt;
    if (Math.round(dx)) { p.ml = Math.round(s.m0.ml + dx); p.mr = Math.round(s.m0.mr - dx); }
    else { if (s.ml == null) delete p.ml; else p.ml = s.ml; if (s.mr == null) delete p.mr; else p.mr = s.mr; }
}
/** 옮기기 손잡이 */
function wireMove(box, drag) {
    // 옮기기: 나란히 놓인 칸(감싼 칸이 flex · grid) 사이에선 순서를 바꾸고(놓일 자리에 선), 그 밖에선 바깥 여백으로 밀며 옮김(원래 자리가 비지 않고 다른 칸이 따라 밀림).
    // 보이는 자리만 옮기는 방식(translate)은 원래 자리가 비고 감싼 칸은 그대로라 따로 놀았음 → Alt 를 누른 채 끌 때만(겹쳐 놓기)
    drag(box.querySelector('.etk-tf-hmove'), (p, s, dx, dy, el, ev) => {
        if (!s.kind) startMove(s, el, ev);
        if (s.kind === 'order') {
            dragOrder(p, s, dx, dy);
            return;
        }
        let sx = null, sy = null;
        if (!opts().noSnap && !ev?.altKey) {
            s.snap ??= snapLines(el);
            const r = s.rect, hit = (edges, lines) => { let best = null; for (const a of edges) for (const b of lines) { const d = b - a; if (Math.abs(d) <= 6 && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, at: b }; } return best; };
            const bx = hit([r.left + dx, r.left + r.width / 2 + dx, r.right + dx], s.snap.x), by = hit([r.top + dy, r.top + r.height / 2 + dy, r.bottom + dy], s.snap.y);
            if (bx) { dx += bx.d; sx = bx.at; }
            if (by) { dy += by.d; sy = by.at; }
        }
        guides(sx, sy);
        s.want = { left: s.rect.left + dx, top: s.rect.top + dy, width: s.rect.width, height: s.rect.height };
        if (s.kind === 'free') { p.moveX = Math.round((s.moveX || 0) + dx); p.moveY = Math.round((s.moveY || 0) + dy); return; }
        dragMargin(p, s, dx, dy);
    }, (p, s, el) => {
        if (s.kind !== 'order') return;
        // 옆 칸을 넘지 않고 놓으면 순서는 그대로라 아무 일도 없었음(채팅 목록을 옆으로 끌어도 안 움직임) → 끈 만큼 그 자리로
        if (s.index == null || s.index === s.from) { if (s.dd && (Math.abs(s.dd[0]) > 2 || Math.abs(s.dd[1]) > 2)) { const t = styleEntry(s.target, true).props; t.moveX = Math.round((t.moveX || 0) + s.dd[0]); t.moveY = Math.round((t.moveY || 0) + s.dd[1]); } return; }
        // 옆 칸들이 같은 셀렉터로 묶이면(이름이 같은 칸들) 순서를 따로 줄 수 없어서 그대로 둠
        const sels = [s.target, ...s.sibs.map(x => x.k)].map(x => selectorFor(x));
        if (new Set(sels).size !== sels.length) return;
        // 화면에 보이는 차례대로 번호를 다시 매기고 잡은 칸을 놓인 자리에 끼움(order 10 · 20 · 30 …)
        const list = s.sibs.map(x => x.k);
        list.splice(s.index, 0, s.target);
        list.forEach((x, n) => { styleEntry(x, true).props.order = n * 10; });
    });
}
/** 폭 · 높이 손잡이 */
function wireSize(box, drag, chatEdge) {
    // 폭 · 높이: 끄는 오른쪽 · 아래 가장자리만 따라오고 왼쪽 · 위는 그대로(오른쪽에 붙은 칸은 폭을 늘리면 왼쪽으로 늘어났음 → 놓을 때 위치로 맞춤)
    drag(box.querySelector('.etk-tf-hw'), (p, s, dx, dy, el) => {
        if (wideKey(el) === 'chat') { chatEdge(s, dx, false); return; }
        p.width = Math.max(8, Math.round(s.w + dx));
        s.want = { left: s.rect.left, top: s.rect.top, width: p.width, height: s.h };
    });
    drag(box.querySelector('.etk-tf-hh'), (p, s, dx, dy, el) => {
        if (/^(IMG|VIDEO|CANVAS)$/i.test(el.tagName)) { p.width = Math.max(8, Math.round(s.w + dy * (s.w / Math.max(1, s.h)))); s.want = { left: s.rect.left, top: s.rect.top, width: p.width, height: s.h * p.width / Math.max(1, s.w) }; }
        else { p.height = Math.max(4, Math.round(s.h + dy)); s.want = { left: s.rect.left, top: s.rect.top, width: s.w, height: p.height }; }
    });
}
