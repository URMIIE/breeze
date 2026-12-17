// 프롬프트 그룹: 기본 제공 그룹과 다른 프리셋, 柏宝箱 그룹 가져오기
import { saveSettingsDebounced } from '../../../../../script.js';
import { escapeHtml } from '../../../../utils.js';
import { getPresetManager } from '../../../../preset-manager.js';
import {
    tr, readBoxGroups, LIST_ID, presetKey, CONTAINER_ID, settings, presetData, nfcName, presetIndex, fileGroups,
    presetKeys, appHooks,
} from './core.js';
import { openGroupEditor } from './editor.js';

const boxSource = groups => ({ key: '\u0000box', label: tr`柏宝箱 (BaiBai Box) groups in this preset — ${groups.length} groups`, near: true, load: () => ({ groups, names: {} }) });
function importFromBox() {
    const groups = readBoxGroups();
    if (!groups) return toastr.info(tr`This preset has no 柏宝箱 (BaiBai Box) groups.`, tr`Prompt Folders`);
    return openGroupEditor({ sources: [boxSource(groups)] });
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
        loadBundle().then(() => {
            const cur = document.getElementById(LIST_ID);
            if (appHooks.isLive() && cur && presetKey() === key) renderOffer(cur);
        });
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

/** 다른 프리셋(예: 예전 버전)의 그룹을 지금 프리셋으로. 이름이 비슷한 프리셋이 먼저 */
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
    await openGroupEditor({ sources: [...(bundled ? [bundleSource(bundled)] : []), ...(box ? [boxSource(box)] : []), ...list.map(x => ({ key: x.k, label: `${x.k}(${tr`${x.n} groups`})`, near: x.near, load: () => ({ groups: groupsOf(x.k), names: namesOf(x.k) }) }))] });
}

/** 그룹 색 고르기: 서로 어울리는 견본 10개 + 자동(이모지·차례) + 직접 고르기 */

export { importFromBox, loadBundle, bundleFor, usesBundle, useBundle, renderOffer, importFromPreset };
