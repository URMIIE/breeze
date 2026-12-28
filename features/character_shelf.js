// 캐릭터 목록 창: 맨 위 캐릭터 버튼을 누르면 실리태번 오른쪽 서랍 대신 떠 있는 창을 띄운다.
// 본 화면 하나에서 보기 셋(선반 · 목록 · 격자)을 고른다(library.js). 폴더를 누르면 폴더 화면, 카드 · 줄의 정보 버튼은 정보 화면.
// 머리 줄 폴더 버튼은 폴더 관리 화면(manage.js): 실리태번 태그 관리 창과 '태그를 폴더로 쓰기'를 이 창 안에서.
// 머리 줄 더하기 버튼은 추가 화면(add.js): 파일, 주소, 새로 만들기를 창을 닫지 않고 이어서.
// 채팅을 연 채 맨 위 캐릭터 버튼으로 열면 목록 대신 그 채팅의 캐릭터나 그룹 편집 화면부터 뜬다(실리태번 서랍처럼, openCurrentEditor).
// 정보 화면의 카드 편집 · 그룹 편집은 실리태번 편집 칸을 창 안으로 옮겨 띄운다(editor.js). 지금 채팅이 아닌 캐릭터의 카드 편집은 채팅을 그대로 두고 연다(peek.js).
// 실리태번 목록 화면을 꾸민 것이 아니라 실리태번 자료를 읽어 창을 새로 그리고, 실제 일은 실리태번 함수 · 원래 버튼에 넘긴다(data.js).
// 창이 닫혀 있는 동안은 감시 · 타이머가 없다: 자료는 창을 열 때와 창에서 무엇을 바꾼 뒤에만 읽는다.
// 설정 칸(api.options()): place { wide | narrow: { x, y, w, h } }, layout(마지막에 고른 보기: 'shelf' 선반 · 'list' 목록 · 'grid' 격자),
//   folderSort { [폴더 id]: { field, order } } (폴더에서 고른 정렬. 없는 폴더는 실리태번 정렬을 따라감)
import { CSS } from '../character_shelf/style.js';
import { headHtml, folderViewHtml, folderSortHtml } from '../character_shelf/view.js';
import * as data from '../character_shelf/data.js';
import * as tagWork from '../character_shelf/tags.js';
import * as library from '../character_shelf/library.js';
import * as info from '../character_shelf/info.js';
import * as manage from '../character_shelf/manage.js';
import * as add from '../character_shelf/add.js';
import * as editor from '../character_shelf/editor.js';
import * as peek from '../character_shelf/peek.js';
import { enterBody, fadeIn, fadeOut } from '../character_shelf/motion.js';
import { applyPlace, moveByHead, resizeByGrip } from '../character_shelf/place.js';
import { stopsDuring, twice } from '../lib/stopped.js';
import { fromStack, fromScripted, fromMarks, isOther } from '../lib/who.js';
import { restOnce } from '../lib/rest-once.js';
// 겹침 감지(맨 위 캐릭터 버튼을 누를 때만):
//   ① 버튼에 손이 닿았는데(pointerdown) 우리 click 처리기가 안 불리면 누가 멈췄나(lib/stopped.js stopsDuring) → 같은 확장이 두 번 이어 그러면 물러남
//   ② 우리 창을 연 그 누름에서 다른 확장이 다른 떠 있는 창을 body 에 붙이면(그 요소의 표시, lib/who.js fromMarks) 같은 일 → 쉼
//   ③ 우리가 서랍을 막았는데 버튼이 스크립트로 다시 눌려 서랍이 열리면(우리 '목록 창 열기' 버튼 것은 뺌, fromScripted) → 물러남
//   실리태번 자체, 실리태번 안 확장, breeze 는 실리 기본으로 봄

const S = {
    api: null, o: null, win: null, head: null, body: null, editorBox: null, open: false,
    view: 'library', data: null,
    folderId: null, folderFrom: 'library', editing: false, sortOpen: false, shown: null,
    lib: library.freshState(), info: null, manage: manage.freshState(), summaries: new Map(),
    add: add.freshState(), creating: null,   // creating = 새 캐릭터 화면을 띄운 동안 그 전에 있던 캐릭터들(만들어졌는지 견줌)
};
let style = null, backButton = null, opening = 0;
const pressStops = twice();
const extraWins = twice();   // 누른 순간 마침 뜬 남의 창 하나로는 쉬지 않음: 같은 확장의 창이 두 번 이어 열릴 때만
let press = null, backClicking = false, blockedAt = 0;
const resting = restOnce(() => S.api);
function rest(state, saw, who) {
    if (resting.on || !isOther(who)) return;
    if (S.open) closeWin({ animate: false });
    resting.rest(state, { saw, who });
}
// 캐릭터 버튼에 손이 닿는 순간: 그 click 을 누가 멈추는지 짧게 보고, 지금 body 의 바로 아래 요소를 적어 둠
function onPress(e) {
    if (resting.on || !e.isTrusted || !e.target.closest?.('#unimportantYes')) return;
    const me = press = { reached: false, kids: new Set(document.body.children), stops: stopsDuring(ev => ev.type === 'click' && !!ev.target?.closest?.('#unimportantYes'), 800) };
    setTimeout(() => {
        if (me.reached) pressStops.clear();
        if (press !== me || me.reached || !me.stops.stack) return;
        fromStack(me.stops.stack).then(who => pressStops.hit(who) && rest('clash', '캐릭터 관리 버튼을 눌러도 breeze 창이 열리지 않아요.', who));
    }, 800);
}
// 우리 창을 연 뒤: 그 누름에서 body 에 새로 붙은, 보이는 남의 창
function checkOtherWindow(me) {
    setTimeout(() => {
        if (resting.on || !me) return;
        const fresh = [...document.body.children].find(el => !me.kids.has(el) && el !== S.win && !/^(bcs|etk)-/.test(el.id || '') && !/(^|\s)(bcs|etk)-/.test(String(el.className)) && el.id !== 'toast-container' && el.getClientRects().length > 0 && el.offsetWidth > 120 && el.offsetHeight > 120);
        if (!fresh) { extraWins.clear(); return; }
        fromMarks(fresh).then(who => extraWins.hit(who) && rest('same', '캐릭터 관리 버튼을 누르면 창이 하나 더 열려요.', who));
    }, 400);
}
const save = () => S.api.save();

// ── 창 만들기 ──
function build() {
    const win = document.createElement('div');
    win.id = 'bcs_win';
    win.tabIndex = -1;
    win.hidden = true;
    win.setAttribute('role', 'dialog');
    win.setAttribute('aria-label', '캐릭터 목록 창');
    // 편집 칸 자리(.bcs-editor)는 본문과 따로: 본문은 그릴 때마다 innerHTML 을 갈아서, 거기 두면 실리태번 편집 칸이 지워짐
    win.innerHTML = '<div class="bcs-head"></div><div class="bcs-body"></div>'
        + '<div class="bcs-editor" hidden><div class="bcs-editor-top"></div><div class="bcs-editor-main"></div></div>'
        + '<div class="bcs-rs bcs-rs-x" data-axis="x" aria-hidden="true"></div><div class="bcs-rs bcs-rs-y" data-axis="y" aria-hidden="true"></div><div class="bcs-rs" aria-hidden="true"></div>';
    document.body.append(win);
    S.win = win;
    S.head = win.querySelector('.bcs-head');
    S.body = win.querySelector('.bcs-body');
    S.editorBox = win.querySelector('.bcs-editor');
    S.head.addEventListener('pointerdown', (e) => moveByHead(e, win, S.o, save));
    for (const grip of win.querySelectorAll('.bcs-rs')) grip.addEventListener('pointerdown', (e) => resizeByGrip(e, win, S.o, save));
    win.addEventListener('click', onWinClick);
    win.addEventListener('input', onWinInput);
    win.addEventListener('change', onWinChange);
    win.addEventListener('keydown', onWinKey);
    win.addEventListener('keydown', keepWindowFocus);
    win.addEventListener('click', keepWindowFocus);
    win.addEventListener('pointerdown', onWinPointerDown);
    for (const type of ['dragover', 'dragleave', 'drop']) win.addEventListener(type, (e) => add.onDrag(S, e));
}

// ── 그리기 ──
const paintHead = () => { S.head.innerHTML = headHtml({ view: S.view, editing: S.editing }); };

/** 폴더 안: 실리태번 목록의 그 폴더와 같은 것(폴더 아님으로 바꿨으면 그 태그가 붙은 것) */
function folderNow() {
    const tag = tagWork.allTags().find(t => t.id === S.folderId);
    if (!tag) return null;
    const folder = S.data.folders.find(f => f.id === S.folderId)
        ?? { id: tag.id, name: tag.name, type: tag.type, items: S.data.all.filter(e => data.tagIdsOf(e).includes(tag.id)) };
    return { folder: { ...folder, name: tag.name, type: tag.type }, tag };
}

/** 지운 폴더(태그)의 정렬 값은 창을 열 때 설정에서 뺌 */
function dropGoneFolderSorts() {
    const saved = S.o.folderSort;
    if (!saved) return;
    const ids = new Set(tagWork.allTags().map(t => t.id));
    if (!ids.size) return;   // 태그를 아직 못 읽었으면 지우지 않음
    const gone = Object.keys(saved).filter(id => !ids.has(id));
    if (!gone.length) return;
    for (const id of gone) delete saved[id];
    S.api.save();
}

/** 폴더 정렬 버튼에 보일 것: 이 폴더에서 고른 것, 아직 없으면 실리태번 정렬 */
function folderSortState() {
    const own = data.sortIndex(S.o.folderSort?.[S.folderId]);
    return { sort: own >= 0 ? own : data.currentSort(), sortOpen: S.sortOpen };
}

function paintFolder() {
    const now = folderNow();
    if (!now) { S.view = S.folderFrom; return render(); }
    const own = data.SORTS[data.sortIndex(S.o.folderSort?.[S.folderId])];
    // 고른 적 없는 폴더는 실리태번이 줄 세운 차례 그대로
    const items = own ? data.sortEntries(now.folder.items, own) : now.folder.items;
    const top = S.body.querySelector('.bcs-shelf')?.scrollTop || 0;
    S.body.innerHTML = folderViewHtml(now.folder, now.tag, S.editing, Date.now(), items, folderSortState(), data.SORTS);
    S.body.querySelector('.bcs-shelf').scrollTop = top;
}

/** 정렬 목록 여닫기는 그 칸만 바꿈(화면을 통째로 다시 그리면 사진이 깜빡임) */
function toggleFolderSort(open) {
    S.sortOpen = open;
    const box = S.body.querySelector('.bcs-folder-sort');
    if (box) box.outerHTML = folderSortHtml(folderSortState(), data.SORTS);
}

function onFolderSort(act, el) {
    if (act === 'sort-open') return toggleFolderSort(!S.sortOpen);
    const { field, order } = data.SORTS[Number(el.dataset.i)];
    S.o.folderSort ??= {};
    S.o.folderSort[S.folderId] = { field, order };
    S.api.save();
    S.sortOpen = false;
    // 바깥 목록에서 정렬을 고를 때처럼 다시 읽음(무작위를 다시 고르면 새로 섞임)
    S.data = data.readAll();
    render();
}

function render() {
    if (!S.win) return;
    paintScreen();
    // 다시 그린 뒤 어느 화면에서 왔는지에 따라 들어오는 움직임(paintScreen 이 view 를 바로잡은 뒤의 값)
    const now = { view: S.view, layout: S.lib.layout };
    enterBody(S.body, S.shown, now);
    S.shown = now;
}

function paintScreen() {
    paintHead();
    const editing = S.view === 'editor';
    S.body.hidden = editing;
    S.editorBox.hidden = !editing;
    S.win.classList.toggle('bcs-has-editor', editing);
    if (editing) return;
    if (S.view === 'info') info.paint(S);
    else if (S.view === 'folder') paintFolder();
    else if (S.view === 'manage') manage.paint(S);
    else if (S.view === 'add') add.paint(S);
    else {
        S.view = 'library';
        library.paint(S);
    }
}

const H = { render, close: () => closeWin(), openEditor: (entry) => openEditor(entry) };

// ── 여닫기 ──

// 편집 칸에서 여는 실리태번 고급 정의 창 · 내보내기 목록 · 태그 자동 완성: 창 밖(body)에 떠서 거기 누름을 바깥으로 치면 편집 중에 창이 닫혔음
const EDITOR_POPUPS = '#character_popup, #export_format_popup, .ui-autocomplete';

function onOutside(e) {
    const t = e.target;
    if (S.win.contains(t)) return;
    // 실리태번 확인 창(삭제 · 페르소나) · 알림 · 맨 위 캐릭터 버튼(누르면 창을 닫는 쪽이 처리)은 바깥으로 치지 않음
    if (t.closest?.('#unimportantYes, dialog, .popup, #toast-container')) return;
    if (S.view === 'editor' && t.closest?.(EDITOR_POPUPS)) return;
    closeWin();
}
function onViewport() { if (S.open) applyPlace(S.win, S.o); }

/** current = 맨 위 캐릭터 버튼으로 엶: 채팅을 열고 있으면 목록을 그리지 않고 그 편집 화면으로 */
function openWin({ current = false } = {}) {
    if (!S.win) build();
    restoreEditor();
    S.data = data.readAll();
    dropGoneFolderSorts();
    // 추가하는 중에 닫았다 다시 열면 하던 추가 화면으로
    const adding = add.isBusy();
    if (!adding) S.add = add.freshState();
    Object.assign(S, { editing: false, sortOpen: false, folderId: null, lib: library.freshState(), info: null, shown: null });
    library.enter(S);
    if (adding) S.view = 'add';
    S.summaries.clear();
    applyPlace(S.win, S.o);
    S.win.hidden = false;
    S.open = true;
    const entry = current && !adding ? S.data.byKey.get(data.currentKey()) : null;
    if (entry) openCurrentEditor(entry);
    else render();
    if (!entry) S.win.focus({ preventScroll: true });
    fadeIn(S.win);
    refreshDates();
    document.addEventListener('pointerdown', onOutside, true);
    addEventListener('resize', onViewport);
}

function closeWin({ animate = true } = {}) {
    // 창을 숨기거나 지우기 전에 실리태번 편집 칸부터 서랍으로: 창 안에 둔 채 숨기면 서랍을 열어도 편집 칸이 없음
    restoreEditor();
    if (!S.open) return;
    S.open = false;
    document.removeEventListener('pointerdown', onOutside, true);
    removeEventListener('resize', onViewport);
    const win = S.win;
    const hide = () => { if (!S.open) { win.hidden = true; S.body.innerHTML = ''; } };
    if (!animate) return hide();
    fadeOut(win, hide);
}

/**
 * 맨 위 캐릭터 버튼 누름을 창 전체의 잡기 단계에서 먼저 받아 실리태번 서랍 쪽으로는 안 보냄.
 * 사람이 누른 것만(isTrusted): 실리태번이 처음 열 때 서랍을 스크립트로 다시 여는 누름 · 창의 '서랍 열기'는 그대로 서랍이 열림.
 * 서랍이 이미 열려 있으면 원래대로 닫히게 둠(그때 누르는 건 닫으려는 것)
 */
function onCharacterButton(e) {
    if (!e.target.closest?.('#unimportantYes')) return;
    if (press) press.reached = true;
    // ③ 우리가 막은 직후 스크립트가 버튼을 다시 누름(우리 '목록 창 열기' 버튼은 뺌)
    if (!e.isTrusted) {
        if (!resting.on && !backClicking && Date.now() - blockedAt < 1000) fromScripted(e).then(who => rest('clash', 'breeze 창이 열리면 실리태번 캐릭터 관리 창도 같이 열려요.', who)).catch(() => {});
        return;
    }
    if (resting.on) return;
    if (data.drawerOpen()) {
        closeWin();
        return;
    }
    e.stopPropagation();
    e.preventDefault();
    blockedAt = Date.now();
    const was = S.open;
    was ? closeWin() : openWin({ current: true });
    if (!was) checkOtherWindow(press);
}

/**
 * 마지막 대화 시각을 플러그인에게 새로 받아, 바뀌었으면 보고 있는 화면만 다시 그림(창은 먼저 뜨고 기다리지 않음).
 * 편집 화면은 실리태번 편집 줄을 옮겨 둔 것이라 다시 그리지 않음(돌아갈 때 그리는 화면이 새 값을 씀)
 */
function refreshDates() {
    data.refreshLastSent().catch(err => console.warn('[Breeze] 캐릭터 목록 창 마지막 대화 시각', err)).then(() => {
        if (!S.open || !data.applyLastSent(S.data)) return;
        if (S.view === 'library') library.paintList(S);
        else if (S.view === 'info') info.paint(S);
        else if (S.view === 'folder') render();
    });
}

// ── 누르기 ──
function goTo(key) {
    const entry = S.data.byKey.get(key);
    if (!entry) return;
    closeWin();
    data.openLikeList(entry);
}

function openFolder(id) {
    if (S.view === 'library') library.keepScroll(S);
    S.folderFrom = S.view === 'folder' ? S.folderFrom : S.view;
    Object.assign(S, { view: 'folder', folderId: id, editing: false, sortOpen: false });
    render();
}

function openManage() {
    library.keepScroll(S);
    Object.assign(S, { view: 'manage', manage: manage.freshState() });
    render();
}

function openAdd() {
    library.keepScroll(S);
    S.view = 'add';
    render();
}

function back() {
    if (S.view === 'editor') return leaveEditor();
    if (S.view === 'info') return info.back(S, H);
    S.view = S.view === 'folder' ? S.folderFrom : 'library';
    S.editing = false;
    render();
}

// ── 카드 편집 · 그룹 편집: 실리태번 편집 칸을 창 안에 ──

/**
 * 그 채팅으로 넘어가면 실리태번이 편집 칸을 그 캐릭터 · 그룹 것으로 채우고 서랍 메뉴를 편집으로 바꿔 둠(continueChat). 그 칸을 창 안으로 옮김.
 * 넘어가는 동안 창을 닫았거나 다른 화면으로 갔으면 옮기지 않음.
 * 실리태번이 메뉴를 바꾸면(지우기 · 다른 캐릭터 · 서랍 열기 등) 칸을 되돌리고 창을 닫음:
 *   정보 화면으로 돌아가면 지운 캐릭터의 옛 번호가 남아, 이어서 누른 일이 다른 캐릭터에 걸릴 수 있음
 */
async function openEditor(entry) {
    if (waitForAdd()) return;
    if (entry.type === 'character' && !data.isOpenNow(entry) && await openPeekEditor(entry)) return;
    if (!(await data.continueChat(entry))) {
        toastr.info('지금은 열 수 없어요. 답을 다 받은 뒤 다시 눌러 주세요.');
        return;
    }
    if (!S.open || S.view !== 'info' || S.info?.key !== entry.key) return;
    const shown = editor.show(S.editorBox, entry, { isCurrent: () => data.isOpenNow(entry), onLost: () => closeWin() });
    if (!shown) {
        // 서랍이 열려 있으면(고정한 서랍) 편집 칸이 이미 서랍에 떠 있음: 창을 닫고 서랍에서 보게
        closeWin();
        data.openDrawer();
        return;
    }
    S.info.moreOpen = false;
    S.view = 'editor';
    render();
}

/**
 * 지금 채팅이 아닌 캐릭터: 채팅은 그대로 두고 실리태번 편집 칸만 그 캐릭터로 채워 창 안에 띄움(peek.js).
 * 편집 칸을 되돌리는 모든 길(뒤로 가기 · 창 닫기 · 실리태번이 메뉴를 바꿈)에서 editor.js 가 onRestore 로 peek.end 를 불러 원래 캐릭터 번호로.
 * 답을 받는 중이거나 서랍을 고정해 열어 둬 창에 못 띄우면 false: 부른 쪽이 예전처럼 그 채팅으로 넘어가는 길로(안내 · 서랍)
 */
async function openPeekEditor(entry) {
    if (!(await peek.begin(entry, { onGenerate: () => closeWin() }))) return false;
    if (!S.open || S.view !== 'info' || S.info?.key !== entry.key) {
        peek.end();
        return true;
    }
    const shown = editor.show(S.editorBox, entry, { isCurrent: peek.isPeeking, onLost: () => closeWin(), onRestore: peek.end });
    if (!shown) {
        peek.end();
        return false;
    }
    S.info.moreOpen = false;
    S.view = 'editor';
    render();
    return true;
}

/**
 * 캐릭터 버튼으로 열 때: 지금 채팅의 캐릭터나 그룹 편집 화면으로 바로(실리태번 서랍이 그 채팅의 편집 칸을 보여 주던 것처럼).
 * 목록을 그리지 않고 편집 화면 프레임부터 띄운 뒤 실리태번 편집 칸을 채워 옮김. S.info 가 없어서 뒤로 가기(leaveEditor)는 목록으로 감.
 * 기다리는 동안 창을 닫았거나 다시 열었으면(opening 이 바뀜) 옮기지 않음. 편집 칸을 못 옮기면 openEditor 처럼 창을 닫고 서랍으로
 */
async function openCurrentEditor(entry) {
    const turn = ++opening;
    S.view = 'editor';
    render();
    const ready = await data.fillCurrentEditor(entry);
    if (turn !== opening || !S.open || S.view !== 'editor') return;
    if (ready && editor.show(S.editorBox, entry, { isCurrent: () => data.isOpenNow(entry), onLost: () => closeWin() })) return;
    closeWin();
    data.openDrawer();
}

/** 뒤로 가기: 편집 칸을 서랍 자리로 되돌리고 정보 화면으로. 편집하며 바꾼 이름 · 즐겨찾기 · 태그가 보이게 자료를 다시 읽음 */
function leaveEditor() {
    const creating = !!S.creating;
    restoreEditor();
    S.data = data.readAll();
    if (creating) return showAdd();
    if (!S.data.byKey.has(S.info?.key)) return info.back(S, H);
    S.view = 'info';
    render();
}

// ── 새 캐릭터 만들기: 실리태번 만들기 화면을 창 안에 ──

/** 편집 화면을 서랍으로 되돌림. 만들던 중이었으면 실리태번 서랍도 만들기 화면에서 목록으로 */
function restoreEditor() {
    const creating = S.creating;
    S.creating = null;
    if (editor.restore() && creating) data.leaveCreateForm();
}

/** 캐릭터를 추가하는 중이면 안내하고 true */
function waitForAdd() {
    if (!add.isBusy()) return false;
    toastr.info('캐릭터를 추가하는 중이에요. 다 추가한 뒤 다시 눌러 주세요.');
    return true;
}

// 실리태번 창에서 답을 기다리거나 서랍에서 이어지는 일. 그 사이 캐릭터가 추가되면 번호가 밀려 다른 캐릭터에 적용되거나 서랍이 목록으로 바뀜
const AFTER_ADD = new Set(['delete', 'bulk-delete', 'persona', 'bulk-persona', 'duplicate', 'bulk-duplicate', 'new-group']);

function showAdd() {
    S.view = 'add';
    render();
}

/** 서랍을 고정해 열어 두었으면 창에 옮길 수 없으니 만들기 화면이 뜬 서랍을 보게 창을 닫음 */
function openCreate() {
    if (waitForAdd()) return;
    const before = data.avatarsNow();
    if (!data.openCreateForm()) return;
    if (!editor.show(S.editorBox, { type: 'create' }, { isCurrent: data.isCreateForm, onLost: onCreateEnd })) {
        closeWin();
        data.openDrawer();
        return;
    }
    S.creating = before;
    S.view = 'editor';
    render();
}

/** 만들기가 끝나거나 만들기 화면 안의 뒤로 버튼을 누르면 실리태번이 서랍을 목록으로 바꿔 여기로 옴. 서랍을 연 것이면 서랍을 보게 창을 닫음 */
function onCreateEnd() {
    const made = S.creating ? data.keysSince(S.creating) : [];
    S.creating = null;
    if (!made.length && data.drawerOpen()) return closeWin();
    S.data = data.readAll();
    add.pushDone(S, made);
    showAdd();
}

function openNewGroup() {
    closeWin();
    data.pressListButton('rm_button_group_chats', { withDrawer: true });
}

/** 폴더 편집 칸(폴더 화면 · 폴더 관리 화면의 펼친 줄)의 색 · 폴더 종류. 바꾼 뒤 자료를 다시 읽어 폴더 줄 · 숨김이 실리태번 목록과 같게 */
function onTagEdit(act, el) {
    const id = el.closest('.bcs-edit').dataset.tag;
    if (act === 'tag-color') tagWork.colorTag(id, el.dataset.color);
    else tagWork.setFolderType(id, el.dataset.type);
    S.data = data.readAll();
    render();
}

function onWinClick(e) {
    // 편집 칸 안 누름은 실리태번 것: 실리태번이 버튼 처리를 문서에 걸어 둔 것이 많아(document.on('click', …)) 위로 올려 보냄
    if (e.target.closest('.bcs-editor')) return;
    // 창 안 누름이 문서까지 올라가면 다른 확장 · 실리태번이 '바깥을 눌렀다'고 보고 열린 메뉴를 닫았음
    e.stopPropagation();
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const act = el.dataset.act;
    if (AFTER_ADD.has(act) && waitForAdd()) return;
    if (data.idsMoved(S.data)) S.data = data.readAll();
    if (act === 'drawer') { closeWin(); return data.openDrawer(); }
    // 닫기 버튼: 창 바깥을 눌러 닫을 때와 같은 닫기(편집 칸을 서랍으로 되돌리는 것까지)
    if (act === 'close') return closeWin();
    if (act === 'back') return back();
    if (act === 'add') return openAdd();
    if (act === 'manage') return openManage();
    if (act === 'tag-edit') { S.editing = !S.editing; return render(); }
    if (act === 'new-character') return openCreate();
    if (act === 'new-group') return openNewGroup();
    if (act === 'go') return goTo(el.dataset.key);
    if (act === 'info') return info.open(S, H, el.dataset.key);
    if (act === 'folder') return openFolder(el.dataset.id);
    if (act === 'tag-color' || act === 'tag-kind') return onTagEdit(act, el);
    if (S.view === 'folder' && (act === 'sort-open' || act === 'sort')) return onFolderSort(act, el);
    if (S.view === 'library') library.onClick(S, H, act, el);
    else if (S.view === 'info') info.onClick(S, H, act, el);
    else if (S.view === 'manage') manage.onClick(S, act, el);
    else if (S.view === 'add') add.onClick(S, act);
}

function onWinInput(e) {
    const input = e.target;
    if (S.view === 'library') library.onInput(S, input);
    else if (S.view === 'info') info.onInput(S, input);
    else if (S.view === 'manage') manage.onInput(S, input);
    else if (S.view === 'add') add.onInput(S, input);
}

function onWinPointerDown(e) {
    if (S.view === 'manage') manage.onPointerDown(S, e);
    else if (S.view === 'info') info.onPointerDown(S, e);
    else if (S.view === 'library') library.onPointerDown(S, e);
}

/** 폴더 이름: 다 치고 Enter · 칸을 떠날 때 한 번 저장(글자마다 실리태번 설정 저장을 걸지 않게) */
function onWinChange(e) {
    if (S.view === 'add') return add.onChange(S, e.target);
    if (e.target.name !== 'tag-name') return;
    tagWork.renameTag(e.target.closest('.bcs-edit').dataset.tag, e.target.value);
    S.data = data.readAll();
    render();
}

// 태그 칸이나 버튼이 다시 그려져 초점이 사라져도 다음 Esc가 창에 닿게 한다.
function keepWindowFocus(e) {
    if (!S.open || S.view === 'editor' || e.target.isConnected || document.activeElement !== document.body) return;
    S.win.focus({ preventScroll: true });
}

function onWinKey(e) {
    // 한글 조합을 확정하거나 취소하는 키는 입력기에 맡긴다.
    if (e.isComposing || e.keyCode === 229) return;
    // 편집 칸 안의 키는 실리태번이 서랍에서처럼 처리(Esc 로 태그 자동 완성을 닫다가 창이 닫히지 않게)
    if (e.target.closest?.('.bcs-editor')) return;
    if (e.key === 'Enter' && e.target.name === 'tag-q') {
        e.preventDefault();
        return library.onEnter(e.target);
    }
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (S.view === 'folder' && S.sortOpen) return toggleFolderSort(false);
    if (S.editing) { S.editing = false; return render(); }
    if (S.view === 'library' && library.onEscape(S)) return;
    if (S.view === 'info' && info.onEscape(S)) return;
    if (S.view === 'manage' && manage.onEscape(S)) return;
    closeWin();
}

/**
 * 실리태번 목록에서 이 창으로 돌아오는 버튼: 서랍을 닫고 창을 연다.
 * 서랍은 캐릭터 버튼을 스크립트로 눌러 닫음(사람이 누른 것이 아니라 onCharacterButton 이 받지 않고 실리태번이 닫음)
 */
function onBackButton() {
    backClicking = true;
    try { if (data.drawerOpen()) document.getElementById('unimportantYes')?.click(); } finally { backClicking = false; }
    openWin();
}
/** 실리태번이 확장 버튼 자리로 둔 #rm_buttons_container 에 넣어 새 캐릭터 · 가져오기 버튼과 같은 모양 · 같은 줄로 */
function addBackButton() {
    const slot = document.getElementById('rm_buttons_container');
    if (!slot) return;
    backButton = Object.assign(document.createElement('div'), { id: 'bcs_open_button', className: 'menu_button fa-solid fa-table-cells-large', title: '캐릭터 목록 창 열기' });
    backButton.addEventListener('click', onBackButton);
    slot.append(backButton);
}

// ── 켜고 끄기 ──
export function start(api) {
    S.api = api;
    S.o = api.options();
    style = Object.assign(document.createElement('style'), { id: 'bcs-style', textContent: CSS });
    document.head.append(style);
    window.addEventListener('click', onCharacterButton, true);
    window.addEventListener('pointerdown', onPress, { capture: true, passive: true });
    addBackButton();
}

export function stop() {
    closeWin({ animate: false });
    window.removeEventListener('click', onCharacterButton, true);
    window.removeEventListener('pointerdown', onPress, true);
    resting.reset(); press = null;
    backButton?.remove(); backButton = null;
    S.win?.remove();
    S.win = S.head = S.body = null;
    style?.remove(); style = null;
}
