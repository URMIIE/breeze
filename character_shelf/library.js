// 캐릭터 목록 창의 본 화면: 보기 셋(선반 · 목록 · 격자)을 위 칸 버튼으로 바꿈. 따로 있는 화면이 아니라 한 화면에서 보기만 바뀜.
// 선반 = 최근에 대화한 캐릭터 배너 줄 · 즐겨찾기 얼굴 줄 · 폴더 줄 · 옆으로 미는 줄 셋, 목록 · 격자 = 고른 정렬 차례의 전부(찾기 · 정렬 · 걸러내기 · 여러 개 고르기).
// 줄 · 카드를 누르면 바로 그 채팅으로, 별 · 태그 버튼은 그 자리에서 바꾸고, 정보 버튼은 정보 화면(info.js)을 엶.
// 누를 때마다 전부 다시 그리면 목록 스크롤이 맨 위로 튀었음: 바뀐 칸(목록 · 위 칸 · 아래 줄)만 다시 그린다.
import * as data from './data.js';
import * as tagWork from './tags.js';
import * as heroRotate from './hero-rotate.js';
import { koPrepare, koNameHit } from '../lib/ko-match.js';
import { libraryHtml, libTopHtml, listHtml, bulkHtml, tagPickHtml, shelfMainHtml, favsHtml, checkMark } from './view.js';

const LAYOUTS = ['shelf', 'list', 'grid'];

/** tags = 태그 걸러내기(실리태번 filters.js 의 태그 걸러내기 값과 같은 형식): selected = 붙은 것만, excluded = 붙은 것 빼고 */
const freshFilter = () => ({ fav: false, group: false, folder: false, tags: { selected: [], excluded: [] } });

/**
 * layout = 선반 | 목록 | 격자(설정 칸 layout 에 기억), rowTagKey = 태그 고르기를 펼친 줄 · 카드, scroll = 정보 화면에 갔다 올 때 되돌릴 목록 스크롤,
 * anchor = Shift+클릭 구간의 시작 { key, on }(마지막으로 하나를 고르거나 푼 칸과 그때 바뀐 쪽)
 */
export function freshState() {
    return {
        layout: 'shelf', query: '', sort: -1, sortOpen: false, filter: freshFilter(),
        picking: false, selected: new Set(), anchor: null, rowTagKey: null, tagQuery: '', bulkTagOpen: false, scroll: 0, railLeft: new Map(),
    };
}

const $in = (S, sel) => S.body.querySelector(sel);

// ── 목록 자료 ──
/** 태그 걸러내기가 걸렸는지 */
const tagFiltering = ({ selected, excluded }) => selected.length > 0 || excluded.length > 0;

/** 실리태번 목록과 같은 규칙(filters.js tagFilter): 고른 태그는 전부 붙어 있어야 하고(AND), 뺀 태그는 하나라도 붙어 있으면 숨김 */
function tagMatch(entry, { selected, excluded }) {
    const ids = data.tagIdsOf(entry);
    return selected.every(id => ids.includes(id)) && !excluded.some(id => ids.includes(id));
}

/** 태그로 거를 때 바탕 목록: 닫힌 폴더에 든 것은 그 폴더 태그를 고른 동안만 보임(실리태번 tags.js filterByTagState 와 같은 규칙) */
function tagBase(S, selected) {
    const closed = new Set(tagWork.allTags().filter(t => t.type === 'CLOSED').map(t => t.id));
    const shown = new Set(S.data.shown);
    return S.data.all.filter(e => shown.has(e) || data.tagIdsOf(e).every(id => !closed.has(id) || selected.includes(id)));
}

function filtered(S) {
    const L = S.lib, f = L.filter, q = koPrepare(L.query), byTag = tagFiltering(f.tags);
    // 폴더만 보기: 실리태번처럼 걸러내기에 건 태그의 폴더는 뺌
    const tagged = new Set([...f.tags.selected, ...f.tags.excluded]);
    if (f.folder) return { folders: S.data.folders.filter(x => !tagged.has(x.id) && (!q || koNameHit(x, q))) };
    // 이름으로 찾을 땐 닫힌 폴더에 든 것도 찾음: 폴더를 열어 봐야만 나오면 어디 넣었는지 잊은 캐릭터를 못 찾았음
    const base = q ? S.data.all : byTag ? tagBase(S, f.tags.selected) : S.data.shown;
    let list = byTag ? base.filter(e => tagMatch(e, f.tags)) : base;
    if (f.fav) list = list.filter(e => e.fav);
    if (f.group) list = list.filter(e => e.type === 'group');
    if (q) list = list.filter(e => koNameHit(e, q));
    const plain = !q && !f.fav && !f.group && !byTag;
    // 실리태번 목록처럼 폴더를 캐릭터 위에 먼저 둠(닫힌 폴더에 든 캐릭터는 폴더를 열어야 보임). 즐겨찾기 · 그룹 · 태그로 거를 땐 뺌
    const folders = f.fav || f.group || byTag ? [] : S.data.folders.filter(x => !q || koNameHit(x, q));
    return { folderList: folders, sections: [{ title: plain ? `전체 ${list.length}개` : `${list.length}개`, items: list }] };
}

const visibleEntries = (S) => (filtered(S).sections || []).flatMap(sec => sec.items);
const rowEntry = (S) => S.data.byKey.get(S.lib.rowTagKey) || null;
const selectedEntries = (S) => [...S.lib.selected].map(k => S.data.byKey.get(k)).filter(Boolean);

// 배너에 이미 나온 캐릭터: 이 브라우저에만 적음(창을 열 때마다 바뀌는 값이라 실리태번 설정에 두면 그때마다 설정 전체를 저장함)
const SEEN_KEY = 'breeze-shelf-hero-seen';
function loadSeen() {
    try {
        const saved = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {};
        return Object.fromEntries(['old', 'new', 'any'].map(kind => [kind, Array.isArray(saved[kind]) ? saved[kind] : []]));
    } catch { return {}; }
}
function saveSeen(seen) { try { localStorage.setItem(SEEN_KEY, JSON.stringify(seen)); } catch { /* 저장소가 막힌 브라우저: 순서만 안 밀림 */ } }

// ── 그리기 ──
function topHtml(S) { return libTopHtml(S.lib, data.SORTS, tagWork.allTags()); }
/** 선반: 찾기 칸에 글자가 있으면 이름이 맞는 카드 격자(닫힌 폴더에 든 것도 찾음) */
function shelfPart(S) {
    const q = koPrepare(S.lib.query);
    const hits = q ? S.data.all.filter(e => koNameHit(e, q)) : null;
    const shelf = data.shelfOf(S.data, S.lib.heroSeed, S.lib.heroSeen);
    saveSeen(shelf.heroSeen);
    return `<div class="bcs-shelf-main">${shelfMainHtml(shelf, S.data.folders, hits, Date.now())}</div>`;
}
function listPart(S) {
    if (S.lib.layout === 'shelf') return shelfPart(S);
    const r = filtered(S);
    const rowTagIds = rowEntry(S) ? data.tagIdsOf(rowEntry(S)) : [];
    const favs = favsHtml(S.data.all.filter(e => e.fav));
    return favs + listHtml(r.sections || [], r.folders || null, S.lib, rowTagIds, tagWork.allTags(), Date.now(), r.folderList || []);
}
function bulkPart(S) {
    const keys = selectedEntries(S).map(e => e.tagKey);
    const all = tagWork.allTags();
    const shared = tagWork.sharedTagIds(keys).map(id => all.find(t => t.id === id)).filter(Boolean);
    return bulkHtml(S.lib, shared, all);
}

export function paint(S) {
    S.body.innerHTML = libraryHtml({ top: topHtml(S), list: listPart(S), bulk: bulkPart(S) }, S.lib);
    const box = $in(S, '.bcs-list');
    if (box) box.scrollTop = S.lib.scroll;
    // 정보 화면이나 폴더 관리에서 돌아오면 배너와 각 선반을 보던 위치에 둔다.
    for (const rail of S.body.querySelectorAll('[data-rail]')) {
        const left = S.lib.railLeft.get(rail.dataset.rail);
        if (left !== undefined) rail.scrollLeft = left;
    }
    heroRotate.watch(S.body);
}

/**
 * 목록 칸만 다시 그림. 위아래 스크롤과 선반 줄마다 옆으로 민 자리를 그대로 둠:
 * 선반 카드의 별을 누르면 다시 그리는데, 그대로면 옆으로 밀어 둔 줄이 맨 앞으로 돌아갔음
 */
export function paintList(S, { resetScroll = false } = {}) {
    const box = $in(S, '.bcs-list');
    if (!box) return;
    const top = resetScroll ? 0 : box.scrollTop;
    const sideways = resetScroll ? [] : [...box.querySelectorAll('[data-rail]')].map(r => [r.dataset.rail, r.scrollLeft]);
    box.innerHTML = listPart(S);
    box.scrollTop = top;
    for (const [i, left] of sideways) {
        const rail = box.querySelector(`[data-rail="${i}"]`);
        if (rail) rail.scrollLeft = left;
    }
    heroRotate.watch(box);
}
// 글자마다 줄 전부를 새로 그리면 캐릭터가 많을 때 치는 동안 끊김(한글은 자모마다 입력이 옴): 치기를 잠깐 멈추면 한 번만 그림
const LIST_WAIT_MS = 150;   // 정한 값, 잰 값 아님
let listTimer = 0;
function paintListSoon(S) {
    clearTimeout(listTimer);
    listTimer = setTimeout(() => paintList(S, { resetScroll: true }), LIST_WAIT_MS);
}
/** 위 칸을 다시 그려도 걸러내기 버튼 줄의 옆 스크롤은 그대로(태그 버튼을 거듭 누를 때 줄이 맨 앞으로 튀지 않게) */
function paintTop(S) {
    const box = $in(S, '.bcs-lib-top');
    if (!box) return;
    const left = box.querySelector('.bcs-filters')?.scrollLeft || 0;
    box.outerHTML = topHtml(S);
    const row = $in(S, '.bcs-filters');
    if (row) row.scrollLeft = left;
}
function paintBulk(S) { const box = $in(S, '.bcs-bulk'); if (box) box.outerHTML = bulkPart(S); }
const focus = (S, name) => { const input = S.body.querySelector(`input[name="${name}"]`); input?.focus(); };

/** 창을 열 때: 마지막에 고른 보기(처음엔 선반), 정렬 이름은 실리태번에 지금 고른 것 */
export function enter(S) {
    S.view = 'library';
    S.lib.layout = LAYOUTS.includes(S.o.layout) ? S.o.layout : 'shelf';
    // 배너의 캐릭터를 고르는 값: 창을 열 때마다 새로, 열려 있는 동안은 그대로
    S.lib.heroSeed = Math.random();
    S.lib.heroSeen = loadSeen();
    S.lib.sort = data.currentSort();
    S.lib.scroll = 0;
}

/** 폴더 · 정보 화면으로 갈 때 목록 스크롤을 적어 둠(돌아오면 paint 가 되돌림) */
export function keepScroll(S) {
    S.lib.scroll = $in(S, '.bcs-list')?.scrollTop || 0;
    S.lib.railLeft.clear();
    for (const rail of S.body.querySelectorAll('[data-rail]')) {
        S.lib.railLeft.set(rail.dataset.rail, rail.scrollLeft);
    }
}

// ── 바꾼 뒤 다시 읽기 ──
function refresh(S) {
    S.data = data.readAll();
    for (const key of [...S.lib.selected]) if (!S.data.byKey.has(key)) S.lib.selected.delete(key);
    if (S.lib.rowTagKey && !S.data.byKey.has(S.lib.rowTagKey)) S.lib.rowTagKey = null;
    paintList(S);
    paintBulk(S);
}

// ── 누름 처리: 처리했으면 true ──
const ACTIONS = {
    'hero-dot': (S, H, el) => heroRotate.show(S.body, Number(el.dataset.i)),
    'sort-open': (S) => { S.lib.sortOpen = !S.lib.sortOpen; paintTop(S); },
    layout: (S, H, el) => {
        const layout = LAYOUTS.includes(el.dataset.layout) ? el.dataset.layout : 'shelf';
        if (S.lib.layout === layout) return;
        S.lib.railLeft.clear();
        // 선반에는 고르기가 없어서 고르던 것은 풂
        Object.assign(S.lib, { layout, rowTagKey: null, scroll: 0, sortOpen: false });
        if (layout === 'shelf') Object.assign(S.lib, { picking: false, bulkTagOpen: false, selected: new Set() });
        S.o.layout = layout;
        S.api.save();
        H.render();
    },
    sort: (S, H, el) => {
        const i = Number(el.dataset.i);
        if (data.setSort(i)) S.lib.sort = i;
        S.lib.sortOpen = false;
        paintTop(S);
        refresh(S);
    },
    filter: (S, H, el) => { const k = el.dataset.key; S.lib.filter[k] = !S.lib.filter[k]; paintTop(S); paintList(S); },
    'filter-tag': (S, H, el) => { cycleTag(S.lib.filter.tags, el.dataset.id); paintTop(S); paintList(S); },
    'filter-clear': (S) => { S.lib.filter = freshFilter(); paintTop(S); paintList(S); },
    picking: (S, H) => {
        const L = S.lib;
        L.picking = !L.picking;
        L.selected.clear();
        L.anchor = null;
        L.bulkTagOpen = false;
        L.rowTagKey = null;
        keepScroll(S);
        // 고르는 동안 폴더 줄이 빠져 캐릭터가 그만큼 밀림: 제목 줄이 보던 높이에 있게 스크롤을 맞춤
        const lineTop = () => $in(S, '.bcs-sec-pick')?.getBoundingClientRect().top ?? 0;
        const before = lineTop();
        H.render();
        const box = $in(S, '.bcs-list');
        if (box && before) box.scrollTop += lineTop() - before;
    },
    select: (S, H, el) => {
        if (takeSkipClick()) return;
        const key = el.dataset.key, set = S.lib.selected;
        setPicked(S, el, !set.has(key));
        S.lib.anchor = { key, on: set.has(key) };
        paintBulk(S);
    },
    'select-all': (S) => {
        S.lib.anchor = null;
        for (const e of visibleEntries(S)) if (e.type === 'character') S.lib.selected.add(e.key);
        paintList(S);
        paintBulk(S);
    },
    'select-none': (S) => { S.lib.selected.clear(); S.lib.anchor = null; paintList(S); paintBulk(S); },
    'row-fav': async (S, H, el) => {
        const e = S.data.byKey.get(el.dataset.key);
        if (!e) return;
        await data.toggleFavorite(e);
        refresh(S);
    },
    'row-tag': (S, H, el) => {
        const key = el.dataset.key;
        S.lib.rowTagKey = S.lib.rowTagKey === key ? null : key;
        S.lib.tagQuery = '';
        paintList(S);
        if (S.lib.rowTagKey) focus(S, 'tag-q');
    },
    'row-attach': (S, H, el) => { const e = rowEntry(S); if (!e) return; tagWork.attachTag({ id: el.dataset.id }, [e.tagKey]); afterTag(S, 'tag-q'); },
    'row-create': (S) => { const e = rowEntry(S); if (!e || !S.lib.tagQuery.trim()) return; tagWork.attachTag({ name: S.lib.tagQuery }, [e.tagKey]); afterTag(S, 'tag-q'); },
    'row-detach': (S, H, el) => { const e = rowEntry(S); if (!e) return; tagWork.detachTag(el.dataset.id, [e.tagKey]); afterTag(S); },
    'bulk-fav': async (S) => { await data.bulkFavorite(characterIds(S)); refresh(S); },
    'bulk-tag': (S) => { S.lib.bulkTagOpen = !S.lib.bulkTagOpen; S.lib.tagQuery = ''; paintBulk(S); if (S.lib.bulkTagOpen) focus(S, 'tag-q'); },
    'bulk-attach': (S, H, el) => { tagWork.attachTag({ id: el.dataset.id }, tagKeys(S)); afterTag(S, 'tag-q'); },
    'bulk-create': (S) => { if (!S.lib.tagQuery.trim()) return; tagWork.attachTag({ name: S.lib.tagQuery }, tagKeys(S)); afterTag(S, 'tag-q'); },
    'bulk-detach': (S, H, el) => { tagWork.detachTag(el.dataset.id, tagKeys(S)); afterTag(S); },
    'bulk-duplicate': async (S) => { await data.duplicate(characterIds(S)); S.lib.selected.clear(); S.lib.anchor = null; refresh(S); },
    'bulk-persona': async (S) => { await data.toPersona(characterIds(S)); refresh(S); },
    'bulk-delete': async (S) => { if (await data.deleteCharacters(characterIds(S))) refresh(S); },
};

/** 태그 버튼을 누를 때마다 실리태번 목록과 같은 차례(filters.js FILTER_STATES): 붙은 것만 → 붙은 것 빼고 → 풀기 */
function cycleTag(tags, id) {
    if (tags.selected.includes(id)) {
        tags.selected = tags.selected.filter(x => x !== id);
        tags.excluded = [...tags.excluded, id];
    } else if (tags.excluded.includes(id)) {
        tags.excluded = tags.excluded.filter(x => x !== id);
    } else {
        tags.selected = [...tags.selected, id];
    }
}

const characterIds = (S) => selectedEntries(S).filter(e => e.type === 'character').map(e => e.id);
const tagKeys = (S) => selectedEntries(S).map(e => e.tagKey);

/** 태그를 붙이거나 뗀 뒤: 친 글자는 비우고, 폴더 · 숨김이 바뀌었을 수 있어 목록도 다시 */
function afterTag(S, refocus) {
    S.lib.tagQuery = '';
    refresh(S);
    if (refocus) focus(S, refocus);
}

export function onClick(S, H, act, el) {
    const fn = ACTIONS[act];
    if (!fn) return false;
    Promise.resolve(fn(S, H, el)).catch(err => {
        console.error(`[Breeze] 캐릭터 목록 창 ${act}`, err);
        toastr.error('오류가 나서 하지 못했어요. 새로고침한 뒤 다시 해 보세요.');
    });
    return true;
}

// ── 끌어서 · Shift 로 여러 칸 고르기 ──
const EDGE_PX = 40;      // 목록 위 · 아래 끝에서 이만큼 안쪽부터 저절로 스크롤(정한 값, 잰 값 아님)
const EDGE_SPEED = 16;   // 저절로 스크롤할 때 한 프레임에 가장 많이 가는 px, 끝에 가까울수록 이 값에 가까워짐(정한 값, 잰 값 아님)
const HIT_STEP = 8;      // 빨리 끌어 한 프레임에 여러 칸을 건너뛸 때 지난 자리와 지금 자리 사이를 이 간격으로 짚음(정한 값, 잰 값 아님)
const DRAG_ENDS = ['pointerup', 'pointercancel', 'lostpointercapture'];

// 동그라미 누름 · Shift 누름은 pointerdown 에서 처리함: 손을 뗄 때 따라오는 click 이 그 칸을 한 번 더 바꾸지 않게 건너뜀.
// click 이 고르기 칸에 닿지 않는 경우(격자의 동그라미는 카드 버튼 밖에 있음)도 있어 다음 pointerdown 에서 풂
let skipClick = false;
function takeSkipClick() {
    const skip = skipClick;
    skipClick = false;
    return skip;
}

/** 고르기 중 그 칸(줄 · 카드)의 고르기 버튼. 고를 수 없는 칸(그룹)이면 null */
function pickButtonOf(el) {
    const btn = el?.closest('.bcs-row, .bcs-card')?.querySelector('.bcs-go[data-act="select"]');
    return btn && !btn.disabled ? btn : null;
}

/** 동그라미 하나를 다시 그림. 칸을 통째로 바꾸지 않음: 누른 동그라미가 사라지면 끌기를 붙잡고 있던 것이 풀림 */
function paintMark(mark, on) {
    const fresh = document.createElement('div');
    fresh.innerHTML = checkMark(on, true);
    mark.className = fresh.firstElementChild.className;
    mark.innerHTML = fresh.firstElementChild.innerHTML;
}

/** 한 칸을 on 쪽으로 맞추고 그 칸 동그라미만 다시 그림. 바뀌었으면 true */
function setPicked(S, btn, on) {
    const set = S.lib.selected, key = btn.dataset.key;
    if (set.has(key) === on) return false;
    if (on) set.add(key);
    else set.delete(key);
    const mark = btn.closest('.bcs-row, .bcs-card')?.querySelector('.bcs-check');
    if (mark) paintMark(mark, on);
    return true;
}

/**
 * Shift+클릭: 앞에 누른 칸부터 이 칸까지(보이는 차례) 같은 쪽으로. 실리태번 BulkEditOverlay toggleCharactersInRange 와 같은 뜻:
 * 이 칸이 바뀔 쪽이 앞에 누른 칸이 바뀐 쪽과 다르면 아무것도 안 하고, 구간의 시작은 그대로 둠
 */
function pickRange(S, box, btn) {
    const L = S.lib, on = !L.selected.has(btn.dataset.key);
    const buttons = [...box.querySelectorAll('.bcs-go[data-act="select"]:not(:disabled)')];
    const from = L.anchor ? buttons.findIndex(b => b.dataset.key === L.anchor.key) : -1;
    // 전체 선택이나 해제 뒤, 또는 이전 칸이 검색 결과에서 사라진 뒤엔 이번 칸부터 새로 시작한다.
    if (from < 0) {
        setPicked(S, btn, on);
        L.anchor = { key: btn.dataset.key, on };
        paintBulk(S);
        return;
    }
    if (L.anchor.on !== on) return;
    const to = buttons.indexOf(btn);
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) setPicked(S, buttons[i], on);
    paintBulk(S);
}

/** 위 끝 근처면 음수(위로), 아래 끝 근처면 양수, 아니면 0. 끝을 넘어선 손가락 · 마우스는 가장 빠르게 */
function edgeSpeed(y, r) {
    const up = r.top + EDGE_PX - y, down = y - (r.bottom - EDGE_PX);
    const depth = Math.max(up, down);
    if (depth <= 0) return 0;
    const speed = Math.ceil(EDGE_SPEED * Math.min(1, depth / EDGE_PX));
    return up > down ? -speed : speed;
}

/**
 * 목록 밖으로 나간 자리는 목록 안쪽으로 당겨 짚음: 저절로 스크롤해 들어오는 칸을 이어서 고르려고.
 * 좌우는 목록 좌우 여백(style.js .bcs-list 8px)보다 안쪽이어야 줄 · 카드에 닿음
 */
function insideBox(p, r) {
    const x = Math.min(Math.max(p.x, r.left + 12), r.right - 12);
    const y = Math.min(Math.max(p.y, r.top + 2), r.bottom - 2);
    return { x, y };
}

/** from 에서 to 까지 HIT_STEP 간격으로 짚어 지나간 칸을 모두 on 쪽으로. 하나라도 바뀌었으면 true */
function sweep(S, box, from, to, on) {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / HIT_STEP));
    let changed = false;
    for (let i = 1; i <= steps; i++) {
        const hit = document.elementFromPoint(from.x + (to.x - from.x) * i / steps, from.y + (to.y - from.y) * i / steps);
        const btn = hit && box.contains(hit) ? pickButtonOf(hit) : null;
        if (btn && setPicked(S, btn, on)) changed = true;
    }
    return changed;
}

/**
 * 동그라미를 누른 채 끌기: 지나간 칸을 모두 첫 칸이 바뀐 쪽과 같게(첫 칸이 고르는 쪽이면 다 고름, 골라져 있던 칸에서 시작하면 다 뺌).
 * 목록 위 · 아래 끝에 닿으면 손을 뗄 때까지 저절로 스크롤하며 이어서 고름.
 * 움직일 때마다 목록을 다시 그리지 않고 바뀐 칸 동그라미와 아래 줄만(캐릭터가 많으면 다시 그리기가 끌기를 끊기게 함), 프레임마다 한 번
 */
function dragPick(S, e, box, mark, startBtn) {
    const on = !S.lib.selected.has(startBtn.dataset.key);
    S.lib.anchor = { key: startBtn.dataset.key, on };
    setPicked(S, startBtn, on);
    paintBulk(S);
    let last = { x: e.clientX, y: e.clientY }, now = last, raf = 0;

    const frame = () => {
        raf = 0;
        if (!mark.isConnected) return;   // 끄는 중에 목록을 다시 그렸거나 창이 닫힘
        const r = box.getBoundingClientRect(), speed = edgeSpeed(now.y, r), before = box.scrollTop;
        if (speed) box.scrollTop += speed;
        if (sweep(S, box, insideBox(last, r), insideBox(now, r), on)) paintBulk(S);
        last = now;
        // 손가락을 끝에 대고 가만히 있어도 이어서 스크롤(더 갈 곳이 없으면 멈춤)
        if (box.scrollTop !== before) raf = requestAnimationFrame(frame);
    };
    const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        now = { x: ev.clientX, y: ev.clientY };
        if (!raf) raf = requestAnimationFrame(frame);
    };
    const end = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        cancelAnimationFrame(raf);
        mark.removeEventListener('pointermove', move);
        for (const type of DRAG_ENDS) mark.removeEventListener(type, end);
    };
    // 동그라미가 마우스 · 손가락을 붙잡아 목록 · 창 밖으로 나가도 움직임을 받음
    mark.setPointerCapture(e.pointerId);
    mark.addEventListener('pointermove', move);
    for (const type of DRAG_ENDS) mark.addEventListener(type, end);
}

/** 고르기 중 누름의 시작: Shift+누름은 구간 고르기, 동그라미 누름은 끌어서 고르기. 나머지 누름은 지금처럼 click 이 처리 */
export function onPointerDown(S, e) {
    skipClick = false;
    if (!S.lib.picking || S.lib.layout === 'shelf' || e.button > 0) return;
    const box = $in(S, '.bcs-list'), btn = pickButtonOf(e.target);
    if (!box || !btn || !box.contains(btn)) return;
    const mark = e.target.closest('.bcs-check');
    if (!e.shiftKey && !mark) return;
    // 마우스로 끌 때 이름 글자가 긁혀 골라지지 않게
    e.preventDefault();
    skipClick = true;
    if (e.shiftKey) pickRange(S, box, btn);
    else dragPick(S, e, box, mark, btn);
}

// ── 글 치기 ──
/** 찾기 칸 · 태그 이름 칸. 친 글자마다 그 칸 아래만 다시 그림(칸을 다시 그리면 입력이 끊김) */
export function onInput(S, input) {
    if (input.name === 'lib-q') {
        S.lib.query = input.value;
        S.lib.scroll = 0;
        S.lib.railLeft?.clear();
        paintListSoon(S);
        return true;
    }
    if (input.name === 'tag-q') {
        S.lib.tagQuery = input.value;
        repaintTagOptions(S, input);
        return true;
    }
    return false;
}

function repaintTagOptions(S, input) {
    const holder = input.closest('.bcs-tagpick');
    const bulk = !!input.closest('.bcs-bulk');
    const have = bulk ? tagWork.sharedTagIds(tagKeys(S)) : data.tagIdsOf(rowEntry(S) || { tagKey: '' });
    const tmp = document.createElement('div');
    tmp.innerHTML = tagPickHtml(have, S.lib.tagQuery, tagWork.allTags(), bulk ? 'bulk' : 'row');
    holder?.querySelector('.bcs-tagopts')?.replaceWith(tmp.querySelector('.bcs-tagopts'));
}

/** 태그 칸에서 Enter: 고를 수 있는 첫 태그(새 태그 만들기가 있으면 그것) */
export function onEnter(input) {
    if (input.name !== 'tag-q') return false;
    input.closest('.bcs-tagpick')?.querySelector('.bcs-tagopts button')?.click();
    return true;
}

/** Esc: 펼친 것부터 닫음. 닫을 것이 있었으면 true */
export function onEscape(S) {
    const L = S.lib;
    if (!L.rowTagKey && !L.bulkTagOpen && !L.sortOpen) return false;
    Object.assign(L, { rowTagKey: null, bulkTagOpen: false, sortOpen: false });
    paintTop(S);
    paintList(S);
    paintBulk(S);
    return true;
}
