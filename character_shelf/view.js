// 캐릭터 목록 창의 HTML 만들기. 실리태번을 읽지 않고 받은 값으로만 그린다(그림 시험 페이지에서도 그대로 씀).
// 사진은 처음부터 src 에 넣고 loading="lazy" 로 브라우저가 보일 때 받게 한다.
//   data-src 에 두고 지켜보기(IntersectionObserver)로 한 박자 늦게 넣었더니, 창을 다시 그릴 때마다(더하기 메뉴 등) 사진이 비었다 채워지며 깜빡였음

import { koPrepare, koNameHit } from '../lib/ko-match.js';
import { esc } from '../lib/util.js';
// 태그 색은 사용자가 실리태번 색 고르기로 넣은 값: style 에 넣기 전에 색 형식만 남김
const COLOR = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([0-9.,%\s]+\))$/i;
const safeColor = (c) => (COLOR.test(String(c || '').trim()) ? String(c).trim() : '');

const DAY = 86400000;
/** 마지막으로 대화한 때를 '오늘 · 어제 · 3일 전 · 2달 전 · 1년 전'으로(날짜 기준) */
function ago(ms, now = Date.now()) {
    if (!ms) return '대화 없음';
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    if (ms >= today.getTime()) return '오늘';
    const days = Math.ceil((today.getTime() - ms) / DAY);
    if (days <= 1) return '어제';
    if (days < 30) return `${days}일 전`;
    if (days < 365) return `${Math.floor(days / 30)}달 전`;
    return `${Math.floor(days / 365)}년 전`;
}

const firstChar = (name) => [...String(name || '?').trim()][0] || '?';
const icon = (name, extra = '') => `<i class="fa-solid fa-${name}${extra}" aria-hidden="true"></i>`;
const STAR = '<i class="fa-solid fa-star bcs-star" aria-label="즐겨찾기"></i>';

/** 얼굴: 사진 한 장, 그룹은 구성원 얼굴 넷까지, 사진이 없으면 이름 첫 글자. inner = 얼굴 위에 얹을 것(별 등) */
function faceHtml(urls, name, cls = '', inner = '') {
    const n = Math.min(urls.length, 4);
    if (!n) return `<span class="bcs-face bcs-mono ${cls}">${esc(firstChar(name))}${inner}</span>`;
    const imgs = urls.slice(0, 4).map(u => `<img src="${esc(u)}" loading="lazy" alt="" draggable="false">`).join('');
    return `<span class="bcs-face bcs-c${n} ${cls}">${imgs}${inner}</span>`;
}

// ── 머리 줄 ──
function hbtn(act, iconName, label, on = false) {
    return `<button type="button" class="bcs-hbtn${on ? ' bcs-on' : ''}" data-act="${act}" aria-label="${label}" title="${label}"${on ? ' aria-pressed="true"' : ''}>${icon(iconName)}</button>`;
}
/** s: { view: 'library'(선반, 목록, 격자를 고르는 본 화면) | 'folder' | 'manage'(폴더 관리) | 'add'(캐릭터 추가) | 'info' | 'editor'(실리태번 편집 화면), editing }. 돌아가기는 본 화면 말고 모두에, 닫기는 모든 화면 맨 오른쪽 */
export function headHtml(s) {
    const left = s.view === 'library' ? '' : hbtn('back', 'chevron-left', '돌아가기');
    const right = [];
    if (s.view === 'library') right.push(hbtn('add', 'plus', '캐릭터 추가'), hbtn('manage', 'folder-tree', '폴더 관리'));
    if (s.view === 'folder') right.push(hbtn('tag-edit', 'pen', '폴더 편집', s.editing));
    right.push(hbtn('drawer', 'address-card', '실리태번 캐릭터 관리 열기'), hbtn('close', 'xmark', '닫기'));
    return `<span class="bcs-hl">${left}</span><span class="bcs-grip"></span><span class="bcs-hr">${right.join('')}</span>`;
}

// ── 추가 화면 ──
const ADD_ICON = { wait: 'clock', busy: 'spinner fa-spin', world: 'book', fail: 'triangle-exclamation' };
const ADD_NOTE = { wait: '기다리는 중', busy: '가져오는 중' };

function addRowHtml(row, byKey) {
    if (row.state !== 'done') {
        return `<div class="bcs-add-row${row.state === 'fail' ? ' bcs-add-fail' : ''}"><span class="bcs-add-ic">${icon(ADD_ICON[row.state])}</span>`
            + `<span class="bcs-row-txt"><b>${esc(row.name)}</b><small>${esc(ADD_NOTE[row.state] ?? row.note)}</small></span></div>`;
    }
    const e = byKey.get(row.key);
    if (!e) return '';   // 추가한 뒤에 지운 캐릭터
    return `<div class="bcs-add-row"><button type="button" class="bcs-add-open" data-act="info" data-key="${esc(e.key)}">${faceHtml(e.faces, e.name)}`
        + `<span class="bcs-row-txt"><b>${esc(e.name)}</b><small>추가했어요</small></span></button>`
        + `<button type="button" class="bcs-add-go" data-act="go" data-key="${esc(e.key)}">대화하기</button></div>`;
}

export const addRowsHtml = (rows, byKey) => rows.map(row => addRowHtml(row, byKey)).join('');

/** s = { rows, urls }(add.js) */
export function addHtml(s, byKey) {
    return '<div class="bcs-shelf bcs-add"><div class="bcs-fm-title"><b>캐릭터 추가</b></div>'
        + '<input type="file" name="add-files" multiple hidden accept=".json,image/png,.yaml,.yml,.charx,.byaf">'
        + `<button type="button" class="bcs-add-pick" data-act="add-pick">${icon('file-import')}<b>캐릭터 파일 고르기</b>`
        + '<small>여러 개를 한 번에 고를 수 있어요</small><small class="bcs-add-drop">여기로 끌어다 놓아도 돼요</small></button>'
        + `<div class="bcs-add-url"><textarea name="add-urls" rows="2" placeholder="주소 붙여 넣기 (한 줄에 하나씩)" aria-label="가져올 주소">${esc(s.urls)}</textarea>`
        + '<button type="button" class="bcs-fm-new" data-act="add-urls">가져오기</button></div>'
        + `<div class="bcs-fm-acts bcs-add-acts"><button type="button" data-act="new-character">${icon('user-plus')}새 캐릭터 만들기</button>`
        + `<button type="button" data-act="new-group">${icon('users-gear')}새 그룹 만들기</button></div>`
        + `<div class="bcs-add-rows" aria-live="polite">${addRowsHtml(s.rows, byKey)}</div></div>`;
}

/** 찾기 결과에만: 닫힌 폴더에 들어 있던 것이면 어느 폴더인지(목록에서는 폴더를 열어야 보이는 것이라) */
const folderNote = (e, found) => (found && e.inFolder ? `${esc(e.inFolder)} 폴더, ` : '');
const finding = (s) => !!s.query?.trim();
/** 정보 버튼: 카드 · 줄을 누르면 바로 가고, 이 버튼만 그 캐릭터 정보 화면을 엶 */
const infoBtn = (e) => `<button type="button" class="bcs-info" data-act="info" data-key="${esc(e.key)}" aria-label="${esc(e.name)} 정보">${icon('circle-info')}</button>`;

// ── 선반 ──
/**
 * 세로 사진 카드. 카드 위 버튼(정보 등)은 카드 누름 버튼 안에 넣을 수 없어(버튼 안 버튼) 사진 자리에 겹친 형제 칸(bcs-ov)에 둠.
 * o = { act: 카드를 누를 때 일(기본 go), star: 사진 위 별 표시, over: 사진 위에 둘 버튼들, mark: 고르기 표시, disabled }
 */
function cardHtml(e, now, o = {}) {
    const { act = 'go', star = e.fav, over = infoBtn(e), mark = '', disabled = false, found = false } = o;
    return `<div class="bcs-card"><button type="button" class="bcs-go" data-act="${act}" data-key="${esc(e.key)}"${disabled ? ' disabled' : ''}>`
        + `<span class="bcs-photo">${faceHtml(e.faces, e.name, '', star ? STAR : '')}</span>`
        + `<b>${esc(e.name)}</b><small>${folderNote(e, found)}${ago(e.last, now)}</small></button>`
        + `<span class="bcs-ov">${mark}${over}</span></div>`;
}

/** 즐겨찾기 얼굴 줄(실리태번 핫스왑과 같은 자료): 선반 맨 위, 목록 · 격자에서도 목록 위에 늘 둠 */
export function favsHtml(favs) {
    if (!favs.length) return '<div class="bcs-note bcs-favs">즐겨찾기한 캐릭터가 여기에 모여요</div>';
    const faces = favs.map(e => `<button type="button" class="bcs-fav" data-act="go" data-key="${esc(e.key)}">${faceHtml(e.faces, e.name)}<span>${esc(e.name)}</span></button>`);
    return `<div class="bcs-strip bcs-favs">${faces.join('')}</div>`;
}

function folderTileHtml(f) {
    return `<button type="button" class="bcs-folder" data-act="folder" data-id="${esc(f.id)}">${folderTilesHtml(f, 3)}<span>${esc(f.name)}</span><small>${f.items.length}명</small></button>`;
}

function foldersHtml(folders) {
    if (!folders.length) return '';
    return `<div class="bcs-rail-h"><span>폴더</span></div><div class="bcs-strip bcs-folders">${folders.map(folderTileHtml).join('')}</div>`;
}

/** 선반 줄 카드: 사진 위에 격자 카드와 같은 별 버튼(누르면 바로 켜고 끔). 별 표시(STAR)는 빼서 별이 둘 겹치지 않게 */
const railCardHtml = (e, now) => cardHtml(e, now, { star: false, over: favBtn(e) + infoBtn(e) });

/** data-rail = 몇째 줄인지: 별을 눌러 다시 그린 뒤 줄마다 옆으로 민 자리를 되돌릴 때 씀(library.js) */
function railHtml(rail, i, now) {
    if (!rail.items.length && i > 0) return '';
    const body = rail.items.length
        ? `<div class="bcs-rail" data-rail="${i}">${rail.items.map(e => railCardHtml(e, now)).join('')}</div>`
        : '<div class="bcs-note">아직 대화한 캐릭터가 없어요</div>';
    return `<div class="bcs-rail-h"><span>${rail.title}</span></div>${body}`;
}

function hitsHtml(hits, now) {
    if (!hits.length) return '<div class="bcs-empty">맞는 이름이 없어요</div>';
    return `<div class="bcs-grid">${hits.map(e => cardHtml(e, now, { found: true })).join('')}</div>`;
}

// 배너 위 작은 글: 왜 이 캐릭터가 떴는지(data.js shelfOf 의 heroes 종류)
const HERO_NOTE = {
    recent: (e, now) => `마지막 대화 | ${ago(e.last, now)}`,
    old: (e, now) => `오랜만이에요, ${ago(e.last, now)}`,
    // 이미 대화한 캐릭터는 처음 만나는 사이가 아니라 '최근에 추가한'
    new: (e) => (e.last ? '최근에 추가한' : '처음 만나는'),
    any: () => '오늘의 우연',
};

/** 선반 맨 위 큰 배너 하나. 배너를 누르면 정보 화면, 오른쪽 아래 버튼은 목록에서 캐릭터를 누른 것과 같게(채팅 목록을 먼저 띄우는 확장이 있으면 그 목록, 없으면 마지막 채팅) */
function heroHtml({ entry: e, kind }, now) {
    const key = esc(e.key);
    return `<div class="bcs-hero"><button type="button" class="bcs-hero-open" data-act="info" data-key="${key}">${faceHtml(e.photo, e.name)}`
        + `<span class="bcs-hero-txt"><small>${HERO_NOTE[kind](e, now)}</small><b>${esc(e.name)}</b></span></button>`
        + `<button type="button" class="bcs-hero-go" data-act="go" data-key="${key}">${e.last ? '이어서 대화' : '대화하기'}</button></div>`;
}

/** 옆으로 넘겨 보는 배너 줄. data-rail: 별을 눌러 다시 그려도 넘긴 자리 그대로. 배너가 없으면 뺌 */
function heroesHtml(heroes, now) {
    if (!heroes.length) return '';
    // 몇째 배너인지 보이는 점(누르면 그 배너로). 하나뿐이면 뺌. 켜진 점과 넘기기는 hero-rotate.js
    const dots = heroes.length > 1
        ? `<div class="bcs-hero-dots">${heroes.map((h, i) => `<button type="button" data-act="hero-dot" data-i="${i}" aria-label="${esc(h.entry.name)}"></button>`).join('')}</div>`
        : '';
    return `<div class="bcs-heroes" data-rail="hero">${heroes.map(h => heroHtml(h, now)).join('')}</div>${dots}`;
}

/** 선반 본문(찾는 중이면 찾은 카드 격자) */
export function shelfMainHtml(shelf, folders, hits, now) {
    if (hits) return hitsHtml(hits, now);
    return heroesHtml(shelf.heroes, now) + favsHtml(shelf.favs) + foldersHtml(folders) + shelf.rails.map((r, i) => railHtml(r, i, now)).join('');
}

function searchBoxHtml(cls, value, placeholder, name) {
    return `<label class="bcs-search ${cls}">${icon('magnifying-glass')}<input type="search" name="${name}" value="${esc(value)}" placeholder="${placeholder}" autocomplete="off" enterkeyhint="search"></label>`;
}

// ── 폴더 안 ──
const KINDS = [
    { type: 'OPEN', label: '목록에도 보임', help: '이 폴더 캐릭터도 목록과 선반에 같이 나와요' },
    { type: 'CLOSED', label: '폴더 안에만', help: '이 폴더 캐릭터는 폴더를 열어야 보여요' },
    { type: 'NONE', label: '태그로만', help: '일반 태그로만 쓰고 폴더 줄에는 나오지 않아요' },
];
// 태그 색 고르기(정한 몇 가지, 잰 값 아님): 실리태번 태그 관리의 색 고르기 대신 이 창 안에서 바로 누르게
const SWATCHES = ['', 'rgba(222, 120, 120, 0.55)', 'rgba(230, 160, 90, 0.55)', 'rgba(215, 190, 90, 0.55)', 'rgba(120, 180, 120, 0.55)', 'rgba(100, 170, 190, 0.55)', 'rgba(120, 140, 210, 0.55)', 'rgba(170, 130, 200, 0.55)', 'rgba(150, 150, 150, 0.55)'];

function tagEditHtml(tag) {
    const swatch = (c) => `<button type="button" class="bcs-sw${(tag.color || '') === c ? ' bcs-on' : ''}" data-act="tag-color" data-color="${esc(c)}" aria-label="${c ? '이 색' : '색 없음'}" style="background:${c || 'transparent'}">${c ? '' : icon('xmark')}</button>`;
    const kind = KINDS.find(k => k.type === tag.type) || KINDS[2];
    return `<div class="bcs-edit" data-tag="${esc(tag.id)}">`
        + `<label>이름<input class="bcs-name" name="tag-name" value="${esc(tag.name)}" autocomplete="off" enterkeyhint="done"></label>`
        + `<label>색<span class="bcs-swatches">${SWATCHES.map(swatch).join('')}</span></label>`
        + `<label>폴더 종류<span class="bcs-seg">${KINDS.map(k => `<button type="button" data-act="tag-kind" data-type="${k.type}" class="${k.type === kind.type ? 'bcs-on' : ''}">${k.label}</button>`).join('')}</span></label>`
        + `<span class="bcs-help">${kind.help}</span></div>`;
}

/** 정렬 버튼과 펼친 정렬 목록(본 화면 위 칸과 폴더 화면이 같은 것). s = { sort: 고른 SORTS 번호, sortOpen } */
function sortBtnHtml(s, sorts) {
    const label = sorts[s.sort]?.label ?? '실리태번 정렬';
    return `<button type="button" class="bcs-chip bcs-sortbtn${s.sortOpen ? ' bcs-on' : ''}" data-act="sort-open" aria-expanded="${s.sortOpen}">${icon('arrow-down-wide-short')}<span>${label}</span></button>`;
}
function sortListHtml(s, sorts) {
    if (!s.sortOpen) return '';
    return `<div class="bcs-sorts">${sorts.map((o, i) => `<button type="button" data-act="sort" data-i="${i}" class="${i === s.sort ? 'bcs-on' : ''}">${o.label}${i === s.sort ? icon('check') : ''}</button>`).join('')}</div>`;
}

export function folderSortHtml(s, sorts) {
    return `<div class="bcs-folder-sort"><div class="bcs-filters">${sortBtnHtml(s, sorts)}</div>${sortListHtml(s, sorts)}</div>`;
}

/** items = 그 폴더에서 고른 정렬로 줄 세운 것(머리의 얼굴 모음은 folder.items 차례 그대로) */
export function folderViewHtml(folder, tag, editing, now, items, sort, sorts) {
    const faces = folder.items.flatMap(e => e.faces.slice(0, 1)).slice(0, 4);
    const kind = (KINDS.find(k => k.type === folder.type) || KINDS[2]).label;
    return `<div class="bcs-shelf"><div class="bcs-folder-top">${faceHtml(faces, folder.name)}<span class="bcs-row-txt"><b>${esc(folder.name)}</b><small>${folder.items.length}명</small></span><span class="bcs-kind">${kind}</span></div>`
        + (editing && tag ? tagEditHtml(tag) : '')
        + (items.length ? `${folderSortHtml(sort, sorts)}<div class="bcs-grid">${items.map(e => cardHtml(e, now)).join('')}</div>` : '<div class="bcs-empty">이 폴더에 든 캐릭터가 없어요</div>')
        + '</div>';
}

// ── 폴더 관리 ──
const kindOf = (type) => KINDS.find(k => k.type === type) || KINDS[2];

/** 캐릭터 넣기 후보(이 폴더에 없는 캐릭터 · 그룹 중 친 글자가 든 것). 누르면 그 자리에서 넣음 */
export function managePickOptsHtml(options) {
    const buttons = options.map(e => `<button type="button" data-act="manage-put" data-key="${esc(e.key)}">${esc(e.name)}</button>`);
    return `<div class="bcs-tagopts">${buttons.length ? buttons.join('') : '<span class="bcs-help">넣을 캐릭터가 없어요</span>'}</div>`;
}

/** 지우기를 누르면 같은 자리에서 한 번 더 묻기(창을 띄우지 않음) */
function manageAskHtml(row) {
    return `<div class="bcs-fm-ask"><span class="bcs-help">'${esc(row.name)}' 폴더를 지울까요? 안에 든 캐릭터는 지워지지 않아요</span>`
        + `<div class="bcs-fm-acts"><button type="button" data-act="manage-del-no">취소</button><button type="button" class="bcs-fm-del" data-act="manage-del-yes">${icon('trash-can')}지우기</button></div></div>`;
}

/** 펼친 줄: 폴더 화면과 같은 편집 칸(이름 · 색 · 폴더 종류) 안 아래에 캐릭터 넣기 · 지우기 */
function manageOpenHtml(row, m, options) {
    const acts = m.asking ? manageAskHtml(row)
        : `<div class="bcs-fm-acts"><button type="button" class="${m.picking ? 'bcs-on' : ''}" data-act="manage-pick" aria-expanded="${m.picking}">${icon('user-plus')}캐릭터 넣기</button>`
            + `<button type="button" class="bcs-fm-del" data-act="manage-del">${icon('trash-can')}지우기</button></div>`;
    const pick = m.picking && !m.asking
        ? `<div class="bcs-tagpick bcs-fm-pick">${searchBoxHtml('', m.pickQuery, '이름으로 찾기', 'manage-q')}${managePickOptsHtml(options)}</div>`
        : '';
    return `<div class="bcs-fm-open">${tagEditHtml(row).replace(/<\/div>$/, '')}${acts}${pick}</div></div>`;
}

/** 폴더 줄: 끌기 손잡이 · 얼굴(빈 폴더는 폴더 아이콘) · 이름 · 사람 수 · 종류 · 펼침 화살표 */
function manageRowHtml(row, m, options) {
    const open = m.openId === row.id;
    const face = row.items.length ? folderTilesHtml(row, 3) : `<span class="bcs-fm-empty">${icon('folder')}</span>`;
    const count = row.items.length ? `${row.items.length}명` : '비어 있음';
    return `<div class="bcs-fm-item" data-id="${esc(row.id)}"><div class="bcs-fm-row${open ? ' bcs-on' : ''}">`
        + `<span class="bcs-fm-drag" aria-hidden="true">${icon('grip-vertical')}</span>`
        + `<button type="button" class="bcs-fm-go" data-act="manage-open" data-id="${esc(row.id)}" aria-expanded="${open}">${face}`
        + `<span class="bcs-fm-txt"><b>${esc(row.name)}</b><small>${count}</small></span><span class="bcs-kind">${kindOf(row.type).label}</span>`
        + `<span class="bcs-fm-chev">${icon(open ? 'chevron-up' : 'chevron-down')}</span></button></div>`
        + (open ? manageOpenHtml(row, m, options) : '') + '</div>';
}

/**
 * 폴더 관리 화면. rows = 실리태번 태그 차례의 태그마다 { 태그 값, items: 붙은 캐릭터 · 그룹 }, m = { openId, picking, pickQuery, asking },
 * foldersOn = 태그를 폴더로 쓰기, options = 펼친 줄의 캐릭터 넣기 후보.
 * 폴더(목록에도 보임 · 폴더 안에만)와 태그로만인 것을 따로 묶고, 끌기는 묶음 안에서만(.bcs-fm-group).
 * 맨 아래 스위치 줄은 목록 스크롤 밖에 늘 보이게
 */
export function manageHtml(rows, m, foldersOn, options) {
    const folders = rows.filter(r => r.type !== 'NONE'), plain = rows.filter(r => r.type === 'NONE');
    const part = (list, label, hint) => (list.length
        ? `<div class="bcs-fm-sec"><span>${label} ${list.length}</span>${hint ? '<span>드래그해서 순서 바꾸기</span>' : ''}</div>`
            + `<div class="bcs-fm-group">${list.map(r => manageRowHtml(r, m, options)).join('')}</div>`
        : '');
    const list = `<div class="bcs-fm-title"><b>폴더 관리</b><button type="button" class="bcs-fm-new" data-act="manage-new">${icon('folder-plus')}새 폴더</button></div>`
        + part(folders, '폴더', true) + part(plain, '태그', !folders.length)
        + (rows.length ? '' : '<div class="bcs-empty">아직 폴더가 없어요</div>');
    const foot = `<div class="bcs-fm-foot"><button type="button" class="bcs-fm-switch" role="switch" aria-checked="${foldersOn}" data-act="manage-folders">`
        + '<span class="bcs-fm-st"><b>태그를 폴더로 쓰기</b><small>끄면 폴더 없이 모든 캐릭터가 목록에 나와요</small></span><span class="bcs-fm-track"></span></button></div>';
    return `<div class="bcs-fm"><div class="bcs-fm-list">${list}</div>${foot}</div>`;
}

// ── 본 화면: 선반 · 목록 · 격자 ──
const FILTERS = [
    { key: 'fav', icon: 'star', label: '즐겨찾기만' },
    { key: 'group', icon: 'users', label: '그룹만' },
    { key: 'folder', icon: 'folder', label: '폴더만' },
];

const layoutBtn = (s, layout, iconName, label) => `<button type="button" class="${s.layout === layout ? 'bcs-on' : ''}" data-act="layout" data-layout="${layout}" aria-pressed="${s.layout === layout}" aria-label="${label}" title="${label}">${icon(iconName)}</button>`;

/**
 * 창 위쪽: 이름으로 찾기와 보기 버튼(선반, 목록, 격자), 그 아래 정렬과 걸러내기 버튼 줄, 펼친 정렬 목록.
 * 첫 줄은 어느 보기에서나 같음: 한 보기에만 있는 버튼을 이 줄에 두면 보기를 바꿀 때 보기 버튼이 밀려 다른 버튼을 누르게 됨.
 * 선반은 첫 줄만: 선반 줄은 저마다 차례(최근, 오래, 많은)가 있어 정렬과 걸러내기가 듣지 않음
 */
export function libTopHtml(s, sorts, tagList) {
    const layouts = `<span class="bcs-layout">${layoutBtn(s, 'shelf', 'layer-group', '선반으로 보기')}${layoutBtn(s, 'list', 'list', '목록으로 보기')}${layoutBtn(s, 'grid', 'table-cells-large', '격자로 보기')}</span>`;
    if (s.layout === 'shelf') return `<div class="bcs-lib-top bcs-lib-top-shelf"><div class="bcs-lib-row">${searchBoxHtml('', s.query, '이름으로 찾기', 'lib-q')}${layouts}</div></div>`;
    const tf = s.filter.tags;
    const anyFilter = s.filter.fav || s.filter.group || s.filter.folder || tf.selected.length > 0 || tf.excluded.length > 0;
    const fbtn = (f) => `<button type="button" class="bcs-chip${s.filter[f.key] ? ' bcs-on' : ''}" data-act="filter" data-key="${f.key}" aria-pressed="${!!s.filter[f.key]}">${icon(f.icon)}<span>${f.label}</span></button>`;
    const dot = (t) => (safeColor(t.color) ? `<span class="bcs-dot" style="background:${safeColor(t.color)}"></span>` : '');
    // 태그 버튼은 세 가지: 안 걸림 · 붙은 것만(bcs-on) · 붙은 것 빼고(bcs-out, 이름에 취소선)
    const tbtn = (t) => {
        const on = tf.selected.includes(t.id), out = tf.excluded.includes(t.id);
        const cls = on ? ' bcs-on' : out ? ' bcs-out' : '';
        const label = out ? ` aria-label="${esc(t.name)} 빼고"` : '';
        return `<button type="button" class="bcs-chip${cls}" data-act="filter-tag" data-id="${esc(t.id)}" aria-pressed="${on}"${label}>${dot(t)}<span>${esc(t.name)}</span></button>`;
    };
    return `<div class="bcs-lib-top"><div class="bcs-lib-row">${searchBoxHtml('', s.query, '이름으로 찾기', 'lib-q')}`
        + `${layouts}</div>`
        + `<div class="bcs-filters">${sortBtnHtml(s, sorts)}`
        + FILTERS.map(fbtn).join('') + tagList.map(tbtn).join('')
        + (anyFilter ? `<button type="button" class="bcs-chip bcs-clear" data-act="filter-clear">${icon('filter-circle-xmark')}<span>필터 해제</span></button>` : '')
        + `</div>${sortListHtml(s, sorts)}</div>`;
}

/** 별 버튼(목록 줄 오른쪽, 격자 · 선반 카드 사진 위에 같은 것) */
function favBtn(e) {
    return `<button type="button" class="bcs-tool bcs-tool-fav${e.fav ? ' bcs-fav-on' : ''}" data-act="row-fav" data-key="${esc(e.key)}" aria-pressed="${e.fav}" aria-label="즐겨찾기">${icon('star')}</button>`;
}

/** 별 · 태그 버튼(목록 줄 오른쪽, 격자 카드 사진 위에 같은 것) */
function toolBtns(e, s) {
    const tagOn = s.rowTagKey === e.key;
    return favBtn(e)
        + `<button type="button" class="bcs-tool bcs-tool-tag${tagOn ? ' bcs-on' : ''}" data-act="row-tag" data-key="${esc(e.key)}" aria-expanded="${tagOn}" aria-label="태그">${icon('tag')}</button>`;
}

export const checkMark = (picked, pickable) => `<span class="bcs-check${picked ? ' bcs-on' : ''}${pickable ? '' : ' bcs-off'}">${picked ? icon('check') : ''}</span>`;

/** 태그 고르기를 펼친 칸(목록은 줄 밑, 격자는 그 카드가 있는 줄 밑 한 줄 전체) */
function rowTagsHtml(e, s, rowTagIds, allTags) {
    if (s.picking || s.rowTagKey !== e.key) return '';
    const label = s.layout === 'grid' ? `<b class="bcs-rowtags-name">${esc(e.name)}</b>` : '';
    return `<div class="bcs-rowtags">${label}${tagChipsHtml(allTags.filter(t => rowTagIds.includes(t.id)), 'row', s.tagQuery, allTags, true)}</div>`;
}

/** 격자 카드: 카드를 누르면 바로 감(고르기 중엔 고름), 사진 위에 별 · 태그 · 정보 버튼 */
function gridCardHtml(e, s, now) {
    if (s.picking) {
        const pickable = e.type === 'character';
        return cardHtml(e, now, { act: 'select', star: false, over: '', mark: checkMark(s.selected.has(e.key), pickable), disabled: !pickable, found: finding(s) });
    }
    return cardHtml(e, now, { star: false, over: toolBtns(e, s) + infoBtn(e), found: finding(s) });
}

/**
 * 폴더 얼굴 모음: 든 캐릭터마다 크기가 다른 동그라미(거품 무리). 그룹의 네모 모음과 다르게 보이게.
 * 사람 수마다 정한 자리(정사각 안 왼쪽 · 위 · 지름, %): 동그라미끼리 닿지 않게 둠(정한 값, 잰 값 아님).
 * max = 격자는 다섯, 선반 폴더 칸은 작아서 셋. 넘는 사람은 동그라미를 더 늘리지 않고 오른쪽 아래 +N 글로
 */
const BUBBLES = {
    1: [[16, 16, 68]],
    2: [[12, 14, 54], [59, 55, 32]],
    3: [[13, 12, 52], [63, 45, 30], [31, 67, 28]],
    4: [[12, 11, 50], [65, 12, 28], [57, 48, 34], [22, 67, 26]],
    5: [[12, 12, 48], [63, 12, 26], [57, 44, 34], [23, 66, 28], [4, 64, 16]],
    6: [[12, 12, 48], [63, 12, 26], [57, 44, 34], [25, 66, 28], [4, 64, 16], [56, 82, 16]],
};
function bubbleHtml(e, [left, top, size]) {
    const place = `left:${left}%;top:${top}%;width:${size}%;--bcs-size:${size}`;
    if (e.faces[0]) return `<img class="bcs-bubble" style="${place}" src="${esc(e.faces[0])}" loading="lazy" alt="" draggable="false">`;
    return `<span class="bcs-bubble bcs-bubble-mono" style="${place}">${esc(firstChar(e.name))}</span>`;
}
function folderTilesHtml(f, max) {
    // 사진 있는 캐릭터를 먼저(사진 없는 것은 첫 글자 동그라미라 뒤로)
    const items = [...f.items].sort((a, b) => Boolean(b.faces[0]) - Boolean(a.faces[0])).slice(0, max);
    if (!items.length) return faceHtml([], f.name);
    const spots = BUBBLES[items.length];
    const rest = f.items.length - items.length;
    const more = rest > 0 ? `<span class="bcs-bubble-more">+${rest}</span>` : '';
    return `<span class="bcs-face bcs-bubbles"><span class="bcs-bubbles-in">${items.map((e, i) => bubbleHtml(e, spots[i])).join('')}${more}</span></span>`;
}

function folderCardHtml(f) {
    return `<div class="bcs-card"><button type="button" class="bcs-go" data-act="folder" data-id="${esc(f.id)}"><span class="bcs-photo bcs-photo-folder">${folderTilesHtml(f, 5)}</span>`
        + `<b>${esc(f.name)}</b><small>폴더, ${f.items.length}명</small></button></div>`;
}

/** 목록 · 격자 맨 위 폴더 줄: 옆으로 넘기는 한 줄(폴더가 많아도 캐릭터가 아래로 밀리지 않게), 선반 보기 폴더 줄과 같은 칸 */
function folderStripHtml(list) {
    return `<div class="bcs-sec">폴더 ${list.length}개</div><div class="bcs-strip bcs-folders bcs-lib-folders" data-rail="folders">${list.map(folderTileHtml).join('')}</div>`;
}

/** 목록 줄: 줄을 누르면 바로 감(고르기 중엔 고름), 오른쪽에 별 · 태그 · 정보 버튼(실리태번 목록에서 별 · 태그를 바로 누르던 것처럼) */
function rowHtml(e, s, rowTagIds, allTags, now) {
    const key = esc(e.key);
    if (s.picking) {
        const pickable = e.type === 'character';
        return `<div class="bcs-row"><button type="button" class="bcs-go" data-act="select" data-key="${key}"${pickable ? '' : ' disabled'}>`
            + `${checkMark(s.selected.has(e.key), pickable)}${faceHtml(e.faces, e.name)}${rowTextHtml(e, now, finding(s))}</button></div>`;
    }
    return `<div class="bcs-row"><button type="button" class="bcs-go" data-act="go" data-key="${key}">${faceHtml(e.faces, e.name)}${rowTextHtml(e, now, finding(s))}</button>`
        + `<span class="bcs-tools">${toolBtns(e, s)}${infoBtn(e)}</span></div>`
        + rowTagsHtml(e, s, rowTagIds, allTags);
}

function rowTextHtml(e, now, found = false) {
    return `<span class="bcs-row-txt"><b>${esc(e.name)}</b><small>${e.type === 'group' ? '그룹, ' : ''}${folderNote(e, found)}${ago(e.last, now)}</small></span>`;
}

function folderRowHtml(f) {
    const faces = f.items.flatMap(e => e.faces.slice(0, 1)).slice(0, 4);
    return `<div class="bcs-row"><button type="button" class="bcs-go" data-act="folder" data-id="${esc(f.id)}">${faceHtml(faces, f.name, 'bcs-sq')}<span class="bcs-row-txt"><b>${esc(f.name)}</b><small>폴더, ${f.items.length}명</small></span>${icon('chevron-right', ' bcs-dim')}</button></div>`;
}

/**
 * 목록 · 격자. s.layout = 'list'(줄) | 'grid'(세로 사진 카드 격자).
 * sections = [{title, items}], folders = 폴더만 볼 때, rowTagIds = 태그 고르기를 펼친 것에 붙은 태그.
 * 격자는 칸마다 따로 격자를 둠: 한 격자에 칸 제목까지 넣으면 펼친 태그 칸 자리를 뒤 카드가 메울 때 다음 칸 카드가 끼어들었음
 */
export function listHtml(sections, folders, s, rowTagIds, allTags, now, folderList = []) {
    const grid = s.layout === 'grid';
    const wrap = (inner) => (grid ? `<div class="bcs-grid bcs-libgrid">${inner}</div>` : inner);
    const folderPart = (list) => `<div class="bcs-sec">폴더 ${list.length}개</div>${wrap(list.map(grid ? folderCardHtml : folderRowHtml).join(''))}`;
    if (folders) return folders.length ? folderPart(folders) : '<div class="bcs-empty">보이는 폴더가 없어요</div>';
    const head = folderList.length && !s.picking ? folderStripHtml(folderList) : '';
    const item = grid
        ? (e) => gridCardHtml(e, s, now) + rowTagsHtml(e, s, rowTagIds, allTags)
        : (e) => rowHtml(e, s, rowTagIds, allTags, now);
    const pick = s.picking ? '' : `<button type="button" class="bcs-pickbtn" data-act="picking">${icon('check-double')}<span>고르기</span></button>`;
    const parts = sections.filter(sec => sec.items.length).map(sec => `<div class="bcs-sec bcs-sec-pick"><span>${sec.title}</span>${pick}</div>${wrap(sec.items.map(item).join(''))}`);
    return head + (parts.length ? parts.join('') : '<div class="bcs-empty">맞는 캐릭터가 없어요</div>');
}

/**
 * 붙은 태그(x 로 떼기)와 태그 고르기. scope = 누를 때 일 이름의 앞머리: tag(정보 화면) · row(목록 줄) · bulk(여러 개).
 * open = 고르기를 펼쳤는지(목록 줄은 태그 버튼을 누른 것이 곧 펼친 것)
 */
function tagChipsHtml(entryTags, scope, query, allTags, open, pickHave = entryTags.map(t => t.id)) {
    const chips = entryTags.map(t => `<span class="bcs-tag"${safeColor(t.color) ? ` style="background:${safeColor(t.color)}"` : ''}><span>${esc(t.name)}</span><button type="button" data-act="${scope}-detach" data-id="${esc(t.id)}" aria-label="${esc(t.name)} 태그 떼기">${icon('xmark')}</button></span>`);
    const add = open ? '' : `<button type="button" class="bcs-tag-add" data-act="${scope}-open">+ 태그</button>`;
    const chipRow = chips.length || add ? `<div class="bcs-tags">${chips.join('')}${add}</div>` : '';
    return chipRow + (open ? tagPickHtml(pickHave, query, allTags, scope) : '');
}

// 폴더 = 폴더 종류인 태그. 정보 화면은 아래 폴더 줄에만 보여서 위 태그 줄과 태그 고르기에서 뺌(같은 이름이 두 곳에 나오던 것)
const isFolderTag = (t) => t.type === 'OPEN' || t.type === 'CLOSED';
/** 정보 화면 태그 고르기에서 뺄 것: 이미 붙은 태그 + 모든 폴더(새 태그 만들기의 같은 이름 확인은 allTags 그대로) */
export const infoPickHave = (haveIds, allTags) => [...haveIds, ...allTags.filter(isFolderTag).map(t => t.id)];

/** 태그 고르기: 붙어 있지 않은 태그 중 친 글자가 든 것, 같은 이름이 없으면 새 태그 만들기 */
export function tagPickHtml(haveIds, query, allTags, scope) {
    const q = koPrepare(query), typed = query.trim().toLowerCase();
    const options = allTags.filter(t => !haveIds.includes(t.id) && (!q || koNameHit(t, q)));
    const exact = allTags.some(t => t.name.toLowerCase() === typed);
    const buttons = options.map(t => `<button type="button" data-act="${scope}-attach" data-id="${esc(t.id)}">${esc(t.name)}</button>`);
    if (q && !exact) buttons.unshift(`<button type="button" class="bcs-new" data-act="${scope}-create">새 태그 '${esc(query.trim())}' 만들기</button>`);
    return `<div class="bcs-tagpick" data-scope="${scope}">${searchBoxHtml('', query, '태그 이름', 'tag-q')}`
        + `<div class="bcs-tagopts">${buttons.length ? buttons.join('') : '<span class="bcs-help">더 붙일 태그가 없어요. 이름을 적으면 새로 만들 수 있어요</span>'}</div></div>`;
}

function moreMenuHtml(e) {
    const row = (act, iconName, text) => `<button type="button" data-act="${act}">${icon(iconName)}<span>${text}</span></button>`;
    const rows = e.type === 'group'
        ? [row('edit', 'pen-to-square', '그룹 편집 열기'), row('delete', 'trash-can', '그룹 삭제')]
        : [row('edit', 'pen-to-square', '카드 편집 열기'), row('duplicate', 'clone', '복제'), row('persona', 'user-tag', '페르소나로 만들기'), row('delete', 'trash-can', '삭제')];
    return `<div class="bcs-menu bcs-more" role="menu">${rows.join('')}</div>`;
}

// ── 정보 화면 ──

/** 날짜를 '2026. 10. 4.' 형식으로(실리태번 locale 과 상관없이 같은 형식) */
function dateText(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
}
/** 대화 용량: 1MB 넘으면 MB(소수 한 자리), 아니면 KB */
const sizeText = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)}MB` : `${Math.round(bytes / 1024)}KB`);

/** 대화 수 · 마지막으로 대화한 때 · 대화 용량 세 칸 */
function tilesHtml(e, sum, now) {
    const tile = (iconName, value, label) => `<span class="bcs-tile">${icon(iconName)}<b>${esc(value)}</b><small>${esc(label)}</small></span>`;
    return '<div class="bcs-tiles">'
        + tile('comments', sum?.count ?? '…', '대화')
        + tile('clock', ago(e.last, now), e.last ? dateText(e.last) : '마지막 대화')
        + tile('database', sizeText(e.size), '대화 용량')
        + '</div>';
}

/** 정보 줄 하나: 아이콘 · 이름 · 값(값은 이미 만든 HTML) */
const factHtml = (iconName, label, value) => `<div class="bcs-fact">${icon(iconName)}<span>${label}</span>${value}</div>`;

// 그룹 · 폴더 줄: 든 곳 이름과 '+ 그룹' · '+ 폴더'(누르면 줄 밑에 고르기)
const PLACES = {
    group: { label: '그룹', icon: 'users', hint: '그룹 이름', none: '넣을 수 있는 그룹이 없어요' },
    folder: { label: '폴더', icon: 'folder', hint: '폴더 이름', none: '넣을 수 있는 폴더가 없어요' },
};

/** 고르기 후보 버튼(친 글자가 든 것). 누르면 그 자리에서 넣음 */
export function placeOptsHtml(kind, options, query) {
    const q = koPrepare(query);
    const shown = options.filter(o => !q || koNameHit(o, q));
    const buttons = shown.map(o => `<button type="button" data-act="${kind}-put" data-id="${esc(o.id)}">${esc(o.name)}</button>`);
    const empty = options.length ? '맞는 이름이 없어요' : PLACES[kind].none;
    return `<div class="bcs-tagopts">${buttons.length ? buttons.join('') : `<span class="bcs-help">${empty}</span>`}</div>`;
}

/** place = { in: 든 곳 [{ id, name }], out: 넣을 수 있는 곳 }, open = 고르기를 펼쳤는지 */
/** 들어 있는 곳 이름. 폴더는 여기서 뺌(태그 줄에는 폴더를 안 보이게 해서 뺄 곳이 여기뿐) */
function placeNameHtml(kind, x) {
    if (kind !== 'folder') return `<em>${esc(x.name)}</em>`;
    return `<em class="bcs-place-in"><span>${esc(x.name)}</span><button type="button" data-act="folder-detach" data-id="${esc(x.id)}" aria-label="${esc(x.name)} 폴더에서 빼기">${icon('xmark')}</button></em>`;
}

function placeRowHtml(kind, place, open, query) {
    const P = PLACES[kind];
    const names = place.in.map(x => placeNameHtml(kind, x)).join('');
    const add = open ? '' : `<button type="button" class="bcs-tag-add" data-act="${kind}-open">+ ${P.label}</button>`;
    const row = factHtml(P.icon, P.label, `<div class="bcs-fact-chips">${names}${add}</div>`);
    if (!open) return row;
    return row + `<div class="bcs-tagpick bcs-fact-pick">${searchBoxHtml('', query, P.hint, `${kind}-q`)}${placeOptsHtml(kind, place.out, query)}</div>`;
}

// 제작자 태그는 한 줄에 들어갈 만큼만(정한 수, 잰 값 아님), 나머지는 +N
const CREATOR_TAGS = 6;

/**
 * 카드 정보 줄. 없는 것(월드인포를 안 붙인 카드, 그룹이 하나도 없는 설치본 등)은 줄째 뺌: 빈칸으로 두면 무엇이 빠졌는지 읽어야 했음.
 * f = { created, world, greetings(못 읽었으면 null), creatorTags, groups, folders }, groups · folders 는 줄을 뺄 때 null
 */
function factsHtml(f, s) {
    const extra = f.creatorTags.length - CREATOR_TAGS;
    const ctags = f.creatorTags.slice(0, CREATOR_TAGS).map(t => `<em>${esc(t)}</em>`).join('') + (extra > 0 ? `<em>+${extra}</em>` : '');
    const rows = [
        f.created && factHtml('calendar', '만든 날', `<b>${dateText(f.created)}</b>`),
        f.world && factHtml('book-atlas', '월드인포', `<b>${esc(f.world)}</b>`),
        f.greetings !== 0 && factHtml('comment-dots', '그리팅', `<b>${f.greetings ?? '…'}${f.greetings ? '개' : ''}</b>`),
        f.groups && placeRowHtml('group', f.groups, s.pick === 'group', s.pickQuery),
        f.folders && placeRowHtml('folder', f.folders, s.pick === 'folder', s.pickQuery),
        f.creatorTags.length && factHtml('hashtag', '원본 태그', `<div class="bcs-fact-chips">${ctags}</div>`),
    ].filter(Boolean);
    return rows.length ? `<div class="bcs-facts">${rows.join('')}</div>` : '';
}

/** 마지막 대사: 받는 중 · 못 받음은 안내 글, 대사가 없으면 칸째 뺌 */
function lastLineHtml(sum) {
    const head = '<div class="bcs-sub-h">마지막 대사</div>';
    if (sum?.loading) return `${head}<p class="bcs-help">마지막 대사를 불러오는 중이에요</p>`;
    if (sum?.error) return `${head}<p class="bcs-help">마지막 대사를 불러오지 못했어요</p>`;
    return sum?.mes ? `${head}<p class="bcs-quote">${esc(sum.mes)}</p>` : '';
}

/** 캐릭터 설명: 다섯 줄만 보이고 '더 보기'로 전부. 설명이 없으면(그룹 포함) 칸째 뺌. 다섯 줄에 다 들어오면 버튼은 info.js 가 뺌 */
function descHtml(text, open) {
    if (!text) return '';
    return `<div class="bcs-sub-h">캐릭터 설명</div><div class="bcs-desc${open ? ' bcs-on' : ''}"><p>${esc(text)}</p>`
        + `<button type="button" data-act="desc" aria-expanded="${!!open}">${open ? '접기' : '더 보기'}</button></div>`;
}

/**
 * 정보 화면(카드 · 줄의 정보 버튼). sum = { loading } | { error } | { count, mes }, s = { tagOpen, moreOpen, tagQuery, pick, pickQuery }, f = factsHtml 의 값.
 * 제작자 메모는 실리태번 목록이 이름 밑에 보여 주는 제작자 메모의 첫 줄(e.note)
 */
export function infoHtml(e, sum, entryTags, allTags, s, now, f) {
    if (!e) return '<div class="bcs-empty">이 캐릭터를 찾지 못했어요</div>';
    const byline = [f.creator && `<span>${icon('pen-nib')}${esc(f.creator)}</span>`, f.version && `<span>${icon('layer-group')}${esc(f.version)}</span>`].filter(Boolean).join('');
    return '<div class="bcs-pre">'
        + `<div class="bcs-pre-photo">${faceHtml(e.photo, e.name)}</div>`
        + `<div class="bcs-pre-name"><b>${esc(e.name)}</b><button type="button" class="bcs-favbtn${e.fav ? ' bcs-on' : ''}" data-act="fav" aria-pressed="${e.fav}" aria-label="즐겨찾기">${icon('star')}</button>`
        + `<button type="button" class="bcs-favbtn bcs-morebtn${s.moreOpen ? ' bcs-on' : ''}" data-act="more" aria-expanded="${s.moreOpen}" aria-label="더 보기">${icon('ellipsis')}</button></div>`
        + (byline ? `<p class="bcs-byline">${byline}</p>` : '')
        + (s.moreOpen ? moreMenuHtml(e) : '')
        + tagChipsHtml(entryTags.filter(t => !isFolderTag(t)), 'tag', s.tagQuery, allTags, s.tagOpen, infoPickHave(entryTags.map(t => t.id), allTags))
        + tilesHtml(e, sum, now)
        + descHtml(e.desc, s.descOpen)
        + factsHtml(f, s)
        + (e.note ? `<div class="bcs-sub-h">메모</div><p class="bcs-memo">${esc(e.note)}</p>` : '')
        + lastLineHtml(sum)
        + '<div class="bcs-info-acts"><div class="bcs-acts"><button type="button" class="bcs-pri" data-act="continue">이어서 대화</button><button type="button" data-act="new">새 대화</button></div></div>'
        + '</div>';
}

/** 고르기 모드의 아래 줄: 고른 수, 모두 고르기, 끝내기(목록을 내려도 보이게 여기), 하는 일 버튼, 태그를 누르면 그 위에 태그 고르기 */
export function bulkHtml(s, shared, allTags) {
    const n = s.selected.size;
    const tagPanel = s.bulkTagOpen ? `<div class="bcs-bulktags"><span class="bcs-help">태그를 누르면 고른 ${n}명에게 모두 붙이고, x를 누르면 모두에게서 뗄 수 있어요</span>`
        + tagChipsHtml(shared, 'bulk', s.tagQuery, allTags, true) + '</div>' : '';
    const act = (name, iconName, text, danger = false) => `<button type="button" data-act="${name}"${n ? '' : ' disabled'}${danger ? ' class="bcs-danger"' : ''}>${icon(iconName)}<span>${text}</span></button>`;
    return `<div class="bcs-bulk">${tagPanel}<div class="bcs-bulk-top"><span><b>${n}</b>명 선택</span><button type="button" data-act="select-all">모두 고르기</button>${n ? '<button type="button" data-act="select-none">모두 풀기</button>' : ''}<button type="button" data-act="picking">끝내기</button></div>`
        + `<div class="bcs-bulk-acts">${act('bulk-fav', 'star', '즐겨찾기')}${act('bulk-tag', 'tags', '태그')}${act('bulk-duplicate', 'clone', '복제')}${act('bulk-persona', 'user-tag', '페르소나')}${act('bulk-delete', 'trash-can', '삭제', true)}</div></div>`;
}

/** 본 화면: 위 칸(찾기 · 보기 · 정렬 · 걸러내기), 아래는 고른 보기, 고르기 중엔 아래 줄 */
export function libraryHtml(parts, s) {
    const box = s.layout === 'shelf' ? 'bcs-list bcs-list-shelf' : 'bcs-list';
    return `<div class="bcs-lib${s.picking ? ' bcs-picking' : ''}">${parts.top}<div class="${box}">${parts.list}</div>${s.picking ? parts.bulk : ''}</div>`;
}
