// 프롬프트 그룹: 그룹 보기에서 줄과 그룹을 끌어 옮기기
import { promptManager } from '../../../../openai.js';
import { POPUP_TYPE, callGenericPopup } from '../../../../popup.js';
import { escapeHtml } from '../../../../utils.js';
import {
    tr, LIST_ID, currentOrder, ROW_SEL, save, settings, presetData, makeTree, isCustomLayout, writeOrder, LOG,
    takeSnap, appHooks,
} from './core.js';
import { scheduleApply } from './row-look.js';

const apply = () => appHooks.apply();
const offerRestore = (snap, message) => appHooks.offerRestore(snap, message);

// ---------------- 그룹 보기 끌기 (자유 위치) ----------------
// 그룹 보기에서는 줄이 그룹 칸 안으로 옮겨져 있어 화면 순서가 실제 순서와 다를 수 있고, 실리태번 정렬 기능은 화면 순서를 그대로 저장해서
// 그룹 사이(그룹이 연달아 있으면 보이는 줄이 없음)나 그룹 안 원하는 순서에 놓을 수가 없었다.
// → 그룹 보기에서는 실리태번 정렬을 끄고 화면에 보이는 그대로 끄는 기능을 따로 둔다.
//   줄 위·아래 반쪽: 그 줄 앞·뒤에 놓음(그 줄과 같은 그룹이 됨) / 그룹 머리 위쪽: 그룹 앞(그룹 밖) / 그룹 머리 아래쪽: 그룹 안(펼쳐져 있으면 맨 앞, 접혀 있으면 맨 뒤).
//   놓으면 프롬프트 관리자 순서(prompt_order)를 직접 고쳐 저장하고 다시 그린다. 원래 순서 보기에서는 실리태번 정렬을 그대로 쓴다.
const ROW_VISIBLE = ROW_SEL;
// 이름(누르면 내용 보기)도 잡고 끌 수 있음: 6px 넘게 움직여야 끌기라서 그냥 누르면 원래대로 내용 보기
const NO_DRAG = '.prompt-manager-toggle-action, .prompt-manager-edit-action, .prompt-manager-detach-action, input, select, textarea, a:not(.prompt-manager-inspect-action), .etk-pg-btn';
let drag = null;          // { id, startX, startY, started, ghost, line, target, pointerId }
let suppressClick = false;

const idOfRow = el => el?.dataset?.pmIdentifier || el?.dataset?.etkPgId || null;
const directGroupOfRow = el => (el?.classList?.contains('etk-pg-clone') ? el.closest('li.etk-pg-group')?.dataset.etkPgGroup || null : null);

function setupFreeDrag(list) {
    if (list.dataset.etkPgFree === '1') return;
    list.dataset.etkPgFree = '1';
    list.addEventListener('pointerdown', e => {
        if (!appHooks.isLive() || settings().view === 'original' || e.button !== 0) return;
        // 그룹 머리를 끌면 그룹째 옮김 (마우스): 터치는 그룹 메뉴의 위로/아래로
        const head = e.target.closest?.('.etk-pg-group-head');
        if (head && list.contains(head)) {
            if (e.pointerType !== 'mouse' || e.target.closest('.etk-pg-btn')) return;
            const gli = head.parentElement;
            drag = { gid: gli.dataset.etkPgGroup, row: gli, startX: e.clientX, startY: e.clientY, started: false, pointerId: e.pointerId };
            return;
        }
        const row = e.target.closest?.(ROW_VISIBLE);
        if (!row || !list.contains(row) || e.target.closest(NO_DRAG)) return;
        // 터치는 손잡이(☰)로만: 목록 스크롤과 안 겹치게
        if (e.pointerType !== 'mouse' && !e.target.closest('.drag-handle')) return;
        drag = { id: idOfRow(row), row, startX: e.clientX, startY: e.clientY, started: false, pointerId: e.pointerId };
    });
    // 이름(링크)을 잡고 끌 때 브라우저의 링크 끌기가 끼어들지 않게
    list.addEventListener('dragstart', e => { if (drag && settings().view !== 'original') e.preventDefault(); });
    list.addEventListener('click', e => {
        if (!suppressClick) return;
        suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
    }, true);
}

function onDragMove(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.started) {
        if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 6) return;
        drag.started = true;
        document.body.classList.add('etk-pg-dragging');
        const ghost = document.createElement('div');
        ghost.className = 'etk-pg-ghost';
        ghost.textContent = drag.gid
            ? '📁 ' + (drag.row.querySelector(':scope > .etk-pg-group-head .etk-pg-name')?.textContent || '')
            : drag.row.querySelector('[data-pm-name]')?.dataset.pmName || drag.id;
        const line = document.createElement('div');
        line.className = 'etk-pg-drop-line';
        document.body.append(ghost, line);
        drag.ghost = ghost;
        drag.line = line;
        drag.row.classList.add('etk-pg-drag-source');
        // 목록 맨 끝(그룹 밖)에 놓는 칸: 맨 끝이 그룹이어도 그 그룹 밖 마지막에 넣을 수 있게
        const end = document.createElement('li');
        end.className = 'etk-pg-end-zone';
        end.textContent = tr`Drop here for the very end (outside groups)`;
        document.getElementById(LIST_ID)?.append(end);
        drag.end = end;
    }
    e.preventDefault();
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.ghost.style.left = (e.clientX + 12) + 'px';
    drag.ghost.style.top = (e.clientY + 8) + 'px';
    updateDropTarget();
    if (!drag.raf) drag.raf = requestAnimationFrame(dragAutoScroll);
}

function updateDropTarget() {
    const list = document.getElementById(LIST_ID);
    let target = null;
    for (const el of document.elementsFromPoint(drag.x, drag.y)) {
        if (!list?.contains(el)) continue;
        if (drag.gid && drag.row.contains(el)) continue;   // 그룹을 자기 안에는 못 놓음
        if (el.closest('.etk-pg-end-zone')) { target = { type: 'end' }; break; }
        const head = el.closest('.etk-pg-group-head');
        if (head) {
            const r = head.getBoundingClientRect();
            target = { type: 'head', gid: head.parentElement.dataset.etkPgGroup, zone: drag.y < r.top + r.height * 0.35 ? 'before' : 'into', rect: r };
            break;
        }
        const row = el.closest(ROW_VISIBLE);
        if (row) {
            const r = row.getBoundingClientRect();
            target = { type: 'row', el: row, before: drag.y < r.top + r.height / 2, rect: r };
            break;
        }
    }
    // 목록 아래 빈 곳도 맨 끝으로
    if (!target && drag.end) {
        const er = drag.end.getBoundingClientRect();
        if (drag.y > er.top && drag.x >= er.left && drag.x <= er.right) target = { type: 'end' };
    }
    drag.end?.classList.toggle('etk-pg-end-active', target?.type === 'end');
    drag.target = target;
    markDropTarget(target?.type === 'head' && target.zone === 'into' ? target.gid : null);
    const line = drag.line;
    if (!target || target.type === 'end' || (target.type === 'head' && target.zone === 'into') || (target.type === 'row' && idOfRow(target.el) === drag.id)) {
        line.style.display = 'none';
        return;
    }
    const r = target.rect;
    const y = target.type === 'head' ? r.top : (target.before ? r.top : r.bottom);
    line.style.display = 'block';
    line.style.left = r.left + 'px';
    line.style.width = r.width + 'px';
    line.style.top = (y - 1) + 'px';
}

function dragAutoScroll() {
    if (!drag?.started) return;
    drag.raf = null;
    const list = document.getElementById(LIST_ID);
    if (!list) return;
    const sc = scrollParent(list);
    const r = sc.getBoundingClientRect();
    const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, window.innerHeight);
    const EDGE = 48;
    let dy = 0;
    if (drag.y > bottom - EDGE) dy = Math.ceil((drag.y - (bottom - EDGE)) / 3) + 4;
    else if (drag.y < top + EDGE) dy = -(Math.ceil(((top + EDGE) - drag.y) / 3) + 4);
    if (dy) {
        sc.scrollTop += dy;
        updateDropTarget();
        drag.raf = requestAnimationFrame(dragAutoScroll);
    }
}

function markDropTarget(id) {
    document.querySelectorAll('.etk-pg-group-head.etk-pg-drop-target').forEach(el => el.classList.remove('etk-pg-drop-target'));
    if (id) document.querySelector(`li.etk-pg-group[data-etk-pg-group="${CSS.escape(id)}"] > .etk-pg-group-head`)?.classList.add('etk-pg-drop-target');
}

function onDragEnd(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    endDrag(drag.started);
}
function onDragCancel() { endDrag(false); }

function endDrag(commit) {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.raf) cancelAnimationFrame(d.raf);
    d.ghost?.remove();
    d.line?.remove();
    d.end?.remove();
    d.row?.classList.remove('etk-pg-drag-source');
    document.body.classList.remove('etk-pg-dragging');
    markDropTarget(null);
    if (!d.started) return;
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    if (commit && d.target) d.gid ? dropGroup(d.gid, d.target) : dropAt(d.id, d.target);
}

/** 놓은 자리를 (기준 항목, 앞/뒤, 들어갈 그룹)으로 바꿔 순서·소속을 저장 */
function dropAt(id, target) {
    const data = presetData();
    const tree = makeTree(data.groups);
    const pm = promptManager;
    if (!pm?.activeCharacter) return;
    const order = currentOrder().slice();
    const at = new Map(order.map((e, i) => [e.identifier, i]));
    const byOrder = ids => ids.filter(x => at.has(x) && x !== id).sort((a, b) => at.get(a) - at.get(b));

    let refId = null, before = true, groupId = null;
    if (target.type === 'end') {
        const rest = order.filter(e => e.identifier !== id);
        refId = rest[rest.length - 1]?.identifier ?? null;
        before = false;
        groupId = null;
    } else if (target.type === 'row') {
        refId = idOfRow(target.el);
        before = target.before;
        groupId = directGroupOfRow(target.el);
        if (refId === id) return;
    } else {
        const g = tree.byId.get(target.gid);
        if (!g) return;
        const items = byOrder(tree.allItems(g));
        if (target.zone === 'before') {
            refId = items[0] ?? null;
            before = true;
            groupId = tree.parentOf(g)?.id ?? null;
        } else {
            groupId = g.id;
            if (g.collapsed) { refId = items[items.length - 1] ?? null; before = false; }
            else { refId = items[0] ?? null; before = true; }
        }
    }

    // 소속: 한 항목은 한 그룹에만
    data.groups.forEach(g => { g.members = g.members.filter(m => m !== id); });
    if (groupId) {
        const g = tree.byId.get(groupId);
        if (g) {
            g.members.push(id);
            for (let p = g; p; p = tree.parentOf(p)) p.collapsed = false;
        }
    }
    save();

    // 순서
    try {
        const from = order.findIndex(e => e.identifier === id);
        if (from >= 0 && refId && refId !== id) {
            const [entry] = order.splice(from, 1);
            let to = order.findIndex(e => e.identifier === refId);
            if (to < 0) order.splice(from, 0, entry);
            else order.splice(before ? to : to + 1, 0, entry);
            writeOrder(order);
        }
        pm.render();
    } catch (err) {
        console.warn(LOG, 'move failed', err);
        scheduleApply();
    }
}

/** 그룹을 놓은 자리 → (기준 항목, 앞/뒤, 새 상위 그룹) 으로 바꿔 그룹째 옮김 */
function dropGroup(gid, target) {
    const data = presetData();
    const tree = makeTree(data.groups);
    const g = tree.byId.get(gid);
    if (!g) return;
    if (isCustomLayout()) return dropGroupView(g, target, data, tree);
    const mine = new Set(tree.allItems(g));
    const order = currentOrder();
    const at = new Map(order.map((e, i) => [e.identifier, i]));
    const byOrder = ids => ids.filter(x => at.has(x) && !mine.has(x)).sort((a, b) => at.get(a) - at.get(b));
    let refId = null, before = true, parentId = null;
    if (target.type === 'end') {
        const rest = order.filter(e => !mine.has(e.identifier));
        refId = rest[rest.length - 1]?.identifier ?? null;
        before = false;
    } else if (target.type === 'row') {
        refId = idOfRow(target.el);
        before = target.before;
        parentId = directGroupOfRow(target.el);
    } else {
        const t = tree.byId.get(target.gid);
        if (!t || t === g || tree.isDescendant(t, g)) return;
        const items = byOrder(tree.allItems(t));
        if (target.zone === 'before') {
            refId = items[0] ?? null;
            parentId = tree.parentOf(t)?.id ?? null;
        } else {
            parentId = t.id;
            if (t.collapsed) { refId = items[items.length - 1] ?? null; before = false; } else { refId = items[0] ?? null; }
        }
    }
    return moveGroup(g, refId, before, parentId);
}

/** 그룹 안 토글 전체를 한 덩어리로 기준 항목 앞/뒤에 옮김 (떨어져 있던 토글은 한곳에 모임, 먼저 물어봄) */
async function moveGroup(g, refId, before, parentId) {
    const pm = promptManager;
    if (!pm?.activeCharacter) return;
    const data = presetData();
    const tree = makeTree(data.groups);
    const parent = parentId ? tree.byId.get(parentId) : null;
    if (parent && (parent === g || tree.isDescendant(parent, g))) return;
    const mine = new Set(tree.allItems(g));
    if (refId && mine.has(refId)) return;
    const snap = takeSnap();
    const order = currentOrder().slice();
    const idx = order.map((e, i) => (mine.has(e.identifier) ? i : -1)).filter(i => i >= 0);
    if (idx.length) {
        const between = idx[idx.length - 1] - idx[0] + 1 - idx.length;
        if (between > 0) {
            const ok = await callGenericPopup(escapeHtml(tr`The toggles of "${g.name}" are spread out (#${idx[0] + 1}~#${idx[idx.length - 1] + 1}, with ${between} other toggles between them). Moving the group gathers them in one place, which changes the real prompt order. Continue?`), POPUP_TYPE.CONFIRM);
            if (!ok) return;
        }
        const block = order.filter(e => mine.has(e.identifier));
        const rest = order.filter(e => !mine.has(e.identifier));
        let to = refId ? rest.findIndex(e => e.identifier === refId) : -1;
        to = to < 0 ? rest.length : (before ? to : to + 1);
        rest.splice(to, 0, ...block);
        writeOrder(rest);
    }
    g.parent = parent ? parent.id : null;
    if (parent) parent.collapsed = false;
    save();
    pm.render();
    scheduleApply();
    offerRestore(snap, tr`Moved the group "${g.name}".`);
}

/** 그룹 메뉴의 위로/아래로: 화면에서 바로 위·아래에 보이는 항목(토글이나 그룹)과 자리를 바꿈 */
/** 내가 정한 순서: 그룹 목록(배열) 순서·상위만 바꿈. 실제 프롬프트 순서는 그대로 */
function placeInArray(g, beforeGroup, parentId) {
    const data = presetData();
    data.groups = data.groups.filter(x => x !== g);
    g.parent = parentId || null;
    const i = beforeGroup ? data.groups.indexOf(beforeGroup) : -1;
    if (i >= 0) data.groups.splice(i, 0, g); else data.groups.push(g);
    if (parentId) { const p = data.groups.find(x => x.id === parentId); if (p) p.collapsed = false; }
    save();
    apply();
}

function dropGroupView(g, target, data, tree) {
    if (target.type === 'head') {
        const t = tree.byId.get(target.gid);
        if (!t || t === g || tree.isDescendant(t, g)) return;
        if (target.zone === 'before') return placeInArray(g, t, tree.parentOf(t)?.id ?? null);
        return placeInArray(g, null, t.id);
    }
    if (target.type === 'row') {
        const pid = directGroupOfRow(target.el);
        const p = pid ? tree.byId.get(pid) : null;
        if (p && (p === g || tree.isDescendant(p, g))) return;
        return placeInArray(g, null, pid);
    }
    return placeInArray(g, null, null);
}

function stepGroup(g, dir) {
    if (isCustomLayout()) {
        const tree = makeTree(presetData().groups);
        const sibs = presetData().groups.filter(x => tree.parentOf(x) === tree.parentOf(g));
        const i = sibs.indexOf(g), j = i + dir;
        if (j < 0 || j >= sibs.length) return void toastr.info(dir < 0 ? tr`Already at the top.` : tr`Already at the bottom.`, tr`Prompt Folders`);
        const data = presetData();
        const a = data.groups.indexOf(g), b = data.groups.indexOf(sibs[j]);
        [data.groups[a], data.groups[b]] = [data.groups[b], data.groups[a]];
        save();
        apply();
        return;
    }
    const li = document.querySelector(`#${LIST_ID} li.etk-pg-group[data-etk-pg-group="${CSS.escape(g.id)}"]`);
    if (!li) return;
    const visible = el => el && (el.matches('li.etk-pg-group, li.etk-pg-clone') || (el.matches(ROW_SEL) && !el.classList.contains('etk-pg-filtered')));
    let sib = dir < 0 ? li.previousElementSibling : li.nextElementSibling;
    while (sib && !visible(sib)) sib = dir < 0 ? sib.previousElementSibling : sib.nextElementSibling;
    if (!sib) return void toastr.info(dir < 0 ? tr`Already at the top.` : tr`Already at the bottom.`, tr`Prompt Folders`);
    const tree = makeTree(presetData().groups);
    const order = currentOrder();
    const at = new Map(order.map((e, i) => [e.identifier, i]));
    let ids;
    if (sib.matches('li.etk-pg-group')) {
        const t = tree.byId.get(sib.dataset.etkPgGroup);
        ids = (t ? tree.allItems(t) : []).filter(x => at.has(x)).sort((a, b) => at.get(a) - at.get(b));
    } else {
        ids = [idOfRow(sib)];
    }
    if (!ids.length) return;
    moveGroup(g, dir < 0 ? ids[0] : ids[ids.length - 1], dir < 0, tree.parentOf(g)?.id ?? null);
}

function scrollParent(el) {
    for (let p = el?.parentElement; p; p = p.parentElement) {
        const oy = getComputedStyle(p).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
    }
    return document.scrollingElement;
}

export { drag, suppressClick, setupFreeDrag, onDragMove, onDragEnd, onDragCancel, endDrag, stepGroup };
