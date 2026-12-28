// 프리셋 폴더: 자세히 보기 창의 내용(프리셋 칸 옆 폴더 버튼, 칸 밑 목록의 폴더 버튼으로 엶). 창 프레임(자리, 옮기기, 크기, 휴대폰 시트)은 window.js.
// 왼쪽은 폴더(휴대폰은 위에 옆으로 미는 버튼 줄), 오른쪽은 고른 폴더의 머리(이름, 메모)와 프리셋 줄. 프리셋 줄을 누르면 그 자리에서 펼쳐져
// 이름 바꾸기, 폴더 옮기기, 메모, 휴지통을 다 한다. 묻는 것도 따로 뜨는 창 없이 그 자리(펼친 줄, 아래 줄)에서.
import { esc } from '../lib/util.js';
import * as M from './model.js';
import { memoHtml, renamePlan, olderVersions, foldVersions, familyMates, FOLDER_COLORS } from './core.js';
import { dropped, dot, FAV_MARK, tintNames } from './rows.js';
import { viewChips, searchBox } from './list.js';
import { makeDraggable } from '../lib/row-drag.js';
import { frame, narrow } from './window.js';
import { backupsOf, backupDiff, restoreBackup, whenOf } from '../features/preset_backup.js';

const ALL = ':all', DUP = ':dup', TRASH = ':trash';
const PROBLEM = { empty: '바꿀 이름이 비어 있어요', bad: '파일 이름으로 쓸 수 없는 이름이에요', taken: '같은 이름이 이미 있어요', clash: '고른 프리셋끼리 이름이 같아져요' };

let win = null, dragger = null, unlisten = null, unframe = null;
let scope = ALL, openName = null, editFolder = false, selecting = false, query = '';
let picking = false;   // 폰: 폴더 패널을 펼쳤는지(가로로 넘기지 않고 펼치는 패널)
let ask = null;          // 그 자리에서 묻는 것: { kind: 'trash', names, skipped } | { kind: 'delfolder', id }
let renaming = false;    // 고른 것 이름 정리 칸
const checked = new Set();
const olderOpen = new Set();
let dupGroups = [], trashItems = [];
let memoTimer = 0, leavingMemo = false;
// 펼친 프리셋의 사본 목록(프리셋 사본 남기기가 켜져 있을 때만 줄이 보임): { name, items: 받는 중이면 undefined, 못 받으면 null, diffs: 파일 → 다른 곳 글 줄, armed: 한 번 더 누르면 되돌릴 파일 }
let backups = null;
// 펼친 프리셋에 다른 버전의 켜고 끈 토글 가져오기: { name, from: 가져올 프리셋, rows: 바뀔 토글, off: 가져오지 않기로 한 줄 키 }
let carry = null;
const carryKey = (r) => `${r.row}|${r.identifier}`;
const backupOn = () => { try { return !!globalThis[Symbol.for('breeze.api')]?.isOn?.('preset_backup'); } catch { return false; } };

const toast = () => window.toastr;

export function close() {
    if (!win) return;
    flushMemo();
    dragger?.stop(); dragger = null;
    unlisten?.(); unlisten = null;
    unframe?.(); unframe = null;
    win.remove(); win = null;
    document.removeEventListener('keydown', onKey, true);
    checked.clear(); olderOpen.clear();
    selecting = false; editFolder = false; renaming = false; ask = null; query = ''; openName = null; picking = false; backups = null; carry = null;
}

export function open({ name = null } = {}) {
    close();
    M.placeNew();
    win = document.createElement('div');
    win.className = 'etk-pf-win';
    // breeze 설정 창(#etk_dialog)에서 열면 그 위로(설정 창 아래에 가려지지 않게)
    if (document.querySelector('#etk_dialog .etk-window')) win.classList.add('etk-pf-over');
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', '프리셋 폴더');
    document.body.append(win);
    const cur = name || M.current();
    const data = M.build();
    scope = data.favorites.includes(cur) && !data.folders.some(f => f.items.includes(cur)) ? M.FAV : M.folderOf(cur, data);
    if (name) openName = name;   // 목록의 메모 표시로 열면 그 프리셋을 펼친 채로
    render();
    unframe = frame(win, { close, onMode: () => { if (picking && !narrow()) render(); } });
    (name ? win.querySelector('.etk-pf-openrow') : win.querySelector('.etk-pf-prow.etk-pf-cur'))?.scrollIntoView({ block: 'center' });
    // 실리태번은 서랍 밖에서 mousedown, touchstart 가 나면 서랍을 닫음. 창은 body 에 붙어 서랍 밖으로 잡혀서 위로 안 올려 보냄
    for (const type of ['mousedown', 'touchstart']) win.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    win.addEventListener('click', onClick);
    win.addEventListener('input', onInput);
    win.addEventListener('change', onChange);
    dragger = makeDraggable(win, { onDrop: dropped, scrollers: () => [...win.querySelectorAll('.etk-pf-side, .etk-pf-plist')] });
    // 글을 쓰는 동안(메모, 이름 칸)은 다시 그리지 않음: 쓰던 글과 커서가 날아가지 않게
    unlisten = M.onChange(() => { if (!leavingMemo && !dragger?.dragging && !win?.contains(document.activeElement?.closest?.('textarea, input:not([type=checkbox])'))) render(); });
    document.addEventListener('keydown', onKey, true);
}

function onKey(e) {
    if (e.key !== 'Escape' || !win || e.isComposing || e.keyCode === 229) return;
    e.preventDefault(); e.stopPropagation();
    const menu = win.querySelector('.etk-pf-menu');
    if (menu) return menu.remove();
    if (ask) { ask = null; return render(); }
    if (renaming) { renaming = false; return render(); }
    close();
}

// ───────── 그리기 ─────────
// 찾는 중: 고른 폴더와 상관없이 모든 프리셋에서 찾고, 폴더 머리글은 숨김(휴지통과 같은 내용 화면은 찾기를 쓰지 않음)
const finding = () => !!query && scope !== TRASH && scope !== DUP;
function scopeItems(data) {
    if (scope === ALL) return M.names();
    if (scope === M.FAV) return data.favorites;
    if (scope === M.LOOSE) return data.loose;
    return data.folders.find(f => f.id === scope)?.items || [];
}
function scopeRow(id, label, count, lead, { depth = 0, drop = 'zone', drag = false } = {}) {
    return `<div class="etk-pf-srow${scope === id ? ' etk-pf-on' : ''}" role="button" tabindex="0" data-scope="${esc(id)}" data-id="${esc(id)}" data-drop="${drop}"${drag ? ' data-drag="folder"' : ''} style="--d:${depth}">
        ${lead}<span class="etk-pf-name">${esc(label)}</span><small class="etk-pf-count">${count}</small></div>`;
}
function sideHtml(data) {
    const S = M.state();
    let html = scopeRow(ALL, '전체', M.names().length, '<i class="fa-solid fa-layer-group etk-pf-lead" aria-hidden="true"></i>')
        + scopeRow(M.FAV, '즐겨찾기', data.favorites.length, '<i class="fa-solid fa-star etk-pf-lead etk-pf-favmark" aria-hidden="true"></i>');
    if (data.folders.length) html += '<div class="etk-pf-cap">폴더</div>';
    for (const f of data.folders) html += scopeRow(f.id, f.label, f.items.length, dot(f.color), { depth: f.depth, drop: 'folder', drag: S.view === 'mine' });
    if (S.view === 'mine') html += '<div class="etk-pf-srow etk-pf-add" role="button" tabindex="0" data-act="newfolder"><i class="fa-solid fa-plus etk-pf-lead" aria-hidden="true"></i><span class="etk-pf-name">새 폴더</span></div>';
    html += '<div class="etk-pf-sep"></div>' + scopeRow(M.LOOSE, '폴더 밖', data.loose.length, dot('', ' etk-pf-dot-none'));
    return html;
}
// 휴대폰: 왼쪽 목록 대신 위에 옆으로 미는 버튼 줄
const scopeChip = (id, label, count, lead = '', cls = '') => `<button type="button" class="etk-pf-chip${cls}${scope === id ? ' etk-pf-on' : ''}" data-scope="${esc(id)}" data-id="${esc(id)}" data-drop="zone">${lead}<span class="etk-pf-cname">${esc(label)}</span> <small>${count}</small></button>`;
// 폰 폴더 줄: 전체, 즐겨찾기, 지금 폴더, 폴더 패널 버튼만(폴더가 많으면 가로로 한참 넘겨야 했음)
function scopeButtons(data) {
    const f = data.folders.find(x => x.id === scope);
    const now = f ? scopeChip(f.id, f.label, f.items.length, dot(f.color))
        : scope === M.LOOSE ? scopeChip(M.LOOSE, '폴더 밖', data.loose.length, dot('', ' etk-pf-dot-none')) : '';
    return scopeChip(ALL, '전체', M.names().length) + scopeChip(M.FAV, '즐겨찾기', data.favorites.length, FAV_MARK) + now
        + `<button type="button" class="etk-pf-chip etk-pf-pickbtn${picking ? ' etk-pf-on' : ''}" data-act="pickfolder" aria-expanded="${picking}">폴더 <small>${data.folders.length}</small><i class="fa-solid fa-chevron-${picking ? 'up' : 'down'}" aria-hidden="true"></i></button>`;
}
// 폰 폴더 패널: 모든 폴더를 두 칸씩, 누르면 그 폴더로 가며 닫힘
function folderGrid(data) {
    return `<div class="etk-pf-fgrid">${data.folders.map(f => scopeChip(f.id, f.label, f.items.length, dot(f.color), ' etk-pf-fcell')).join('')}${scopeChip(M.LOOSE, '폴더 밖', data.loose.length, dot('', ' etk-pf-dot-none'), ' etk-pf-fcell')}</div>`;
}
function topHtml() {
    const S = M.state();
    return `<div class="etk-pf-top">
        <span class="etk-pf-handle" aria-hidden="true"></span>
        <i class="fa-solid fa-grip-vertical etk-pf-grip" aria-hidden="true"></i>
        <strong class="etk-pf-ttl">프리셋 폴더</strong>${viewChips(S)}
        <span class="etk-pf-topsearch">${searchBox(query)}</span><span class="etk-pf-grow"></span>
        <button type="button" class="etk-pf-tool fa-solid fa-square-check" data-act="select" aria-pressed="${selecting}" title="여러 개 고르기"></button>
        <button type="button" class="etk-pf-tool fa-solid fa-trash-can" data-act="trashview" aria-pressed="${scope === TRASH}" title="휴지통"></button>
        <button type="button" class="etk-pf-tool fa-solid fa-ellipsis" data-act="tools" aria-haspopup="menu" title="정리 도구"></button>
        <button type="button" class="etk-pf-tool fa-solid fa-xmark" data-act="close" title="닫기"></button>
    </div>`;
}
function render() {
    if (!win) return;
    const data = M.build();
    const cur = M.current();
    if (![ALL, DUP, TRASH, M.FAV, M.LOOSE].includes(scope) && !data.folders.some(f => f.id === scope)) scope = ALL;
    const keepS = win.querySelector('.etk-pf-side')?.scrollTop || 0;
    const keepL = win.querySelector('.etk-pf-plist')?.scrollTop || 0;
    if (picking && !narrow()) picking = false;
    win.classList.toggle('etk-pf-picking', picking);
    win.classList.toggle('etk-pf-finding', finding());
    win.innerHTML = `${topHtml()}
        <div class="etk-pf-narrowbar"><span class="etk-pf-narrowsearch">${searchBox(query)}</span><div class="etk-pf-scopes">${scopeButtons(data)}</div></div>
        <div class="etk-pf-main">
            <div class="etk-pf-side">${sideHtml(data)}</div>
            <div class="etk-pf-pane">${paneHead(data)}<div class="etk-pf-plist">${picking ? folderGrid(data) : listHtml(data, cur)}</div>${barHtml()}</div>
        </div>
        <span class="etk-pf-rz" aria-hidden="true"></span>`;
    tintNames(win);
    win.querySelector('.etk-pf-side').scrollTop = keepS;
    win.querySelector('.etk-pf-plist').scrollTop = keepL;
}

function paneHead(data) {
    const S = M.state();
    if (scope === TRASH) {
        const empty = ask?.kind === 'purge' && ask.all
            ? `<div class="etk-pf-ask"><span>휴지통에 있는 프리셋 ${trashItems.length}개를 완전히 지울까요? 지우면 되살릴 수 없어요.</span><span class="etk-pf-grow"></span><button type="button" class="etk-pf-btn" data-act="askno">취소</button><button type="button" class="etk-pf-btn etk-pf-danger-fill" data-act="purgeyes">지우기</button></div>`
            : trashItems.length ? '<button type="button" class="etk-pf-btn etk-pf-danger" data-act="purgeall"><i class="fa-solid fa-trash-can"></i><span>휴지통 비우기</span></button>' : '';
        return `<div class="etk-pf-fhead"><div class="etk-pf-ft"><i class="fa-solid fa-trash-can etk-pf-lead"></i><b>휴지통</b><small class="etk-pf-count">${trashItems.length}개</small><span class="etk-pf-grow"></span>${ask?.all ? '' : empty}</div>${ask?.all ? empty : ''}<div class="etk-pf-fmemo">옮긴 지 30일이 지나면 완전히 지워져요.</div></div>`;
    }
    if (scope === DUP) return `<div class="etk-pf-fhead"><div class="etk-pf-ft"><i class="fa-solid fa-clone etk-pf-lead"></i><b>같은 내용</b><small class="etk-pf-count">${dupGroups.length}묶음</small></div><div class="etk-pf-fmemo">묶음마다 첫 것만 남기고 나머지를 골라 뒀어요.</div></div>`;
    if (scope === ALL || scope === M.FAV || scope === M.LOOSE) {
        const label = scope === ALL ? '전체' : scope === M.FAV ? '즐겨찾기' : '폴더 밖';
        return `<div class="etk-pf-fhead"><div class="etk-pf-ft">${scope === M.LOOSE ? dot('', ' etk-pf-dot-none') : scope === M.FAV ? FAV_MARK : ''}<b>${label}</b><small class="etk-pf-count">${scopeItems(data).length}개</small></div></div>`;
    }
    const f = data.folders.find(x => x.id === scope);
    if (!f) return '';
    const headLine = `<div class="etk-pf-ft">${dot(f.color)}<b>${esc(f.label)}</b><small class="etk-pf-count">${f.items.length}개</small><span class="etk-pf-grow"></span>
        <button type="button" class="etk-pf-tool fa-solid fa-pen" data-act="editfolder" aria-pressed="${editFolder}" title="폴더 고치기"></button></div>`;
    if (!editFolder) return `<div class="etk-pf-fhead">${headLine}${f.memo ? `<div class="etk-pf-fmemo">${memoHtml(f.memo, esc)}</div>` : ''}</div>`;
    const mine = S.view === 'mine';
    const parent = data.folders.find(x => x.id === f.parentId);
    const colors = ['', ...FOLDER_COLORS].map(c => `<button type="button" class="etk-pf-swatch${f.ownColor === c ? ' etk-pf-on' : ''}" data-color="${c}" style="--pf-color:${c || f.autoColor}" title="${c ? '폴더 색' : '자동 색'}" aria-label="${c ? '폴더 색 ' + c : '자동 색'}"></button>`).join('');
    const del = ask?.kind === 'delfolder'
        ? `<div class="etk-pf-ask"><span>'${esc(f.label)}' 폴더를 지울까요? ${f.items.length ? `폴더만 지워지고, 안에 든 프리셋 ${f.items.length}개는 폴더 밖에 남아요.` : '빈 폴더예요.'}</span><span class="etk-pf-grow"></span><button type="button" class="etk-pf-btn" data-act="askno">취소</button><button type="button" class="etk-pf-btn etk-pf-danger-fill" data-act="delfolderyes">지우기</button></div>`
        : (mine ? '<div class="etk-pf-acts"><span class="etk-pf-grow"></span><button type="button" class="etk-pf-btn etk-pf-danger" data-act="delfolder"><i class="fa-solid fa-trash-can"></i>폴더 지우기</button></div>' : '');
    return `<div class="etk-pf-fhead etk-pf-editing">${headLine}
        <div class="etk-pf-kv"><span class="etk-pf-k">이름</span><input class="text_pole etk-pf-inp" data-field="fname" value="${esc(f.label)}" aria-label="폴더 이름"></div>
        ${mine ? `<div class="etk-pf-kv"><span class="etk-pf-k">상위 폴더</span><button type="button" class="etk-pf-pick" data-act="parent">${parent ? dot(parent.color) + esc(parent.label) : '맨 위'}<i class="fa-solid fa-chevron-down"></i></button></div>
` : '<div class="etk-pf-kv"><span class="etk-pf-k"></span><small class="etk-pf-hint">이름별 폴더는 보이는 이름만 바뀌어요</small></div>'}
        <div class="etk-pf-kv"><span class="etk-pf-k">색</span><span class="etk-pf-swatches">${colors}</span></div>
        <div class="etk-pf-kv etk-pf-top-align"><span class="etk-pf-k">메모</span><textarea class="text_pole etk-pf-ta" data-field="fmemo" rows="2" maxlength="4000" placeholder="메모를 적을 수 있어요">${esc(f.memo || '')}</textarea></div>
        ${del}</div>`;
}

function prow(name, { cur, folder, hint = '' }) {
    const fav = M.state().favorites.includes(name);
    const note = M.noteOf(name);
    const isOpen = openName === name && !selecting;
    const desc = name === cur ? `지금 쓰는 프리셋${hint ? `, ${hint}` : ''}` : hint || (note ? note.split('\n')[0] : '');
    const lead = selecting
        ? `<span class="etk-pf-ck${checked.has(name) ? ' etk-pf-on' : ''}" aria-hidden="true">${checked.has(name) ? '<i class="fa-solid fa-check"></i>' : ''}</span>`
        : `<button type="button" class="etk-pf-star fa-solid fa-star${fav ? ' etk-pf-on' : ''}" data-nodrag aria-pressed="${fav}" title="${fav ? '즐겨찾기에서 빼기' : '즐겨찾기'}"></button>`;
    const row = `<div class="etk-pf-prow${name === cur ? ' etk-pf-cur' : ''}" role="${selecting ? 'checkbox' : 'button'}" tabindex="0"${selecting ? ` aria-checked="${checked.has(name)}"` : ` aria-expanded="${isOpen}"`}
        data-drag="preset" data-drop="preset" data-name="${esc(name)}" data-folder="${esc(folder)}">
        ${lead}<span class="etk-pf-txt"><span class="etk-pf-n">${esc(name)}</span>${desc ? `<span class="etk-pf-d">${esc(desc)}</span>` : ''}</span>${selecting ? '' : `<i class="fa-solid fa-chevron-${isOpen ? 'up' : 'down'} etk-pf-more" aria-hidden="true"></i>`}</div>`;
    return isOpen ? `<div class="etk-pf-openrow">${row}${openBody(name, cur)}</div>` : row;
}
function openBody(name, cur) {
    const data = M.build();
    const fid = M.folderOf(name, data);
    const f = data.folders.find(x => x.id === fid);
    const where = f ? dot(f.color) + esc(f.label) : dot('', ' etk-pf-dot-none') + '폴더 밖';
    const fav = M.state().favorites.includes(name);
    const trashAsk = ask?.kind === 'trash' && ask.single === name;
    const acts = trashAsk
        ? `<div class="etk-pf-ask"><span>휴지통으로 옮길까요? 30일 동안은 휴지통에서 되살릴 수 있어요.</span><span class="etk-pf-grow"></span><button type="button" class="etk-pf-btn" data-act="askno">취소</button><button type="button" class="etk-pf-btn etk-pf-danger-fill" data-act="trashyes">옮기기</button></div>`
        : `<div class="etk-pf-acts">
            <button type="button" class="etk-pf-btn etk-pf-favbtn" data-act="fav" aria-pressed="${fav}"><i class="fa-solid fa-star"></i>즐겨찾기</button>
            ${name === cur ? '' : '<button type="button" class="etk-pf-btn" data-act="use"><i class="fa-solid fa-check"></i>이 프리셋 쓰기</button>'}
            <span class="etk-pf-grow"></span>
            ${name === cur ? '<small class="etk-pf-hint">지금 쓰는 프리셋은 휴지통으로 옮길 수 없어요</small>' : '<button type="button" class="etk-pf-btn etk-pf-danger" data-act="trash1"><i class="fa-solid fa-trash-can"></i><span>휴지통으로</span></button>'}
        </div>`;
    return `<div class="etk-pf-obody">
        <div class="etk-pf-kv"><span class="etk-pf-k">이름</span><input class="text_pole etk-pf-inp" data-field="pname" value="${esc(name)}" aria-label="새 이름"><button type="button" class="etk-pf-btn" data-act="rename1">바꾸기</button></div>
        <div class="etk-pf-kv"><span class="etk-pf-k">폴더</span><button type="button" class="etk-pf-pick" data-act="move1">${where}<i class="fa-solid fa-chevron-down"></i></button></div>
        <div class="etk-pf-kv etk-pf-top-align"><span class="etk-pf-k">메모</span><textarea class="text_pole etk-pf-ta" data-field="pmemo" rows="3" maxlength="4000" placeholder="메모를 적을 수 있어요">${esc(M.noteOf(name))}</textarea></div>
        ${M.noteOf(name) ? `<div class="etk-pf-kv"><span class="etk-pf-k"></span><div class="etk-pf-memoview">${memoHtml(M.noteOf(name), esc)}</div></div>` : ''}
        ${backupOn() ? `<div class="etk-pf-backups">${backupsHtml(name)}</div>` : ''}
        <div class="etk-pf-backups etk-pf-carry">${carryHtml(name)}</div>
        ${acts}</div>`;
}
// 사본 줄: 누르면 그 프리셋을 저장하기 전 파일들이 새 것부터 펼쳐짐. 줄마다 지금 파일과 다른 곳 보기, 되돌리기(같은 버튼을 한 번 더)
function backupsHtml(name) {
    const open = backups?.name === name;
    const head = `<div class="etk-pf-kv"><span class="etk-pf-k">사본</span><button type="button" class="etk-pf-pick" data-act="backups" aria-expanded="${open}">저장하기 전 사본 보기<i class="fa-solid fa-chevron-${open ? 'up' : 'down'}"></i></button></div>`;
    if (!open) return head;
    const { items, diffs, armed } = backups;
    if (items === undefined) return `${head}<div class="etk-pf-bempty">불러오는 중이에요</div>`;
    if (items === null) return `${head}<div class="etk-pf-bempty">서버 플러그인에서 사본 목록을 받지 못했어요</div>`;
    if (!items.length) return `${head}<div class="etk-pf-bempty">아직 사본이 없어요. 이 프리셋을 저장하면 저장하기 전 파일이 여기에 남아요</div>`;
    const rows = items.map(item => {
        const diff = diffs.get(item.file);
        const more = diff === undefined ? '' : diff === WAIT ? '<div class="etk-pf-bdiff">불러오는 중이에요</div>' : `<div class="etk-pf-bdiff">${(diff || ['사본을 읽지 못했어요']).map(line => `<div>${esc(line)}</div>`).join('')}</div>`;
        return `<div class="etk-pf-brow"><span class="etk-pf-bwhen">${esc(whenOf(item.file).slice(2, 16))}</span>${item.note ? `<span class="etk-pf-bnote">${esc(item.note)}</span>` : ''}<span class="etk-pf-grow"></span>
            <button type="button" class="etk-pf-btn" data-act="bdiff" data-file="${esc(item.file)}" aria-expanded="${diff !== undefined}">바뀐 곳</button>
            <button type="button" class="etk-pf-btn${armed === item.file ? ' etk-pf-danger-fill' : ''}" data-act="brestore" data-file="${esc(item.file)}">${armed === item.file ? '한 번 더 눌러 되돌리기' : '되돌리기'}</button></div>${more}`;
    }).join('');
    // '바뀐 곳'을 펼치면 사본이 적어도 다섯 줄 높이로(한 줄 높이로는 펼친 글이 가려졌음)
    const height = (diffs.size ? 5 : Math.min(items.length, 5)) * 38;
    return `${head}<div class="etk-pf-blist" style="height: ${height}px">${rows}</div>`;
}
// 사본 줄만 다시 그림(창 전체를 다시 그리면 쓰던 메모와 스크롤 자리가 흔들림)
function paintBackups() {
    const box = win?.querySelector('.etk-pf-backups');
    if (!box || !openName) return;
    const keep = box.querySelector('.etk-pf-blist')?.scrollTop || 0;
    box.innerHTML = backupsHtml(openName);
    const list = box.querySelector('.etk-pf-blist');
    if (list) list.scrollTop = keep;
}
async function loadBackups(name) {
    backups = { name, items: undefined, diffs: new Map(), armed: '' };
    paintBackups();
    const items = await backupsOf('openai', name);
    if (backups?.name !== name) return;
    backups.items = items;
    paintBackups();
}
function actBackups() {
    if (backups?.name === openName) { backups = null; return paintBackups(); }
    return loadBackups(openName);
}
const backupItem = (file) => (backups?.name === openName ? backups.items?.find(item => item.file === file) : null);
const WAIT = 'wait';   // diffs 의 값: 사본을 읽는 중
async function actBackupDiff(file) {
    const item = backupItem(file);
    if (!item) return;
    if (backups.diffs.has(file)) { backups.diffs.delete(file); return paintBackups(); }
    const now = backups;
    now.diffs.set(file, WAIT);
    paintBackups();
    const lines = await backupDiff(item);
    if (backups !== now || !now.diffs.has(file)) return;   // 그사이 접었거나 다른 프리셋으로 옮김
    now.diffs.set(file, lines);
    paintBackups();
}
async function actBackupRestore(file) {
    const item = backupItem(file);
    if (!item) return;
    if (backups.armed !== file) {
        backups.armed = file;
        paintBackups();
        setTimeout(() => { if (backups?.armed === file) { backups.armed = ''; paintBackups(); } }, 4000);
        return;
    }
    backups.armed = '';
    const name = backups.name;
    if (await restoreBackup(item) && backups?.name === name) await loadBackups(name);
    else paintBackups();
}

// 토글 줄: 같은 계열의 다른 버전이 있을 때만 보임. 버전을 고르면 그 버전과 켜짐이 다른 토글이 줄마다 펼쳐지고, 고른 것만 가져옴
function carryHtml(name) {
    if (!familyMates(name, M.names()).length) return '';
    const open = carry?.name === name;
    const head = `<div class="etk-pf-kv"><span class="etk-pf-k">토글</span><button type="button" class="etk-pf-pick" data-act="carry" aria-expanded="${open}"><span class="etk-pf-cfrom">${open ? `${esc(carry.from)}에서 가져오기` : '다른 버전의 켜고 끈 상태 가져오기'}</span><i class="fa-solid fa-chevron-${open ? 'up' : 'down'}"></i></button></div>`;
    if (!open) return head;
    const { rows, off } = carry;
    if (!rows.length) return `${head}<div class="etk-pf-bempty">켜고 끈 상태가 이미 같아요</div>`;
    const lines = rows.map(r => {
        const on = !off.has(carryKey(r));
        return `<button type="button" class="etk-pf-crow" data-act="carrytick" data-key="${esc(carryKey(r))}" aria-pressed="${on}">
            <span class="etk-pf-ck${on ? ' etk-pf-on' : ''}" aria-hidden="true">${on ? '<i class="fa-solid fa-check"></i>' : ''}</span><span class="etk-pf-cdir">${r.to ? '켜기' : '끄기'}</span><span class="etk-pf-cname">${esc(r.name)}</span></button>`;
    }).join('');
    const n = rows.length - off.size;
    return `${head}<div class="etk-pf-blist" style="height: ${Math.min(rows.length, 5) * 38}px">${lines}</div>
        <div class="etk-pf-acts"><small class="etk-pf-hint etk-pf-chint">${n}개를 바꿔요.${backupOn() ? ' 바꾸기 전 파일은 사본으로 남아요.' : ''}</small><span class="etk-pf-grow"></span><button type="button" class="etk-pf-btn" data-act="carryno">취소</button><button type="button" class="etk-pf-btn etk-pf-pri" data-act="carryyes"${n ? '' : ' disabled'}>가져오기</button></div>`;
}
// 토글 줄만 다시 그림(사본 줄과 같은 까닭)
function paintCarry() {
    const box = win?.querySelector('.etk-pf-carry');
    if (!box || !openName) return;
    const keep = box.querySelector('.etk-pf-blist')?.scrollTop || 0;
    box.innerHTML = carryHtml(openName);
    const list = box.querySelector('.etk-pf-blist');
    if (list) list.scrollTop = keep;
}
function actCarry(el) {
    if (carry?.name === openName) { carry = null; return paintCarry(); }
    const name = openName;
    return menu(el, familyMates(name, M.names()).map(from => ({ label: from, run: () => { carry = { name, from, rows: M.carryPlan(from, name), off: new Set() }; paintCarry(); } })));
}
function actCarryTick(key) {
    if (carry?.name !== openName) return;
    if (carry.off.has(key)) carry.off.delete(key); else carry.off.add(key);
    paintCarry();
}
async function actCarryYes() {
    if (carry?.name !== openName) return;
    const { name, from, rows, off } = carry;
    const picked = rows.filter(r => !off.has(carryKey(r)));
    if (!picked.length) return;
    try {
        const n = await M.carryToggles(name, picked);
        toast()?.success(`토글 ${n}개를 '${from}'에 맞춰 바꿨어요.${name === M.current() ? ' 지금 쓰는 프리셋이라 바로 적용했어요.' : ''}`, `프리셋 '${name}'`);
        if (carry?.name === name) carry = null;
    } catch (e) { toast()?.error(e.message); }
    paintCarry();
}

function listHtml(data, cur) {
    if (scope === TRASH) {
        if (!trashItems.length) return '<div class="etk-pf-empty">휴지통이 비었어요</div>';
        return trashItems.map(t => {
            const asking = ask?.kind === 'purge' && ask.id === t.id && ask.name === t.name;
            const btns = asking
                ? `<span class="etk-pf-asknote">되살릴 수 없어요</span><button type="button" class="etk-pf-btn" data-act="askno">취소</button><button type="button" class="etk-pf-btn etk-pf-danger-fill" data-act="purgeyes">지우기</button>`
                : `<button type="button" class="etk-pf-btn" data-restore="${esc(t.id)}" data-rname="${esc(t.name)}">되살리기</button><button type="button" class="etk-pf-btn etk-pf-danger" data-purge="${esc(t.id)}" data-rname="${esc(t.name)}">지우기</button>`;
            return `<div class="etk-pf-prow etk-pf-static"><span class="etk-pf-txt"><span class="etk-pf-n">${esc(t.name)}</span><span class="etk-pf-d">${new Date(t.at).toLocaleDateString()} 옮김, ${new Date(t.until).toLocaleDateString()} 까지 되살릴 수 있어요</span></span>${btns}</div>`;
        }).join('');
    }
    if (scope === DUP) {
        if (!dupGroups.length) return '<div class="etk-pf-empty">내용이 똑같은 프리셋이 없어요</div>';
        return dupGroups.map((g, i) => `<div class="etk-pf-cap">같은 내용 ${i + 1}</div>${g.map(n => prow(n, { cur, folder: M.folderOf(n, data) })).join('')}`).join('');
    }
    const where = (n) => data.folders.find(f => f.items.includes(n))?.label || '';
    if (finding()) {
        const hits = M.names().filter(M.matcher(query));
        if (!hits.length) return '<div class="etk-pf-empty">맞는 프리셋이 없어요</div>';
        return `<div class="etk-pf-cap">모든 폴더에서 찾은 프리셋 ${hits.length}개</div>${hits.map(n => prow(n, { cur, folder: M.folderOf(n, data), hint: where(n) })).join('')}`;
    }
    const items = scopeItems(data);
    if (!items.length) return `<div class="etk-pf-empty">${scope === M.FAV ? '아직 즐겨찾기가 없어요. 별을 누르면 여기에 모여요' : '비어 있어요. 프리셋을 드래그해서 넣을 수 있어요'}</div>`;
    if (scope === ALL || scope === M.FAV) {
        return items.map(n => prow(n, { cur, folder: scope === M.FAV ? M.FAV : M.folderOf(n, data), hint: scope !== M.FAV ? where(n) : '' })).join('');
    }
    const parts = M.state().fold && !selecting ? foldVersions(items, new Set([cur, openName].filter(Boolean))) : items.map(name => ({ name }));
    let html = '';
    for (const p of parts) {
        if (p.name) { html += prow(p.name, { cur, folder: scope }); continue; }
        const key = `${scope}::${p.family}`;
        const open = olderOpen.has(key);
        html += `<div class="etk-pf-old" role="button" tabindex="0" aria-expanded="${open}" data-older="${esc(key)}"><i class="fa-solid fa-chevron-${open ? 'down' : 'right'}" aria-hidden="true"></i><span>지난 버전 ${p.older.length}개</span></div>`;
        if (open) for (const n of p.older) html += prow(n, { cur, folder: scope });
    }
    return html;
}

function barHtml() {
    if (!selecting) return '';
    const n = checked.size;
    if (ask?.kind === 'trash' && !ask.single) {
        return `<div class="etk-pf-bar"><div class="etk-pf-ask"><i class="fa-solid fa-trash-can"></i><span>프리셋 ${ask.names.length}개를 휴지통으로 옮길까요? 30일 동안은 휴지통에서 되살릴 수 있어요.${ask.skipped ? ` 지금 쓰는 '${esc(ask.skipped)}' 프리셋은 옮기지 않아요.` : ''}</span><span class="etk-pf-grow"></span>
            <button type="button" class="etk-pf-btn" data-act="askno">취소</button><button type="button" class="etk-pf-btn etk-pf-danger-fill" data-act="trashyes">옮기기</button></div></div>`;
    }
    const rename = renaming ? `<div class="etk-pf-rename">
        <div class="etk-pf-rules">
            <label><input type="checkbox" data-r="emoji"> 그림 글자 빼기</label>
            <label><input type="checkbox" data-r="underscore"> 밑줄을 빈칸으로</label>
            <label><input type="checkbox" data-r="copy"> 끝의 (1) 떼기</label>
            <span class="etk-pf-find"><input class="text_pole etk-pf-inp" data-r="find" placeholder="찾을 글자" aria-label="찾을 글자"><i class="fa-solid fa-arrow-right"></i><input class="text_pole etk-pf-inp" data-r="replace" placeholder="바꿀 글자" aria-label="바꿀 글자"></span>
        </div>
        <div class="etk-pf-preview"></div>
        <div class="etk-pf-acts"><small class="etk-pf-hint">프리셋 이름만 바뀌고, 내용과 남겨 둔 사본은 그대로예요</small><span class="etk-pf-grow"></span><button type="button" class="etk-pf-btn" data-act="renameno">취소</button><button type="button" class="etk-pf-btn etk-pf-pri" data-act="renameyes">바꾸기</button></div>
    </div>` : '';
    return `${rename}<div class="etk-pf-bar">
        <b>${n}개 선택</b><button type="button" class="etk-pf-btn" data-act="all">${n ? '모두 풀기' : '모두 고르기'}</button><span class="etk-pf-grow"></span>
        <button type="button" class="etk-pf-btn" data-act="moveto" aria-haspopup="menu"><i class="fa-solid fa-folder"></i><span>폴더로</span></button>
        <button type="button" class="etk-pf-btn" data-act="favall"><i class="fa-solid fa-star"></i><span>즐겨찾기</span></button>
        <button type="button" class="etk-pf-btn" data-act="rename" aria-pressed="${renaming}"><i class="fa-solid fa-i-cursor"></i><span>이름 정리</span></button>
        <button type="button" class="etk-pf-btn etk-pf-danger" data-act="trash"><i class="fa-solid fa-trash-can"></i><span>휴지통</span></button>
    </div>`;
}

// ───────── 누름 ─────────
function onClick(e) {
    const t = e.target;
    if (t.closest('a[href]')) return;   // 메모 속 주소는 그대로 열림
    const menuItem = t.closest('[data-menu]');
    if (menuItem) { const fn = menuItem._run; win.querySelector('.etk-pf-menu')?.remove(); return fn?.(); }
    const opened = win.querySelector('.etk-pf-menu');
    opened?.remove();
    // 메뉴를 연 버튼을 한 번 더 누르면 닫기만
    if (opened && opened._anchor && opened._anchor === t.closest('button')) return;
    const view = t.closest('[data-view]');
    if (view) { M.setView(view.dataset.view); scope = ALL; openName = null; editFolder = false; ask = null; return render(); }
    const restore = t.closest('[data-restore]');
    if (restore) return doRestore(restore.dataset.restore, restore.dataset.rname);
    const purge = t.closest('[data-purge]');
    if (purge) { ask = { kind: 'purge', id: purge.dataset.purge, name: purge.dataset.rname }; return render(); }
    const sw = t.closest('[data-color]');
    if (sw) return M.editFolder(scope, { color: sw.dataset.color });
    const actEl = t.closest('[data-act]');
    if (actEl) return action(actEl.dataset.act, actEl);
    const star = t.closest('.etk-pf-star');
    if (star) return M.toggleFav(star.closest('[data-name]').dataset.name);
    const older = t.closest('[data-older]');
    if (older) { const k = older.dataset.older; if (olderOpen.has(k)) olderOpen.delete(k); else olderOpen.add(k); return render(); }
    const sc = t.closest('[data-scope]');
    if (sc) {
        flushMemo();
        scope = sc.dataset.scope; query = ''; openName = null; editFolder = false; ask = null; picking = false;
        render();
        win.querySelector('.etk-pf-plist').scrollTop = 0;
        return;
    }
    const row = t.closest('.etk-pf-prow[data-name]');
    if (!row || t.closest('.etk-pf-obody')) return;
    const n = row.dataset.name;
    if (selecting) { if (checked.has(n)) checked.delete(n); else checked.add(n); return render(); }
    flushMemo();
    const prev = openName;
    openName = openName === n ? null : n;
    if (ask) { ask = null; return render(); }
    toggleRows(prev, openName, row);
}
// 줄 하나 펼치고 닫기: 창 전체를 다시 그리면 누를 때마다 30~50ms 걸리고 한 번에 툭 바뀌어 두둑거렸음.
//   닫는 줄과 여는 줄만 바꾸고 높이를 0.2초 동안 늘이고 줄인다. 줄을 못 찾으면 전처럼 다시 그림
const MOVE_MS = 200;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function rowOf(name, hint) {
    if (hint?.isConnected && hint.dataset.name === name) return hint;
    return [...win.querySelectorAll('.etk-pf-prow[data-name]')].find(r => r.dataset.name === name) || null;
}
function setArrow(row, open) {
    row.setAttribute('aria-expanded', String(open));
    const i = row.querySelector('.etk-pf-more');
    i?.classList.toggle('fa-chevron-up', open);
    i?.classList.toggle('fa-chevron-down', !open);
}
function shut(row) {
    const box = row.parentElement;
    if (!box?.classList.contains('etk-pf-openrow')) return;
    const body = box.querySelector(':scope > .etk-pf-obody');
    setArrow(row, false);
    box.classList.add('etk-pf-closing');
    // 닫히는 동안 같은 줄을 다시 열면 줄은 새 칸으로 옮겨 가 있다: 그때는 빈 옛 칸만 치움
    const done = () => { if (!box.isConnected) return; if (row.parentElement === box) box.replaceWith(row); else box.remove(); };
    if (!body || still()) return done();
    body.style.overflow = 'clip';
    body.animate([{ height: `${body.offsetHeight}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: MOVE_MS, easing: 'ease', fill: 'forwards' });
    setTimeout(done, MOVE_MS);   // 움직임이 끝나길 기다리지 않음: 창이 가려진 동안은 움직임이 멈춰 끝났다는 알림이 안 옴
}
function unfold(row, name) {
    // 닫히는 중인 칸이면 그 칸을 먼저 걷어냄(안 그러면 새 칸이 옛 칸 안에 들어가 옛 칸과 함께 지워졌음)
    if (row.parentElement?.classList.contains('etk-pf-openrow')) row.parentElement.replaceWith(row);
    const box = document.createElement('div');
    box.className = 'etk-pf-openrow';
    row.replaceWith(box);
    box.append(row);
    const t = document.createElement('template');
    t.innerHTML = openBody(name, M.current());
    const body = t.content.firstElementChild;
    box.append(body);
    tintNames(body);
    setArrow(row, true);
    if (still()) return;
    body.style.overflow = 'clip';
    const end = () => { body.style.overflow = ''; };
    body.animate([{ height: '0px', opacity: 0 }, { height: `${body.offsetHeight}px`, opacity: 1 }], { duration: MOVE_MS, easing: 'ease' });
    setTimeout(end, MOVE_MS);
}
function toggleRows(prev, next, clicked) {
    const a = prev ? rowOf(prev) : null, b = next ? rowOf(next, clicked) : null;
    if ((prev && !a) || (next && !b)) return render();
    if (a) shut(a);
    if (b) unfold(b, next);
}
function onInput(e) {
    const el = e.target;
    if (el.closest('.etk-pf-search')) {
        // 검색 결과가 펼친 메모 칸을 없애기 전에 남은 입력을 저장한다.
        if (memoTimer) flushMemo();
        query = el.value;
        if (picking) { picking = false; win.classList.remove('etk-pf-picking'); const pb = win.querySelector('.etk-pf-pickbtn'); pb?.classList.remove('etk-pf-on'); pb?.setAttribute('aria-expanded', 'false'); }
        win.classList.toggle('etk-pf-finding', finding());
        const list = win.querySelector('.etk-pf-plist');
        list.innerHTML = listHtml(M.build(), M.current());
        tintNames(list);
        list.scrollTop = 0;
        for (const other of win.querySelectorAll('.etk-pf-search input')) if (other !== el) other.value = query;
        return;
    }
    if (el.dataset.field === 'pmemo' || el.dataset.field === 'fmemo') {
        clearTimeout(memoTimer);
        memoTimer = setTimeout(flushMemo, 600);
        return;
    }
    if (el.closest('.etk-pf-rename')) drawRename();
}
// 메모는 쓰는 대로 저장(따로 저장 버튼 없음). 다른 줄을 누르거나 창을 닫을 때도 남은 것을 바로
function flushMemo() {
    clearTimeout(memoTimer);
    memoTimer = 0;
    if (!win) return;
    const p = win.querySelector('[data-field="pmemo"]');
    if (p && openName && p.value !== M.noteOf(openName)) M.setNote(openName, p.value);
    const f = win.querySelector('[data-field="fmemo"]');
    const fo = M.build().folders.find(x => x.id === scope);
    if (f && fo && f.value !== (fo.memo || '')) M.editFolder(scope, { memo: f.value });
}
function onChange(e) {
    const el = e.target;
    // 다른 버튼을 누르며 메모 칸을 떠날 때, click 전에 창을 다시 그리면 누른 버튼이 사라진다.
    if (el.dataset.field === 'pmemo' || el.dataset.field === 'fmemo') {
        if (!memoTimer) return;
        leavingMemo = true;
        try { flushMemo(); } finally { leavingMemo = false; }
        return;
    }
    if (el.dataset.field === 'fname') M.editFolder(scope, { name: el.value });
    if (el.closest('.etk-pf-rename')) drawRename();
}

// 전체 고르기와 전체 풀기
function actAll() {
    if (checked.size) checked.clear();
    else for (const r of win.querySelectorAll('.etk-pf-plist [data-name]')) checked.add(r.dataset.name);
    render();
    return drawRename();
}
// 새 폴더를 만들고 이름 칸에 커서
function actNewFolder(data) {
    const id = M.addFolder('새 폴더', data.folders.some(f => f.id === scope) ? scope : '');
    M.setOpen(id, true);
    scope = id; query = ''; editFolder = true; openName = null;
    render();
    const input = win.querySelector('[data-field="fname"]');
    input?.focus(); input?.select();
    return;
}
// 폴더를 넣을 위 폴더 고르는 목록
function actParent(el, data) {
    const items = [{ label: '맨 위', run: () => M.editFolder(scope, { parentId: '' }) }];
    for (const f of data.folders) if (f.id !== scope) items.push({ label: `${'  '.repeat(f.depth)}${f.label}`, color: f.color, run: () => M.editFolder(scope, { parentId: f.id }) });
    return menu(el, items);
}
// 열린 프리셋 하나 이름 바꾸기
function actRename1() {
    const to = win.querySelector('[data-field="pname"]')?.value.replace(/\s+/g, ' ').trim() || '';
    if (to === openName) return;
    const plan = renamePlan([openName], M.names(), { find: openName, replace: to }).map(p => ({ ...p, to, problem: to ? p.problem : 'empty' }));
    return runRename(plan);
}
// 고른 프리셋을 휴지통으로 옮길지 묻기
function actTrash() {
    if (!checked.size) return toast()?.info('고른 프리셋이 없어요');
    const cur = M.current();
    const names = [...checked].filter(n => n !== cur);
    if (!names.length) return toast()?.info('지금 쓰는 프리셋은 휴지통으로 옮길 수 없어요');
    ask = { kind: 'trash', names, skipped: checked.has(cur) ? cur : null };
    return render();
}
async function action(act, el) {
    const data = M.build();
    switch (act) {
        case 'close': return close();
        case 'select': selecting = !selecting; checked.clear(); renaming = false; ask = null; openName = null; return render();
        case 'tools': return menu(el, tools());
        case 'pickfolder': picking = !picking; return render();
        case 'trashview': return scope === TRASH ? (scope = ALL, ask = null, render()) : showTrash();
        case 'purgeall': ask = { kind: 'purge', all: true }; return render();
        case 'purgeyes': return doPurge();
        case 'all': return actAll();
        case 'newfolder': return actNewFolder(data);
        case 'editfolder': flushMemo(); editFolder = !editFolder; ask = null; return render();
        case 'parent': return actParent(el, data);
        case 'delfolder': ask = { kind: 'delfolder', id: scope }; return render();
        case 'delfolderyes': M.removeFolder(scope); scope = ALL; editFolder = false; ask = null; return render();
        case 'askno': ask = null; return render();
        case 'use': M.choose(openName); return render();
        case 'fav': return M.toggleFav(openName);
        case 'move1': return menu(el, moveTargets(data, [openName]));
        case 'rename1': return actRename1();
        case 'backups': return actBackups();
        case 'bdiff': return actBackupDiff(el.dataset.file);
        case 'brestore': return actBackupRestore(el.dataset.file);
        case 'carry': return actCarry(el);
        case 'carrytick': return actCarryTick(el.dataset.key);
        case 'carryno': carry = null; return paintCarry();
        case 'carryyes': return actCarryYes();
        case 'trash1': ask = { kind: 'trash', names: [openName], single: openName }; return render();
        case 'trash': return actTrash();
        case 'trashyes': return doTrash(ask?.names || []);
        case 'moveto': return menu(el, moveTargets(data, [...checked]));
        case 'favall': M.batch(() => { for (const n of checked) M.toggleFav(n, true); }); return;
        case 'rename': renaming = !renaming; render(); drawRename(); win.querySelector('[data-r="find"]')?.focus(); return;
        case 'renameno': renaming = false; return render();
        case 'renameyes': return runRename(renameRows().filter(x => x.to !== x.from));
    }
}
function moveTargets(data, list) {
    const items = data.folders.map(f => ({ label: `${'  '.repeat(f.depth)}${f.label}`, color: f.color, run: () => { M.movePresets(list, f.id); checked.clear(); } }));
    items.push({ label: '폴더 밖', none: true, run: () => { M.movePresets(list, M.LOOSE); checked.clear(); } });
    return items;
}
function tools() {
    const list = [
        { label: '같은 내용 찾기', icon: 'clone', run: findDuplicates },
        { label: '지난 버전 한 번에 고르기', icon: 'clock-rotate-left', run: pickOlder },
        { label: '휴지통', icon: 'trash-can-arrow-up', run: showTrash },
    ];
    if (M.state().view === 'mine') list.push({ label: '폴더 밖 프리셋을 이름별로 폴더 만들기', icon: 'wand-magic-sparkles', run: () => { const n = M.folderizeLoose(); toast()?.info(n ? `폴더 ${n}개를 만들었어요` : '이름이 같은 계열인 폴더 밖 프리셋이 없어요'); } });
    return list;
}
// 누른 버튼 아래에 펼치는 작은 목록(옮길 폴더, 정리 도구)
function menu(anchor, items) {
    win.querySelector('.etk-pf-menu')?.remove();
    const m = document.createElement('div');
    m.className = 'etk-pf-menu';
    m.setAttribute('role', 'menu');
    m._anchor = anchor;
    for (const it of items) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'etk-pf-mitem';
        b.dataset.menu = '1';
        b.setAttribute('role', 'menuitem');
        const lead = it.icon ? `<i class="fa-solid fa-${it.icon}"></i>` : 'color' in it || it.none ? dot(it.color, it.none ? ' etk-pf-dot-none' : '') : '';
        b.innerHTML = `${lead}<span>${esc(it.label)}</span>`;
        b._run = it.run;
        m.append(b);
    }
    win.append(m);
    tintNames(m);
    const a = anchor.getBoundingClientRect(), w = win.getBoundingClientRect();
    const width = Math.min(280, w.width - 16);
    m.style.width = `${width}px`;
    m.style.left = `${Math.max(8, Math.min(a.left - w.left, w.width - width - 8))}px`;
    const top = a.bottom - w.top + 4;
    m.style.top = top + m.offsetHeight > w.height - 8 ? `${Math.max(8, a.top - w.top - m.offsetHeight - 4)}px` : `${top}px`;
}

// ───────── 이름 바꾸기, 휴지통, 도구 ─────────
function renameRows() {
    const v = (k) => win.querySelector(`[data-r="${k}"]`);
    if (!v('find')) return [];
    return renamePlan([...checked], M.names(), { emoji: v('emoji').checked, underscore: v('underscore').checked, copy: v('copy').checked, find: v('find').value, replace: v('replace').value });
}
function drawRename() {
    const box = win?.querySelector('.etk-pf-preview');
    if (!box) return;
    if (!checked.size) { box.innerHTML = '<span class="etk-pf-hint">이름을 바꿀 프리셋을 먼저 골라 주세요</span>'; return; }
    const changed = renameRows().filter(x => x.to !== x.from);
    box.innerHTML = changed.length
        ? changed.map(x => `<div class="etk-pf-pv${x.problem ? ' etk-pf-bad' : ''}"><span>${esc(x.from)}</span><i class="fa-solid fa-arrow-right"></i><span>${esc(x.to || '(빈 이름)')}</span>${x.problem ? `<small>${PROBLEM[x.problem]}</small>` : ''}</div>`).join('')
        : '<span class="etk-pf-hint">위 규칙을 고르면 바뀔 이름이 여기에 보여요</span>';
}
// 서버가 돌려준 실패 이유를 쉬운 말로(모르는 것은 그대로)
const FAIL_WHY = { exists: '같은 이름이 이미 있어요', name: '파일 이름으로 쓸 수 없는 이름이에요', missing: '프리셋 파일을 찾을 수 없어요' };
async function runRename(plan) {
    if (!plan.length) return toast()?.info('바뀌는 이름이 없어요');
    const bad = plan.filter(x => x.problem);
    if (bad.length) return toast()?.warning(`${bad.length}개는 바꿀 수 없어요: ${PROBLEM[bad[0].problem]}`);
    try {
        const results = await M.renamePresets(plan.map(x => ({ from: x.from, to: x.to })));
        const ok = results.filter(x => x.ok && !x.same);
        const fail = results.filter(x => !x.ok);
        ok.length && toast()?.success(`프리셋 ${ok.length}개의 이름을 바꿨어요`);
        fail.length && toast()?.warning(`${fail.length}개는 바꾸지 못했어요(${FAIL_WHY[fail[0].error] || fail[0].error})`);
        for (const x of ok) { if (checked.delete(x.from)) checked.add(x.to); if (openName === x.from) openName = x.to; }
        renaming = false;
        document.activeElement?.blur?.();
        render();
    } catch (err) { toast()?.error(err.message); }
}
async function doTrash(list) {
    ask = null;
    if (!list.length) return render();
    try {
        const out = await M.trashPresets(list);
        const ok = out.results.filter(r => r.ok).length;
        const bad = out.results.length - ok;
        ok && toast()?.success(`프리셋 ${ok}개를 휴지통으로 옮겼어요`);
        bad && toast()?.warning(`프리셋 ${bad}개는 휴지통으로 옮기지 못했어요`);
        for (const r of out.results) if (r.ok) { checked.delete(r.name); if (openName === r.name) openName = null; }
        if (scope === DUP) dupGroups = dupGroups.map(g => g.filter(n => M.names().includes(n))).filter(g => g.length > 1);
    } catch (e) { toast()?.error(e.message); }
    render();
}
async function findDuplicates() {
    try { dupGroups = await M.duplicateGroups(); } catch (e) { return toast()?.error(e.message); }
    scope = DUP; selecting = true; checked.clear(); openName = null; ask = null;
    for (const g of dupGroups) g.slice(1).forEach(n => checked.add(n));
    render();
}
function pickOlder() {
    scope = ALL; query = ''; selecting = true; checked.clear(); openName = null; ask = null;
    for (const n of olderVersions(M.names())) if (n !== M.current()) checked.add(n);
    render();
    toast()?.info(checked.size ? `지난 버전 프리셋 ${checked.size}개를 골랐어요. 아래 버튼으로 폴더나 휴지통에 옮길 수 있어요` : '지난 버전 프리셋이 없어요');
}
async function showTrash() {
    try { trashItems = (await M.trashList()).items || []; } catch (e) { return toast()?.error(e.message); }
    scope = TRASH; selecting = false; checked.clear(); openName = null; ask = null;
    render();
}
async function doPurge() {
    const one = ask?.all ? null : { id: ask?.id, name: ask?.name };
    ask = null;
    try {
        const results = await M.purgeTrash(one ? [one] : null);
        const done = results.filter(r => r.ok);
        if (results.length && !done.length) toast()?.warning('프리셋을 지우지 못했어요');
        else if (done.length) toast()?.success(one ? `'${one.name}' 프리셋을 완전히 지웠어요` : `휴지통에 있던 프리셋 ${done.length}개를 완전히 지웠어요`);
        trashItems = (await M.trashList()).items || [];
    } catch (e) { toast()?.error(e.message); }
    render();
}
async function doRestore(id, name) {
    try {
        const r = await M.restorePreset(id, name);
        if (!r.ok) return toast()?.warning(r.error === 'exists' ? `이미 '${name}' 프리셋이 있어서 되살리지 못했어요` : '프리셋을 되살리지 못했어요');
        toast()?.success(`'${name}' 프리셋을 되살렸어요`);
        trashItems = trashItems.filter(t => !(t.id === id && t.name === name));
        render();
    } catch (e) { toast()?.error(e.message); }
}
