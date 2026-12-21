// 프리셋 폴더: 저장값과 실리태번 프리셋 목록을 다루는 곳(화면은 list.js, detail.js).
// 저장 자리: extension_settings.breeze.options.preset_folders (api.options()).
//   view 'mine' | 'name', two(두 단), fold(지난 버전 접기), (새 프리셋은 늘 같은 계열 폴더에 자동으로 넣음, 옵션 없음. 예전 autoNew 값은 안 씀),
//   folders [{id,name,parentId,color,memo}], items {폴더 id: [이름]}, favorites [이름], notes {이름: 메모},
//   open {mine: [id], name: [키]}, nameFixed {이름: 키 또는 ''}, nameOrder [키], nameItems {키: [이름]}, nameLabels {키: 이름}, nameNotes {키: 메모},
//   seen [이름](새 프리셋 알아채기)
// 프리셋 칸(#settings_preset_openai)의 글이 프리셋 이름이다(값은 목록 번호).
import { openai_settings, openai_setting_names, oai_settings, promptManager } from '../../../../openai.js';
import { pluginPost } from '../lib/plugin-api.js';
import { emojiColor } from '../lib/emoji-color.js';
import { koPrepare, koMatchPrepared } from '../lib/ko-match.js';
import { sameKey, nameView, folderTree, autoGroups, pruneNameItems, assignAutoColors, currentColor, toggleCarry, applyToggles } from './core.js';

export const SELECT_ID = 'settings_preset_openai';
export const LOOSE = '';          // 폴더 밖
export const FAV = ':fav';  // 즐겨찾기 칸
let api = null;
let S = null;
const listeners = new Set();

export const select = () => document.getElementById(SELECT_ID);
export const ctx = () => SillyTavern.getContext();

export function init(a) {
    api = a;
    S = api.options();
    S.view = S.view === 'name' ? 'name' : 'mine';
    S.two = S.two === true;
    S.fold = S.fold !== false;
    for (const [k, v] of [['folders', []], ['favorites', []], ['nameOrder', []], ['seen', []]]) if (!Array.isArray(S[k])) S[k] = v;
    for (const k of ['items', 'notes', 'nameFixed', 'nameItems', 'nameLabels', 'nameNotes', 'nameColors', 'autoColors', 'autoHues']) if (!S[k] || typeof S[k] !== 'object' || Array.isArray(S[k])) S[k] = {};
    if (!S.open || typeof S.open !== 'object') S.open = {};
    for (const k of ['mine', 'name']) if (!Array.isArray(S.open[k])) S.open[k] = [];
    const pruned = pruneNameItems(S.nameItems, names(), S.nameFixed);   // 옮겨 간 이름이 떠난 폴더 순서 기록에 남던 것 정리
    // 색표를 차분하게 바꿈: 기억한 자동 색, 직접 고른 색을 같은 자리의 새 색으로
    let recolored = false;
    const move = (o, k) => { const c = currentColor(o[k]); if (c !== o[k]) { o[k] = c; recolored = true; } };
    for (const k of Object.keys(S.autoHues)) move(S.autoHues, k);
    for (const k of Object.keys(S.nameColors)) move(S.nameColors, k);
    for (const f of S.folders) if (f.color) move(f, 'color');
    if (paintFolders() || pruned || recolored) api.save();
    return S;
}
export const state = () => S;
/** 저장. 저장할 때마다 색을 안 받은 새 폴더에 자동 색을 붙여 같이 저장한다(build 는 읽기만) */
export function save() {
    if (batching) { saveLater = true; return; }
    paintFolders(); api?.save(); for (const fn of listeners) fn();
}
// 여러 개를 한 번에 바꿀 때(고른 것 옮기기, 즐겨찾기) 저장과 다시 그리기를 끝에 한 번만
let batching = 0, saveLater = false;
export function batch(fn) {
    batching++;
    try { return fn(); } finally {
        batching--;
        if (!batching && saveLater) { saveLater = false; save(); }
    }
}
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// ───────── 실리태번 프리셋 목록 ─────────
export function names() {
    const sel = select();
    return sel ? [...sel.options].map(o => o.textContent) : [];
}
export function current() {
    const sel = select();
    return sel?.selectedOptions?.[0]?.textContent ?? '';
}
export function choose(name) {
    const sel = select();
    const opt = sel && [...sel.options].find(o => o.textContent === name);
    if (!opt || opt.selected) return;
    $(sel).val(opt.value).trigger('change');
}
/** 프리셋이 바뀌면 fn. 떼는 함수를 돌려줌.
 *  프리셋 칸의 change 는 jQuery(choose 의 trigger)로 오면 addEventListener 듣기가 불리지 않아
 *  실리태번이 프리셋을 바꾼 뒤 보내는 OAI_PRESET_CHANGED_AFTER 를 들음 */
export function onPresetChange(fn) {
    const { eventSource, eventTypes } = ctx();
    const type = eventTypes?.OAI_PRESET_CHANGED_AFTER;
    if (!type) return () => {};
    eventSource.on(type, fn);
    return () => eventSource.removeListener(type, fn);
}

// ───────── 보기 ─────────
const has = (list, x) => list.includes(x);
/** 지금 보기의 목록: { favorites, folders: [{ id, label, depth, parentId, items, color(안 정했으면 자동 색), ownColor(정한 색, 없으면 ''), memo }], loose } (지금 있는 프리셋만) */
export function build(view = S.view) {
    const all = names();
    const present = new Set(all);
    const favorites = S.favorites.filter(n => present.has(n));
    if (view === 'name') {
        const v = nameView(all, { fixed: S.nameFixed, order: S.nameOrder, itemOrder: S.nameItems, labels: S.nameLabels });
        return {
            favorites,
            folders: colored(v.groups.map(g => ({ id: g.key, label: g.label, depth: 0, parentId: '', items: g.items, memo: S.nameNotes[g.key] || '', ownColor: S.nameColors[g.key] || '' }))),
            loose: v.loose,
        };
    }
    const tree = folderTree(S.folders);
    const placed = new Set();
    const folders = tree.ordered.map(f => {
        const items = (S.items[f.id] || []).filter(n => present.has(n) && !placed.has(n));
        items.forEach(n => placed.add(n));
        return { id: f.id, label: f.name, depth: tree.depth.get(f.id), parentId: tree.parentOf.get(f.id), items, ownColor: f.color || '', memo: f.memo || '' };
    });
    return { favorites, folders: colored(folders), loose: all.filter(n => !placed.has(n)) };
}
/** 폴더마다 color(정한 색, 없으면 자동 색)와 autoColor 를 붙인다. 읽기만 함: 자동 색은 paintFolders 가 저장할 때 붙임.
 * 자동 색 기억은 S.autoHues(색표를 14색으로 늘리고 차례를 섞으며 새로 붙임. 예전 S.autoColors 는 무지개 차례라 안 씀) */
function colored(folders) {
    // 직접 고른 색 > 이름 맨 앞 이모지 색 > 자동 색
    for (const f of folders) { f.autoColor = S.autoHues[f.id] || ''; f.color = f.ownColor || emojiColor(f.label) || f.autoColor; }
    return folders;
}
/** 두 보기의 폴더 중 자동 색이 없는 것에 색을 붙인다(S.autoHues 에 기억). 바뀌었으면 true. 저장은 부르는 쪽이 */
function paintFolders() {
    if (!names().length) return false;
    let changed = false;
    // 이모지 색이 있는 폴더는 정한 색이 있는 셈 쳐서 자동 색을 붙이지 않음
    for (const view of ['mine', 'name']) changed = assignAutoColors(build(view).folders.map(f => ({ id: f.id, ownColor: f.ownColor || emojiColor(f.label) || '' })), S.autoHues) || changed;
    return changed;
}
export const isOpen = (id) => has(S.open[S.view], id);
export function setOpen(id, open) {
    const list = S.open[S.view];
    const i = list.indexOf(id);
    if (open && i < 0) list.push(id);
    if (!open && i >= 0) list.splice(i, 1);
    save();
}
export function closeAll() { S.open[S.view] = []; save(); }
export function setView(view) { S.view = view === 'name' ? 'name' : 'mine'; save(); }
export function setTwo(on) { S.two = !!on; save(); }

// ───────── 옮기기 ─────────
/** 프리셋이 지금 보기에서 든 폴더 id(폴더 밖이면 '') */
export function folderOf(name, data = build()) {
    return data.folders.find(f => f.items.includes(name))?.id ?? LOOSE;
}
/**
 * 프리셋 옮기기. to: 폴더 id, LOOSE, FAV. before: 그 앞에 놓을 프리셋 이름(없으면 atStart 에 따라 맨 앞 또는 맨 끝)
 * 즐겨찾기 칸으로 옮기면 즐겨찾기에 더하고 그 안 차례만 바꾼다(폴더는 그대로)
 */
export function movePreset(name, to, before = null, atStart = false, autoOf = null) {
    if (to === FAV) {
        const list = S.favorites.filter(n => n !== name);
        const at = before ? list.indexOf(before) : (atStart ? 0 : list.length);
        list.splice(at < 0 ? list.length : at, 0, name);
        S.favorites = list;
        return save();
    }
    const data = build();
    if (S.view === 'name') {
        const from = folderOf(name, data);
        if (to !== from) {
            const auto = (autoOf || autoKeys())(name);
            if (to === auto) delete S.nameFixed[name]; else S.nameFixed[name] = to;
        }
        for (const k of Object.keys(S.nameItems)) {   // 떠난 폴더 순서 기록에서 뺌
            if (k === to) continue;
            S.nameItems[k] = S.nameItems[k].filter(n => n !== name);
            if (!S.nameItems[k].length) delete S.nameItems[k];
        }
        if (to !== LOOSE) {
            const items = (data.folders.find(f => f.id === to)?.items || []).filter(n => n !== name);
            const at = before ? items.indexOf(before) : (atStart ? 0 : items.length);
            items.splice(at < 0 ? items.length : at, 0, name);
            S.nameItems[to] = items;
        }
        return save();
    }
    for (const id of Object.keys(S.items)) S.items[id] = S.items[id].filter(n => n !== name);
    if (to !== LOOSE) {
        const items = (data.folders.find(f => f.id === to)?.items || []).filter(n => n !== name);
        const at = before ? items.indexOf(before) : (atStart ? 0 : items.length);
        items.splice(at < 0 ? items.length : at, 0, name);
        // 지금 없는 프리셋(휴지통에 간 것)의 자리는 잃지 않게 뒤에 붙여 둠
        const gone = (S.items[to] || []).filter(n => !items.includes(n));
        S.items[to] = [...items, ...gone];
    }
    save();
}
/** 여러 개를 한 폴더로(고르기 모드) */
export function movePresets(list, to) {
    const autoOf = S.view === 'name' ? autoKeys() : null;   // 여러 개를 옮겨도 이름별 묶기는 한 번만(이름 목록은 옮기는 동안 그대로)
    batch(() => { for (const n of list.slice().reverse()) movePreset(n, to, null, true, autoOf); });
}
/** 이름별 보기에서 프리셋이 이름으로 들어갈 키를 찾는 함수(없으면 LOOSE) */
function autoKeys() {
    const key = new Map();
    for (const g of autoGroups(names()).groups) for (const n of g.items) key.set(n, g.key);
    return (name) => key.get(name) ?? LOOSE;
}
/** 폴더 옮기기: before 폴더 앞에, 그 폴더와 같은 부모 아래로. before 가 null 이면 맨 끝 */
export function moveFolder(id, before) {
    if (id === before) return;
    if (S.view === 'name') {
        const order = build('name').folders.map(f => f.id).filter(k => k !== id);
        const at = before ? order.indexOf(before) : order.length;
        order.splice(at < 0 ? order.length : at, 0, id);
        S.nameOrder = order;
        return save();
    }
    const f = S.folders.find(x => x.id === id);
    const target = before && S.folders.find(x => x.id === before);
    if (!f) return;
    // 자기 아래 폴더 앞으로는 못 감(고리)
    if (target) {
        const tree = folderTree(S.folders);
        for (let p = target.parentId; p; p = tree.parentOf.get(p)) if (p === id) return;
    }
    const list = S.folders.filter(x => x !== f);
    f.parentId = target ? target.parentId || '' : f.parentId || '';
    const at = target ? list.indexOf(target) : list.length;
    list.splice(at, 0, f);
    S.folders = list;
    save();
}
/** 폴더를 다른 폴더 줄의 앞(before)이나 뒤(after)로: 뒤면 그 폴더 다음 형제 앞 */
export function moveFolderRel(id, targetId, where) {
    if (where === 'before') return moveFolder(id, targetId);
    const data = build();
    const target = data.folders.find(f => f.id === targetId);
    if (!target) return;
    const sibs = data.folders.filter(f => f.parentId === target.parentId && f.id !== id);
    const next = sibs[sibs.indexOf(target) + 1];
    if (next) return moveFolder(id, next.id);
    // 형제 가운데 마지막: 그 부모 아래 맨 끝
    if (S.view === 'name') return moveFolder(id, null);
    const f = S.folders.find(x => x.id === id);
    if (!f) return;
    f.parentId = target.parentId || '';
    S.folders = [...S.folders.filter(x => x !== f), f];
    save();
}
export function toggleFav(name, on = !S.favorites.includes(name)) {
    S.favorites = S.favorites.filter(n => n !== name);
    if (on) S.favorites.push(name);
    save();
}

// ───────── 폴더 고치기 ─────────
const newId = () => `pf${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export function addFolder(name, parentId = '') {
    const f = { id: newId(), name: String(name || '').trim() || '새 폴더', parentId };
    S.folders.push(f);
    save();
    return f.id;
}
export function editFolder(id, patch) {
    if (S.view === 'name') {
        if ('name' in patch) { const v = String(patch.name || '').trim(); if (v) S.nameLabels[id] = v; else delete S.nameLabels[id]; }
        if ('memo' in patch) { if (patch.memo) S.nameNotes[id] = patch.memo; else delete S.nameNotes[id]; }
        if ('color' in patch) { if (patch.color) S.nameColors[id] = patch.color; else delete S.nameColors[id]; }
        return save();
    }
    const f = S.folders.find(x => x.id === id);
    if (!f) return;
    if ('name' in patch) f.name = String(patch.name || '').trim() || f.name;
    if ('parentId' in patch) {
        const tree = folderTree(S.folders);
        let ok = patch.parentId !== id;
        for (let p = patch.parentId; ok && p; p = tree.parentOf.get(p)) if (p === id) ok = false;
        if (ok) f.parentId = patch.parentId || '';
    }
    if ('color' in patch) { if (patch.color) f.color = patch.color; else delete f.color; }
    if ('memo' in patch) { if (patch.memo) f.memo = patch.memo; else delete f.memo; }
    save();
}
/** 폴더 지우기: 안의 프리셋은 폴더 밖으로, 아래 폴더는 한 칸 위로(프리셋 파일은 그대로) */
export function removeFolder(id) {
    const f = S.folders.find(x => x.id === id);
    if (!f) return;
    for (const c of S.folders) if (c.parentId === id) c.parentId = f.parentId || '';
    S.folders = S.folders.filter(x => x !== f);
    delete S.items[id];
    delete S.autoColors[id]; delete S.autoHues[id];
    S.open.mine = S.open.mine.filter(x => x !== id);
    save();
}
/** 폴더 밖 프리셋을 이름별로 묶어 새 폴더로(내 폴더 보기의 정리 도구). 만든 폴더 수 */
export function folderizeLoose() {
    const loose = build('mine').loose;
    const { groups } = autoGroups(loose);
    for (const g of groups) {
        const id = addFolder(g.label);
        S.items[id] = g.items.slice();
    }
    save();
    return groups.length;
}

// ───────── 메모 ─────────
export const noteOf = (name) => S.notes[name] || '';
export function setNote(name, text) {
    if (String(text || '').trim()) S.notes[name] = String(text); else delete S.notes[name];
    save();
}

// ───────── 새 프리셋 자동 넣기 ─────────
/**
 * 지난번에 본 목록에 없던 프리셋을, 이름이 같은 계열인 프리셋이 가장 많이 든 내 폴더 맨 앞에 넣는다.
 * 이름별 보기는 원래 이름으로 묶이니 할 일이 없다. 처음 켤 때(본 목록이 비었을 때)는 넣지 않고 지금 목록만 기억
 */
export function placeNew() {
    const all = names();
    if (!all.length) return 0;
    const seen = new Set(S.seen);
    const fresh = S.seen.length ? all.filter(n => !seen.has(n)) : [];
    let placed = 0;
    if (fresh.length && S.folders.length) {
        const { groups } = autoGroups(all);
        const data = build('mine');
        for (const n of fresh) {
            if (data.folders.some(f => f.items.includes(n))) continue;
            const mates = groups.find(g => g.items.includes(n))?.items.filter(m => m !== n) || [];
            if (!mates.length) continue;
            const count = new Map();
            for (const m of mates) { const id = folderOf(m, data); if (id) count.set(id, (count.get(id) || 0) + 1); }
            const best = [...count].sort((a, b) => b[1] - a[1])[0];
            if (!best) continue;
            S.items[best[0]] = [n, ...(S.items[best[0]] || []).filter(x => x !== n)];
            data.folders.find(f => f.id === best[0])?.items.unshift(n);
            placed++;
        }
    }
    // 바뀐 게 있을 때만 저장(목록을 열 때마다 불려서, 늘 저장하면 열 때마다 설정 전체를 서버로 보냈음)
    const seenChanged = all.length !== seen.size || all.some(n => !seen.has(n));
    S.seen = all;
    if (placed || seenChanged) save();
    return placed;
}

// ───────── 이름 바꾸기, 휴지통 (서버 플러그인) ─────────
async function post(path, body) {
    let res;
    try { res = await pluginPost(`preset-files/${path}`, { api: 'openai', ...body }); } catch { res = null; }
    if (!res) throw new Error('서버 플러그인에 연결하지 못했어요');
    if (res.status === 503) {
        const why = await res.json().catch(() => ({}));
        throw new Error(why.error === 'off' ? '서버 플러그인 화면에서 프리셋 이름 바꾸기와 휴지통을 꺼 두었어요' : '서버 플러그인을 꺼 둬서 지금은 할 수 없어요');
    }
    if (res.status === 404) throw new Error('서버 플러그인이 예전 버전이에요. 업데이트한 뒤 실리태번 서버를 다시 켜 주세요');
    if (!res.ok) throw new Error(`서버가 거절했어요(${res.status})`);
    return res.json();
}
// 우리 저장값 안의 이름을 새 이름으로
function renameInState(from, to) {
    const swap = (list) => list.map(n => (n === from ? to : n));
    for (const id of Object.keys(S.items)) S.items[id] = swap(S.items[id]);
    for (const k of Object.keys(S.nameItems)) S.nameItems[k] = swap(S.nameItems[k]);
    S.favorites = swap(S.favorites);
    S.seen = swap(S.seen);
    if (from in S.notes) { S.notes[to] = S.notes[from]; delete S.notes[from]; }
    if (from in S.nameFixed) { S.nameFixed[to] = S.nameFixed[from]; delete S.nameFixed[from]; }
}
// 실리태번이 들고 있는 목록(이름 → 번호, 칸의 글, 고른 프리셋 이름)과 연결 프로필
function renameInMemory(from, to) {
    const idx = openai_setting_names[from];
    if (idx === undefined) return;
    delete openai_setting_names[from];
    openai_setting_names[to] = idx;
    const opt = select()?.querySelector(`option[value="${idx}"]`);
    if (opt) opt.textContent = to;
    if (oai_settings.preset_settings_openai === from) oai_settings.preset_settings_openai = to;
    for (const p of ctx().extensionSettings?.connectionManager?.profiles || []) if (p?.preset === from) p.preset = to;
}
/** pairs [{from,to}] 를 서버에서 바꾸고 화면 쪽도 맞춘다. 돌려주는 것: 서버 결과 */
export async function renamePresets(pairs) {
    const { results } = await post('rename', { pairs });
    const { eventSource, event_types } = ctx();
    for (const r of results) {
        if (!r.ok || r.same) continue;
        await eventSource.emit(event_types.PRESET_RENAMED_BEFORE, { apiId: 'openai', oldName: r.from, newName: r.to });
        renameInMemory(r.from, r.to);
        renameInState(r.from, r.to);
        await eventSource.emit(event_types.PRESET_RENAMED, { apiId: 'openai', oldName: r.from, newName: r.to });
    }
    ctx().saveSettingsDebounced();
    save();
    return results;
}
/** 휴지통으로. 지금 쓰는 프리셋은 빼고 보낸다. 돌려주는 것: { results, days, skipped } */
export async function trashPresets(list) {
    const now = current();
    const go = list.filter(n => n !== now);
    const out = go.length ? await post('trash', { names: go }) : { results: [], days: 30 };
    const { eventSource, event_types } = ctx();
    for (const r of out.results) {
        if (!r.ok) continue;
        const idx = openai_setting_names[r.name];
        if (idx !== undefined) {
            select()?.querySelector(`option[value="${idx}"]`)?.remove();
            delete openai_setting_names[r.name];
        }
        await eventSource.emit(event_types.PRESET_DELETED, { apiId: 'openai', name: r.name });
    }
    ctx().saveSettingsDebounced();
    save();
    return { ...out, skipped: list.includes(now) ? now : null };
}
export const trashList = () => post('trash-list', {});
/** 휴지통에서 아주 지우기. items 가 없으면 휴지통 전부 */
export const purgeTrash = (items) => post('trash-delete', items ? { items } : { all: true }).then(d => d.results || []);
export const duplicateGroups = () => post('duplicates', {}).then(d => d.groups || []);
/** 휴지통에서 되살려 목록 끝에 넣는다(폴더 자리는 저장값에 남아 있어 그대로 돌아감) */
export async function restorePreset(id, name) {
    const r = await post('restore', { id, name });
    if (!r.ok) return r;
    let data;
    try { data = JSON.parse(r.text); } catch { data = {}; }
    openai_settings.push(data);
    const idx = openai_settings.length - 1;
    openai_setting_names[name] = idx;
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = name;
    select()?.append(opt);
    S.seen = [...new Set([...S.seen, name])];
    save();
    return r;
}

// ───────── 다른 버전의 켜고 끈 토글 가져오기 ─────────
// 지금 쓰는 프리셋은 화면에서 켜고 끈 상태(아직 프리셋 파일에 저장하지 않은 것까지), 그 밖은 실리태번이 들고 있는 프리셋 값
const presetOf = (name) => (name === current() ? oai_settings : openai_settings[openai_setting_names[name]]);
/** from 프리셋의 켜고 끈 상태를 to 로 가져오면 바뀔 토글(core.js toggleCarry) */
export const carryPlan = (from, to) => toggleCarry(presetOf(from), presetOf(to));
/**
 * 고른 토글을 name 프리셋에 넣고 프리셋 파일에 저장한다. 지금 쓰는 프리셋이면 화면의 토글도 바로 바꾼다. 돌려주는 것: 바꾼 수.
 * 파일에는 실리태번이 들고 있는 그 프리셋 값에 토글만 바꿔 넣어 보낸다(화면에서 고치고 아직 저장하지 않은 다른 값은 딸려 가지 않게)
 */
export async function carryToggles(name, changes) {
    const stored = openai_settings[openai_setting_names[name]];
    if (!stored) throw new Error('프리셋을 찾을 수 없어요');
    const next = structuredClone(stored);
    const n = applyToggles(next, changes);
    const res = await fetch('/api/presets/save', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ apiId: 'openai', name, preset: next }) });
    if (!res.ok) throw new Error(`프리셋을 저장하지 못했어요(${res.status})`);
    applyToggles(stored, changes);
    if (name !== current()) return n;
    const live = applyToggles(oai_settings, changes);
    if (typeof promptManager?.renderDebounced === 'function') promptManager.renderDebounced(); else promptManager?.render?.();
    ctx().saveSettingsDebounced();
    return Math.max(n, live);
}

/** 찾기: 초성(ㄹㅁㄴ → 레모나), 치는 중인 글자도 맞게. NFD 이름도 sameKey 로 NFC 로 맞춘 뒤 비교 */
export const matches = (name, q) => matcher(q)(name);
// 이름마다 다듬은 글을 기억해 둠: 찾기 칸에 글자를 칠 때마다 프리셋 이름 전체를 다시 다듬었음
const nameKeys = new Map();
/** 찾을 글 q 를 한 번만 다듬어 둔 비교 함수(목록 전체를 견줄 때) */
export function matcher(q) {
    const k = koPrepare(sameKey(q));
    return (name) => {
        let t = nameKeys.get(name);
        if (t === undefined) { if (nameKeys.size > 3000) nameKeys.clear(); nameKeys.set(name, t = koPrepare(sameKey(name))); }
        return koMatchPrepared(t, k);
    };
}
