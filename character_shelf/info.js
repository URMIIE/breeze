// 캐릭터 목록 창의 정보 화면: 카드 · 목록 줄의 정보 버튼으로 연다(카드 · 줄 자체를 누르면 바로 그 채팅으로 감).
// 제작자 · 버전, 대화 수 · 마지막으로 대화한 때 · 대화 용량, 캐릭터 설명, 카드 정보 줄(그룹 · 폴더에 넣기 포함), 제작자 메모, 마지막 대사,
// 태그 붙이고 떼기, 즐겨찾기, 더 보기, 이어서 대화 · 새 대화.
import * as data from './data.js';
import * as tagWork from './tags.js';
import { keepScroll } from './library.js';
import { growFrom } from './motion.js';
import { infoHtml, tagPickHtml, placeOptsHtml, infoPickHave } from './view.js';

/** pick = 펼친 그룹 · 폴더 고르기('group' | 'folder' | null), pickQuery = 그 찾기 칸 글 */
const fresh = (key, from) => ({ key, from, tagOpen: false, tagQuery: '', moreOpen: false, pick: null, pickQuery: '', descOpen: false });
const entryOf = (S) => S.data.byKey.get(S.info?.key) || null;
const entryTags = (e) => { const ids = data.tagIdsOf(e); return tagWork.allTags().filter(t => ids.includes(t.id)); };
const focus = (S, name) => S.body.querySelector(`input[name="${name}"]`)?.focus();

export function paint(S) {
    const e = entryOf(S);
    const shown = e && { ...e, note: data.noteOf(e), desc: data.descriptionOf(e) };
    const facts = e && data.factsOf(e);
    // 설명 펼치기 · 늦게 온 대화 수로 다시 그려도 보던 자리 그대로
    const top = S.body.querySelector('.bcs-pre')?.scrollTop || 0;
    S.body.innerHTML = `<div class="bcs-info-view">${infoHtml(shown, e && S.summaries.get(e.key), e ? entryTags(e) : [], tagWork.allTags(), S.info, Date.now(), facts)}</div>`;
    const box = S.body.querySelector('.bcs-pre');
    if (box) box.scrollTop = top;
    const text = S.body.querySelector('.bcs-desc p');
    if (text && !S.info.descOpen && text.scrollHeight <= text.clientHeight) text.nextElementSibling.remove();
}

/** 지금도 그 캐릭터 정보 화면이면 다시 그림(받는 동안 창을 닫았거나 다른 화면으로 갔으면 그대로) */
const repaintIf = (S, key) => { if (S.open && S.view === 'info' && S.info.key === key) paint(S); };

/** 가벼운 캐릭터 자료면 전체를 받아 그리팅 수를 채움(실리태번이 캐릭터를 고를 때 받는 것과 같은 요청, 한 번 받으면 그대로 남음) */
async function fillFull(S, entry) {
    try {
        if (await data.loadFull(entry)) repaintIf(S, entry.key);
    } catch (err) {
        console.warn('[Breeze] 캐릭터 목록 창 카드 정보', err);
    }
}

/** 정보 화면 열기. 대화 수 · 마지막 대사는 이번에 창을 연 동안 캐릭터마다 한 번만 요청 */
export async function open(S, H, key) {
    if (S.view === 'library') keepScroll(S);
    S.info = fresh(key, S.view === 'info' ? S.info.from : S.view);
    S.view = 'info';
    H.render();
    const entry = entryOf(S);
    if (entry) fillFull(S, entry);
    if (!entry || S.summaries.has(key)) return;
    S.summaries.set(key, { loading: true });
    let sum;
    try { sum = await data.chatSummary(entry); } catch (err) { console.warn('[Breeze] 캐릭터 목록 창 정보', err); sum = { error: true }; }
    S.summaries.set(key, sum);
    repaintIf(S, key);
}

/** 돌아가기: 정보 버튼을 누른 화면으로 */
export function back(S, H) {
    S.view = S.info?.from || 'library';
    S.info = null;
    H.render();
}

/** 바꾼 뒤 다시 읽기. 지워진 캐릭터면 온 화면으로 */
function refresh(S, H) {
    S.data = data.readAll();
    if (!entryOf(S)) return back(S, H);
    paint(S);
}

function afterTag(S, H, refocus) {
    S.info.tagQuery = '';
    refresh(S, H);
    if (refocus) focus(S, refocus);
}

/** 그룹 · 폴더 고르기 펼치기(태그 고르기 · 더 보기는 접음: 한 번에 하나만 펼침) */
function openPick(S, kind) {
    Object.assign(S.info, { pick: kind, pickQuery: '', tagOpen: false, moreOpen: false });
    paint(S);
    focus(S, `${kind}-q`);
}

/** 넣은 뒤 고르기를 접고 다시 그림(넣은 이름이 줄에 보이게) */
function afterPut(S, H) {
    Object.assign(S.info, { pick: null, pickQuery: '' });
    refresh(S, H);
}

async function putInGroup(S, H, e, el) {
    try {
        await data.addToGroup(e, el.dataset.id);
    } catch (err) {
        console.warn('[Breeze] 그룹에 넣기', err);
        toastr.error('그룹에 넣지 못했어요.');
    }
    afterPut(S, H);
}

/** 창을 닫고 넘기는 일(채팅 열기는 실리태번 화면에서 이어짐) */
const closing = (fn) => async (S, H, e) => { H.close(); await fn(e); };

const ACTIONS = {
    fav: async (S, H, e) => {
        await data.toggleFavorite(e);
        refresh(S, H);
    },
    more: (S) => { S.info.moreOpen = !S.info.moreOpen; paint(S); },
    desc: (S) => {
        const from = S.body.querySelector('.bcs-desc p')?.offsetHeight;
        S.info.descOpen = !S.info.descOpen;
        paint(S);
        growFrom(S.body.querySelector('.bcs-desc p'), from);
    },
    // 배너의 이어서 대화와 같게: 채팅 목록을 먼저 띄우는 확장이 있으면 그 목록, 없으면 마지막 채팅
    continue: closing(data.openLikeList),
    new: async (S, H, e) => {
        H.close();
        if (!(await data.startNewChat(e))) toastr.info('지금은 이 채팅을 열 수 없어서 새 대화를 만들지 못했어요. 답을 다 받은 뒤 다시 눌러 주세요.');
    },
    // 카드 편집 · 그룹 편집은 창을 닫지 않고 창 안에 실리태번 편집 칸을 띄움(character_shelf.js openEditor)
    edit: (S, H, e) => H.openEditor(e),
    duplicate: async (S, H, e) => { await data.duplicate([e.id]); refresh(S, H); },
    persona: async (S, H, e) => { await data.toPersona([e.id]); refresh(S, H); },
    delete: async (S, H, e) => {
        if (e.type === 'group') { H.close(); await data.deleteGroup(e); return; }
        await data.deleteCharacters([e.id]);
        refresh(S, H);
    },
    'tag-open': (S) => { Object.assign(S.info, { tagOpen: true, tagQuery: '', pick: null }); paint(S); focus(S, 'tag-q'); },
    'group-open': (S) => openPick(S, 'group'),
    'folder-open': (S) => openPick(S, 'folder'),
    'group-put': putInGroup,
    // 폴더 = 폴더 종류인 태그: 태그 칸의 붙이기와 같은 함수(실리태번 addTagsToEntity)
    'folder-put': (S, H, e, el) => { tagWork.attachTag({ id: el.dataset.id }, [e.tagKey]); afterPut(S, H); },
    'folder-detach': (S, H, e, el) => { tagWork.detachTag(el.dataset.id, [e.tagKey]); afterPut(S, H); },
    'tag-attach': (S, H, e, el) => { tagWork.attachTag({ id: el.dataset.id }, [e.tagKey]); afterTag(S, H, 'tag-q'); },
    'tag-create': (S, H, e) => { if (!S.info.tagQuery.trim()) return; tagWork.attachTag({ name: S.info.tagQuery }, [e.tagKey]); afterTag(S, H, 'tag-q'); },
    'tag-detach': (S, H, e, el) => { tagWork.detachTag(el.dataset.id, [e.tagKey]); afterTag(S, H); },
};

/** 누름 처리: 처리했으면 true */
export function onClick(S, H, act, el) {
    const fn = ACTIONS[act];
    const e = entryOf(S);
    if (!fn || !e) return false;
    Promise.resolve(fn(S, H, e, el)).catch(err => {
        console.error(`[Breeze] 캐릭터 목록 창 ${act}`, err);
        toastr.error('오류가 나서 하지 못했어요. 새로고침한 뒤 다시 해 보세요.');
    });
    return true;
}

/** 그룹 · 폴더 찾기 칸: 친 글자마다 후보 줄만 다시 그림 */
function onPickInput(S, input, kind) {
    const e = entryOf(S);
    const place = e && data.factsOf(e)[kind === 'group' ? 'groups' : 'folders'];
    if (!place) return;
    S.info.pickQuery = input.value;
    const tmp = document.createElement('div');
    tmp.innerHTML = placeOptsHtml(kind, place.out, S.info.pickQuery);
    input.closest('.bcs-tagpick')?.querySelector('.bcs-tagopts')?.replaceWith(tmp.firstElementChild);
}

/** 태그 이름 칸: 친 글자마다 고를 태그 줄만 다시 그림(칸을 다시 그리면 입력이 끊김) */
export function onInput(S, input) {
    if (input.name === 'group-q' || input.name === 'folder-q') {
        onPickInput(S, input, input.name === 'group-q' ? 'group' : 'folder');
        return true;
    }
    if (input.name !== 'tag-q') return false;
    S.info.tagQuery = input.value;
    const tmp = document.createElement('div');
    const all = tagWork.allTags();
    tmp.innerHTML = tagPickHtml(infoPickHave(data.tagIdsOf(entryOf(S) || { tagKey: '' }), all), S.info.tagQuery, all, 'tag');
    input.closest('.bcs-tagpick')?.querySelector('.bcs-tagopts')?.replaceWith(tmp.querySelector('.bcs-tagopts'));
    return true;
}

/** 펼친 고르기 · 더 보기 밖을 누르면 접음. 버튼은 제 일을 하게 둠(다른 고르기를 열면 그쪽이 이것을 접음) */
export function onPointerDown(S, e) {
    if (!S.info.tagOpen && !S.info.moreOpen && !S.info.pick) return;
    if (e.target.closest('.bcs-tagpick, [data-act]')) return;
    onEscape(S);
}

/** Esc: 펼친 것부터 닫음. 닫을 것이 있었으면 true */
export function onEscape(S) {
    if (!S.info.tagOpen && !S.info.moreOpen && !S.info.pick) return false;
    Object.assign(S.info, { tagOpen: false, moreOpen: false, pick: null, pickQuery: '' });
    paint(S);
    return true;
}
