// 프롬프트 그룹: 프롬프트 관리자의 토글을 접고 펼치는 그룹으로 묶어 보여 준다(그룹 안에 그룹 가능).
// 그룹은 화면에서만 묶는다. prompt_order 는 줄을 끌어 옮길 때만 바뀐다.
// 저장: extension_settings.promptFolders.presets[프리셋 이름].groups, 그리고 프리셋 파일 extensions.promptFolders(프리셋을 나누면 그룹도 같이 감).
// 켜고 끄기는 ../features/prompt_groups.js 가 start() · stop() 으로, 설정 칸은 fillSettings(root) 로 부른다.
// 이 파일: 목록에 그룹 입히기, 끌기, 도구 줄, 메뉴, 세트, 택1, 되돌리기, 감시, 켜고 끄기, 설정 칸. 나머지는 core · auto-group · ai · editor 에
import { saveSettingsDebounced } from '../../../../../script.js';
import * as stScript from '../../../../../script.js';   // isGenerating 은 판마다 있을 수도 없을 수도 있어서 이름공간으로
import { promptManager } from '../../../../openai.js';
import { POPUP_TYPE, callGenericPopup } from '../../../../popup.js';
import { escapeHtml, download, getFileText } from '../../../../utils.js';
import { getPresetManager } from '../../../../preset-manager.js';
import { tr, readBoxGroups, LIST_ID, currentOrder, ROW_SEL, presetKey, save, CONTAINER_ID, settings, presetData, makeTree, isCustomLayout, writeOrder, LOG, takeSnap, groupColor, splitName, hasEmo, rememberFolds, newId, nfcName, presetIndex, fileGroups, presetKeys, COLORS, ungroupNote, ungroupFrom, syncToPreset, loadKo, pruneSettings, setPersist, appHooks } from './core.js';
import { promptSets, activeSet, BUILTIN_SETS, AI_GROUP_RULES, TRANS_RULES, aiPickersHtml, bindAiPickers } from './ai.js';
import { openGroupEditor } from './editor.js';

appHooks.apply = apply;
appHooks.offerRestore = offerRestore;

let applyTimer = null;
let live = false;   // 켜져 있을 때만 일한다(끈 뒤에도 목록 칸에 단 듣기는 남아서 이 값으로 막는다. 문서에 단 듣기는 stop 에서 뗀다)
const boxSource = groups => ({ key: '\u0000box', label: tr`柏宝箱 (BaiBai Box) groups in this preset — ${groups.length} groups`, near: true, load: () => ({ groups, names: {} }) });
function importFromBox() {
    const groups = readBoxGroups();
    if (!groups) return toastr.info(tr`This preset has no 柏宝箱 (BaiBai Box) groups.`, tr`Prompt Folders`);
    return openGroupEditor({ sources: [boxSource(groups)] });
}

function restoreRows(container) {
    const list = container.querySelector(`#${LIST_ID}`);
    if (!list?.querySelector(':scope > li.etk-pg-group')) return;
    const order = currentOrder();
    const rank = new Map(order.map((e, i) => [e.identifier, i]));
    const rows = [...list.querySelectorAll(ROW_SEL)];
    const first = [...list.children].find(el => el.matches(`${ROW_SEL}, li.etk-pg-group`));
    if (!first) return;
    const mark = document.createComment('pf');
    first.before(mark);
    rows.map((r, i) => ({ r, k: rank.get(r.dataset.pmIdentifier) ?? 1e9 + i }))
        .sort((a, b) => a.k - b.k)
        .forEach(({ r }) => mark.before(r));
    mark.remove();
}

let barGuests = [];
function cleanup(container) {
    restoreRows(container);
    container.querySelectorAll('li.etk-pg-clone').forEach(el => { el.classList.remove('etk-pg-clone'); delete el.dataset.etkPgId; });
    // 다른 확장이 우리 도구 줄에 넣어 둔 것은 챙겨 두었다가 새 줄에 같은 자리(앞 · 뒤)로 옮겨 담음 — 새 줄을 만든 직후 그 확장이 다시 넣기 전에 자리를 재면
    // 그 폭이 빠진 채 재여 아래 줄을 끌어올려 겹쳤음
    const oldBar = container.querySelector('.etk-pg-toolbar');
    if (oldBar) {
        const kids = [...oldBar.children], firstOwn = kids.findIndex(k => k.classList.contains('etk-pg-ib'));
        barGuests = kids.map((el, i) => ({ el, front: firstOwn < 0 || i < firstOwn })).filter(x => !x.el.classList.contains('etk-pg-ib'));
    }
    container.querySelectorAll('.etk-pg-toolbar').forEach(el => ownRemoved.add(el));
    container.querySelectorAll('.etk-pg-toolbar, .etk-pg-offer, li.etk-pg-group, li.etk-pg-empty, .etk-pg-pos, .etk-pg-tag, .etk-pg-check').forEach(el => el.remove());
    container.querySelectorAll('li.etk-pg-filtered').forEach(el => el.classList.remove('etk-pg-filtered'));
    container.querySelectorAll('li.etk-pg-selectable').forEach(el => el.classList.remove('etk-pg-selectable'));
}

// 복제한 토글을 원본 그룹에: 그룹은 토글 id 로 묶는데 복제본은 새 id 라 그룹 밖(그룹 사이)에 따로 떴음.
//   누가 복제하든 남는 꼴로 알아봄: 토글 하나만 새로 생겼고, 바로 위 토글이 그룹에 들어 있고, 내용이 그 토글과 같으면 그 그룹의 원본 바로 뒤에 넣음.
//   프리셋을 바꾸거나 여러 토글을 한꺼번에 가져온 때는(하나가 아니게 늘어남) 손대지 않음. 목록 길이가 그대로면 비교 없이 바로 돌아감
let seenOrder = null;
function adoptCopies(data) {
    const pm = promptManager;
    const order = pm?.activeCharacter ? currentOrder() : null;
    if (!Array.isArray(order)) return false;
    const key = presetKey(), who = pm.activeCharacter?.id ?? null, prev = seenOrder;
    const same = prev && prev.key === key && prev.who === who;
    if (same && prev.len === order.length) return false;
    seenOrder = { key, who, len: order.length, ids: new Set(order.map(x => x.identifier)) };
    if (!same || order.length !== prev.len + 1) return false;
    const fresh = order.filter(x => !prev.ids.has(x.identifier));
    if (fresh.length !== 1) return false;
    const i = order.indexOf(fresh[0]);
    if (i < 1) return false;
    const src = order[i - 1].identifier, id = fresh[0].identifier;
    const g = data.groups.find(x => x.members.includes(src));
    if (!g || data.groups.some(x => x.members.includes(id))) return false;
    const a = pm.getPromptById(src), b = pm.getPromptById(id);
    if (!a || !b || (a.content ?? '') !== (b.content ?? '')) return false;
    // 내용이 빈 토글(구분 줄 등)은 내용만으로는 복제인지 알 수 없어 이름이 원본 이름을 품을 때만
    if (!a.content && !String(b.name ?? '').includes(String(a.name ?? ''))) return false;
    g.members.splice(g.members.indexOf(src) + 1, 0, id);
    save();
    return true;
}

function apply() {
    if (!live) return;
    // 드래그 중에는 건드리지 않음
    if (document.querySelector(`#${LIST_ID} .ui-sortable-helper`) || drag?.started) {
        scheduleApply();
        return;
    }
    const container = document.getElementById(CONTAINER_ID);
    const list = document.getElementById(LIST_ID);
    if (!container || !list) return;

    // 다시 그리는 동안 목록이 잠깐 짧아져 스크롤이 위로 밀리므로, 감싼 스크롤 칸 위치를 기억했다 되돌림
    const scrolled = [];
    for (let el = container.parentElement; el; el = el.parentElement) if (el.scrollTop) scrolled.push([el, el.scrollTop]);
    try {
        paintList(container, list);
    } finally {
        for (const [el, top] of scrolled) el.scrollTop = top;
        dropOwnRecords();
    }
}

/** apply 의 본체: 줄을 걷었다가 위치 번호 · 택1 지키기 · 도구 줄을 붙이고, 보기에 따라 그룹 칸을 지음 */
function paintList(container, list) {
    cleanup(container);

    const rows = Array.from(list.querySelectorAll(ROW_SEL));
    if (!rows.length) return;

    const pos = new Map();
    const rowById = new Map();
    rows.forEach((row, i) => {
        const id = row.dataset.pmIdentifier;
        pos.set(id, i + 1);
        rowById.set(id, row);
    });
    // 이름은 줄마다 한 번만 찾아 둠 (앞·뒤 이름을 위해 두 번씩 찾던 것)
    const names = rows.map(row => row.querySelector('[data-pm-name]')?.dataset.pmName ?? row.dataset.pmIdentifier);

    document.body.classList.toggle('etk-pg-wrap-names', !!settings().wrapNames);
    ['dot', 'bar', 'none'].forEach(c => document.body.classList.toggle('etk-pg-color-' + c, (settings().colorStyle || 'dot') === c));
    if (settings().showPos) addPosBadges(rows, names);
    keepPickOneFromOutside();

    const data = presetData();
    adoptCopies(data);
    const groups = data.groups;
    const groupOf = new Map();
    groups.forEach((g, gi) => g.members.forEach(id => groupOf.set(id, { g, gi })));

    renderToolbar(list, groups);
    renderOffer(list);
    // 그룹 보기: 실리태번 정렬 대신 자유 위치 끌기 / 원래 순서 보기: 실리태번 정렬 그대로
    setSortable(list, settings().view === 'original');
    setupFreeDrag(list);

    if (settings().view === 'original') {
        // 원래 순서 보기: 그룹 이름 태그는 설정에서 켰을 때만 (그룹 관계 계산은 한 번만)
        if (settings().showTags) tagOriginalRows(rows, groups, groupOf);
        return;
    }
    placeGroups(list, rows, rowById, pos, groups);
}

/** 모든 항목에 실제 위치 번호 */
function addPosBadges(rows, names) {
    rows.forEach((row, i) => {
        const nameSpan = row.querySelector('.completion_prompt_manager_prompt_name');
        if (!nameSpan) return;
        const badge = document.createElement('span');
        badge.className = 'etk-pg-pos';
        badge.textContent = '#' + (i + 1);
        const prev = i > 0 ? names[i - 1] : tr`(start)`;
        const next = i + 1 < rows.length ? names[i + 1] : tr`(end)`;
        badge.title = tr`Real position #${i + 1}` + '\n' + tr`Before: ${prev}` + '\n' + tr`After: ${next}`;
        nameSpan.prepend(badge);
    });
}

/** 다른 확장 · 실리태번이 켠 토글에도 택1 지키기 (우리 길로 바꾼 건 lastOn 이 이미 같아서 그대로) */
function keepPickOneFromOutside() {
    if (lastOn && lastOn.key === presetKey()) {
        const before = new Set([...lastOn.map].filter(([, v]) => v).map(([k]) => k));
        const off = enforceExclusive(before, null, true);
        if (off) toastr.info(escapeHtml(tr`Pick-one group: turned off ${off} other toggles.`), tr`Prompt Folders`);
    }
    rememberOn();
}

/** 원래 순서 보기: 줄마다 그룹 이름 태그 */
function tagOriginalRows(rows, groups, groupOf) {
    const tagTree = makeTree(groups);
    rows.forEach(row => {
        const hit = groupOf.get(row.dataset.pmIdentifier);
        if (hit) addTag(row, hit.g, hit.gi, tagTree);
    });
}

/** 그룹 보기 (그룹 안에 그룹 가능): 큰 그룹 칸을 짓고 자리에 놓음 */
function placeGroups(list, rows, rowById, pos, groups) {
    const tree = makeTree(groups);
    const ctx = { rowById, pos, tree };
    const topGroups = groups.filter(g => !tree.parentOf(g));
    // 내가 정한 순서: 큰 그룹을 정한 차례대로 목록 맨 위에, 그룹에 안 든 토글은 그 아래 실제 순서대로
    const custom = isCustomLayout();
    const anchor = document.createElement('li');
    anchor.className = 'etk-pg-anchor';
    if (custom) (rows[0] ?? list.firstChild)?.before?.(anchor);
    const top = document.createComment('pf');   // 항목이 없는 그룹 자리(목록 맨 위) — rows[0] 은 그룹 안으로 옮겨질 수 있음
    rows[0].before(top);
    topGroups.forEach(g => {
        const items = tree.allItems(g).filter(id => rowById.has(id)).sort((a, b) => pos.get(a) - pos.get(b));
        // 그룹 칸 자리는 줄을 옮기기 전에 잡음(첫 항목 바로 앞)
        const spot = !custom && items.length ? document.createComment('pf') : null;
        if (spot) rowById.get(items[0]).before(spot);
        const groupLi = buildGroup(g, ctx, 0);
        // 그룹 칸은 첫 항목 자리에 — buildGroup 이 진짜 줄을 그룹 안으로 옮기므로 자리를 먼저 잡아 둠
        if (custom) anchor.before(groupLi);
        else if (spot) spot.replaceWith(groupLi);
        else {
            // 이 프리셋에 남은 항목이 없는 그룹은 목록 맨 위에
            top.before(groupLi);
        }
    });
    top.remove();
    anchor.remove();
}

function setSortable(list, enabled) {
    try {
        const $l = window.jQuery?.(list);
        if ($l?.sortable && $l.hasClass('ui-sortable')) $l.sortable(enabled ? 'enable' : 'disable');
    } catch { /* 무시 */ }
}

// ---------------- 그룹 보기 끌기 (자유 위치) ----------------
// 그룹 보기에서는 줄이 그룹 칸 안으로 옮겨져 있어 화면 순서가 실제 순서와 다를 수 있고, 실리태번 정렬 기능은 화면 순서를 그대로 저장해서
// 그룹 사이(그룹이 연달아 있으면 보이는 줄이 없음)나 그룹 안 원하는 순서에 놓을 수가 없었다.
// → 그룹 보기에서는 실리태번 정렬을 끄고 화면에 보이는 그대로 끄는 기능을 따로 둔다.
//   줄 위·아래 반쪽: 그 줄 앞·뒤에 놓음(그 줄과 같은 그룹이 됨) / 그룹 머리 위쪽: 그룹 앞(그룹 밖) / 그룹 머리 아래쪽: 그룹 안(펼쳐져 있으면 맨 앞, 접혀 있으면 맨 뒤).
//   놓으면 프롬프트 관리자 순서(prompt_order)를 직접 고쳐 저장하고 다시 그린다. 원래 순서 보기에서는 실리태번 정렬을 그대로 쓴다.
const ROW_VISIBLE = ROW_SEL;
// 이름(누르면 내용 보기)도 잡고 끌 수 있음 — 6px 넘게 움직여야 끌기라서 그냥 누르면 원래대로 내용 보기
const NO_DRAG = '.prompt-manager-toggle-action, .prompt-manager-edit-action, .prompt-manager-detach-action, input, select, textarea, a:not(.prompt-manager-inspect-action), .etk-pg-btn';
let drag = null;          // { id, startX, startY, started, ghost, line, target, pointerId }
let suppressClick = false;

const idOfRow = el => el?.dataset?.pmIdentifier || el?.dataset?.etkPgId || null;
const directGroupOfRow = el => (el?.classList?.contains('etk-pg-clone') ? el.closest('li.etk-pg-group')?.dataset.etkPgGroup || null : null);

function setupFreeDrag(list) {
    if (list.dataset.etkPgFree === '1') return;
    list.dataset.etkPgFree = '1';
    list.addEventListener('pointerdown', e => {
        if (!live || settings().view === 'original' || e.button !== 0) return;
        // 그룹 머리를 끌면 그룹째 옮김 (마우스) — 터치는 그룹 메뉴의 위로/아래로
        const head = e.target.closest?.('.etk-pg-group-head');
        if (head && list.contains(head)) {
            if (e.pointerType !== 'mouse' || e.target.closest('.etk-pg-btn')) return;
            const gli = head.parentElement;
            drag = { gid: gli.dataset.etkPgGroup, row: gli, startX: e.clientX, startY: e.clientY, started: false, pointerId: e.pointerId };
            return;
        }
        const row = e.target.closest?.(ROW_VISIBLE);
        if (!row || !list.contains(row) || e.target.closest(NO_DRAG)) return;
        // 터치는 손잡이(☰)로만 — 목록 스크롤과 안 겹치게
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
        // 목록 맨 끝(그룹 밖)에 놓는 칸 — 맨 끝이 그룹이어도 그 그룹 밖 마지막에 넣을 수 있게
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

/** 그룹 안 토글 전체를 한 덩어리로 기준 항목 앞/뒤에 옮김 (떨어져 있던 토글은 한곳에 모임 — 먼저 물어봄) */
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
/** 내가 정한 순서: 그룹 목록(배열) 순서·상위만 바꿈 — 실제 프롬프트 순서는 그대로 */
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

function addTag(row, g, gi, tree = makeTree(presetData().groups)) {
    const tag = document.createElement('span');
    tag.className = 'etk-pg-tag';
    tag.style.setProperty('--etk-pg-color', groupColor(g, gi, tree));
    tag.textContent = tree.path(g).map(x => x.name).join(' › ');
    row.querySelector('.completion_prompt_manager_prompt_name')?.append(tag);
}

function renderToolbar(list, groups) {
    const bar = document.createElement('div');
    // 이 줄에 자기 버튼을 얹는 확장들은 예전 이름(pf-toolbar · pf-bar-head)으로 줄을 찾는다 → 그 두 이름만 같이 달아 둔다
    bar.className = 'etk-pg-toolbar pf-toolbar';
    bar.setAttribute('role', 'toolbar');
    const e = escapeHtml;
    const ib = (cls, icon, label, extra = '') => `<div class="etk-pg-ib ${cls}" role="button" tabindex="0" title="${e(label)}" aria-label="${e(label)}" ${extra}><i class="fa-solid ${icon}"></i></div>`;

    {
        const view = settings().view;
        const anyOpen = presetData().groups.some(g => !g.collapsed);
        bar.innerHTML = `
            ${ib('etk-pg-edit', groups.length ? 'fa-pen-to-square' : 'fa-folder-plus', groups.length ? tr`Edit groups` : tr`New group`)}
            ${groups.length ? '' : ib('etk-pg-auto', 'fa-wand-magic-sparkles', tr`Auto-group`)}
            ${groups.length ? ib('etk-pg-view', 'fa-list-ol', view === 'original' ? tr`Show with groups` : tr`Show without groups`, `aria-pressed="${view === 'original'}"`) : ''}
            ${groups.length ? ib('etk-pg-fold' + (view === 'original' ? ' etk-pg-ib-gone' : ''), anyOpen ? 'fa-angles-up' : 'fa-angles-down', anyOpen ? tr`Collapse all` : tr`Expand all`, view === 'original' ? 'aria-hidden="true" tabindex="-1"' : '') : ''}
            ${ib('etk-pg-tools', 'fa-ellipsis', tr`Import / export groups`)}`;
        // 전체 그룹 편집은 여기 한 곳 (새 그룹은 편집기 안 ‘+ 그룹 만들기’로) — 그룹이 하나도 없으면 빈 새 그룹을 만들어 둔 채로
        bar.querySelector('.etk-pg-edit').addEventListener('click', () => (presetData().groups.length ? openGroupEditor({}) : createGroup(null)));
        bar.querySelector('.etk-pg-auto')?.addEventListener('click', autoGroup);
        bar.querySelector('.etk-pg-tools').addEventListener('click', ev => openToolsMenu(ev.currentTarget));
        bar.querySelector('.etk-pg-view')?.addEventListener('click', () => {
            settings().view = view === 'original' ? 'grouped' : 'original';
            save();
            apply();
        });
        // 그룹 하나를 열고 닫아도 목록을 다시 그리지 않으므로, 누르는 순간의 상태로 정함
        bar.querySelector('.etk-pg-fold:not(.etk-pg-ib-gone)')?.addEventListener('click', () => setAllCollapsed(presetData().groups.some(g => !g.collapsed)));
    }
    // 키보드: Enter/Space 로 누르기
    bar.querySelectorAll('[role="button"]').forEach(el => el.addEventListener('keydown', ev => {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); el.click(); }
    }));
    const guests = barGuests; barGuests = [];
    const firstOwn = bar.firstElementChild;
    for (const g of guests) { if (g.front) bar.insertBefore(g.el, firstOwn); else bar.append(g.el); }
    placeBar(bar, list);
}

// ---------------- 도구 줄 자리 ----------------
// 자리: top = 실리태번 단추 줄 바로 아래(목록 위) · head = ‘총 토큰’ 줄 안 · side = 목록 위에서 다른 확장 줄과 나란히 · bottom = 목록 맨 밑.
// ‘자동’이면 다른 확장이 우리 줄을 자꾸 치울 때(같은 자리를 서로 차지하려 할 때) 다음 자리로 비켜 감.
const BAR_SPOTS = ['top', 'head', 'side', 'bottom'];   // side = 다른 확장 줄과 나란히 (예전 'under' 는 side 로)
const BAR_SPOT_KEY = 'promptFolders.barSpot.v1';
const ownRemoved = new WeakSet();   // 우리가 치운 도구 줄 — 다툼으로 세지 않음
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
    // 잰 값은 우리 줄의 폭 · 단추 폭으로만 정해짐 → 우리 줄 폭이 바뀔 때만 다시(처음 붙일 때 오는 신호는 폭만 적어 둠)
    if (spot === 'side' && !bar._pfRo) {
        let lastW = null;
        bar._pfRo = new ResizeObserver(([e]) => { const w = Math.round(e.contentRect.width); if (lastW !== null && w !== lastW) sideBySide(bar, true); lastW = w; });
        bar._pfRo.observe(bar);
    }
}
/**
 * 목록 위 · ‘총 토큰’ 줄 아래 자리에서 바로 다음에 다른 확장 줄(어떤 확장이든)이 있으면,
 * 우리 줄은 오른쪽에 그대로 두고 그 줄을 왼쪽 빈자리로 끌어올려 한 줄처럼 보이게 함 — 자리(DOM)는 안 바꿈.
 * 그 줄이 남은 폭보다 넓으면 그 안에서 줄바꿈되고, 아주 좁으면(120px 아래) 원래대로 위아래.
 */
// 마지막으로 잰 이웃 줄 — 이웃이 그대로면(목록을 다시 그리거나 그룹을 접었을 뿐) 다시 재지 않음.
// 자리 재기는 화면 배치를 강제로 다시 계산해서, 목록이 바뀔 때마다 재면 다시 그리기 한 번에 수십 ms 였음. 크기가 바뀌면 ResizeObserver 가 force 로 부름
let sideLast = null;
function sideBySide(bar, force = false) {
    if (!bar?.isConnected) return;
    const next = bar.nextElementSibling, wrap = bar.parentElement;
    // 도구 줄은 다시 그릴 때마다 새로 만들어지므로 견주는 건 자리(부모 · 이웃 · 자리 설정)만, 잰 결과(side)는 새 줄에 그대로 입힘
    // 줄 안 항목 수도 견줌 — 다른 확장이 뒤늦게 우리 줄에 버튼을 넣으면 폭이 달라지므로 다시 잼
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
/** 목록 칸이 바뀐 기록에서: 다른 확장이 우리 도구 줄을 치우면 다시 놓음 — 3초 안에 3번째면 다툼으로 보고 (자동일 때) 다음 자리로 */
function guardBar(records) {
    // 자리 재기는 한 화면(프레임)에 한 번만 — 바뀔 때마다 바로 재면 채팅을 열 때 프롬프트 목록을 다시 그리는 동안 레이아웃을 수십 번 다시 계산함(0.17초)
    if (!sideFrame) sideFrame = requestAnimationFrame(() => { sideFrame = 0; sideBySide(document.querySelector(`#${CONTAINER_ID} .etk-pg-toolbar`)); });
    if (document.querySelector(`#${CONTAINER_ID} .etk-pg-toolbar`)) return;   // 있으면 치운 게 아님 — 목록을 다시 그릴 때 생기는 기록 수천 개를 훑지 않게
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
            // 자리를 다 옮겨 봐도(또는 자리를 직접 정했는데) 계속 치우면 1분 쉼 — 서로 끝없이 다시 놓지 않게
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

// ---------- 토글 즉시 반영 ----------
// 실리태번은 토글을 누르면 토큰 세기용 시험 생성(긴 채팅이면 0.3~0.5초)을 끝낸 뒤에야 목록 전체를 다시 그리고,
// 우리는 그걸 받아 그룹을 다시 지었음 → 누를 때마다 1초 가까이 멈춤. 이제 켬/끔은 그 자리에서만 바꾸고 저장은 실리태번 함수로,
// 토큰 수는 마지막으로 누르고 조금 뒤에 한 번만 세서 숫자만 고침.
const DISABLED = 'completion_prompt_manager_prompt_disabled';
const liveOn = () => new Map(currentOrder().map(e => [e.identifier, !!e.enabled]));

/** 그룹 머리 값: 켜진 수 · 모두 켜짐 · 켜진 토큰 · 실제 위치 범위 (줄의 꺼짐 표시 기준) */
function headState(g, items, rowById, pos) {
    const isOff = id => rowById.get(id)?.classList.contains(DISABLED);
    const enabledCount = items.filter(id => !isOff(id)).length;
    const tokens = items.reduce((sum, id) => {
        if (isOff(id)) return sum;
        const t = Number(rowById.get(id)?.querySelector('.prompt_manager_prompt_tokens')?.dataset.pmTokens);
        return sum + (Number.isFinite(t) ? t : 0);
    }, 0);
    const range = items.length ? `#${pos.get(items[0])}${items.length > 1 ? '~#' + pos.get(items[items.length - 1]) : ''}` : tr`no items`;
    return { enabledCount, allOn: items.length > 0 && enabledCount === items.length, tokens, range };
}

/** 그룹 머리의 켜짐 수 · 흐림 · 전체 스위치 · 풍선 글을 지금 상태로 */
function paintHead(head, g, items, rowById, pos, tree) {
    const { enabledCount, allOn, tokens, range } = headState(g, items, rowById, pos);
    const subCount = tree.childrenOf(g).length;
    // 바뀐 것만 씀 — 같은 값을 다시 써도 화면 다시 계산 · 다른 확장의 감시가 돌아서 (토글 하나에 머리 35개를 다 쓰면 0.2초 넘게 걸렸음)
    const cls = (el, c, v) => { if (el.classList.contains(c) !== v) el.classList.toggle(c, v); };
    const attr = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
    cls(head, 'etk-pg-all-off', !!items.length && !enabledCount);   // 다 꺼진 그룹은 꺼진 토글 줄처럼 흐리게
    attr(head, 'title', [g.name, tr`On ${enabledCount}/${items.length} · real position ${range}`,
        subCount ? tr`${subCount} sub-groups` : '', tokens ? tr`Tokens of enabled items: ${tokens}` : ''].filter(Boolean).join('\n'));
    const count = head.querySelector('.etk-pg-count');
    const text = `${enabledCount}/${items.length}`;
    if (count && count.textContent !== text) { if (count.firstChild?.nodeType === Node.TEXT_NODE) count.firstChild.data = text; else count.textContent = text; }
    const sw = head.querySelector('.etk-pg-toggle-all');
    if (sw) {
        const set = activeSetOf(g);
        const on = g.exclusive || set ? enabledCount > 0 : allOn;
        cls(sw, 'fa-toggle-on', on);
        cls(sw, 'fa-toggle-off', !on);
        cls(sw, 'etk-pg-btn-idle', !!g.exclusive && !set && !enabledCount);
        attr(sw, 'title', set ? (enabledCount ? tr`Turn the whole group off` : tr`Turn on the set: ${set.name}`) : g.exclusive ? (enabledCount ? tr`Turn the whole group off` : tr`Turn one toggle on from inside the group`) : (allOn ? tr`Turn the whole group off` : tr`Turn the whole group on`));
    }
}

/** 줄과 그룹 머리를 지금 켬/끔 상태로 — 목록을 다시 그리지 않음 */
function paintStates() {
    const list = document.getElementById(LIST_ID);
    if (!list || !promptManager?.activeCharacter) return;
    const on = liveOn();
    list.querySelectorAll(`${ROW_SEL}`).forEach(row => {
        const id = row.dataset.pmIdentifier || row.dataset.etkPgId;
        if (!on.has(id)) return;
        const v = on.get(id);
        if (row.classList.contains(DISABLED) === v) row.classList.toggle(DISABLED, !v);
        const t = row.querySelector('.prompt-manager-toggle-action');
        if (t && t.classList.contains('fa-toggle-on') !== v) { t.classList.toggle('fa-toggle-on', v); t.classList.toggle('fa-toggle-off', !v); }
    });
    const heads = list.querySelectorAll('li.etk-pg-group > .etk-pg-group-head');
    if (!heads.length) return;
    const rows = [...list.querySelectorAll(ROW_SEL)];
    const rowById = new Map(rows.map(r => [r.dataset.pmIdentifier, r]));
    // 실제 자리는 실리태번 순서로 — 줄이 그룹 칸 안으로 옮겨져 있어 화면 순서는 실제 순서와 다를 수 있음
    const pos = new Map(currentOrder().filter(e => rowById.has(e.identifier)).map((e, i) => [e.identifier, i + 1]));
    const groups = presetData().groups, tree = makeTree(groups);
    heads.forEach(head => {
        const g = groups.find(x => x.id === head.parentElement.dataset.etkPgGroup);
        if (!g) return;
        const items = tree.allItems(g).filter(id => rowById.has(id)).sort((a, b) => pos.get(a) - pos.get(b));
        paintHead(head, g, items, rowById, pos, tree);
    });
}

let tokenTimer = null, tokenIdle = 0;
/** 켬/끔을 바꾼 뒤: 화면은 바로, 저장은 실리태번 함수로(설정 저장 이벤트를 다른 확장도 받음), 토큰 수는 조금 뒤 한 번 */
function commitToggles(ids = []) {
    const counts = promptManager?.tokenHandler?.getCounts?.();
    if (counts) ids.forEach(id => { counts[id] = null; });
    paintStates();
    promptManager?.saveServiceSettings();
    // 그 자리에서 색만 바꾸면 목록을 지켜보는 다른 확장(지금 켜진 토글을 보고 무언가 표시하는 것)이 바뀐 줄 모름
    // → 보이지 않는 표시를 잠깐 넣었다 빼서 알림 (우리 감시는 요소만 보므로 다시 그리지 않음)
    const mark = document.createComment('pf');
    document.getElementById(CONTAINER_ID)?.append(mark);
    mark.remove();
    clearTimeout(tokenTimer); if (tokenIdle) window.cancelIdleCallback?.(tokenIdle);
    // 토큰 세기는 실리태번 시험 생성을 통째로 돌려(긴 채팅이면 0.5초 넘게 멈춤) — 누르기를 마친 뒤, 브라우저가 한가할 때(스크롤 중이 아닐 때) 한 번
    tokenTimer = setTimeout(() => { tokenIdle = window.requestIdleCallback ? requestIdleCallback(() => { tokenIdle = 0; recountTokens(); }, { timeout: 2000 }) : (recountTokens(), 0); }, 800);
    rememberOn();
}

/** 토큰 수만 다시 세어 숫자만 고침 (생성 중이면 실리태번에 맡김 — 끝난 뒤 알아서 다시 그림) */
async function recountTokens() {
    const pm = promptManager;
    if (!pm?.activeCharacter) return;
    if (drag?.started) { tokenTimer = setTimeout(recountTokens, 800); return; }
    if (typeof stScript.isGenerating !== 'function' || stScript.isGenerating()) return void pm.render();
    try { await pm.tryGenerate(); } catch (err) { console.warn(LOG, 'token count', err); return void pm.render(); }
    const list = document.getElementById(LIST_ID);
    if (!list) return;
    const counts = pm.tokenHandler?.getCounts?.() || {};
    list.querySelectorAll(`${ROW_SEL}`).forEach(row => {
        const id = row.dataset.pmIdentifier || row.dataset.etkPgId;
        const el = row.querySelector('.prompt_manager_prompt_tokens');
        if (!el) return;
        const v = String(counts[id] || '-');
        if (el.dataset.pmTokens === v) return;
        el.dataset.pmTokens = v;
        const last = el.lastChild;
        if (last?.nodeType === Node.TEXT_NODE) last.textContent = v; else el.append(v);
    });
    // 맨 위 ‘총 토큰’ 숫자
    const total = document.querySelector(`#${CONTAINER_ID} .completion_prompt_manager_header > div:last-child`);
    const tn = total && [...total.childNodes].reverse().find(n => n.nodeType === Node.TEXT_NODE && /\d/.test(n.textContent));
    if (tn) tn.textContent = ` ${pm.tokenUsage} `;
    paintStates();   // 그룹 머리 풍선의 토큰 합도
}

function buildGroup(g, ctx, depth) {
    const { rowById, pos, tree } = ctx;
    const gi = tree.indexOf(g);
    const items = tree.allItems(g).filter(id => rowById.has(id)).sort((a, b) => pos.get(a) - pos.get(b));
    // 검색 중에는 맞는 항목이 있는 그룹만, 펼쳐서
    const open = !g.collapsed;

    const li = document.createElement('li');
    li.className = 'etk-pg-group' + (open ? '' : ' etk-pg-collapsed') + (depth ? ' etk-pg-sub' : '');
    li.dataset.etkPgGroup = g.id;
    li.style.setProperty('--etk-pg-color', groupColor(g, gi, tree));

    const { enabledCount, allOn, range } = headState(g, items, rowById, pos, tree);
    const exclusive = !!g.exclusive;
    const subCount = tree.childrenOf(g).length;
    const parent = tree.parentOf(g);
    const emoCell = hasEmo(parent ? tree.childrenOf(parent) : tree.tops);

    const head = document.createElement('div');
    head.className = 'etk-pg-group-head';
    head.setAttribute('role', 'button');
    head.setAttribute('aria-expanded', String(open));
    head.tabIndex = 0;
    head.innerHTML = groupHeadHtml({ g, open, subCount, emoCell, exclusive, enabledCount, items, allOn });
    paintHead(head, g, items, rowById, pos, tree);
    li.append(head);

    // 열고 닫기는 목록을 다시 그리지 않고 이 그룹만 바꿈(접힌 그룹도 안은 그려 둠)
    const toggleOpen = () => {
        g.collapsed = !g.collapsed;
        rememberFolds([g]);
        animateGroup(li, body, head, !g.collapsed);
    };
    head.addEventListener('click', e => { if (!e.target.closest('.etk-pg-btn')) toggleOpen(); });
    head.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === head) { e.preventDefault(); toggleOpen(); } });
    bindGroupHeadButtons(head, g, items, exclusive, range);

    const body = document.createElement('ul');
    body.className = 'etk-pg-group-body';
    fillGroupBody(body, g, ctx, depth);
    li.append(body);
    return li;
}

/** 그룹 머리 줄 안: 접기 표시, 이름, 택1, 세트, 켜진 수, 전체 스위치, 메뉴 */
function groupHeadHtml({ g, open, subCount, emoCell, exclusive, enabledCount, items, allOn }) {
    return `
        <span class="etk-pg-caret fa-solid ${open ? 'fa-chevron-down' : 'fa-chevron-right'}"></span>
        ${subCount ? '<span class="etk-pg-folder fa-solid fa-folder-tree"></span>' : ''}
        <span class="etk-pg-name">${nameHtml(g.name, emoCell)}</span>
        <span class="etk-pg-btn etk-pg-one${exclusive ? '' : ' etk-pg-one-off'}" role="button" tabindex="0" aria-pressed="${exclusive}" title="${escapeHtml(exclusive ? tr`Only one toggle in this group can be on. Click to turn off.` : tr`Click to allow only one toggle on in this group`)}">${escapeHtml(tr`Pick 1`)}</span>
        ${groupSets(g).length ? `<span class="etk-pg-btn etk-pg-setchip" role="button" tabindex="0" title="${escapeHtml((activeSetOf(g)?.name || tr`All`) + ': ' + tr`Toggle set to turn on. Click to change.`)}">${escapeHtml(activeSetOf(g)?.name || tr`All`)}<i class="fa-solid fa-caret-down"></i></span>` : ''}
        <span class="etk-pg-count">${enabledCount}/${items.length}</span>
        ${exclusive
        ? `<span class="etk-pg-btn etk-pg-toggle-all fa-solid ${enabledCount ? 'fa-toggle-on' : 'fa-toggle-off etk-pg-btn-idle'}" role="button" title="${escapeHtml(enabledCount ? tr`Turn the whole group off` : tr`Turn one toggle on from inside the group`)}"></span>`
        : `<span class="etk-pg-btn etk-pg-toggle-all fa-solid ${allOn ? 'fa-toggle-on' : 'fa-toggle-off'}" role="button" title="${escapeHtml(allOn ? tr`Turn the whole group off` : tr`Turn the whole group on`)}"></span>`}
        <span class="etk-pg-btn etk-pg-more fa-solid fa-ellipsis-vertical" role="button" title="${escapeHtml(tr`Group menu`)}"></span>`;
}

/** 그룹 머리의 버튼들: 전체 스위치, ⋮ 메뉴, 세트 고르기, 택1 */
function bindGroupHeadButtons(head, g, items, exclusive, range) {
    head.querySelector('.etk-pg-toggle-all').addEventListener('click', () => {
        const snap = takeSnap();
        const live = liveOn();
        const n = items.filter(id => live.get(id)).length, every = items.length > 0 && n === items.length;
        const set = activeSetOf(g);
        // 세트를 골라 둔 그룹: 켜면 그 세트만, 하나라도 켜져 있으면 끔
        if (set) {
            if (n) { toggleAll(items, false); offerRestore(snap, tr`Turned off "${g.name}".`); }
            else { applySet(g, set, items); offerRestore(snap, tr`Turned on the set: ${set.name}`); }
            return;
        }
        if (exclusive) { if (n) { toggleAll(items, false); offerRestore(snap, tr`Turned off "${g.name}".`); } return; }
        toggleAll(items, !every);
        offerRestore(snap, every ? tr`Turned off "${g.name}".` : tr`Turned on all of "${g.name}".`);
    });
    head.querySelector('.etk-pg-more').addEventListener('click', e => openGroupMenu(g, e.currentTarget, range));
    const chip = head.querySelector('.etk-pg-setchip');
    chip?.addEventListener('click', e => openSetMenu(g, e.currentTarget));
    chip?.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSetMenu(g, e.currentTarget); } });
    // 머리의 ‘택1’을 바로 눌러 켜고 끔 (편집 창 · 메뉴를 거치지 않음)
    const one = head.querySelector('.etk-pg-one');
    one.addEventListener('click', () => setExclusive(g, !g.exclusive));
    one.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExclusive(g, !g.exclusive); } });
}

/** 그룹 칸 안: 직접 넣은 항목과 하위 그룹을 실제 위치 순서대로 (접힌 그룹도 그려 두고 CSS 로 숨김 — 검색이 다시 그리지 않고 펼칠 수 있게) */
function fillGroupBody(body, g, ctx, depth) {
    const { rowById, pos, tree } = ctx;
    const entries = [];
    g.members.filter(id => rowById.has(id)).forEach(id => entries.push({ at: pos.get(id), el: () => takeRow(rowById.get(id)) }));
    tree.childrenOf(g).forEach((c, ci0) => {
        const ci = tree.allItems(c).filter(id => rowById.has(id)).map(id => pos.get(id));
        const at = isCustomLayout() ? -100000 + ci0 : (ci.length ? Math.min(...ci) : Infinity);
        entries.push({ at, el: () => buildGroup(c, ctx, depth + 1) });
    });
    entries.sort((a, b) => a.at - b.at).forEach(x => body.append(x.el()));
}

function animateGroup(li, body, head, open) {
    // 움직임 없이 바로 열고 닫음(사용자: 움직이는 게 더 거슬림) — 목록 전체를 다시 그리지 않는 것만 남김
    head.setAttribute('aria-expanded', String(open));
    const caret = head.querySelector('.etk-pg-caret');
    caret?.classList.toggle('fa-chevron-down', open);
    caret?.classList.toggle('fa-chevron-right', !open);
    li.classList.toggle('etk-pg-collapsed', !open);
    syncFoldButton();
}

/** 도구 줄 ‘모두 접기 / 모두 펼치기’ 아이콘을 지금 상태에 맞춤 */
function syncFoldButton() {
    const btn = document.querySelector('.etk-pg-toolbar .etk-pg-fold');
    if (!btn) return;
    const anyOpen = presetData().groups.some(g => !g.collapsed);
    const label = anyOpen ? tr`Collapse all` : tr`Expand all`;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.querySelector('i')?.classList.toggle('fa-angles-up', anyOpen);
    btn.querySelector('i')?.classList.toggle('fa-angles-down', !anyOpen);
}

// ---------------- 그룹 메뉴 (⋮) ----------------

let menuAnchor = null;

function closeGroupMenu() {
    document.querySelectorAll('.etk-pg-menu').forEach(m => m.remove());
    document.removeEventListener('pointerdown', onMenuOutside, true);
    menuAnchor = null;
}

function onMenuOutside(e) {
    if (e.target.closest('.etk-pg-menu')) return;
    // 메뉴를 연 단추를 다시 누른 경우는 그 단추의 클릭에서 닫음 (여기서 닫으면 클릭이 다시 엶)
    if (menuAnchor?.contains(e.target)) return;
    closeGroupMenu();
}

/** 같은 단추로 연 메뉴가 열려 있으면 닫고 true */
function toggleSameMenu(anchor) {
    const open = menuAnchor === anchor && document.querySelector('.etk-pg-menu');
    closeGroupMenu();
    return !!open;
}

/**
 * 떠 있는 작은 메뉴 틀(그룹 ⋮ · 세트 이름 · 도구 ⋯ · 색 고르기가 같이 씀).
 * 실리태번은 패널 밖을 누르면 열린 패널(프롬프트 창)을 닫는다. 메뉴를 누른 건 패널 밖 클릭으로 치지 않게 막음.
 * item(아이콘, 이름 HTML, 할 일, 덧붙일 클래스): 누르면 메뉴를 닫고 할 일을 부름. sep(제목): 구분 줄. info(글): 맨 위 안내 줄
 */
function makeMenu(cls = '') {
    const menu = document.createElement('div');
    menu.className = cls ? `etk-pg-menu ${cls}` : 'etk-pg-menu';
    ['mousedown', 'touchstart'].forEach(type => menu.addEventListener(type, e => e.stopPropagation()));
    const item = (icon, labelHtml, fn, itemCls = '') => {
        const b = document.createElement('div');
        b.className = itemCls ? `etk-pg-menu-item ${itemCls}` : 'etk-pg-menu-item';
        b.innerHTML = `<i class="fa-solid ${icon}"></i><span>${labelHtml}</span>`;
        b.addEventListener('click', () => { closeGroupMenu(); fn(); });
        menu.append(b);
    };
    const line = (cls, text) => {
        const d = document.createElement('div');
        d.className = cls;
        if (text) d.textContent = text;
        menu.append(d);
    };
    return { menu, item, sep: (text = '') => line('etk-pg-menu-sep', text), info: text => line('etk-pg-menu-info', text) };
}

// ---------------- 그룹 세트 ----------------
// 그룹마다 켤 토글 묶음(세트)을 이름 붙여 여러 개 저장 — 그룹 스위치를 켜면 고른 세트만 켜짐, 세트를 바꾸면 그 그룹 안만 그 세트로.
// 프리셋 전체 상태를 저장하는 방식은 그룹 밖 토글(채팅마다 다른 언어 등)이 하나라도 다르면 맞지 않아서, 그룹 안에서만 다룸.
// 저장: g.sets = [{ id, name, ids }], g.activeSet = 고른 세트 id(없으면 전부 켬). 그룹 정보라 프리셋 파일에도 같이 들어감
const groupSets = g => (Array.isArray(g.sets) ? g.sets : []);
const activeSetOf = g => groupSets(g).find(s => s.id === g.activeSet) || null;
const promptNameOf = id => String(promptManager?.getPromptById(id)?.name || id);

/** 그룹 안(하위 그룹 포함)을 세트대로: 세트에 든 토글은 켜고 나머지는 끔 */
function applySet(g, set, items = null) {
    const pm = promptManager;
    if (!pm?.activeCharacter) return;
    const ids = items || makeTree(presetData().groups).allItems(g);
    const want = new Set(set.ids);
    const counts = pm.tokenHandler?.getCounts?.() ?? {};
    for (const id of ids) {
        const prompt = pm.getPromptById(id);
        const entry = prompt && pm.isPromptToggleAllowed(prompt) && pm.getPromptOrderEntry(pm.activeCharacter, id);
        if (!entry || entry.enabled === want.has(id)) continue;
        entry.enabled = want.has(id);
        counts[id] = null;
    }
    commitToggles();
}

/** 세트 고르기 — 그룹에 켜진 게 있으면 바로 그 세트로 바꾸고, 다 꺼져 있으면 다음에 켤 때 쓰게 고르기만 */
function chooseSet(g, set) {
    g.activeSet = set?.id;
    if (!set) delete g.activeSet;
    save();
    const items = makeTree(presetData().groups).allItems(g);
    const live = liveOn();
    if (set && items.some(id => live.get(id))) {
        const snap = takeSnap();
        applySet(g, set, items);
        offerRestore(snap, tr`Switched "${g.name}" to the set: ${set.name}`);
    }
    apply();
}

/** 세트 고치기 창: 이름 + 그룹 토글 목록(택1 그룹이면 하나만). set 이 없으면 새로 만듦. ids = 처음 체크할 토글 */
async function editSet(g, set = null, ids = null) {
    const e = escapeHtml;
    const items = makeTree(presetData().groups).allItems(g);
    const checked = new Set(set ? set.ids : ids || []);
    const one = !!g.exclusive;
    const box = document.createElement('div');
    box.className = 'etk-pg-set-edit';
    box.innerHTML = `<h3>${e(set ? tr`Edit set` : tr`New set`)}: ${e(g.name)}</h3>
        <input type="text" class="text_pole etk-pg-set-name" maxlength="30" placeholder="${e(tr`Set name (e.g. Daily, Serious)`)}" value="${e(set?.name || '')}">
        <small class="etk-pg-help">${e(one ? tr`Pick the one toggle this set turns on.` : tr`Check the toggles this set turns on. The rest of the group is turned off.`)}</small>
        <div class="etk-pg-set-list">${items.map(id => `<label class="etk-pg-set-row"><input type="${one ? 'radio' : 'checkbox'}" name="etk-pg-set-pick" value="${e(id)}"${checked.has(id) ? ' checked' : ''}><span>${e(promptNameOf(id))}</span></label>`).join('')}</div>`;
    const ok = await callGenericPopup(box, POPUP_TYPE.CONFIRM, '', { okButton: tr`Save`, cancelButton: tr`Cancel` });
    if (!ok) return;
    const name = box.querySelector('.etk-pg-set-name').value.trim() || tr`Set ${groupSets(g).length + 1}`;
    const pick = [...box.querySelectorAll('.etk-pg-set-list input:checked')].map(x => x.value);
    if (set) { set.name = name; set.ids = pick; }
    else { set = { id: newId(), name, ids: pick }; (g.sets ||= []).push(set); }
    chooseSet(g, set);
}

async function deleteSet(g, set) {
    const ok = await callGenericPopup(escapeHtml(tr`Delete the set "${set.name}"? The toggles themselves are not changed.`), POPUP_TYPE.CONFIRM);
    if (!ok) return;
    g.sets = groupSets(g).filter(s => s !== set);
    if (!g.sets.length) delete g.sets;
    if (g.activeSet === set.id) delete g.activeSet;
    save();
    apply();
}

/** 메뉴에 세트 항목을 붙임(그룹 ⋮ 메뉴 · 머리 줄의 세트 이름 버튼 메뉴가 같이 씀) */
function setMenuItems({ item, sep }, g) {
    sep(tr`Toggle sets`);
    const cur = activeSetOf(g);
    const sets = groupSets(g);
    if (sets.length) {
        item(cur ? 'fa-blank' : 'fa-check', escapeHtml(tr`All (no set)`), () => chooseSet(g, null));
        for (const s of sets) item(s === cur ? 'fa-check' : 'fa-blank', `${escapeHtml(s.name)} <small class="etk-pg-menu-dim">${s.ids.length}</small>`, () => chooseSet(g, s));
    }
    item('fa-plus', escapeHtml(tr`New set from what's on now`), () => {
        const live = liveOn();
        return editSet(g, null, makeTree(presetData().groups).allItems(g).filter(id => live.get(id)));
    });
    if (cur) {
        item('fa-pen', escapeHtml(tr`Edit set: ${cur.name}`), () => editSet(g, cur));
        item('fa-trash-can', escapeHtml(tr`Delete set: ${cur.name}`), () => deleteSet(g, cur));
    }
}

function openSetMenu(g, anchor) {
    if (toggleSameMenu(anchor)) return;
    const m = makeMenu();
    const { menu } = m;
    setMenuItems(m, g);
    menu.firstElementChild?.remove();   // 세트 이름 버튼 메뉴엔 구분 제목 없이
    placeMenu(menu, anchor);
}

function openGroupMenu(g, anchor, range) {
    if (toggleSameMenu(anchor)) return;
    const m = makeMenu();
    const { menu, item, sep, info } = m;
    info(tr`Real position ${range}`);
    item('fa-pen-to-square', escapeHtml(tr`Edit this group`), () => startEditing(g));
    item('fa-folder-plus', escapeHtml(tr`New group inside`), () => createGroup(g.id));
    item('fa-palette', escapeHtml(tr`Change color`), () => pickColor(g, anchor));
    item(g.exclusive ? 'fa-toggle-on' : 'fa-toggle-off', escapeHtml(tr`Only one on at a time`), () => setExclusive(g, !g.exclusive));
    setMenuItems(m, g);
    sep();
    item('fa-arrow-up', escapeHtml(tr`Move group up`), () => stepGroup(g, -1));
    item('fa-arrow-down', escapeHtml(tr`Move group down`), () => stepGroup(g, 1));
    sep();
    item('fa-trash-can', escapeHtml(tr`Ungroup`), () => deleteGroup(g), 'etk-pg-menu-danger');
    placeMenu(menu, anchor);
}

function placeMenu(menu, anchor) {
    document.body.append(menu);
    menuAnchor = anchor;
    const r = anchor.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    const x = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw));
    // 단추 바로 아래, 안 들어가면 바로 위 — 둘 다 모자라면 넓은 쪽에 붙이고 메뉴 안에서 스크롤 (화면 맨 위로 튀지 않게)
    const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
    const down = mh <= below || (mh > above && below >= above);
    if (mh > (down ? below : above)) { menu.style.maxHeight = (down ? below : above) + 'px'; menu.style.overflowY = 'auto'; }
    const y = down ? r.bottom + 4 : r.top - 4 - Math.min(mh, above);
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    setTimeout(() => document.addEventListener('pointerdown', onMenuOutside, true), 0);
}

/** Small menu for the toolbar's ⋯ button: export / import */
function openToolsMenu(anchor) {
    if (toggleSameMenu(anchor)) return;
    const m = makeMenu();
    const { menu, sep, info } = m;
    const item = (icon, label, fn) => m.item(icon, escapeHtml(label), fn);   // 이 메뉴의 이름은 모두 글(HTML 아님)
    info(presetKey());
    item('fa-wand-magic-sparkles', tr`Auto-group`, autoGroup);
    sep(tr`Group placement`);
    for (const [val, label] of [['real', tr`By real prompt order`], ['custom', tr`My own order (view only)`]]) {
        item((settings().layout || 'real') === val ? 'fa-check' : 'fa-blank', label, () => { settings().layout = val; saveSettingsDebounced(); apply(); });
    }
    sep(tr`Group colors`);
    for (const [val, label] of [['dot', tr`Dot`], ['bar', tr`Color bar`], ['none', tr`None`]]) {
        item((settings().colorStyle || 'dot') === val ? 'fa-check' : 'fa-blank', label, () => { settings().colorStyle = val; saveSettingsDebounced(); apply(); });
    }
    sep();
    item('fa-file-export', tr`Export groups`, exportGroups);
    item('fa-file-import', tr`Import groups`, importGroups);
    item('fa-code-branch', tr`Bring groups from another preset`, importFromPreset);
    if (readBoxGroups()) item('fa-box-open', tr`Bring groups from 柏宝箱 (BaiBai Box)`, importFromBox);
    if (presetData().groups.length) {
        sep();
        item('fa-folder-minus', tr`Ungroup all`, ungroupAll);
        menu.lastElementChild.classList.add('etk-pg-menu-danger');
    }
    placeMenu(menu, anchor);
}

/** 자동 그룹: 계획을 그룹 편집기에 채워 보여 줌 (고친 뒤 만들기) */
async function autoGroup() {
    return openGroupEditor({ auto: true });
}

/** 이 프리셋의 그룹을 모두 풀기 (토글은 그대로) — 알림에서 되돌리기 */
async function ungroupAll() {
    const data = presetData();
    if (!data.groups.length) return;
    const ok = await callGenericPopup(escapeHtml(tr`Ungroup all ${data.groups.length} groups of this preset? The toggles themselves are not changed.`), POPUP_TYPE.CONFIRM);
    if (!ok) return;
    const snap = takeSnap();
    data.groups = [];
    save();
    apply();
    offerRestore(snap, tr`All groups were ungrouped.`);
}

function exportGroups() {
    // 토글 이름도 같이 — 프리셋 새 버전에서 id 가 바뀌어도 이름으로 찾게
    const names = Object.fromEntries((promptManager?.serviceSettings?.prompts || []).map(p => [p.identifier, p.name || '']));
    const data = { type: 'prompt-folders', version: 2, preset: presetKey(), groups: presetData().groups, names };
    const safe = presetKey().replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
    download(JSON.stringify(data, null, 2), `prompt-folders - ${safe}.json`, 'application/json');
}

function importGroups() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        let json;
        try {
            json = JSON.parse(await getFileText(file));
            const groups = Array.isArray(json) ? json : json?.groups;
            if (!Array.isArray(groups) || !groups.every(g => g && typeof g.name === 'string' && Array.isArray(g.members))) throw new Error('not a groups file');
            await openGroupEditor({ sources: [{ key: json.preset || file.name, label: json.preset || file.name, load: () => ({ groups, names: json.names || {} }) }] });
        } catch (err) {
            console.warn(LOG, 'import failed', err);
            toastr.error(tr`This file is not a Prompt Folders export.`, tr`Prompt Folders`);
        }
    });
    input.click();
}

// 프리셋 이름에서 버전 숫자를 뺀 줄기: 같은 프리셋의 다른 버전끼리 같음
const presetStem = s => nfcName(s).toLowerCase().replace(/[\s_\-.]*v?\d+(?:\.\d+)*\s*$/i, '').replace(/[\d.]+/g, '').trim();

// ---------- 기본 제공 그룹 (bundled-groups.json: 토글이 많은 프리셋 몇 개에 맞춰 둔 그룹 · 토글 이름, 프롬프트 본문은 없음) ----------
// 파일은 처음 필요할 때 한 번만 받아 둠. 못 받으면 빈 목록으로 두고 다시 묻지 않음
let bundleLoad = null, bundleList = null;
function loadBundle() {
    bundleLoad ||= fetch(new URL('bundled-groups.json', import.meta.url))
        .then(r => (r.ok ? r.json() : null))
        .then(j => (Array.isArray(j?.presets) ? j.presets : []))
        .catch(() => [])
        .then(list => { bundleList = list.map(b => ({ ...b, stem: presetStem(b.preset) })); return bundleList; });
    return bundleLoad;
}
/** 이 프리셋에 맞는 기본 그룹: 이름이 같은 것, 없으면 버전만 다른 것 */
function bundleFor(name) {
    if (!bundleList?.length) return null;
    const n = nfcName(name), stem = presetStem(name);
    const exact = bundleList.find(b => nfcName(b.preset) === n);
    if (exact || !stem) return exact || null;
    // 같은 계열이 여럿이면 버전이 더 새 것
    return bundleList.filter(b => b.stem === stem).sort((x, y) => y.preset.localeCompare(x.preset, undefined, { numeric: true }))[0] || null;
}
const bundleSource = b => ({ key: '\u0000bundle', label: `${b.preset} (${tr`${b.groups.length} groups`})`, bundled: true, load: () => ({ groups: b.groups, names: b.names || {} }) });
// 기본 그룹을 가져오면 그룹 id 가 그대로 남음 → 기본 그룹 id 가 다 있으면 이미 쓰는 중
const usesBundle = (groups, b) => { const ids = new Set(groups.map(g => g.id)); return b.groups.every(g => ids.has(g.id)); };
const bundlePicked = key => !!settings().bundlePick?.[key];
function pickBundle(key, how) {
    (settings().bundlePick ||= {})[key] = how;
    saveSettingsDebounced();
    document.querySelectorAll(`#${CONTAINER_ID} .etk-pg-offer`).forEach(el => el.remove());
}
async function useBundle(b) {
    const key = presetKey();
    const before = JSON.stringify(presetData().groups);
    // 바로 덮지 않고 가져오기 창으로: 맞춘 결과를 보고 고친 뒤 가져옴(가져오면 알림의 '되돌리기'로 예전 그룹으로)
    await openGroupEditor({ sources: [bundleSource(b)] });
    if (presetKey() === key && JSON.stringify(presetData().groups) !== before) pickBundle(key, 'bundled');
}
/** 프롬프트 목록 위 한 줄: 이 프리셋에 맞춘 기본 그룹이 있고, 아직 고르지 않았을 때만 */
function renderOffer(list) {
    const key = presetKey();
    if (bundlePicked(key)) return;
    if (!bundleList) {
        loadBundle().then(() => { const cur = document.getElementById(LIST_ID); if (live && cur && presetKey() === key) renderOffer(cur); });
        return;
    }
    const b = bundleFor(key);
    const groups = presetData().groups;
    if (!b || usesBundle(groups, b)) return;
    list.parentElement.querySelectorAll(':scope > .etk-pg-offer').forEach(el => el.remove());
    const box = document.createElement('div');
    box.className = 'etk-pg-offer';
    box.innerHTML = `<i class="fa-solid fa-layer-group etk-pg-offer-icon" aria-hidden="true"></i>
        <span class="etk-pg-offer-text">${escapeHtml(tr`Ready-made groups for this preset: ${b.groups.length}`)}</span>
        <button type="button" class="menu_button etk-pg-offer-use">${escapeHtml(tr`Preview`)}</button>
        <button type="button" class="etk-pg-offer-keep" aria-label="${escapeHtml(groups.length ? tr`Keep my groups` : tr`No thanks`)}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`;
    box.querySelector('.etk-pg-offer-use').addEventListener('click', () => useBundle(b));
    box.querySelector('.etk-pg-offer-keep').addEventListener('click', () => pickBundle(key, groups.length ? 'mine' : 'none'));
    list.before(box);
}

/** 다른 프리셋(예: 예전 버전)의 그룹을 지금 프리셋으로 — 이름이 비슷한 프리셋이 먼저 */
async function importFromPreset() {
    const here = presetKey();
    const stem = presetStem;
    // 프리셋 파일에만 있는 그룹(settings 에 사본이 없는 것)도 모음
    const found = new Map();
    let names = [];
    try { const n = getPresetManager('openai')?.getPresetList()?.preset_names; names = n ? (Array.isArray(n) ? n : Object.keys(n)) : []; } catch { names = []; }
    const index = presetIndex();
    for (const k of names) { const g = fileGroups(k, index); if (Array.isArray(g) && g.length) found.set(k, g); }
    for (const k of presetKeys()) { const g = settings().presets[k]?.groups; if (g?.length && !found.has(k)) found.set(k, g); }
    const groupsOf = k => settings().presets[k]?.groups?.length ? settings().presets[k].groups : found.get(k);
    const list = [...found].filter(([k]) => nfcName(k) !== nfcName(here))
        .map(([k]) => ({ k, n: groupsOf(k).length, near: stem(k) && stem(k) === stem(here) }))
        .sort((a, b) => (b.near - a.near) || (a.near ? b.k.localeCompare(a.k, undefined, { numeric: true }) : a.k.localeCompare(b.k)));   // 같은 이름 프리셋은 최신 버전 먼저
    const box = readBoxGroups();
    await loadBundle();
    const bundled = bundleFor(here);
    if (!list.length && !box && !bundled) return toastr.info(tr`No other preset has groups yet.`, tr`Prompt Folders`);
    const namesOf = from => { try { return Object.fromEntries((getPresetManager('openai')?.getCompletionPresetByName(from)?.prompts || []).map(p => [p.identifier, p.name || ''])); } catch { return {}; } };   // 없으면 id 로만
    // 맨 위에 기본 제공 그룹, 그다음 이 프리셋 파일에 다른 그룹 도구가 적어 둔 그룹
    await openGroupEditor({ sources: [...(bundled ? [bundleSource(bundled)] : []), ...(box ? [boxSource(box)] : []), ...list.map(x => ({ key: x.k, label: `${x.k} — ${tr`${x.n} groups`}`, near: x.near, load: () => ({ groups: groupsOf(x.k), names: namesOf(x.k) }) }))] });
}

/** 그룹 색 고르기: 서로 어울리는 견본 10개 + 자동(이모지·차례) + 직접 고르기 */
function pickColor(g, anchor) {
    closeGroupMenu();
    const { menu } = makeMenu('etk-pg-swatch-menu');
    const set = color => {
        if (color) g.color = color; else delete g.color;
        closeGroupMenu();
        save();
        apply();
    };
    const tree = makeTree(presetData().groups);
    const auto = (() => { const c = g.color; delete g.color; const v = groupColor(g, tree.indexOf(g), tree); if (c) g.color = c; return v; })();
    menu.innerHTML = `
        <div class="etk-pg-menu-info">${escapeHtml(tr`Group color`)}</div>
        <div class="etk-pg-swatches" role="radiogroup">
            ${COLORS.map(c => `<button type="button" class="etk-pg-swatch${g.color === c ? ' etk-pg-swatch-on' : ''}" style="--sw:${c}" data-c="${c}" role="radio" aria-checked="${g.color === c}" aria-label="${c}"></button>`).join('')}
        </div>
        <div class="etk-pg-menu-item etk-pg-sw-auto"><span class="etk-pg-swatch etk-pg-swatch-mini${g.color ? '' : ' etk-pg-swatch-on'}" style="--sw:${auto}"></span><span>${escapeHtml(tr`Automatic (from the emoji)`)}</span></div>
        <div class="etk-pg-menu-item etk-pg-sw-custom"><i class="fa-solid fa-eye-dropper"></i><span>${escapeHtml(tr`Custom color…`)}</span></div>`;
    menu.querySelectorAll('.etk-pg-swatches .etk-pg-swatch').forEach(b => b.addEventListener('click', () => set(b.dataset.c)));
    menu.querySelector('.etk-pg-sw-auto').addEventListener('click', () => set(null));
    menu.querySelector('.etk-pg-sw-custom').addEventListener('click', () => {
        const input = document.createElement('input');
        input.type = 'color';
        input.className = 'etk-pg-color-input';
        input.value = /^#[0-9a-f]{6}$/i.test(g.color || auto) ? (g.color || auto) : '#8c93a3';
        document.body.append(input);
        input.addEventListener('change', () => { input.remove(); set(input.value); });
        input.addEventListener('blur', () => setTimeout(() => input.remove(), 0));
        input.click();
    });
    placeMenu(menu, anchor);
}

/** 진짜 줄을 그룹 안으로 옮김 — 복사본을 두면 숨긴 원래 줄을 테마가 다시 보이게 할 때 목록이 두 번 나오고,
 *  다른 확장이 줄에 붙인 표시 · 단추도 복사본엔 없었음. 실제 순서(prompt_order)는 그대로, 화면 배치만 바뀜(restoreRows 가 되돌림) */
function takeRow(row) {
    row.classList.add('etk-pg-clone');
    row.dataset.etkPgId = row.dataset.pmIdentifier;
    return row;
}

// ---------------- 동작 ----------------

// ---------------- 하나만 켜기 그룹 ----------------
// 그룹(하위 포함) 안에서 토글 하나를 켜면 나머지는 자동으로 끔. 언어·시점처럼 ‘택1’인 묶음용.


/** 지금 켜짐 상태를 기억 — 다음에 목록을 다시 그릴 때 ‘밖에서 새로 켠 것’을 가려내려고 */
let lastOn = null;
function rememberOn() { lastOn = { key: presetKey(), map: liveOn() }; }

function enforceExclusive(before, keepId = null, quiet = false) {
    const pm = promptManager;
    if (!pm?.activeCharacter) return 0;
    const data = presetData();
    const ex = data.groups.filter(g => g.exclusive);
    if (!ex.length) return 0;
    const tree = makeTree(data.groups);
    const order = currentOrder();
    const turnedOn = keepId ? [keepId] : order.filter(e => e.enabled && !before.has(e.identifier)).map(e => e.identifier);
    let changed = 0;
    for (const id of turnedOn) {
        // 한꺼번에 여러 개가 새로 켜졌으면 앞에서 남긴 것을 뒤의 것이 다시 끄지 않게
        if (!keepId && !order.find(e => e.identifier === id)?.enabled) continue;
        for (const g of ex) {
            const items = new Set(tree.allItems(g));
            if (!items.has(id)) continue;
            for (const e of order) if (e.enabled && e.identifier !== id && items.has(e.identifier)) { e.enabled = false; changed++; }
        }
    }
    if (changed) { if (quiet) { promptManager?.saveServiceSettings(); paintStates(); rememberOn(); } else commitToggles(); }
    return changed;
}

// 프롬프트 목록의 토글 단추(그룹 안으로 옮긴 줄 포함): 실리태번 처리(토큰 세기 → 목록 전체 다시 그리기)를 거치지 않고 바로 바꿈.
// 문서에 캡처로 단다(hookDocument)
function onToggleClick(e) {
    const btn = live && e.target.closest?.('.prompt-manager-toggle-action');
    if (!btn || !btn.closest(`#${LIST_ID}`)) return;
    const row = btn.closest('li');
    const id = row?.dataset.pmIdentifier || row?.dataset.etkPgId;
    const pm = promptManager;
    const prompt = id && pm?.getPromptById(id);
    const entry = prompt && pm.activeCharacter && pm.getPromptOrderEntry(pm.activeCharacter, id);
    if (!entry || !pm.isPromptToggleAllowed(prompt)) return;   // 모르는 줄은 실리태번에 맡김
    e.preventDefault();
    e.stopPropagation();
    if (suppressClick) return;   // 끌기를 막 끝낸 클릭
    const snap = takeSnap();
    entry.enabled = !entry.enabled;
    commitToggles([id]);
    // 택1 그룹: 켠 토글 말고 같은 그룹의 다른 토글은 끔
    if (entry.enabled) { const off = enforceExclusive(new Set(), id); if (off) offerRestore(snap, tr`Pick-one group: turned off ${off} other toggles.`); }
}

function setExclusive(g, on) {
    const snap = takeSnap();   // 되돌리기용
    const order = currentOrder();
    const items = new Set(makeTree(presetData().groups).allItems(g));
    g.exclusive = on || undefined;
    if (!g.exclusive) delete g.exclusive;
    save();
    let off = 0;
    if (on) {
        // 이미 여러 개가 켜져 있으면 실제 순서에서 첫 번째만 남김
        const first = order.find(e => e.enabled && items.has(e.identifier));
        if (first) off = enforceExclusive(new Set(), first.identifier);
    }
    apply();
    const msg = on ? (off ? tr`"${g.name}" is now pick-one. Turned off ${off} other toggles.` : tr`"${g.name}" is now pick-one.`) : tr`"${g.name}" is no longer pick-one.`;
    if (off) offerRestore(snap, msg);   // 다른 토글을 껐을 때만(그 밖엔 ‘택1’을 다시 누르면 됨)
    else toastr.success(escapeHtml(msg), tr`Prompt Folders`);
}

function restoreSnap(snap) {
    if (presetKey() !== snap.key) return toastr.warning(tr`The preset has changed, so this can't be undone.`, tr`Prompt Folders`);
    const pm = promptManager;
    // 켬/끔만 바뀐 경우(그룹 스위치 · 택1 · 토글)는 토글 누를 때와 같은 길로 그 자리에서만 되돌림 — 목록 전체를 다시 그리면 되돌리기가 스위치를 다시 누르는 것보다 느렸음
    const cur = currentOrder();
    if (snap.order && cur.length === snap.order.length && cur.every((x, i) => x.identifier === snap.order[i].identifier)
        && JSON.stringify(snap.groups) === JSON.stringify(presetData().groups)) {
        const changed = [];
        cur.forEach((x, i) => { const want = !!snap.order[i].enabled; if (!!x.enabled !== want) { x.enabled = want; changed.push(x.identifier); } });
        if (changed.length) commitToggles(changed);
        toastr.info(tr`Undone.`, tr`Prompt Folders`);
        return;
    }
    if (snap.order && pm?.activeCharacter) {
        writeOrder(snap.order.map(e => ({ ...e })));
        rememberOn();
    }
    settings().presets[snap.key] = { ...(settings().presets[snap.key] || {}), groups: structuredClone(snap.groups) };
    save();
    pm?.render?.();
    apply();
    toastr.info(tr`Undone.`, tr`Prompt Folders`);
}

/** 바꾼 뒤 알림 — 누르면 snap 으로 되돌림 */
function offerRestore(snap, message) {
    // 알림 띄우기가 테마 · 확장에 따라 0.1~0.3초 걸려서, 바뀐 화면을 먼저 그린 다음에 띄움
    const show = () => toastr.success(`${escapeHtml(message)} <u>${escapeHtml(tr`Undo`)}</u>`, tr`Prompt Folders`, {
        escapeHtml: false, timeOut: 10000, extendedTimeOut: 4000,
        onclick: () => restoreSnap(snap),
    });
    // (화면을 안 그리는 때 — 숨긴 탭 등 — 에도 뜨게 0.2초 뒤 한 번 더 시도, 알림은 한 번만)
    let shown = false;
    const once = () => { if (!shown) { shown = true; show(); } };
    requestAnimationFrame(() => setTimeout(once, 0));
    setTimeout(once, 200);
}

function setAllCollapsed(collapsed) {
    const groups = presetData().groups;
    groups.forEach(g => { g.collapsed = collapsed; });
    rememberFolds(groups);
    apply();
}

function toggleAll(ids, target) {
    const pm = promptManager;
    if (!pm || !pm.activeCharacter) return;
    const before = liveOn();
    const counts = pm.tokenHandler?.getCounts?.() ?? {};
    ids.forEach(id => {
        const prompt = pm.getPromptById(id);
        if (!prompt || !pm.isPromptToggleAllowed(prompt)) return;
        const entry = pm.getPromptOrderEntry(pm.activeCharacter, id);
        if (!entry) return;
        entry.enabled = target;
        counts[id] = null;
    });
    // 바깥 그룹을 통째로 켜면 안의 택1 그룹도 다 켜졌음 → 택1 그룹마다 하나만 (원래 켜져 있던 것, 없으면 실제 순서 첫 번째)
    if (target) keepOnePerExclusive(new Set(ids), before);
    commitToggles();
}

/** 택1 그룹에서 켜진 게 여럿이면 하나만 남김 — 바깥 그룹부터(안 그룹은 바깥에서 남긴 것을 따름) */
function keepOnePerExclusive(touched, before) {
    const data = presetData(), tree = makeTree(data.groups);
    const order = currentOrder();
    const depth = g => { let d = 0; for (let p = tree.parentOf(g); p && d < 50; p = tree.parentOf(p)) d++; return d; };
    let off = 0;
    for (const g of data.groups.filter(x => x.exclusive).sort((a, b) => depth(a) - depth(b))) {
        const items = new Set(tree.allItems(g));
        if (![...items].some(id => touched.has(id))) continue;
        const on = order.filter(e => e.enabled && items.has(e.identifier));
        if (on.length < 2) continue;
        const keep = on.find(e => before.get(e.identifier)) || on[0];
        on.forEach(e => { if (e !== keep) { e.enabled = false; off++; } });
    }
    return off;
}

function createGroup(parentId = null) {
    return openGroupEditor({ addNew: true, newParent: parentId });
}

// ‘이 그룹 편집’: 큰 그룹 편집기를 그 그룹(과 안의 그룹)만 보이게 줄여서 — 생김새 · 다루는 법이 같음
function startEditing(g) {
    return openGroupEditor({ focusId: g.id, scopeId: g.id });
}

async function deleteGroup(g) {
    const data = presetData();
    const ok = await callGenericPopup(`${escapeHtml(tr`Ungroup "${g.name}"?`)}<br><small>${escapeHtml(ungroupNote(g, data.groups))}</small>`, POPUP_TYPE.CONFIRM);
    if (!ok) return;
    const snap = takeSnap();
    data.groups = ungroupFrom(data.groups, g);
    save();
    apply();
    offerRestore(snap, tr`Ungrouped "${g.name}".`);
}

// ---------------- 감시 ----------------

function scheduleApply() {
    if (!live) return;
    clearTimeout(applyTimer);
    applyTimer = setTimeout(() => { apply(); syncRowMetrics(true); }, 30);
}

/** 그룹 머리 줄 높이를 테마의 프롬프트 줄(한 줄짜리) 높이에 맞춤 — 테마마다 31~51px 로 달라서 고정 34px 이면 튀었음 */
const rowWatched = new WeakSet();
let rowTimer = null;
// 마지막으로 잰 줄 모양(목록에 건 --etk-pg-* 값) — 목록을 다시 그릴 때마다 처음부터 재면(강제 배치 계산 · :has 검색) 채팅을 열 때 매번 수십 ms.
// 테마 · 폭이 바뀌면 그쪽 신호가 다시 재므로, 다시 그리기만 했을 땐 잰 값을 그대로 씀
let rowLookCache = null, rowLookSig = '';
// 줄 모양을 바꿀 수 있는 것: 테마 CSS 글 · <html> 의 테마 변수(색 · 글꼴 · 크기). 채팅을 열 때도 <html> style 이 바뀌는데(배경 등) 그건 줄 모양과 상관없음
function lookSig() {
    const css = document.getElementById('custom-style')?.textContent || '';
    const st = document.documentElement.style;
    const vars = [...st].filter(k => /^--(SmartTheme|main|font|blur|shadow)|font/i.test(k)).map(k => k + ':' + st.getPropertyValue(k)).join(';');
    return css.length + '|' + css.slice(0, 200) + css.slice(-200) + '|' + vars;
}
// 잰 값은 브라우저 저장소에도 둠 — 메모리에만 두면 새로고침할 때마다 창을 처음 열며 화면 전체 계산을 한 번 치렀음.
// 휴대폰 폭에선 테마가 줄 모양을 따로 정할 수 있어서 폭 구분도 같이 맞춤
const LOOK_KEY = 'promptFolders.rowLook.breeze.v2';   // 잰 값을 고르는 기준이 예전 저장분과 달라(안 보이는 토글 값을 뺌) 열쇠를 따로 둔다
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
/** 테마 · 패널 신호에서 부름: 줄 모양을 바꿀 것이 그대로면 잰 값을 그대로 둠 */
function syncRowMetricsIfChanged() {
    if (!live) return;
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
        // 폭이 바뀔 때(테마 · 패널 크기)만 다시 잼 — 그룹을 열고 닫아 높이만 바뀔 때 다시 재면
        // 새로 보이는 줄 때문에 값이 1px 오가며 위 그룹 머리들이 한 박자 늦게 움직였음(‘뚜둑’)
        let lastW = -1, first = true;
        new ResizeObserver(([e]) => {
            const w = Math.round(e.contentRect.width);
            // 처음 붙일 때 오는 신호: 실리태번이 목록을 새로 만든 것뿐이면(잰 값이 있으면) 다시 재지 않음
            if (first) { first = false; if (reuse && rowLookCache) { lastW = w; return; } }
            if (w === lastW && list.style.getPropertyValue('--etk-pg-row-h')) return;
            // 닫혀 있던 창이 열린 것(폭 0 → 생김)은 크기가 바뀐 게 아님 — 잰 값(저장해 둔 것 포함)이 지금 테마와 맞으면 그대로 씀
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

// 테마가 프롬프트 줄을 상자(테두리 · 바탕 · 둥근 모서리)로 그리면 그룹 머리도 같은 상자로 — 안쪽 줄만 테마를 따르고 그룹 머리는 맨글로 보였음
function syncRowLook(list) {
    // 켜진 줄만 칠하는 테마(켜짐 표시)도 있어서, 켜진 줄 · 꺼진 줄에 같이 있는 모양만 따름 — 그룹 머리가 ‘켜진 토글’처럼 보이지 않게
    // 보이는 줄이 없으면(그룹이 다 접힘) 접힌 그룹 안 줄로 — 숨겨져 있어도 테마 색 · 테두리 값은 같음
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
    // 읽기를 모두 끝낸 뒤 바뀐 값만 한 번에 씀 — 읽기 · 쓰기를 번갈아 하면 쓸 때마다 화면 배치를 처음부터 다시 계산해서
    // 긴 채팅이 열려 있을 때 토글 하나 누를 때마다 1초 넘게 멈췄음
    const vals = new Map();
    const set = (k, v) => vals.set(k, v);
    set('--etk-pg-row-border', boxed ? `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}` : null);
    set('--etk-pg-row-radius', boxed || filled ? c.borderTopLeftRadius : null);
    set('--etk-pg-row-bg', filled ? c.backgroundColor : null);
    set('--etk-pg-row-shadow', (boxed || filled) && c.boxShadow !== 'none' ? c.boxShadow : null);
    set('--etk-pg-row-gap', boxed || filled ? c.marginBottom : null);
    // 그룹 스위치 · ⋮ 도 그 테마의 토글 줄 아이콘(스위치 · 연필)과 같은 색 · 옅기 · 크기 · 그림자로 — 그룹 아이콘만 진하고 또렷했음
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
    // 꺼진 토글 줄의 흐림(이름 색 · 줄 · 이름 칸 옅기) — 다 꺼진 그룹 머리에 같은 흐림
    // 테마가 꺼진 줄을 켜진 줄과 다르게(흐리게) 그릴 때만 — 같으면 그룹도 그대로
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

// ---------------- 프롬프트 목록 칸 지켜보기 ----------------
// #completion_prompt_manager 하나를 관찰자 하나로 보고 바뀐 기록을 듣는 쪽마다 나눠 준다:
// 그룹 다시 입히기 · 도구 줄 지키기(onBoxChange), 다른 코드가 목록을 맡았나 보기(../features/prompt_groups.js).
// 같은 칸에 관찰자를 따로 셋 달면 실리태번이 목록을 다시 그릴 때마다 같은 기록 수천 개가 세 번 만들어졌음.
// 듣는 쪽 fn(records, own): own 이 참이면 apply 가 줄을 옮기며 생긴 기록(apply 끝에서 거둔 것)
const boxListeners = new Set();
let boxWatch = null, unwatchOwn = null;
function deliverBox(records, own) { for (const fn of boxListeners) fn(records, own); }
/** 목록 칸이 바뀔 때마다 fn 을 부른다. 칸이 아직 없으면 null(나중에 다시 부르면 됨), 달았으면 떼는 함수 */
export function watchBox(fn) {
    const box = document.getElementById(CONTAINER_ID);
    if (!box) return null;
    if (!boxWatch) {
        boxWatch = new MutationObserver(records => deliverBox(records, false));
        boxWatch.observe(box, { childList: true, subtree: true });
    }
    boxListeners.add(fn);
    return () => {
        boxListeners.delete(fn);
        if (boxListeners.size) return;
        boxWatch?.disconnect();
        boxWatch = null;
    };
}
/** apply 가 줄을 옮긴 기록: 우리 쪽(다시 입히기 · 도구 줄 지키기)은 제가 한 일이라 버리고, 바깥 듣는 쪽엔 그대로 넘김 */
function dropOwnRecords() {
    const records = boxWatch?.takeRecords();
    if (records?.length) deliverBox(records, true);
}
// 목록 밖(다른 확장이 목록 위에 붙이는 줄 등)의 변화는 무시: 서로 다시 그리며 끝없이 도는 것을 막음
const OWN_NODE_CLASSES = ['etk-pg-group', 'etk-pg-toolbar', 'etk-pg-offer', 'etk-pg-end-zone', 'ui-sortable-placeholder', 'cpm-bar', 'etk-pg-empty'];
function onBoxChange(records, own) {
    if (own) return;
    // 실리태번이 목록을 다시 그렸거나 줄 순서가 바뀐 경우에만 다시 적용
    const ours = n => OWN_NODE_CLASSES.some(c => n.classList?.contains(c));
    const relevant = records.some(m => [...m.addedNodes, ...m.removedNodes].some(n =>
        n.nodeType === 1 && (m.target.id === LIST_ID || n.id === LIST_ID || n.tagName === 'LI' || n.querySelector?.(`#${LIST_ID}`)) && !ours(n)));
    if (relevant) scheduleApply();
    guardBar(records);
}

let lookWatches = [];
const onPresetChanged = () => { scheduleApply(); setTimeout(syncToPreset, 500); };
// 테마가 바뀌면 바로 한 번, 0.3초 뒤 한 번 더(다른 확장이 테마를 보고 붙이는 손질은 그 뒤에 들어옴)
// 테마를 바꾸면 <html> style 변수가 수십 번 따로 바뀌어 신호도 수십 번 옴 → 매번 재면(강제 배치 계산) 전환이 버벅였음. 몰아서 잼
const THEME_SOON_MS = 50, THEME_LATE_MS = 300;
let soonSync = 0, lateSync = 0;
const resync = () => { clearTimeout(soonSync); soonSync = setTimeout(syncRowMetricsIfChanged, THEME_SOON_MS); clearTimeout(lateSync); lateSync = setTimeout(syncRowMetricsIfChanged, THEME_LATE_MS); };

// 프롬프트 창을 열거나 탭을 바꾼 뒤 다시 재는 때: 창이 펼쳐지는 움직임 중간에 한 번, 끝난 뒤 한 번
const PANEL_SOON_MS = 150, PANEL_LATE_MS = 600;
function onPanelClick(e) {
    if (!live) return;
    // 프롬프트 창(왼쪽 패널)을 열거나 탭을 바꿀 때도 다시 잼: 테마를 바꿀 땐 창이 닫혀 있어 잴 줄이 없을 수 있음
    if (e.target?.closest?.('#ai-config-button .drawer-toggle, #left-nav-panel .openai-tab-buttons')) {
        setTimeout(syncRowMetricsIfChanged, PANEL_SOON_MS);
        setTimeout(syncRowMetricsIfChanged, PANEL_LATE_MS);
    } else if (e.target?.closest?.('.etk-pg-group-head')) {
        // 그룹을 열고 닫을 땐 이미 잰 값을 그대로(다시 재면 위 그룹 머리들이 1px씩 늦게 움직임). 아직 못 쟀을 때만
        const list = document.getElementById(LIST_ID);
        if (list && !list.style.getPropertyValue('--etk-pg-row-h')) setTimeout(syncRowMetrics, PANEL_SOON_MS);
    }
}

function watchLook() {
    const themeCss = document.getElementById('custom-style');
    const watch = (el, opts) => { const o = new MutationObserver(resync); o.observe(el, opts); lookWatches.push(o); };
    if (themeCss) watch(themeCss, { childList: true, characterData: true, subtree: true });
    // 테마 글자 · 바탕색(실리태번이 <html> style 에 넣는 변수)은 테마 CSS 와 따로 바뀜 → 그때도
    watch(document.documentElement, { attributes: true, attributeFilter: ['style'] });
}

// 문서에 다는 듣기(토글 누름 · 줄 끌기 · 프롬프트 창 열기): 켤 때 달고 끌 때 뗀다. 이름 붙인 함수라 같은 것이 두 번 붙지 않음
const DOC_LISTENERS = [
    ['click', onToggleClick, true],
    ['pointermove', onDragMove, { passive: false }],
    ['pointerup', onDragEnd, false],
    ['pointercancel', onDragCancel, false],
    ['click', onPanelClick, true],
];
function hookDocument(on) {
    for (const [type, fn, opts] of DOC_LISTENERS) {
        if (on) document.addEventListener(type, fn, opts);
        else document.removeEventListener(type, fn, opts === true);   // 뗄 때는 캡처 여부만 맞으면 됨
    }
}

const STYLE_ID = 'etk-pg-style';
function loadStyle() {
    if (document.getElementById(STYLE_ID)) return;
    document.head.append(Object.assign(document.createElement('link'), { id: STYLE_ID, rel: 'stylesheet', href: new URL('./style.css', import.meta.url).href }));
}

let koReady = null;

/** 켜기: 글 사전 · 모양을 읽고 프롬프트 목록에 그룹을 입힌다 */
export async function start() {
    if (live) return;
    live = true;
    loadStyle();
    await (koReady ||= loadKo());
    if (!live) return;
    // 프롬프트 목록 칸이 없으면(실리태번 화면이 다른 판) 켠 것으로 남기지 않는다: 남기면 다음 start() 가 바로 돌아가 다시 켤 수 없음
    if (!document.getElementById(CONTAINER_ID)) {
        live = false;
        document.getElementById(STYLE_ID)?.remove();
        return;
    }
    settings();
    hookDocument(true);
    // 다른 프리셋을 고르면 그 프리셋의 그룹으로 다시 그림
    const { eventSource, event_types } = SillyTavern.getContext();
    eventSource.on(event_types.OAI_PRESET_CHANGED_AFTER, onPresetChanged);
    pruneSettings();
    unwatchOwn = watchBox(onBoxChange);
    apply();
    syncRowMetricsIfChanged();
    watchLook();
}

/** 끄기: 지켜보던 것을 놓고, 그룹 안으로 옮긴 줄을 실리태번 순서대로 되돌린다 */
export function stop() {
    if (!live) return;
    live = false;
    for (const t of [applyTimer, soonSync, lateSync, rowTimer, tokenTimer]) clearTimeout(t);
    const { eventSource, event_types } = SillyTavern.getContext();
    eventSource.removeListener(event_types.OAI_PRESET_CHANGED_AFTER, onPresetChanged);
    endDrag(false);   // 끄는 순간 끌던 줄이 있으면 떠 있는 표시를 걷음(놓기 듣기를 아래에서 떼므로)
    hookDocument(false);
    unwatchOwn?.();
    unwatchOwn = null;
    lookWatches.forEach(o => o.disconnect()); lookWatches = [];
    closeGroupMenu();
    const container = document.getElementById(CONTAINER_ID), list = document.getElementById(LIST_ID);
    if (container) cleanup(container);
    // 우리 줄에 얹혀 있던 다른 확장의 버튼은 줄과 함께 떨어졌으니 목록 위에 돌려놓는다
    for (const g of barGuests) list?.before(g.el);
    barGuests = [];
    if (list) {
        setSortable(list, true);
        for (const k of [...list.style].filter(k => k.startsWith('--etk-pg-'))) list.style.removeProperty(k);
    }
    document.body.classList.remove('etk-pg-wrap-names', 'etk-pg-dragging', 'etk-pg-color-dot', 'etk-pg-color-bar', 'etk-pg-color-none');
    document.getElementById(STYLE_ID)?.remove();
}

// ---------------- 설정 화면 ----------------

/** 확장 설정 ‘AI 지시문’: 묶음 알약(기본 + 저장한 것) · 이름 · 두 지시문 · 새로 저장 · 지우기 */
function bindPromptSets(root) {
    const box = root.querySelector('#etk_pg_promptSets');
    if (!box) return;
    const e = escapeHtml;
    const pills = box.querySelector('.etk-pg-ps-pills'), nameIn = box.querySelector('.etk-pg-ps-name'), del = box.querySelector('.etk-pg-ps-del');
    const ga = root.querySelector('#etk_pg_aiGroupRules'), tr2 = root.querySelector('#etk_pg_transRules');
    const paint = () => {
        const sets = promptSets(), cur = activeSet();
        pills.innerHTML = `<button type="button" class="etk-pg-ed-chip" role="radio" data-set="" aria-checked="${!cur}">${e(tr`Default`)}</button>`
            + BUILTIN_SETS.map(x => `<button type="button" class="etk-pg-ed-chip" role="radio" data-set="${e(x.id)}" aria-checked="${cur?.id === x.id}">${e(tr([x.name]))}</button>`).join('')
            + sets.map(x => `<button type="button" class="etk-pg-ed-chip" role="radio" data-set="${e(x.id)}" aria-checked="${cur?.id === x.id}">${e(x.name || tr`(no name)`)}</button>`).join('')
            + `<button type="button" class="etk-pg-ps-add" title="${e(tr`Save the instructions below as a new set`)}"><i class="fa-solid fa-plus"></i> ${e(tr`New instructions`)}</button>`;
        const fixed = !cur || !!cur.builtin;   // 기본 · 기본으로 들어 있는 묶음은 읽기만(‘새 지시문’으로 복사해 고침)
        box.classList.toggle('etk-pg-ps-default', fixed);
        nameIn.value = fixed ? '' : (cur.name || '');
        ga.value = cur ? (cur.group || AI_GROUP_RULES) : AI_GROUP_RULES;
        tr2.value = cur ? (cur.trans || TRANS_RULES) : TRANS_RULES;
        ga.readOnly = tr2.readOnly = fixed;
        nameIn.closest('.etk-pg-ps-namerow').hidden = fixed;
    };
    pills.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if (!b) return;
        if (b.classList.contains('etk-pg-ps-add')) {
            const sets = promptSets();
            const x = { id: newId(), name: tr`Instructions ${sets.length + 1}`, group: ga.value.trim() || AI_GROUP_RULES, trans: tr2.value.trim() || TRANS_RULES, ...(activeSet()?.subEmoji ? { subEmoji: true } : {}) };
            sets.push(x);
            settings().promptSet = x.id;
        } else settings().promptSet = b.dataset.set || '';
        saveSettingsDebounced();
        paint();
        if (b.classList.contains('etk-pg-ps-add')) nameIn.select();
    });
    nameIn.addEventListener('input', () => { const cur = activeSet(); if (!cur || cur.builtin) return; cur.name = nameIn.value; saveSettingsDebounced(); pills.querySelector(`[data-set="${CSS.escape(cur.id)}"]`).textContent = cur.name || tr`(no name)`; });
    ga.addEventListener('input', () => { const cur = activeSet(); if (cur && !cur.builtin) { cur.group = ga.value; saveSettingsDebounced(); } });
    tr2.addEventListener('input', () => { const cur = activeSet(); if (cur && !cur.builtin) { cur.trans = tr2.value; saveSettingsDebounced(); } });
    box.querySelectorAll('[data-etk-pg-reset]').forEach(b => b.addEventListener('click', () => {
        const cur = activeSet(); if (!cur || cur.builtin) return;
        if (b.dataset.etkPgReset === 'etk_pg_aiGroupRules') { cur.group = AI_GROUP_RULES; ga.value = AI_GROUP_RULES; } else { cur.trans = TRANS_RULES; tr2.value = TRANS_RULES; }
        saveSettingsDebounced();
    }));
    del.addEventListener('click', async () => {
        const cur = activeSet(); if (!cur || cur.builtin) return;
        if (!(await callGenericPopup(escapeHtml(tr`Delete the instruction set "${cur.name || tr`(no name)`}"?`), POPUP_TYPE.CONFIRM))) return;
        settings().promptSets = promptSets().filter(x => x !== cur);
        settings().promptSet = BUILTIN_SETS[0].id;
        saveSettingsDebounced();
        paint();
    });
    paint();
}

/** 설정 칸 그리기(breeze 세부 설정 안). root 는 화면에 붙어 있는 칸 */
/** 설정 칸의 '기본 그룹' 줄: 목록 위 안내를 닫았어도 여기서 다시 가져올 수 있음 */
async function fillBundleRow(root) {
    const row = root.querySelector('.etk-pg-set-bundle');
    if (!row) return;
    const list = await loadBundle();
    if (!list.length) { row.hidden = true; return; }
    const now = row.querySelector('.etk-pg-bundle-now'), use = row.querySelector('.etk-pg-bundle-use');
    const b = bundleFor(presetKey());
    // 이미 가져와 쓰는 중이면 버튼 없이 '쓰는 중'만(한 번 가져왔으면 다시 권하지 않음)
    const paint = () => {
        const inUse = !!b && usesBundle(presetData().groups, b);
        now.textContent = !b ? tr`None for the current preset.` : inUse ? tr`${b.ko || b.preset}, in use` : tr`${b.ko || b.preset}, ${b.groups.length} groups`;
        now.classList.toggle('etk-pg-bundle-none', !b);
        use.hidden = !b || inUse;
    };
    paint();
    if (b) use.addEventListener('click', async () => { await useBundle(b); paint(); });
    row.querySelector('.etk-pg-bundle-count').textContent = tr`Presets with ready-made groups: ${list.length}`;
    const names = row.querySelector('.etk-pg-bundle-names');
    names.replaceChildren(...list.map(x => { const el = document.createElement('span'); el.textContent = x.ko || x.preset; el.title = x.preset; if (x === b) el.className = 'on'; return el; }));
}

export async function fillSettings(root) {
    await (koReady ||= loadKo());
    try {
        root.innerHTML = await (await fetch(new URL('settings.html', import.meta.url))).text();
    } catch (err) {
        console.warn(LOG, '설정 칸', err);
        return;
    }
    const ly = root.querySelector('#etk_pg_layout');
    if (ly) {
        ly.value = settings().layout || 'real';
        ly.addEventListener('change', () => { settings().layout = ly.value; saveSettingsDebounced(); apply(); });
    }
    const aiHost = root.querySelector('#etk_pg_ai_host');
    if (aiHost) { aiHost.innerHTML = aiPickersHtml(); bindAiPickers(aiHost); }
    const cs = root.querySelector('#etk_pg_colorStyle');
    if (cs) {
        cs.value = settings().colorStyle || 'dot';
        cs.addEventListener('change', () => { settings().colorStyle = cs.value; saveSettingsDebounced(); apply(); });
    }
    const bp = root.querySelector('#etk_pg_barPos');
    if (bp) {
        bp.value = settings().barPos || 'auto';
        bp.addEventListener('change', () => { settings().barPos = bp.value; saveSettingsDebounced(); apply(); });
    }
    fillBundleRow(root);
    bindPromptSets(root);
    const help = root.querySelector('.etk-pg-help-intro');
    if (help) {
        help.hidden = !!settings().helpHidden;
        help.querySelector('.etk-pg-help-close')?.addEventListener('click', () => { settings().helpHidden = true; help.hidden = true; saveSettingsDebounced(); });
    }
    for (const key of ['showPos', 'wrapNames', 'syncPreset', 'showTags']) {
        const cb = root.querySelector(`#etk_pg_${key}`);
        if (!cb) continue;
        cb.checked = !!settings()[key];
        cb.addEventListener('change', () => {
            settings()[key] = cb.checked;
            saveSettingsDebounced();
            if (key === 'syncPreset' && cb.checked) syncToPreset();
            if (key === 'syncPreset' && !cb.checked) { presetKeys().forEach(k => setPersist(k, true)); saveSettingsDebounced(); }   // 파일에만 있던 그룹을 settings 로 되돌림
            apply();
        });
    }
}
