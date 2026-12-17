// 프롬프트 그룹: 프롬프트 관리자의 토글을 접고 펼치는 그룹으로 묶어 보여 준다(그룹 안에 그룹 가능).
// 그룹은 화면에서만 묶는다. prompt_order 는 줄을 끌어 옮길 때만 바뀐다.
// 저장: extension_settings.promptFolders.presets[프리셋 이름].groups, 그리고 프리셋 파일 extensions.promptFolders(프리셋을 나누면 그룹도 같이 감).
// 켜고 끄기는 ../features/prompt_groups.js 가 start() · stop() 으로, 설정 칸은 fillSettings(root) 로 부른다.
// 이 파일: 목록에 그룹 입히기, 끌기, 도구 줄, 메뉴, 세트, 택1, 되돌리기, 감시, 켜고 끄기, 설정 칸. 나머지는 core · auto-group · ai · editor 에
// 나눠 둔 파일: view.js(그리기), drag.js(끌기), row-look.js(줄 모양), toolbar.js(도구 줄), bundles.js(그룹 세트), settings-panel.js(설정 화면)
import { saveSettingsDebounced } from '../../../../../script.js';
import { promptManager } from '../../../../openai.js';
import { escapeHtml } from '../../../../utils.js';
import {
    tr, LIST_ID, currentOrder, ROW_SEL, presetKey, save, CONTAINER_ID, settings, presetData, makeTree,
    isCustomLayout, LOG, groupColor, presetKeys, syncToPreset, loadKo, pruneSettings, setPersist, appHooks,
} from './core.js';
import { aiPickersHtml, bindAiPickers } from './ai.js';
import { openGroupEditor } from './editor.js';
import { watchBox, dropOwnRecords } from '../lib/prompt-box-watch.js';
import { drag, setupFreeDrag, onDragMove, onDragEnd, onDragCancel, endDrag } from './drag.js';
import { ownRemoved, placeBar, guardBar } from './toolbar.js';
import {
    tokenTimer, buildGroup, closeGroupMenu, openToolsMenu, autoGroup, lastOn, rememberOn, enforceExclusive,
    onToggleClick, offerRestore, setAllCollapsed, createGroup,
} from './view.js';
import { renderOffer } from './bundles.js';
import { applyTimer, scheduleApply, rowTimer, syncRowMetricsIfChanged, syncRowMetrics } from './row-look.js';
import { bindPromptSets, fillBundleRow } from './settings-panel.js';

appHooks.apply = apply;
appHooks.offerRestore = offerRestore;
appHooks.isLive = () => live;

let live = false;   // 켜져 있을 때만 일한다(끈 뒤에도 목록 칸에 단 듣기는 남아서 이 값으로 막는다. 문서에 단 듣기는 stop 에서 뗀다)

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
    // 다른 확장이 우리 도구 줄에 넣어 둔 것은 챙겨 두었다가 새 줄에 같은 자리(앞 · 뒤)로 옮겨 담음: 새 줄을 만든 직후 그 확장이 다시 넣기 전에 자리를 재면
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
//   누가 복제하든 남는 형식으로 알아봄: 토글 하나만 새로 생겼고, 바로 위 토글이 그룹에 들어 있고, 내용이 그 토글과 같으면 그 그룹의 원본 바로 뒤에 넣음.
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
    const top = document.createComment('pf');   // 항목이 없는 그룹 자리(목록 맨 위): rows[0] 은 그룹 안으로 옮겨질 수 있음
    rows[0].before(top);
    topGroups.forEach(g => {
        const items = tree.allItems(g).filter(id => rowById.has(id)).sort((a, b) => pos.get(a) - pos.get(b));
        // 그룹 칸 자리는 줄을 옮기기 전에 잡음(첫 항목 바로 앞)
        const spot = !custom && items.length ? document.createComment('pf') : null;
        if (spot) rowById.get(items[0]).before(spot);
        const groupLi = buildGroup(g, ctx, 0);
        // 그룹 칸은 첫 항목 자리에: buildGroup 이 진짜 줄을 그룹 안으로 옮기므로 자리를 먼저 잡아 둠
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
        // 전체 그룹 편집은 여기 한 곳 (새 그룹은 편집기 안 ‘+ 그룹 만들기’로): 그룹이 하나도 없으면 빈 새 그룹을 만들어 둔 채로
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

// ---------------- 프롬프트 목록 칸 지켜보기 ----------------
// 관찰자 하나를 여럿이 같이 씀(../lib/prompt-box-watch.js). watchBox 는 ../features/prompt_groups.js 가 app.watchBox 로 부르므로 여기서도 내보냄
let unwatchOwn = null;
export { watchBox };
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
// 테마를 바꾸면 <html> style 변수가 수십 번 따로 바뀌어 이벤트도 수십 번 옴 → 매번 재면(강제 배치 계산) 전환이 버벅였음. 몰아서 잼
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
    // 프롬프트 목록 칸이 없으면(실리태번 화면이 다른 버전) 켠 것으로 남기지 않는다: 남기면 다음 start() 가 바로 돌아가 다시 켤 수 없음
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
