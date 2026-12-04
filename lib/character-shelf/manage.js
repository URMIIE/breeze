// 캐릭터 목록 창의 폴더 관리 화면(머리 줄 폴더 버튼): 실리태번 태그 관리 창이 하는 일과 '태그를 폴더로 쓰기' 스위치를 이 창 안에서.
// 줄을 누르면 그 자리에서 펼쳐 이름 · 색 · 폴더 종류(폴더 화면과 같은 편집 칸, 처리는 character_shelf.js onTagEdit) · 캐릭터 넣기 · 지우기.
// 자료는 실리태번 tags · tag_map 그대로(tags.js), 이 화면은 그리기와 누름 · 끌기만.
import * as data from './data.js';
import * as tagWork from './tags.js';
import { koPrepare, koMatchPrepared } from '../ko-match.js';
// 이름 찾기: breeze 다른 찾기 칸처럼 초성(ㅇㄹ → 이름) · 치는 중인 글자도 맞게, 띄어쓰기 · 대소문자 무시
const nameHit = (name, q) => koMatchPrepared(koPrepare(name), q);
import { manageHtml, managePickOptsHtml } from './view.js';

/** openId = 펼친 줄의 태그 id, picking = 캐릭터 넣기를 펼침, asking = 지우기를 한 번 누름 */
export const freshState = () => ({ openId: null, picking: false, pickQuery: '', asking: false });

const listBox = (S) => S.body.querySelector('.bcs-fm-list');

/** 태그마다 붙은 캐릭터 · 그룹(폴더 화면처럼 실리태번 목록에서 숨는 것도 셈) */
function rowsOf(S) {
    const byTag = new Map();
    for (const e of S.data.all) {
        for (const id of data.tagIdsOf(e)) {
            if (!byTag.has(id)) byTag.set(id, []);
            byTag.get(id).push(e);
        }
    }
    return tagWork.allTags().map(t => ({ ...t, items: byTag.get(t.id) || [] }));
}

/** 캐릭터 넣기 후보: 펼친 폴더에 없는 것 중 이름에 친 글자가 든 것(실리태번 목록 차례) */
function pickOptions(S) {
    const m = S.manage;
    if (!m.picking || !m.openId) return [];
    const q = koPrepare(m.pickQuery);
    return S.data.all.filter(e => !data.tagIdsOf(e).includes(m.openId) && (!q || nameHit(e.name, q)));
}

/** 그리기. 다시 그려도 목록 스크롤은 그대로(색 · 종류를 누를 때마다 맨 위로 튀지 않게) */
export function paint(S) {
    if (S.manage.openId && !tagWork.tagById(S.manage.openId)) S.manage = freshState();
    const top = listBox(S)?.scrollTop || 0;
    S.body.innerHTML = manageHtml(rowsOf(S), S.manage, tagWork.foldersOn(), pickOptions(S));
    const box = listBox(S);
    if (box) box.scrollTop = top;
}

function refresh(S) {
    S.data = data.readAll();
    paint(S);
}

/** 본 화면 태그 거르기에 지운 태그가 남으면 아무것도 안 걸러져 목록이 빔 */
function dropFromFilter(S, id) {
    const tags = S.lib.filter.tags;
    tags.selected = tags.selected.filter(x => x !== id);
    tags.excluded = tags.excluded.filter(x => x !== id);
}

const ACTIONS = {
    'manage-open': (S, el) => {
        const id = el.dataset.id;
        S.manage = { ...freshState(), openId: S.manage.openId === id ? null : id };
        paint(S);
    },
    'manage-new': (S) => {
        const tag = tagWork.createFolder();
        S.manage = { ...freshState(), openId: tag.id, picking: true };
        refresh(S);
        S.body.querySelector(`.bcs-fm-item[data-id="${tag.id}"]`)?.scrollIntoView({ block: 'nearest' });
    },
    'manage-pick': (S) => {
        Object.assign(S.manage, { picking: !S.manage.picking, pickQuery: '' });
        paint(S);
    },
    'manage-put': (S, el) => {
        const entry = S.data.byKey.get(el.dataset.key);
        if (entry) tagWork.attachTag({ id: S.manage.openId }, [entry.tagKey]);
        refresh(S);
    },
    'manage-del': (S) => { S.manage.asking = true; paint(S); },
    'manage-del-no': (S) => { S.manage.asking = false; paint(S); },
    'manage-del-yes': (S) => {
        const id = S.manage.openId;
        tagWork.deleteTag(id);
        dropFromFilter(S, id);
        S.manage = freshState();
        refresh(S);
    },
    'manage-folders': (S) => {
        tagWork.setFoldersOn(!tagWork.foldersOn());
        refresh(S);
    },
};

export function onClick(S, act, el) {
    ACTIONS[act]?.(S, el);
}

/** 캐릭터 넣기 찾기 칸: 친 글자마다 후보 칸만 다시 그림(칸을 다시 그리면 입력이 끊김) */
export function onInput(S, input) {
    if (input.name !== 'manage-q') return;
    S.manage.pickQuery = input.value;
    const tmp = document.createElement('div');
    tmp.innerHTML = managePickOptsHtml(pickOptions(S));
    input.closest('.bcs-fm-pick')?.querySelector('.bcs-tagopts')?.replaceWith(tmp.firstElementChild);
}

/** Esc: 펼친 줄부터 닫음. 닫을 것이 있었으면 true */
export function onEscape(S) {
    if (!S.manage.openId) return false;
    S.manage = freshState();
    paint(S);
    return true;
}

// ── 끌어서 차례 바꾸기 ──
// 손잡이를 잡으면 바로 끌기(손잡이에 touch-action: none 이라 손가락으로 잡아도 목록이 굴러가지 않음).
// 잡은 줄은 손가락 · 마우스를 그대로 따라오고, 다른 줄 가운데를 넘으면 그 자리로 들어감. 놓으면 그 묶음의 차례를 실리태번 태그 차례로 저장.
// 신호는 문서에서 받음: 끄는 줄을 옮기면(insertBefore) 브라우저가 그 줄의 포인터 붙잡기를 풀어 줄 밖에서는 움직임 · 놓기가 안 왔음

/** 가장자리에서 목록이 따라 굴러가는 폭 · 한 번에 굴리는 양(정한 값, 잰 값 아님) */
const EDGE = 28, EDGE_STEP = 8;

export function onPointerDown(S, e) {
    const handle = e.target.closest?.('.bcs-fm-drag');
    if (!handle || e.button > 0) return;
    e.preventDefault();
    dragItem(S, e, handle.closest('.bcs-fm-item'));
}

function dragItem(S, e, item) {
    const group = item.parentElement, box = listBox(S);
    const before = [...group.children].map(c => c.dataset.id).join('|');
    const grab = e.clientY - item.getBoundingClientRect().top;
    let lastY = e.clientY, raf = 0;
    item.classList.add('bcs-fm-dragging');

    // 줄이 목록에서 놓일 자리(옮김 없이)와 손가락의 차이만큼 띄워 그림
    const follow = () => {
        const natural = group.getBoundingClientRect().top + item.offsetTop;
        item.style.transform = `translateY(${Math.round(lastY - grab - natural)}px)`;
    };
    const place = () => {
        const others = [...group.children].filter(c => c !== item);
        const next = others.find(c => { const r = c.getBoundingClientRect(); return lastY < r.top + r.height / 2; }) || null;
        if (item.nextElementSibling !== next) group.insertBefore(item, next);
    };
    const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        ev.preventDefault();
        lastY = ev.clientY;
        const r = box.getBoundingClientRect();
        if (lastY < r.top + EDGE) box.scrollTop -= EDGE_STEP;
        else if (lastY > r.bottom - EDGE) box.scrollTop += EDGE_STEP;
        if (raf) return;
        raf = requestAnimationFrame(() => { raf = 0; place(); follow(); });
    };
    const end = (ev) => {
        if (ev.pointerId !== undefined && ev.pointerId !== e.pointerId) return;
        document.removeEventListener('pointermove', move, true);
        document.removeEventListener('pointerup', end, true);
        document.removeEventListener('pointercancel', end, true);
        cancelAnimationFrame(raf);
        if (!item.isConnected) return;   // 끄는 중에 창이 닫힘
        place();
        item.style.transform = '';
        item.classList.remove('bcs-fm-dragging');
        const ids = [...group.children].map(c => c.dataset.id);
        if (ids.join('|') === before) return;
        tagWork.reorderTags(ids);
        S.data = data.readAll();
    };
    document.addEventListener('pointermove', move, true);
    document.addEventListener('pointerup', end, true);
    document.addEventListener('pointercancel', end, true);
}
