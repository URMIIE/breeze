// 캐릭터 목록 창의 태그 일: 붙이기 · 떼기 · 새 태그 · 이름 · 색 · 폴더 종류 · 새 폴더 · 지우기 · 차례 · 태그를 폴더로 쓰기.
// 실리태번 tags 배열과 tag_map 을 그대로 쓰고, 바꾼 뒤엔 실리태번 저장 · 목록 다시 그리기를 불러 실리태번 목록에도 같이 보이게.
import { printCharactersDebounced, saveSettingsDebounced } from '../../../../../../script.js';
import {
    tags, tag_map, TAG_FOLDER_DEFAULT_TYPE, compareTagsForSort, tag_sort_mode,
    addTagsToEntity, removeTagFromEntity, applyCharacterTagsToMessageDivs,
} from '../../../../../tags.js';
import { power_user } from '../../../../../power-user.js';
import { DEFAULT_FILTER_STATE } from '../../../../../filters.js';
import { uuidv4, equalsIgnoreCaseAndAccents, getFreeName } from '../../../../../utils.js';

const view = (tag) => ({ id: tag.id, name: tag.name, color: tag.color || '', color2: tag.color2 || '', type: tag.folder_type || TAG_FOLDER_DEFAULT_TYPE });

/** 실리태번 태그 정렬 차례(사용자가 태그 관리에서 정한 차례)로 모든 태그 */
export function allTags() {
    return [...tags].sort(compareTagsForSort).map(view);
}

export const tagById = (id) => tags.find(t => t.id === id);

/** 이 열쇠들(캐릭터 avatar · 그룹 id) 모두에 붙은 태그 id */
export function sharedTagIds(keys) {
    if (!keys.length) return [];
    const [first, ...rest] = keys.map(k => tag_map[k] || []);
    return first.filter(id => rest.every(list => list.includes(id)));
}

/**
 * 새 태그. 실리태번 createNewTag 는 밖으로 내보내지 않아 같은 칸(tags.js newTag)으로 만들어 실리태번 tags 에 넣는다.
 * 같은 이름(대소문자 · 악센트 무시, 실리태번 getTag 와 같은 비교)이 있으면 그 태그
 */
function createTag(name) {
    const existing = tags.find(t => equalsIgnoreCaseAndAccents(t.name, name));
    if (existing) return existing;
    const tag = {
        id: uuidv4(),
        name,
        folder_type: TAG_FOLDER_DEFAULT_TYPE,
        filter_state: DEFAULT_FILTER_STATE,
        sort_order: Math.max(0, ...tags.map(t => t.sort_order)) + 1,
        is_hidden_on_character_card: false,
        color: '',
        color2: '',
        create_date: Date.now(),
    };
    tags.push(tag);
    return tag;
}

/** 붙이기: 있는 태그 id 또는 새 이름. 실리태번 태그 입력칸이 고른 뒤 하는 일(selectTag)과 같은 함수 */
export function attachTag({ id, name }, keys) {
    const tag = id ? tagById(id) : createTag(String(name).trim());
    if (!tag || !keys.length) return;
    addTagsToEntity(tag, keys);
    applyCharacterTagsToMessageDivs();
}

export function detachTag(id, keys) {
    const tag = tagById(id);
    if (!tag || !keys.length) return;
    removeTagFromEntity(tag, keys);
    applyCharacterTagsToMessageDivs();
}

// ── 태그 편집(실리태번 태그 관리 창의 이름 · 색 · 폴더 칸이 하는 일) ──

export function renameTag(id, name) {
    const tag = tagById(id);
    const next = String(name).trim();
    if (!tag || !next || tag.name === next) return;
    tag.name = next;
    $(`.tag[id="${id}"] .tag_name`).text(next);
    printCharactersDebounced();   // 목록의 폴더 이름도 바뀌게
    saveSettingsDebounced();
    applyCharacterTagsToMessageDivs();
}

/** 바탕색만 바꿈(글자색 color2 는 그대로). 빈 값 = 색 없음 */
export function colorTag(id, color) {
    const tag = tagById(id);
    if (!tag) return;
    tag.color = color;
    saveSettingsDebounced();
    $(`.tag[id="${id}"]`).css('background-color', color);
    $(`.bogus_folder_select[tagid="${id}"] .avatar`).css('background-color', color);
}

/** 폴더 종류: OPEN · CLOSED · NONE. 폴더 표시가 바뀌니 실리태번 목록을 다시 그림(tags.js onTagAsFolderClick 과 같은 꼴) */
export function setFolderType(id, type) {
    const tag = tagById(id);
    if (!tag || tag.folder_type === type) return;
    tag.folder_type = type;
    printCharactersDebounced();
    saveSettingsDebounced();
}

// ── 폴더 관리(실리태번 태그 관리 창의 만들기 · 지우기 · 끌어서 차례 바꾸기, 사용자 설정의 '태그를 폴더로 쓰기') ──

/** 새 폴더: 실리태번 태그 관리 창의 새 태그와 같은 자료(이름이 겹치면 ' #2' 를 붙이는 getFreeName 도 같음), 종류만 폴더 안에만 */
export function createFolder() {
    const tag = createTag(getFreeName('새 폴더', tags.map(t => t.name)));
    tag.folder_type = 'CLOSED';
    printCharactersDebounced();
    saveSettingsDebounced();
    return tag;
}

/** 지우기: 실리태번 태그 관리 창의 지우기(tags.js onTagDeleteClick)에서 합칠 태그를 고르지 않았을 때와 같은 일. 캐릭터 · 그룹은 그대로, 붙은 자리에서만 뗌 */
export function deleteTag(id) {
    const index = tags.findIndex(t => t.id === id);
    if (index < 0) return;
    for (const key of Object.keys(tag_map)) {
        if (tag_map[key].includes(id)) tag_map[key] = tag_map[key].filter(x => x !== id);
    }
    tags.splice(index, 1);
    $(`.tag[id="${id}"]`).remove();
    $(`.tag_view_item[id="${id}"]`).remove();
    printCharactersDebounced();
    saveSettingsDebounced();
    applyCharacterTagsToMessageDivs();
}

/**
 * 끌어서 바꾼 차례 저장: 실리태번 태그 관리 창에서 끌어 놓을 때(tags.js makeTagListDraggable)와 같이 전체 차례대로 sort_order 를 0부터 매김.
 * 이 화면은 폴더와 태그로만인 것을 따로 묶어 보여서, 끈 묶음의 태그들이 전체 차례에서 있던 자리에 새 차례로 들어가고 나머지는 제자리.
 * 정렬이 직접 정한 차례가 아니면(가나다순 등) 끈 차례가 안 보여서 실리태번처럼 직접 정한 차례로 바꾸고 알림
 */
export function reorderTags(ids) {
    const moved = ids.map(tagById).filter(Boolean);
    const movedSet = new Set(moved);
    let next = 0;
    const order = [...tags].sort(compareTagsForSort).map(t => (movedSet.has(t) ? moved[next++] : t));
    order.forEach((t, i) => { t.sort_order = i; });
    if (power_user.tag_sort_mode !== tag_sort_mode.MANUAL) {
        power_user.tag_sort_mode = tag_sort_mode.MANUAL;
        toastr.info('태그 정렬을 끌어서 정한 차례로 바꿨어요.');
    }
    printCharactersDebounced();
    saveSettingsDebounced();
}

export const foldersOn = () => !!power_user.bogus_folders;

/** 태그를 폴더로 쓰기: 실리태번 사용자 설정의 같은 체크칸(#bogus_folders)을 바꾸고 input 을 보내 실리태번 처리(값 · 저장 · 목록 다시 그리기)를 그대로 탐. 실리태번 filterByFolder 와 같은 꼴 */
export function setFoldersOn(on) {
    $('#bogus_folders').prop('checked', on).trigger('input');
}
