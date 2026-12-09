// 프리셋 폴더: 칸 밑 목록의 줄 그리기와 놓기 처리(놓기는 자세히 보기 창도 씀).
// 폴더 하나가 얇은 테두리 카드 하나(2026-12-09 사용자가 시안 2번을 고름): 머리는 바탕 없이 폴더 아이콘, 펼치면 카드 안에 프리셋 줄.
// 폴더는 머리와 안쪽 줄을 한 덩어리(.etk-pf-fold)로 감싼다: 두 단에서 펼친 폴더는 한 줄 전체, 접힌 폴더는 반 칸이 되게.
import { esc } from '../lib/util.js';
import { foldVersions } from './core.js';
import * as M from './model.js';

/** 즐겨찾기 표시: 점 대신 밝은 노란 별(2026-12-09 사용자 '즐겨찾기는 밝은 노란 별로') */
export const FAV_MARK = '<i class="fa-solid fa-star etk-pf-favmark" aria-hidden="true"></i>';
const NOTE_ICON = '<i class="fa-solid fa-note-sticky etk-pf-noteicon" aria-label="메모 있음"></i>';
/** 프리셋 줄의 메모 표시: 누르면 자세히 보기 창에서 그 프리셋을 펼쳐 메모를 보여 줌 */
const NOTE_BUTTON = '<button type="button" class="etk-pf-noteicon etk-pf-notebtn fa-solid fa-note-sticky" data-nodrag title="메모 보기" aria-label="메모 보기"></button>';
/** 폴더 아이콘(직접 정한 색이면 그 색, 아니면 회색). kind: ' etk-pf-dot-none'(폴더 밖: 빈 폴더 선), open: 펼친 폴더 */
export const dot = (color, kind = '', open = false) => `<i class="${kind ? 'fa-regular' : 'fa-solid'} fa-folder${open ? '-open' : ''} etk-pf-dot${kind}"${color ? ` style="--pf-color:${esc(color)}"` : ''} aria-hidden="true"></i>`;
/** 폴더 아이콘 바로 뒤 이름에 그 폴더 색을 넘겨 둔다(etk-pf-tinted). 설정의 '폴더 아이콘 쓰지 않기'(body.etk-pf-noicon)일 때
 * 아이콘은 숨고 이름 글자가 그 색으로 보임(2026-12-09 사용자 '폴더아이콘 쓰지않는 기능도', '폴더아이콘은 설정에서'). 그린 뒤 부름 */
export function tintNames(root) {
    for (const d of root?.querySelectorAll('.etk-pf-dot:not(.etk-pf-dot-none)') || []) {
        const n = d.nextSibling;
        if (n?.nodeType !== 1) continue;
        const c = d.style.getPropertyValue('--pf-color');
        n.classList.add('etk-pf-tinted');
        if (c) n.style.setProperty('--pf-color', c);
    }
}

export function presetRow(name, { folder, cur, hint = '' } = {}) {
    const fav = M.state().favorites.includes(name);
    return `<div class="etk-pf-bk${name === cur ? ' etk-pf-cur' : ''}" role="option" tabindex="-1" aria-selected="${name === cur}"
        data-drag="preset" data-drop="preset" data-name="${esc(name)}" data-folder="${esc(folder)}">
        <span class="etk-pf-name" title="${esc(name)}">${esc(name)}${hint ? `<small class="etk-pf-hint">${esc(hint)}</small>` : ''}</span>${M.noteOf(name) ? NOTE_BUTTON : ''}<button type="button" class="etk-pf-star fa-solid fa-star${fav ? ' etk-pf-on' : ''}" data-nodrag aria-pressed="${fav}" title="${fav ? '즐겨찾기에서 빼기' : '즐겨찾기'}"></button></div>`;
}

function head({ id, label, count, open, color, kind = '', lead = '', drag = false, memo = false }) {
    return `<div class="etk-pf-fh" role="button" tabindex="-1" aria-expanded="${open}" ${drag ? 'data-drag="folder" data-drop="folder"' : 'data-drop="zone"'} data-id="${esc(id)}">
        <i class="fa-solid fa-chevron-${open ? 'down' : 'right'} etk-pf-caret" aria-hidden="true"></i>${lead || dot(color, kind, open)}<span class="etk-pf-name" title="${esc(label)}">${esc(label)}</span>${memo ? NOTE_ICON : ''}<small class="etk-pf-count">${count}</small></div>`;
}

/** 폴더 안 프리셋 줄들(지난 버전 접기 반영). olderOpen: 펼친 계열 열쇠 Set */
export function itemRows(items, { folder, cur, olderOpen, keep = new Set() }) {
    const parts = M.state().fold ? foldVersions(items, new Set([cur, ...keep])) : items.map(name => ({ name }));
    let html = '';
    for (const p of parts) {
        if (p.name) { html += presetRow(p.name, { folder, cur }); continue; }
        const key = `${folder}::${p.family}`;
        const open = olderOpen.has(key);
        html += `<div class="etk-pf-old" role="button" tabindex="-1" aria-expanded="${open}" data-older="${esc(key)}">
            <i class="fa-solid fa-chevron-${open ? 'down' : 'right'}" aria-hidden="true"></i><span>지난 버전 ${p.older.length}개</span></div>`;
        if (open) for (const n of p.older) html += presetRow(n, { folder, cur });
    }
    return html;
}

/** 목록 전체: 즐겨찾기, 폴더 나무(열린 것만 안쪽까지), 폴더 밖 */
export function treeRows(data, { cur, isOpen, olderOpen, forceOpen = new Set() }) {
    const kids = new Map();
    for (const f of data.folders) { if (!kids.has(f.parentId || '')) kids.set(f.parentId || '', []); kids.get(f.parentId || '').push(f); }
    const total = (f) => f.items.length + (kids.get(f.id) || []).reduce((a, c) => a + total(c), 0);
    const fold = (open, inner) => `<div class="etk-pf-fold${open ? ' etk-pf-open' : ''}">${inner}</div>`;
    let html = '';
    if (data.favorites.length) {
        const open = isOpen(M.FAV) || forceOpen.has(M.FAV);
        html += fold(open, head({ id: M.FAV, label: '즐겨찾기', count: data.favorites.length, open, lead: FAV_MARK })
            + (open ? data.favorites.map(n => presetRow(n, { folder: M.FAV, cur })).join('') : ''));
    }
    const walk = (pid) => {
        let out = '';
        for (const f of kids.get(pid) || []) {
            const open = isOpen(f.id) || forceOpen.has(f.id);
            out += fold(open, head({ id: f.id, label: f.label, count: total(f), open, color: f.color, drag: true, memo: !!f.memo })
                + (open ? walk(f.id) + itemRows(f.items, { folder: f.id, cur, olderOpen }) : ''));
        }
        return out;
    };
    html += walk('');
    if (data.loose.length) {
        const open = isOpen(M.LOOSE) || forceOpen.has(M.LOOSE) || !data.folders.length;
        html += fold(open, head({ id: M.LOOSE, label: '폴더 밖', count: data.loose.length, open, kind: ' etk-pf-dot-none' })
            + (open ? itemRows(data.loose, { folder: M.LOOSE, cur, olderOpen }) : ''));
    }
    return html;
}

/** 지금 프리셋까지 가는 폴더들(열어서 보여 주려고) */
export function pathTo(data, name) {
    const out = new Set();
    if (data.favorites.includes(name)) return out;
    const f = data.folders.find(x => x.items.includes(name));
    if (!f) { if (data.loose.includes(name)) out.add(M.LOOSE); return out; }
    const byId = new Map(data.folders.map(x => [x.id, x]));
    for (let cur = f; cur; cur = byId.get(cur.parentId)) out.add(cur.id);
    return out;
}

/** 끌어 놓기: 끈 줄, 놓은 줄, 'before' | 'after' | 'into' */
export function dropped(row, target, where) {
    if (row.dataset.drag === 'folder') {
        if (target.dataset.drop === 'folder') M.moveFolderRel(row.dataset.id, target.dataset.id, where);
        return;
    }
    const name = row.dataset.name;
    if (where === 'into') {
        const id = target.dataset.id;
        if (id.startsWith(':') && id !== M.FAV) return;   // 전체, 같은 내용, 휴지통 칸은 놓을 곳이 아님
        return M.movePreset(name, id, null, true);
    }
    const to = target.dataset.folder;
    if (to === M.LOOSE) return M.movePreset(name, M.LOOSE);
    let before = target.dataset.name;
    if (where === 'after') {
        // 같은 칸 안 다음 줄 앞으로(없으면 그 칸 맨 끝)
        let next = target.nextElementSibling;
        while (next && !(next.dataset.name && next.dataset.folder === to)) {
            if (next.dataset.drop === 'folder' || next.dataset.drop === 'zone' || next.classList.contains('etk-pf-fold')) { next = null; break; }
            next = next.nextElementSibling;
        }
        before = next && next.dataset.name !== name ? next.dataset.name : null;
    }
    if (before === name) return;
    M.movePreset(name, to, before);
}
