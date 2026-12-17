// 프롬프트 그룹: 설정 칸의 AI 지시문 묶음과 기본 그룹 줄
import { saveSettingsDebounced } from '../../../../../script.js';
import { POPUP_TYPE, callGenericPopup } from '../../../../popup.js';
import { escapeHtml } from '../../../../utils.js';
import { tr, presetKey, settings, presetData, newId } from './core.js';
import { promptSets, activeSet, BUILTIN_SETS, setText, saveSetText, notifyPromptSets, PS_EVENT } from './ai.js';
import { loadBundle, bundleFor, usesBundle, useBundle } from './bundles.js';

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
        const fixed = !cur || !!cur.builtin;   // 기본으로 들어 있는 묶음은 이름 바꾸기와 지우기만 막음(글은 고칠 수 있음)
        box.classList.toggle('etk-pg-ps-default', fixed);
        if (document.activeElement !== nameIn) nameIn.value = fixed ? '' : (cur.name || '');
        if (document.activeElement !== ga) ga.value = setText(cur, 'group');
        if (document.activeElement !== tr2) tr2.value = setText(cur, 'trans');
        nameIn.closest('.etk-pg-ps-namerow').hidden = fixed;
    };
    pills.addEventListener('click', ev => {
        const b = ev.target.closest('button');
        if (!b) return;
        if (b.classList.contains('etk-pg-ps-add')) {
            const sets = promptSets();
            const x = { id: newId(), name: tr`Instructions ${sets.length + 1}`, group: ga.value.trim() || setText(null, 'group'), trans: tr2.value.trim() || setText(null, 'trans'), ...(activeSet()?.subEmoji ? { subEmoji: true } : {}) };
            sets.push(x);
            settings().promptSet = x.id;
        } else settings().promptSet = b.dataset.set || '';
        saveSettingsDebounced();
        ga.blur(); tr2.blur();
        notifyPromptSets();
        if (b.classList.contains('etk-pg-ps-add')) nameIn.select();
    });
    nameIn.addEventListener('input', () => { const cur = activeSet(); if (!cur || cur.builtin) return; cur.name = nameIn.value; saveSettingsDebounced(); notifyPromptSets(); });
    ga.addEventListener('input', () => saveSetText(activeSet(), 'group', ga.value));
    tr2.addEventListener('input', () => saveSetText(activeSet(), 'trans', tr2.value));
    box.querySelectorAll('[data-etk-pg-reset]').forEach(b => b.addEventListener('click', () => {
        const ta = b.dataset.etkPgReset === 'etk_pg_aiGroupRules' ? ga : tr2;
        ta.blur();
        saveSetText(activeSet(), ta === ga ? 'group' : 'trans', null);
    }));
    del.addEventListener('click', async () => {
        const cur = activeSet(); if (!cur || cur.builtin) return;
        if (!(await callGenericPopup(escapeHtml(tr`Delete the instruction set "${cur.name || tr`(no name)`}"?`), POPUP_TYPE.CONFIRM))) return;
        settings().promptSets = promptSets().filter(x => x !== cur);
        settings().promptSet = BUILTIN_SETS[0].id;
        saveSettingsDebounced();
        notifyPromptSets();
    });
    const onChange = () => { if (!box.isConnected) return void document.removeEventListener(PS_EVENT, onChange); paint(); };
    document.addEventListener(PS_EVENT, onChange);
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

export { bindPromptSets, fillBundleRow };
