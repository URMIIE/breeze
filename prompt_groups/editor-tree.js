// 그룹 편집 창의 그룹 칸: 그룹 길, 그룹 나무 그리기, 끌어서 순서 바꾸기, 이름 고치기, 줄 끝 버튼
import { POPUP_TYPE, callGenericPopup } from '../../../../popup.js';
import { escapeHtml } from '../../../../utils.js';
import { tr, hasEmo, splitName, ungroupNote, ungroupFrom } from './core.js';

const e = escapeHtml;

/** 제목 아래 그룹 길 (ed.renderCrumbs) */
function wireCrumbs(ed) {
    // 제목 아래 그룹 길(전체 › 위 그룹 › … › 지금 그룹): 이름을 누르면 그 그룹을 다루는 범위로 그 자리에서 바뀜.
    //   하위 그룹에서 연 창에서 위 그룹을 손보려고 창을 닫고 다시 열어야 했음. 초안(draft)은 늘 프리셋의 그룹 전부라 범위는 보이는 것만 바꿈
    function renderCrumbs() {
        if (!ed.crumbs) return;
        const t = ed.tree();
        const end = ed.draft.find(x => x.id === ed.scopeStart) || ed.draft.find(x => x.id === ed.scopeId) || null;
        const steps = [{ id: '', name: tr`All groups` }, ...(end ? t.path(end).map(g => ({ id: g.id, name: g.name || tr`(no name)` })) : [])];
        const cur = steps.findIndex(x => x.id === (ed.scopeId || ''));
        ed.crumbs.innerHTML = `<span class="etk-pg-be-crumbs-lead">${e(tr`Click a name to edit that group:`)}</span>`
            + steps.map((x, i) => {
                const sep = i ? '<span class="etk-pg-be-crumb-sep">›</span>' : '';
                if (i === cur) return `${sep}<span class="etk-pg-be-crumb etk-pg-be-crumb-now" aria-current="true">${e(x.name)}</span>`;
                const up = i === cur - 1 ? '<i class="fa-solid fa-arrow-turn-up"></i>' : '';
                return `${sep}<button type="button" class="etk-pg-be-crumb" data-scope="${e(x.id)}">${up}${e(x.name)}</button>`;
            }).join('');
    }
    function setScope(id) {
        ed.scopeId = id || null;
        const t = ed.tree(), top = ed.draft.find(x => x.id === ed.scopeId);
        const picked = ed.draft.find(x => x.id === ed.sel);
        // 범위를 좁혀서 고른 그룹이 범위 밖이 되면 그 범위의 맨 위 그룹을 고름 (넓힐 땐 그대로)
        if (top && picked && !t.path(picked).includes(top)) ed.sel = top.id;
        ed.renderTree(); ed.refreshTags(); ed.refilter();
    }
    ed.crumbs?.addEventListener('click', ev => {
        const b = ev.target.closest('button[data-scope]');
        if (b) setScope(b.dataset.scope);
    });
    ed.renderCrumbs = renderCrumbs;
}

/** 그룹 나무 그리기 (ed.renderTree, ed.toggleActs, ed.paintEmoCells) */
function wireTreeRender(ed) {
    // 휴대폰(600px 아래): 그룹 줄 끝 버튼 다섯 개가 이름 칸을 밀어 이름이 잘렸음 → 줄엔 ⋯ 하나만 두고, 누르면 그 줄 아래에 이름 있는 버튼 줄을 펼침.
    //   버튼은 줄 끝 버튼과 같은 data-act 라 아래 누르기 처리를 그대로 씀. PC 에선 ⋯ 과 펼친 줄을 CSS 로 숨김
    ed.openActs = null;
    const actsHtml = (g, scopeRoot, depth) => {
        const btn = (act, label, extra = '') => `<button type="button" class="etk-pg-be-act${act === 'excl' && g.exclusive ? ' on' : ''}" data-act="${act}"${extra}>${e(label)}</button>`;
        const move = scopeRoot && g === scopeRoot ? '' : btn('up', tr`Up`) + btn('down', tr`Down`);
        return `<li class="etk-pg-be-acts" data-for="${e(g.id)}" style="--etk-pg-depth:${depth}">${move}${btn('sub', tr`Sub-group`)}${btn('excl', tr`Pick 1`, ` aria-pressed="${!!g.exclusive}"`)}${btn('del', tr`Delete`)}</li>`;
    };
    function toggleActs(id) {
        ed.treeEl.querySelector('.etk-pg-be-acts')?.remove();
        ed.treeEl.querySelectorAll('.etk-pg-be-more[aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
        ed.openActs = ed.openActs === id ? null : id;
        const g = ed.openActs && ed.draft.find(x => x.id === ed.openActs);
        const li = g && ed.treeEl.querySelector(`.etk-pg-be-g[data-g="${CSS.escape(g.id)}"]`);
        if (!li) { ed.openActs = null; return; }
        li.insertAdjacentHTML('afterend', actsHtml(g, ed.scopeId ? ed.draft.find(x => x.id === ed.scopeId) : null, li.style.getPropertyValue('--etk-pg-depth') || 0));
        li.querySelector('.etk-pg-be-more').setAttribute('aria-expanded', 'true');
    }
    // 그림 문자 칸: 같은 부모 아래 줄끼리, 하나라도 그림 문자로 시작할 때만. 한 그룹만 볼 때 그 그룹 줄은 혼자라 자기 이름만 봄
    function paintEmoCells() {
        const t = ed.tree();
        ed.treeEl.querySelectorAll('.etk-pg-be-g[data-g]:not(.etk-pg-be-none)').forEach(li => {
            const g = t.byId.get(li.dataset.g);
            if (!g) return;   // 푼 그룹의 줄이 다시 그리기 전에 남아 있을 때
            const parent = t.parentOf(g);
            const row = g.id === ed.scopeId ? [g] : parent ? t.childrenOf(parent) : t.tops;
            li.classList.toggle('etk-pg-be-emo-on', hasEmo(row));
        });
    }
    function renderTree() {
        ed.updateTrans();
        const t = ed.tree();
        const scopeRoot = ed.scopeId ? ed.draft.find(x => x.id === ed.scopeId) : null;
        const tops = scopeRoot ? [scopeRoot] : ed.draft.filter(g => !t.parentOf(g)).sort(ed.bySpot);
        // 직접 편집은 단계 제한 없음 — 깊이만큼 들여 씀
        const row = (g, depth) => {
            const n = t.allItems(g).length, top = !depth;
            return `<li class="etk-pg-be-g${ed.sel === g.id ? ' etk-pg-be-sel' : ''}${top ? '' : ' etk-pg-be-sub'}" data-g="${e(g.id)}" role="option" aria-selected="${ed.sel === g.id}" style="--etk-pg-color:${ed.colorOf(g)};--etk-pg-depth:${depth}">
                <span class="etk-pg-be-grip" title="${e(tr`Drag to reorder`)}"><i class="fa-solid fa-grip-lines"></i></span>
                <span class="etk-pg-be-dot"></span>
                <span class="etk-pg-be-namebox"><span class="etk-pg-be-emo" aria-hidden="true">${e(splitName(g.name).emo)}</span><input type="text" class="text_pole etk-pg-be-name" value="${e(splitName(g.name).rest)}" placeholder="${e(tr`Group name`)}" aria-label="${e(tr`Group name`)}"></span>
                <span class="etk-pg-be-n">${ed.auto && ed.mode === 'free' ? (ed.isOld(g) ? (() => { const k = g.members.filter(id => ed.origOf.get(id) !== g.id).length; return k ? `<span class="etk-pg-new-badge" title="${e(tr`Toggles added to this group this time`)}">+${k}</span>` : ''; })() : `<span class="etk-pg-new-badge etk-pg-new-word" title="${e(tr`A group made this time`)}">${e(tr`New`)}</span>`) : ''}${n}</span>
                ${scopeRoot && g === scopeRoot ? '<span class="etk-pg-be-mv"></span>' : `<span class="etk-pg-be-mv"><button type="button" class="etk-pg-be-ic" data-act="up" title="${e(tr`Move group up`)}" aria-label="${e(tr`Move group up`)}"><i class="fa-solid fa-chevron-up"></i></button><button type="button" class="etk-pg-be-ic" data-act="down" title="${e(tr`Move group down`)}" aria-label="${e(tr`Move group down`)}"><i class="fa-solid fa-chevron-down"></i></button></span>`}
                <button type="button" class="etk-pg-be-ic" data-act="sub" title="${e(tr`New group inside`)}" aria-label="${e(tr`New group inside`)}"><i class="fa-solid fa-folder-plus"></i></button>
                <button type="button" class="etk-pg-be-ic${g.exclusive ? ' on' : ''}" data-act="excl" title="${e(tr`Only one on`)}" aria-pressed="${!!g.exclusive}" aria-label="${e(tr`Only one on`)}">${e(tr`Pick 1`)}</button>
                <button type="button" class="etk-pg-be-ic" data-act="del" title="${e(tr`Ungroup`)}" aria-label="${e(tr`Ungroup`)}"><i class="fa-solid fa-xmark"></i></button>
                <button type="button" class="etk-pg-be-ic etk-pg-be-more" data-act="more" aria-expanded="${ed.openActs === g.id}" aria-label="${e(tr`More for this group`)}"><i class="fa-solid fa-ellipsis"></i></button>
            </li>${ed.openActs === g.id ? actsHtml(g, scopeRoot, depth) : ''}`;
        };
        const free = ed.order.filter(x => !ed.groupOf(x.id)).length;
        const branch = (g, depth, seen = new Set()) => seen.has(g) ? '' : (seen.add(g), row(g, depth) + t.childrenOf(g).sort(ed.bySpot).map(k => branch(k, depth + 1, seen)).join(''));
        ed.treeEl.innerHTML = tops.map(g => branch(g, 0)).join('')
            + `<li class="etk-pg-be-g etk-pg-be-none${ed.sel === '' ? ' etk-pg-be-sel' : ''}" data-g="" role="option" aria-selected="${ed.sel === ''}"><span class="etk-pg-be-grip etk-pg-be-grip-none"></span><span class="etk-pg-be-dot"></span><span class="etk-pg-be-label">${e(tr`Not in a group`)}</span><span class="etk-pg-be-n">${free}</span></li>`;
        if (!ed.draft.length) ed.treeEl.insertAdjacentHTML('afterbegin', `<li class="etk-pg-be-empty">${e(tr`No groups yet. Add one with + New group.`)}</li>`);
        paintEmoCells();
        ed.updateActions();
    }
    Object.assign(ed, { toggleActs, paintEmoCells, renderTree });
}

/** 그룹 줄 끌기 */
function wireGroupDrag(ed) {
    // 그룹 끌기: ☰ 손잡이를 잡고 같은 단계의 다른 그룹 위 · 아래로 (마우스 · 터치)
    let gDrag = null;
    ed.treeEl.addEventListener('pointerdown', ev => {
        const grip = ev.target.closest('.etk-pg-be-grip'); if (!grip || grip.classList.contains('etk-pg-be-grip-none')) return;
        const li = grip.closest('[data-g]'); const g = ed.draft.find(x => x.id === li?.dataset.g); if (!g) return;
        ev.preventDefault();
        grip.setPointerCapture?.(ev.pointerId);
        gDrag = { g, li, target: null, after: false };
        li.classList.add('etk-pg-be-dragging');
    });
    ed.treeEl.addEventListener('pointermove', ev => {
        if (!gDrag) return;
        ed.treeEl.querySelectorAll('.etk-pg-be-drop-before, .etk-pg-be-drop-after').forEach(x => x.classList.remove('etk-pg-be-drop-before', 'etk-pg-be-drop-after'));
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.etk-pg-be-g[data-g]');
        const sibs = ed.sibsOf(gDrag.g);
        const t = over && ed.draft.find(x => x.id === over.dataset.g);
        gDrag.target = t && t !== gDrag.g && sibs.includes(t) ? t : null;
        if (!gDrag.target) return;
        const r = over.getBoundingClientRect();
        gDrag.after = ev.clientY > r.top + r.height / 2;
        over.classList.add(gDrag.after ? 'etk-pg-be-drop-after' : 'etk-pg-be-drop-before');
    });
    const endGDrag = () => {
        if (!gDrag) return;
        const { g, target, after, li } = gDrag;
        gDrag = null;
        li.classList.remove('etk-pg-be-dragging');
        ed.treeEl.querySelectorAll('.etk-pg-be-drop-before, .etk-pg-be-drop-after').forEach(x => x.classList.remove('etk-pg-be-drop-before', 'etk-pg-be-drop-after'));
        if (target) ed.placeGroup(g, target, after);
    };
    ed.treeEl.addEventListener('pointerup', endGDrag);
    ed.treeEl.addEventListener('pointercancel', endGDrag);
}

/** 그룹 이름 칸 (ed.focusName) */
function wireNameEdit(ed) {
    const focusName = id => setTimeout(() => ed.treeEl.querySelector(`[data-g="${CSS.escape(id)}"] .etk-pg-be-name`)?.focus(), 30);
    // 그림 문자는 따로 그려 두고, 이름을 고치는 동안만 칸에 이름 전체(그림 문자 포함)를 넣음 → 그림 문자도 고칠 수 있게
    ed.treeEl.addEventListener('focusin', ev => {
        const inp = ev.target.closest('.etk-pg-be-name'), box = inp?.parentElement;
        const g = inp && ed.draft.find(x => x.id === inp.closest('[data-g]').dataset.g);
        if (!g || box.classList.contains('etk-pg-be-editing')) return;
        box.classList.add('etk-pg-be-editing');
        inp.value = g.name;
    });
    ed.treeEl.addEventListener('focusout', ev => {
        const inp = ev.target.closest('.etk-pg-be-name'), box = inp?.parentElement;
        const g = inp && ed.draft.find(x => x.id === inp.closest('[data-g]').dataset.g);
        if (!g || !box.classList.contains('etk-pg-be-editing')) return;
        box.classList.remove('etk-pg-be-editing');
        const { emo, rest } = splitName(g.name);
        box.querySelector('.etk-pg-be-emo').textContent = emo;
        inp.value = rest;
        ed.paintEmoCells();
    });
    ed.treeEl.addEventListener('input', ev => {
        const inp = ev.target.closest('.etk-pg-be-name'); if (!inp) return;
        const g = ed.draft.find(x => x.id === inp.closest('[data-g]').dataset.g); if (g) { g.name = inp.value; ed.refreshTags(); ed.updateActions(); }
    });
    ed.focusName = focusName;
}

/** 그룹 줄 누르기, 줄 끝 버튼, 새 그룹 버튼 */
function wireTreeClicks(ed) {
    ed.treeEl.addEventListener('click', ev => {
        if (ev.target.closest('.etk-pg-be-grip')) return;   // 손잡이는 끌기 전용
        const acts = ev.target.closest('.etk-pg-be-acts');   // 휴대폰 ⋯ 로 펼친 버튼 줄: 그 위 그룹 줄의 버튼과 같게 처리
        const li = acts || ev.target.closest('[data-g]'); if (!li) return;
        const g = ed.draft.find(x => x.id === (acts ? acts.dataset.for : li.dataset.g));
        const act = ev.target.closest('[data-act]')?.dataset.act;
        if (act === 'more' && g) { ed.toggleActs(g.id); return; }
        if ((act === 'up' || act === 'down') && g) { ed.stepDraft(g, act === 'up' ? -1 : 1); return; }
        if (act === 'sub' && g) { const k = ed.addGroup(g.id); if (ed.selected.size) ed.putInto(k); ed.renderTree(); ed.refilter(); ed.focusName(k.id); return; }
        if (act === 'excl' && g) {   // 다시 그리지 않음(깜빡임 없게). 줄 끝 버튼과 펼친 줄 버튼을 같이
            g.exclusive = !g.exclusive;
            ed.treeEl.querySelectorAll(`[data-g="${CSS.escape(g.id)}"] [data-act="excl"], [data-for="${CSS.escape(g.id)}"] [data-act="excl"]`).forEach(b => { b.classList.toggle('on', !!g.exclusive); b.setAttribute('aria-pressed', String(!!g.exclusive)); });
            return;
        }
        if (act === 'del' && g) {
            // 확인 · 취소 창을 띄운 뒤 풂 (마우스 · 터치 똑같이)
            (async () => {
                const ok = await callGenericPopup(`${escapeHtml(tr`Ungroup "${g.name || tr`(no name)`}"?`)}<br><small>${escapeHtml(ungroupNote(g, ed.draft))}</small>`, POPUP_TYPE.CONFIRM);
                if (!ok) return;
                ed.draft = ungroupFrom(ed.draft, g);
                if (ed.sel === g.id) ed.sel = null;
                if (ed.openActs === g.id) ed.openActs = null;
                ed.renderTree(); ed.refreshTags(); ed.refilter();
            })();
            return;
        }
        if (acts) return;
        // 고르기는 표시만 바꿈(목록을 다시 그리지 않아 깜빡이지 않음) — 이름 칸을 누르면 바로 편집, 고른 그룹을 한 번 더 누르면 풀림
        const next = ev.target.closest('.etk-pg-be-name') ? li.dataset.g : (ed.sel === li.dataset.g ? null : li.dataset.g);
        if (next !== ed.sel) {
            ed.sel = next;
            ed.treeEl.querySelectorAll('[data-g]').forEach(x => { const on = x.dataset.g === ed.sel; x.classList.toggle('etk-pg-be-sel', on); x.setAttribute('aria-selected', String(on)); });
            ed.updateActions();
            if (ed.filter === 'mine') ed.refilter();
        }
    });
    ed.root.querySelector('.etk-pg-be-add').addEventListener('click', () => { const g = ed.addGroup(ed.scopeId && ed.draft.some(x => x.id === ed.scopeId) ? ed.scopeId : null); if (ed.selected.size) ed.putInto(g); ed.renderTree(); ed.refilter(); ed.focusName(g.id); });
}

/** 그룹 칸을 이음 (원래 한 함수 안에 있던 차례대로) */
export function wireGroupTree(ed) {
    wireCrumbs(ed);
    wireTreeRender(ed);
    wireGroupDrag(ed);
    wireNameEdit(ed);
    wireTreeClicks(ed);
}
