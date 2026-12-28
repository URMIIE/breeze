// 그룹 편집 창의 토글 칸: 토글 줄, 이름 바꾸기, 고르기(끌어 칠하기, 끌어서 옮기기), 넣기, 빼기, 찾기와 보기 고르기
import { extension_settings } from '../../../../extensions.js';
import { oai_settings, promptManager } from '../../../../openai.js';
import { koPrepare, koMatchPrepared } from '../lib/ko-match.js';
import { escapeHtml } from '../../../../utils.js';
import { getPresetManager } from '../../../../preset-manager.js';
import { tr, presetKey, LOG } from './core.js';

const e = escapeHtml;

// 토글 이름이 태번 헬퍼 스크립트 안의 사전으로 바뀌어 보이는지: 켜진 스크립트(전역 · 이 프리셋) 본문에 "원래 이름": 형식이 있으면 그 스크립트 이름.
//   그런 사전은 스크립트 코드 속 글이고 그 스크립트를 만든 도구가 다시 넣을 때 통째로 새로 써서, 여기서 고치면 망가지거나 덮어써짐 → 고치지 않고 알려 줌
//   편집 창을 열 때 모든 줄을 한 번에 가려야 해서(연필을 흐리게 할지), 줄마다 스크립트 본문 전부(수 MB)를 훑지 않고
//   켜진 스크립트 본문을 한 번만 훑어 이 줄들의 "이름": 형식이 있는지 모아 둠. 스크립트 본문 · 이름들이 그대로면 모은 것을 다시 씀
let scriptKeyCache = null;
// 본문의 ": 자리마다 앞쪽 따옴표까지를 후보로. 이름 안 따옴표는 \" 로 적히므로 \ 가 붙은 따옴표는 지나쳐 더 앞 것까지 보되,
//   가장 긴 이름보다 길어지면 멈춤(따옴표를 \" 로 적은 JSON 글이 통째로 든 스크립트에서 후보가 끝없이 길어져 창이 멈췄음)
function collectKeys(text, name, needles, maxLen, found) {
    for (let p = text.indexOf('":'); p !== -1; p = text.indexOf('":', p + 2)) {
        let q = text.lastIndexOf('"', p - 1);
        while (q !== -1 && p + 2 - q <= maxLen) {
            const key = text.slice(q, p + 2);
            if (needles.has(key) && !found.has(key)) found.set(key, name);
            if (text[q - 1] !== '\\') break;
            q = text.lastIndexOf('"', q - 1);
        }
    }
}
function scriptRenamer(names) {
    const th = extension_settings.tavern_helper?.script;
    if (!th) return () => null;
    const flat = (items, on) => (items || []).flatMap(x => x?.type === 'folder' ? flat(x.scripts, on && x.enabled !== false) : [{ name: x?.name, content: x?.content, on: on && x?.enabled !== false }]);
    const enabled = th.enabled || {};
    const pool = [];
    if (enabled.global !== false) pool.push(...flat(th.scripts, true));
    if ((enabled.presets || []).includes(presetKey())) pool.push(...flat(oai_settings.extensions?.tavern_helper?.scripts, true));
    const used = pool.filter(x => x.on && typeof x.content === 'string');
    const needleOf = raw => JSON.stringify(String(raw).trim()) + ':';
    const needles = new Set(names.filter(Boolean).map(needleOf));
    const sig = [...needles].join('\n');
    const same = scriptKeyCache && scriptKeyCache.sig === sig && scriptKeyCache.used.length === used.length
        && scriptKeyCache.used.every((x, i) => x.content === used[i].content && x.name === used[i].name);
    if (!same) {
        const found = new Map(), maxLen = Math.max(0, ...[...needles].map(x => x.length));
        for (const x of used) collectKeys(x.content, x.name, needles, maxLen, found);
        scriptKeyCache = { used, sig, found };
    }
    const { found } = scriptKeyCache;
    return raw => raw ? found.get(needleOf(raw)) ?? null : null;
}

// 실리태번 길(설정 저장)만으로는 프리셋 파일의 이름이 그대로라, 다른 프리셋을 골랐다 돌아오면 옛 이름으로 돌아감.
//   그룹을 프리셋 파일에 적을 때와 같은 길로 그 파일의 이 토글 이름 칸만 바꿈(저장 안 한 다른 프리셋 수정은 파일에 넣지 않음)
async function renameInPresetFile(id, name) {
    try {
        const pm = getPresetManager('openai'), preset = pm?.getCompletionPresetByName?.(presetKey());
        const entry = preset?.prompts?.find(x => x.identifier === id);
        if (!entry || entry.name === name) return;
        entry.name = name;
        await pm.savePreset(presetKey(), preset, { skipUpdate: true });
    } catch (err) {
        console.warn(LOG, 'rename in preset file failed', err);
    }
}

/** 토글 줄을 만듦 (ed.rows, ed.rowOf, ed.renameBlock) */
function wireToggleRows(ed) {
    // 토글 이름 바꾸기: 줄을 누르는 건 고르기(체크)라 이름 바꾸기는 줄 끝 연필 버튼으로만.
    //   예전엔 한 줄만 체크하면 그 줄에 연필 · 못 고치는 까닭이 생겨, 고르기만 하려 해도 누를 때마다 떴음.
    //   화면 이름이 스크립트 안 사전에서 온 것 등 못 고치는 줄은 연필을 흐리게 두고, 누르면 까닭을 그 줄 아래에 펼침
    const scripted = scriptRenamer(ed.order.map(it => ed.getPrompt(it.id)?.name));
    const blockWhy = new Map();
    const renameBlock = id => {
        if (!blockWhy.has(id)) {
            const p = ed.getPrompt(id), from = p && !p.marker ? scripted(p.name) : null;
            blockWhy.set(id, !p ? tr`This toggle is not in the preset.` : p.marker ? tr`This is a SillyTavern slot, so its name can't be changed.` : from ? tr`This name is shown by the "${from}" script. Its names are written inside the script's code, so they can't be changed here.` : '');
        }
        return blockWhy.get(id);
    };
    const renameButton = id => {
        const why = renameBlock(id);
        return `<button type="button" class="etk-pg-ed-rename${why ? ' etk-pg-ed-rename-off' : ''}" title="${e(why || tr`Rename toggle`)}" aria-label="${e(why || tr`Rename toggle`)}"${why ? ' aria-expanded="false"' : ''}><i class="fa-solid fa-pencil"></i></button>`;
    };
    // 토글 목록: 고르기는 예전 편집 창과 같음 (누르기 · Shift 범위 · 끌어 칠하기 · 폰은 길게 누른 뒤 끌기)
    for (const it of ed.order) {
        const li = document.createElement('li');
        li.className = 'etk-pg-ed-row' + (it.divider ? ' etk-pg-ed-div' : '') + (it.on ? '' : ' etk-pg-ed-off');
        li.dataset.id = it.id;
        li.setAttribute('role', 'option');
        li.innerHTML = `<span class="etk-pg-ed-grip" title="${e(tr`Drag to reorder`)}"><i class="fa-solid fa-grip-lines"></i></span><input type="checkbox" tabindex="-1"><span class="etk-pg-ed-pos">#${it.pos}</span><span class="etk-pg-ed-name-text">${e(it.name)}</span><small class="etk-pg-ed-from" hidden></small><span class="etk-pg-ed-how" hidden></span><span class="etk-pg-new-badge etk-pg-new-word etk-pg-ed-new" hidden>${e(tr`New`)}</span><span class="etk-pg-ed-tag"></span>${renameButton(it.id)}`;
        ed.list.append(li);
    }
    ed.rows = [...ed.list.children];
    ed.rowOf = new Map(ed.rows.map(li => [li.dataset.id, li]));
    ed.renameBlock = renameBlock;
}

/** 줄의 그룹 길, 체크, 동작 버튼 상태 (ed.refreshTags, ed.setRow, ed.updateActions) */
function wireRowState(ed) {
    // 그룹 길: 한 덩어리 글로 두면 줄 끝에서 잘려 정작 토글이 든 마지막 그룹 이름이 안 보였음 → 위 그룹들과 마지막 이름을 나눠, 좁으면 위 그룹들만 줄임
    const fillTag = (tag, names) => {
        const up = document.createElement('span'), end = document.createElement('span');
        up.className = 'etk-pg-ed-tag-up';
        up.textContent = names.length > 1 ? names.slice(0, -1).join(' › ') + ' › ' : '';   // 끝 띄움까지 글로 둬서 조각 사이가 모두 같은 띄움
        up.hidden = names.length < 2;
        end.className = 'etk-pg-ed-tag-last';
        end.textContent = names.at(-1);
        tag.replaceChildren(up, end);
        tag.title = names.join(' › ');
    };
    function refreshTags() {
        const t = ed.tree();
        ed.renderCrumbs();
        ed.rows.forEach(li => {
            const g = ed.groupOf(li.dataset.id), tag = li.querySelector('.etk-pg-ed-tag');
            tag.hidden = !g;
            if (g) { tag.style.setProperty('--etk-pg-color', ed.colorOf(g)); fillTag(tag, t.path(g).map(y => y.name || tr`(no name)`)); }
            const how = g && ed.impRes?.how[li.dataset.id], hw = li.querySelector('.etk-pg-ed-how');
            hw.hidden = !how;
            hw.textContent = how === 'name' ? tr`by name` : how === 'placed' ? tr`new toggle` : '';
            // 자동 그룹: 이번에 그룹이 바뀐 토글. 기존 그룹에 들어감 / 새 그룹
            const nw = li.querySelector('.etk-pg-ed-new'), moved = ed.movedHere(li.dataset.id);
            nw.hidden = !moved;
            if (moved) nw.title = ed.isOld(g) ? tr`Goes into an existing group` : tr`Goes into a new group`;
            li.classList.toggle('etk-pg-ed-changed', moved);
        });
    }
    const setRow = (li, on) => {
        li.querySelector('input').checked = on;
        li.classList.toggle('etk-pg-ed-sel', on);
        li.setAttribute('aria-selected', String(on));
        if (on) ed.selected.add(li.dataset.id); else ed.selected.delete(li.dataset.id);
    };
    function updateActions() {
        const g = ed.draft.find(x => x.id === ed.sel);
        ed.count.textContent = tr`${ed.selected.size} selected`;
        ed.putBtn.textContent = g ? tr`Put in "${g.name || tr`(no name)`}"` : tr`Pick a group on the left`;
        ed.putBtn.disabled = !g || !ed.selected.size;
        ed.outBtn.disabled = !ed.selected.size;
        ed.root.querySelector('.etk-pg-be-actions').classList.toggle('etk-pg-be-idle', !ed.selected.size);
        if (!ed.selected.size && ed.picker && !ed.picker.hidden) ed.showPicker(false);
    }
    Object.assign(ed, { refreshTags, setRow, updateActions });
}

/** 줄 끝 연필: 이름 바꾸기, 못 고치는 까닭 */
function wireRename(ed) {
    // 못 고치는 줄의 흐린 연필: 까닭을 그 줄 아래에 펼치고 한 번 더 누르면 접음 (휴대폰엔 마우스 올리기가 없어 title 만으론 안 보임)
    function toggleWhy(li) {
        const btn = li.querySelector('.etk-pg-ed-rename'), from = li.querySelector('.etk-pg-ed-from');
        const open = from.hidden;
        from.textContent = open ? ed.renameBlock(li.dataset.id) : '';
        from.hidden = !open;
        li.classList.toggle('etk-pg-ed-why', open);
        btn.setAttribute('aria-expanded', String(open));
    }
    // 실리태번이 프롬프트 편집 창에서 저장할 때와 같은 길: 이름을 바꾸고 목록을 다시 그린 뒤 저장 (그룹은 id 로 묶여 그대로)
    function startRename(li) {
        const id = li.dataset.id, p = ed.getPrompt(id), nameEl = li.querySelector('.etk-pg-ed-name-text');
        if (!p || ed.renameBlock(id) || li.querySelector('.etk-pg-ed-name-input')) return;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'text_pole etk-pg-ed-name-input';
        input.value = p.name ?? '';
        input.setAttribute('aria-label', tr`Rename toggle`);
        nameEl.hidden = true;
        nameEl.after(input);
        input.focus(); input.select();
        let done = false;
        const finish = keep => {
            if (done) return; done = true;
            const v = input.value.trim();
            input.remove(); nameEl.hidden = false;
            if (!keep || !v || v === p.name) return;
            p.name = v;
            nameEl.textContent = v;
            const it = ed.order[ed.at.get(id)]; if (it) it.name = v;
            promptManager.render();
            promptManager.saveServiceSettings();
            renameInPresetFile(id, v);
        };
        input.addEventListener('keydown', ev => {
            if (ev.isComposing || ev.keyCode === 229) {
                if (ev.key === 'Escape') ev.preventDefault();   // dialog 기본 닫기만 막음
                ev.stopPropagation();
                return;
            }
            if (ev.key === 'Enter' || ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(ev.key === 'Enter'); }
        });
        input.addEventListener('blur', () => finish(true));
    }
    ed.list.addEventListener('click', ev => {
        const b = ev.target.closest('.etk-pg-ed-rename'); if (!b) return;
        const li = b.closest('.etk-pg-ed-row');
        if (b.classList.contains('etk-pg-ed-rename-off')) toggleWhy(li); else startRename(li);
    });
}

/** 줄 고르기: 누르기, Shift 범위, 끌어 칠하기, 길게 누르기, 손잡이로 그룹 안 순서 (ed.changed, ed.stopPaint) */
function wirePicking(ed) {
    ed.last = null; ed.paint = null; ed.press = null;
    const changed = () => ed.updateActions();
    const rangeTo = (idx, on) => { const [a, b] = [Math.min(ed.last, idx), Math.max(ed.last, idx)]; for (let i = a; i <= b; i++) if (!ed.rows[i].hidden) ed.setRow(ed.rows[i], on); };
    // 손잡이로 끌어 그룹 안 순서 바꾸기 (마우스 · 터치 같음)
    let grab = null;
    ed.list.addEventListener('pointerdown', ev => {
        const grip = ev.target.closest('.etk-pg-ed-grip'); if (!grip) return;
        const li = grip.closest('.etk-pg-ed-direct'); if (!li || !ed.list.classList.contains('etk-pg-be-reorder')) return;
        ev.preventDefault(); ev.stopImmediatePropagation();
        grip.setPointerCapture?.(ev.pointerId);
        grab = { li, g: ed.draft.find(x => x.id === ed.sel) };
        li.classList.add('etk-pg-ed-grab');
    }, true);
    ed.list.addEventListener('pointermove', ev => {
        if (!grab) return;
        ev.preventDefault();
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.etk-pg-ed-direct');
        if (!over || over === grab.li || !ed.list.contains(over)) return;
        const r = over.getBoundingClientRect();
        over[ev.clientY < r.top + r.height / 2 ? 'before' : 'after'](grab.li);
    }, true);
    const drop = () => {
        if (!grab) return;
        const { li, g } = grab; grab = null;
        li.classList.remove('etk-pg-ed-grab');
        if (!g) return;
        const next = [...ed.list.querySelectorAll('.etk-pg-ed-direct')].map(x => x.dataset.id).filter(id => g.members.includes(id));
        if (next.join() !== g.members.join()) { g.members = next; ed.custom.add(g.id); }
    };
    ed.list.addEventListener('pointerup', drop, true);
    ed.list.addEventListener('pointercancel', drop, true);
    ed.list.addEventListener('pointerdown', ev => {
        const li = ev.target.closest('.etk-pg-ed-row');
        if (!li || ev.button !== 0) return;
        if (ev.target.closest('.etk-pg-ed-rename, .etk-pg-ed-name-input')) return;   // 이름 바꾸기는 줄 고르기 · 끌기와 따로
        const idx = ed.rows.indexOf(li);
        if (ev.pointerType !== 'mouse') {
            ed.press = { li, idx, x: ev.clientX, y: ev.clientY, long: false };
            ed.press.timer = setTimeout(() => { if (!ed.press) return; ed.press.long = true; ed.paint = !ed.selected.has(li.dataset.id); ed.setRow(li, ed.paint); ed.last = idx; changed(); navigator.vibrate?.(12); }, 450);
            return;
        }
        ev.preventDefault();
        const before = new Set(ed.selected), on = !ed.selected.has(li.dataset.id);
        if (ev.shiftKey && ed.last != null) rangeTo(idx, on); else { ed.setRow(li, on); ed.paint = on; ed.startCarry(li, before, ev); }
        ed.last = idx; changed();
    });
    ed.list.addEventListener('touchmove', ev => {
        if (!ed.press?.long || ed.paint === null) return;
        ev.preventDefault();
        const t = ev.touches[0], li = document.elementFromPoint(t.clientX, t.clientY)?.closest?.('.etk-pg-ed-row');
        if (li && ed.list.contains(li) && !li.hidden) { ed.setRow(li, ed.paint); changed(); }
    }, { passive: false });
    ed.list.addEventListener('pointermove', ev => { if (ed.press && !ed.press.long && Math.hypot(ev.clientX - ed.press.x, ev.clientY - ed.press.y) > 8) { clearTimeout(ed.press.timer); ed.press = null; } });
    ed.list.addEventListener('pointerup', () => { if (!ed.press) return; clearTimeout(ed.press.timer); if (!ed.press.long) { ed.setRow(ed.press.li, !ed.selected.has(ed.press.li.dataset.id)); ed.last = ed.press.idx; changed(); } ed.press = null; });
    ed.list.addEventListener('pointercancel', () => { if (ed.press && !ed.press.long) { clearTimeout(ed.press.timer); ed.press = null; } });
    ed.list.addEventListener('touchend', () => { if (ed.press?.long) { ed.press = null; ed.paint = null; } });
    ed.list.addEventListener('contextmenu', ev => { if (ev.target.closest('.etk-pg-ed-row')) ev.preventDefault(); });
    ed.list.addEventListener('pointerover', ev => { if (ed.paint === null) return; const li = ev.target.closest('.etk-pg-ed-row'); if (li) { ed.setRow(li, ed.paint); changed(); } });
    const stopPaint = () => { ed.paint = null; };
    document.addEventListener('pointerup', stopPaint);
    ed.list.addEventListener('click', ev => ev.preventDefault());
    Object.assign(ed, { changed, stopPaint });
}

/** 끌어서 왼쪽 그룹으로 옮기기 (ed.startCarry, ed.stopCarry) */
function wireCarry(ed) {
    // 끌어서 옮기기(마우스만): 줄을 누른 채 위아래로 끌면 지금처럼 여러 줄 체크, 왼쪽 그룹 목록 쪽으로 목록을 벗어나면 옮기기로 바뀜.
    //   누른 줄이 체크돼 있었으면 체크한 줄 전부, 아니면 누른 줄 하나만 옮김. 그룹 줄이 아닌 곳에 놓으면 체크 상태까지 누르기 전으로 되돌림
    //   (휴대폰은 좌우가 좁아 위아래 칠하기와 구분이 안 되므로 넣지 않음. 터치는 위의 길게 누르기 길로만 감)
    let carry = null;
    function startCarry(li, before, ev) {
        carry = { li, before, wasOn: before.has(li.dataset.id), moving: false, ids: [], target: null, ghost: null, x: ev.clientX, y: ev.clientY, raf: 0 };
        document.addEventListener('pointermove', carryMove);
        document.addEventListener('pointerup', carryEnd);
        document.addEventListener('pointercancel', carryCancel);
    }
    const leftList = (x, y) => ed.treeEl.contains(document.elementFromPoint(x, y)) || x < ed.list.getBoundingClientRect().left;
    function beginCarry() {
        ed.paint = null;   // 옮기는 동안엔 줄 칠하기 멈춤
        const { before, wasOn, li } = carry;
        // 비스듬히 끌면 왼쪽 목록에 닿기 전에 지나간 줄이 칠해짐 → 그 줄들은 빼고, 누른 줄 하나(체크된 줄을 눌렀으면 누르기 전에 체크돼 있던 줄 전부)만
        const ids = wasOn ? [...before] : [li.dataset.id];
        carry.ids = ids.sort((p, q) => (ed.at.get(p) ?? 1e9) - (ed.at.get(q) ?? 1e9));
        ed.rows.forEach(row => ed.setRow(row, before.has(row.dataset.id)));
        ed.changed();
        carry.ids.forEach(id => ed.rowOf.get(id)?.classList.add('etk-pg-ed-carried'));
        carry.moving = true;
        ed.root.classList.add('etk-pg-be-carrying');
        const ghost = document.createElement('div');
        ghost.className = 'etk-pg-be-ghost';
        ghost.style.left = '0px'; ghost.style.top = '0px';
        // 창 안쪽 칸은 넘친 것을 잘라서 그 밖(왼쪽 그룹 목록 바깥)에서는 표시가 잘렸음 → 창(dialog)에 바로 붙임
        (ed.root.closest('.popup') || ed.root).append(ghost);
        // 창에 transform 이 걸리면 fixed 기준이 화면이 아니라 창이 됨 → 0,0 에 놓아 본 자리만큼 빼서 마우스 옆에 맞춤
        const r0 = ghost.getBoundingClientRect();
        carry.ghost = { el: ghost, dx: r0.left, dy: r0.top };
        carry.label = ids.length === 1 ? ed.nameOf(ids[0]) : tr`${ids.length} toggles`;
        carryScroll();
    }
    function carryMove(ev) {
        if (!carry) return;
        carry.x = ev.clientX; carry.y = ev.clientY;
        if (!carry.moving) { if (!leftList(ev.clientX, ev.clientY)) return; beginCarry(); }
        const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.etk-pg-be-g[data-g]');
        const target = over && ed.treeEl.contains(over) ? over : null;
        if (target !== carry.target) { carry.target?.classList.remove('etk-pg-be-drop-in'); target?.classList.add('etk-pg-be-drop-in'); carry.target = target; }
        const g = target && ed.draft.find(x => x.id === target.dataset.g);
        const where = !target ? '' : target.dataset.g === '' ? tr`Not in a group` : (g?.name || tr`(no name)`);
        const { el, dx, dy } = carry.ghost;
        el.textContent = where ? `${carry.label} → ${where}` : carry.label;
        el.style.left = `${ev.clientX + 14 - dx}px`;
        el.style.top = `${ev.clientY + 12 - dy}px`;
    }
    // 그룹이 많아 목록이 스크롤될 때: 위 · 아래 끝 가까이 끌고 있으면 그쪽으로 스크롤
    function carryScroll() {
        if (!carry?.moving) return;
        const r = ed.treeEl.getBoundingClientRect(), edge = 28;
        if (carry.x >= r.left && carry.x <= r.right) {
            if (carry.y < r.top + edge) ed.treeEl.scrollTop -= 10;
            else if (carry.y > r.bottom - edge) ed.treeEl.scrollTop += 10;
        }
        carry.raf = requestAnimationFrame(carryScroll);
    }
    function stopCarry() {
        document.removeEventListener('pointermove', carryMove);
        document.removeEventListener('pointerup', carryEnd);
        document.removeEventListener('pointercancel', carryCancel);
        if (!carry) return null;
        const done = carry; carry = null;
        cancelAnimationFrame(done.raf);
        done.target?.classList.remove('etk-pg-be-drop-in');
        done.ghost?.el.remove();
        ed.rows.forEach(row => row.classList.remove('etk-pg-ed-carried'));
        ed.root.classList.remove('etk-pg-be-carrying');
        return done;
    }
    function carryEnd() {
        const done = stopCarry();
        if (done?.moving && done.target) dropInto(ed, done.target.dataset.g, done.ids);
    }
    function carryCancel() { stopCarry(); }
    Object.assign(ed, { startCarry, stopCarry });
}

// 끌어 놓은 토글을 그 그룹에 (그룹 없음이면 그룹에서 뺌). 체크는 옮긴 줄만 풂(체크 안 된 줄 하나를 옮겼으면 다른 체크는 그대로)
function dropInto(ed, gid, ids) {
    if (!ids.length) return;
    if (gid === '') ed.draft.forEach(x => { x.members = x.members.filter(id => !ids.includes(id)); });
    else {
        const g = ed.draft.find(x => x.id === gid);
        const todo = new Set(ids.filter(id => g && !g.members.includes(id)));
        if (!todo.size) return;
        ed.putInto(g, todo);
    }
    ids.forEach(id => ed.setRow(ed.rowOf.get(id), false));
    ed.last = null;
    ed.renderTree(); ed.refreshTags(); ed.refilter();
}

/** 넣기, 빼기, 지우기 버튼과 휴대폰 그룹 고르기 (ed.putInto, ed.showPicker) */
function wireMoveButtons(ed) {
    // 넣기 · 빼기: 고른 토글을 다른 그룹에서 빼고 고른 그룹에 (실제 순서대로)
    function putInto(g, pick = ed.selected) {
        const ids = [...pick].sort((p, q) => (ed.at.get(p) ?? 1e9) - (ed.at.get(q) ?? 1e9));
        ed.draft.forEach(x => { x.members = x.members.filter(id => !pick.has(id)); });
        // 순서를 직접 바꾼 그룹은 그 순서 뒤에 붙이고, 아니면 실제 순서대로
        g.members = ed.custom.has(g.id) ? [...g.members, ...ids] : [...g.members, ...ids].sort((p, q) => (ed.at.get(p) ?? 1e9) - (ed.at.get(q) ?? 1e9));
    }
    const afterMove = () => { ed.rows.forEach(li => ed.setRow(li, false)); ed.last = null; ed.renderTree(); ed.refreshTags(); ed.refilter(); };
    ed.putBtn.addEventListener('click', () => { const g = ed.draft.find(x => x.id === ed.sel); if (!g || !ed.selected.size) return; putInto(g); afterMove(); });
    ed.outBtn.addEventListener('click', () => { if (!ed.selected.size) return; ed.draft.forEach(x => { x.members = x.members.filter(id => !ed.selected.has(id)); }); afterMove(); });
    ed.root.querySelector('.etk-pg-be-clear').addEventListener('click', () => { ed.rows.forEach(li => ed.setRow(li, false)); ed.changed(); });
    // 휴대폰: 넣을 그룹은 다른 탭(그룹)에 있어 '고른 그룹에 넣기'만으론 탭을 오가야 했음 → 체크한 뒤 '그룹에 넣기'를 누르면
    //   동작 줄 바로 위에 그룹 목록을 펼쳐 거기서 고름. 맨 아래 '그룹 만들기'는 위 '+ 그룹 만들기'와 같이 체크한 토글을 넣은 새 그룹
    const pickBtn = ed.root.querySelector('.etk-pg-be-pick'); ed.picker = ed.root.querySelector('.etk-pg-be-picker');
    const pickList = ed.picker.querySelector('.etk-pg-be-picker-list');
    function pickerRows() {
        const t = ed.tree(), scopeRoot = ed.scopeId ? ed.draft.find(x => x.id === ed.scopeId) : null;
        const tops = scopeRoot ? [scopeRoot] : ed.draft.filter(g => !t.parentOf(g)).sort(ed.bySpot);
        const out = [], seen = new Set();
        const walk = (g, depth) => {
            if (seen.has(g)) return;
            seen.add(g); out.push([g, depth]);
            t.childrenOf(g).sort(ed.bySpot).forEach(k => walk(k, depth + 1));
        };
        tops.forEach(g => walk(g, 0));
        return out.map(([g, depth]) => `<li><button type="button" class="etk-pg-be-pickg${g.id === ed.sel ? ' etk-pg-be-sel' : ''}" data-pick="${e(g.id)}" style="--etk-pg-color:${ed.colorOf(g)};--etk-pg-depth:${depth}"><span class="etk-pg-be-dot"></span><span class="etk-pg-be-pickname">${e(g.name || tr`(no name)`)}</span><span class="etk-pg-be-n">${t.allItems(g).length}</span></button></li>`).join('')
            + `<li><button type="button" class="etk-pg-be-pickg etk-pg-be-picknew" data-pick="+"><i class="fa-solid fa-plus"></i><span class="etk-pg-be-pickname">${e(tr`New group`)}</span></button></li>`;
    }
    function showPicker(open) {
        ed.picker.hidden = !open;
        pickBtn.setAttribute('aria-expanded', String(open));
        if (open) pickList.innerHTML = pickerRows();
    }
    pickBtn.addEventListener('click', () => showPicker(ed.picker.hidden));
    ed.picker.querySelector('.etk-pg-be-picker-close').addEventListener('click', () => showPicker(false));
    pickList.addEventListener('click', ev => {
        const b = ev.target.closest('[data-pick]');
        if (!b || !ed.selected.size) return;
        if (b.dataset.pick === '+') {
            const g = ed.addGroup(ed.scopeId && ed.draft.some(x => x.id === ed.scopeId) ? ed.scopeId : null);
            putInto(g); showPicker(false); afterMove();
            ed.showTab('groups'); ed.focusName(g.id);
            return;
        }
        const g = ed.draft.find(x => x.id === b.dataset.pick);
        if (!g) return;
        putInto(g); showPicker(false); afterMove();
    });
    Object.assign(ed, { putInto, showPicker });
}

/** 찾기, 보기 고르기 (ed.refilter) */
function wireFilter(ed) {
    const search = ed.root.querySelector('.etk-pg-search input');
    const gripHint = ed.root.querySelector('.etk-pg-be-griphint');
    // ‘이 그룹 편집’은 그 그룹 토글만 보이게 시작 (다른 토글을 넣으려면 ‘전체’)
    ed.filter = ed.scopeId ? 'mine' : 'all';
    // 찾기: 토글 이름 · 내용 · 들어 있는 그룹(상위 그룹 포함) 이름, 한글은 초성 · 치는 중인 글자도
    // 이름 · 내용은 창이 열린 동안 안 바뀌니 처음 찾을 때 한 번만 다듬어 둠(그룹 이름은 고칠 수 있어 그때그때)
    const ownText = new Map();
    const searchText = (i, t) => {
        const id = ed.order[i].id, gOf = ed.groupOf(id);
        if (!ownText.has(id)) ownText.set(id, [koPrepare(ed.order[i].name), koPrepare(promptManager.getPromptById(id)?.content)]);
        const groupNames = gOf ? t.path(gOf).map(x => koPrepare(x.name)) : [];
        return [...ownText.get(id), ...groupNames];
    };
    function refilter() {
        const q = koPrepare(search.value);
        const t = ed.tree(), g = ed.draft.find(x => x.id === ed.sel), mine = new Set(g ? t.allItems(g) : []);
        ed.rows.forEach((li, i) => {
            const id = ed.order[i].id;
            const okF = ed.filter === 'all' || (ed.filter === 'changed' ? ed.movedHere(id) : ed.filter === 'mine' ? (ed.sel === '' ? !ed.groupOf(id) : mine.has(id)) : !ed.groupOf(id));
            li.hidden = !okF || (!!q && !searchText(i, t).some(text => koMatchPrepared(text, q)));
        });
        // ‘고른 그룹’ 보기: 그 그룹 토글을 그룹 안 순서대로 · 끌어서 순서 바꾸기
        const reorder = ed.filter === 'mine' && !!g && !q;
        ed.list.classList.toggle('etk-pg-be-reorder', reorder);
        const direct = new Set(reorder ? g.members : []);
        const seq = reorder ? [...g.members.map(id => ed.rowOf.get(id)).filter(Boolean), ...ed.rows.filter(li => !direct.has(li.dataset.id))] : ed.rows;
        if (seq.some((li, i) => ed.list.children[i] !== li)) ed.list.append(...seq);
        ed.rows.forEach(li => li.classList.toggle('etk-pg-ed-direct', direct.has(li.dataset.id)));
        gripHint.hidden = !reorder || !g.members.length;
        ed.root.querySelectorAll('.etk-pg-be-filter .etk-pg-ed-chip').forEach(c => c.setAttribute('aria-checked', String(c.dataset.f === ed.filter)));
    }
    ed.root.querySelectorAll('.etk-pg-be-filter .etk-pg-ed-chip').forEach(c => c.addEventListener('click', () => { ed.filter = c.dataset.f; refilter(); }));
    search.addEventListener('input', refilter);
    ed.refilter = refilter;
}

/** 토글 칸을 이음 (원래 한 함수 안에 있던 차례대로) */
export function wireToggleList(ed) {
    wireToggleRows(ed);
    wireRowState(ed);
    wireRename(ed);
    wirePicking(ed);
    wireCarry(ed);
    wireMoveButtons(ed);
    wireFilter(ed);
}
