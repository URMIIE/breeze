// 프롬프트 그룹: 그룹 그리기, 토글 반영, 그룹 메뉴, 세트, 택1, 되돌리기
import * as stScript from '../../../../../script.js';   // isGenerating 은 버전마다 있을 수도 없을 수도 있어서 이름공간으로
import { saveSettingsDebounced } from '../../../../../script.js';
import { promptManager } from '../../../../openai.js';
import { POPUP_TYPE, POPUP_RESULT, callGenericPopup } from '../../../../popup.js';
import { escapeHtml, download, getFileText } from '../../../../utils.js';
import {
    tr, readBoxGroups, LIST_ID, currentOrder, ROW_SEL, presetKey, save, CONTAINER_ID, settings, presetData,
    makeTree, isCustomLayout, writeOrder, LOG, takeSnap, groupColor, hasEmo, rememberFolds, newId, COLORS,
    ungroupNote, ungroupFrom, appHooks,
} from './core.js';
import { openGroupEditor } from './editor.js';
import { drag, suppressClick, stepGroup } from './drag.js';
import { nameHtml } from './toolbar.js';
import { importFromBox, importFromPreset } from './bundles.js';

const apply = () => appHooks.apply();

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
    // 바뀐 것만 씀: 같은 값을 다시 써도 화면 다시 계산 · 다른 확장의 감시가 돌아서 (토글 하나에 머리 35개를 다 쓰면 0.2초 넘게 걸렸음)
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

/** 줄과 그룹 머리를 지금 켬/끔 상태로: 목록을 다시 그리지 않음 */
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
    // 실제 자리는 실리태번 순서로: 줄이 그룹 칸 안으로 옮겨져 있어 화면 순서는 실제 순서와 다를 수 있음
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
    // 토큰 세기는 실리태번 시험 생성을 통째로 돌려(긴 채팅이면 0.5초 넘게 멈춤): 누르기를 마친 뒤, 브라우저가 한가할 때(스크롤 중이 아닐 때) 한 번
    tokenTimer = setTimeout(() => { tokenIdle = window.requestIdleCallback ? requestIdleCallback(() => { tokenIdle = 0; recountTokens(); }, { timeout: 2000 }) : (recountTokens(), 0); }, 800);
    rememberOn();
}

/** 토큰 수만 다시 세어 숫자만 고침 (생성 중이면 실리태번에 맡김, 끝난 뒤 알아서 다시 그림) */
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

/** 그룹 칸 안: 직접 넣은 항목과 하위 그룹을 실제 위치 순서대로 (접힌 그룹도 그려 두고 CSS 로 숨김, 검색이 다시 그리지 않고 펼칠 수 있게) */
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
    // 움직임 없이 바로 열고 닫음(움직임이 더 거슬려서): 목록 전체를 다시 그리지 않는 것만 남김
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
 * 떠 있는 작은 메뉴 프레임(그룹 ⋮ · 세트 이름 · 도구 ⋯ · 색 고르기가 같이 씀).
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
// 그룹마다 켤 토글 묶음(세트)을 이름 붙여 여러 개 저장: 그룹 스위치를 켜면 고른 세트만 켜짐, 세트를 바꾸면 그 그룹 안만 그 세트로.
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

/** 세트 고르기: 그룹에 켜진 게 있으면 바로 그 세트로 바꾸고, 다 꺼져 있으면 다음에 켤 때 쓰게 고르기만 */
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
    // 고른 토글이 없는 세트는 저장하지 않음: 그런 세트를 고른 그룹은 스위치를 켜도 아무것도 켜지지 않음
    const onClosing = popup => {
        if (popup.result !== POPUP_RESULT.AFFIRMATIVE || box.querySelector('.etk-pg-set-list input:checked')) return true;
        toastr.warning(tr`Pick at least one toggle for this set to turn on.`, tr`Prompt Folders`);
        return false;
    };
    const ok = await callGenericPopup(box, POPUP_TYPE.CONFIRM, '', { okButton: tr`Save`, cancelButton: tr`Cancel`, onClosing });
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
    // 단추 바로 아래, 안 들어가면 바로 위: 둘 다 모자라면 넓은 쪽에 붙이고 메뉴 안에서 스크롤 (화면 맨 위로 튀지 않게)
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

/** 이 프리셋의 그룹을 모두 풀기 (토글은 그대로): 알림에서 되돌리기 */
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
    // 토글 이름도 같이: 프리셋 새 버전에서 id 가 바뀌어도 이름으로 찾게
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

/** 진짜 줄을 그룹 안으로 옮김: 복사본을 두면 숨긴 원래 줄을 테마가 다시 보이게 할 때 목록이 두 번 나오고,
 *  다른 확장이 줄에 붙인 표시 · 단추도 복사본엔 없었음. 실제 순서(prompt_order)는 그대로, 화면 배치만 바뀜(restoreRows 가 되돌림) */
function takeRow(row) {
    row.classList.add('etk-pg-clone');
    row.dataset.etkPgId = row.dataset.pmIdentifier;
    return row;
}

// ---------------- 동작 ----------------

// ---------------- 하나만 켜기 그룹 ----------------
// 그룹(하위 포함) 안에서 토글 하나를 켜면 나머지는 자동으로 끔. 언어·시점처럼 ‘택1’인 묶음용.


/** 지금 켜짐 상태를 기억: 다음에 목록을 다시 그릴 때 ‘밖에서 새로 켠 것’을 가려내려고 */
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
    const btn = appHooks.isLive() && e.target.closest?.('.prompt-manager-toggle-action');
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
    // 켬/끔만 바뀐 경우(그룹 스위치 · 택1 · 토글)는 토글 누를 때와 같은 길로 그 자리에서만 되돌림: 목록 전체를 다시 그리면 되돌리기가 스위치를 다시 누르는 것보다 느렸음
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

/** 바꾼 뒤 알림: 누르면 snap 으로 되돌림 */
function offerRestore(snap, message) {
    // 알림 띄우기가 테마 · 확장에 따라 0.1~0.3초 걸려서, 바뀐 화면을 먼저 그린 다음에 띄움
    const show = () => toastr.success(`${escapeHtml(message)} <u>${escapeHtml(tr`Undo`)}</u>`, tr`Prompt Folders`, {
        escapeHtml: false, timeOut: 10000, extendedTimeOut: 4000,
        onclick: () => restoreSnap(snap),
    });
    // (화면을 안 그리는 때(숨긴 탭 등)에도 뜨게 0.2초 뒤 한 번 더 시도, 알림은 한 번만)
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

/** 택1 그룹에서 켜진 게 여럿이면 하나만 남김: 바깥 그룹부터(안 그룹은 바깥에서 남긴 것을 따름) */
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

// ‘이 그룹 편집’: 큰 그룹 편집기를 그 그룹(과 안의 그룹)만 보이게 줄여서. 생김새 · 다루는 법이 같음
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

export {
    tokenTimer, buildGroup, closeGroupMenu, openToolsMenu, autoGroup, lastOn, rememberOn, enforceExclusive,
    onToggleClick, offerRestore, setAllCollapsed, createGroup,
};
