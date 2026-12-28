// 캐릭터 목록 창이 실리태번에서 읽는 자료와, 누른 일을 실리태번 쪽에 넘기는 곳.
// 창은 그림만 새로 그리고, 고르기 · 즐겨찾기 · 복제 · 삭제 같은 실제 일은 실리태번 함수나 원래 버튼이 한다(결과가 실리태번 목록과 같게).
import {
    characters, chat, name1, this_chid, getThumbnailUrl, getEntitiesList, getRequestHeaders, getCharacters,
    selectCharacterById, doNewChat, setActiveCharacter, setActiveGroup, saveSettingsDebounced,
    entitiesFilter, characterGroupOverlay, unshallowCharacter, printCharactersDebounced, eventSource, event_types, is_send_press,
} from '../../../../../script.js';
import { DOMPurify } from '../../../../../lib.js';
import { groups, selected_group, openGroupId, openGroupById, editGroup, unshallowGroupMembers, is_group_generating } from '../../../../group-chats.js';
import { favsToHotswap, humanizedDateTime } from '../../../../RossAscends-mods.js';
import { power_user } from '../../../../power-user.js';
import { FILTER_TYPES } from '../../../../filters.js';
import { tag_map, tags, TAG_FOLDER_TYPES, compareTagsForSort, importTags } from '../../../../tags.js';
import { importFromExternalUrl, timestampToMoment, sortMoments } from '../../../../utils.js';
import { world_names } from '../../../../world-info.js';
import { CharacterContextMenu } from '../../../../BulkEditOverlay.js';
import { spokenLine, noteLine } from './line.js';
import { chatCharacterId } from './peek.js';
import { recommend } from './recommend.js';
import { pluginPost } from '../lib/plugin-api.js';
import { lastSentOf, parseSent } from '../lib/last-sent.js';
export { refreshLastSent } from '../lib/last-sent.js';

const isFav = (item) => item?.fav === true || item?.fav === 'true';
const thumb = (avatar) => getThumbnailUrl('avatar', avatar);
const hasPicture = (avatar) => !!avatar && avatar !== 'none';

// ── 목록 자료 ──

/** 그룹 얼굴: 실리태번 그룹 목록처럼 그룹 사진이 있으면 그것, 없으면 구성원 얼굴 넷까지 */
function groupFaces(group) {
    const own = group.avatar_url;
    if (typeof own === 'string' && (own.startsWith('data:') || own.startsWith('user') || own.startsWith('/user'))) return [own];
    const faces = [];
    for (const member of group.members || []) {
        const character = characters.find(x => x.avatar === member);
        if (character && hasPicture(character.avatar)) faces.push(thumb(character.avatar));
        if (faces.length === 4) break;
    }
    return faces;
}

function characterEntry(character, index) {
    const picture = hasPicture(character.avatar);
    return {
        key: `c:${character.avatar}`, type: 'character', id: index, tagKey: character.avatar, name: character.name || '',
        fav: isFav(character), last: lastFor(`c:${character.avatar}`, character.date_last_chat), fileLast: Number(character.date_last_chat) || 0, size: Number(character.chat_size) || 0, luck: Math.random(),
        created: createdMs(character.create_date),
        faces: picture ? [thumb(character.avatar)] : [],
        // 정보 화면의 큰 사진은 원본: 썸네일(기본 96×144)을 300px 넘게 키우면 뭉개졌음
        photo: picture ? [`characters/${encodeURIComponent(character.avatar)}`] : [],
    };
}

function groupEntry(group) {
    const faces = groupFaces(group);
    return {
        key: `g:${group.id}`, type: 'group', id: group.id, tagKey: String(group.id), name: group.name || '',
        fav: isFav(group), last: lastFor(`g:${group.id}`, group.date_last_chat), fileLast: Number(group.date_last_chat) || 0, size: Number(group.chat_size) || 0, luck: Math.random(),
        created: createdMs(group.create_date),
        faces, photo: faces,
    };
}

// ── 마지막 대화 시각(lib/last-sent.js) ──
// readAll 동안: 지금 이 탭에 열린 채팅의 키와 마지막 메시지 시각(방금 대화한 것은 플러그인 값을 기다리지 않고 바로)
let openChat = { key: null, at: 0 };

function openChatNow() {
    const character = selected_group ? null : characters[chatCharacterId()];
    const key = selected_group ? `g:${selected_group}` : character ? `c:${character.avatar}` : null;
    const last = key && Array.isArray(chat) ? chat.findLast(m => m && m.send_date) : null;
    return { key, at: last ? parseSent(last.send_date) : 0 };
}

const lastFor = (key, fallback) => lastSentOf(key, fallback, openChat.key === key ? openChat.at : 0);

/** 받은 값을 이미 읽어 둔 목록 자료에 다시 씀. 바뀐 것이 있으면 참 */
export function applyLastSent(view) {
    openChat = openChatNow();
    let changed = false;
    for (const e of view?.all || []) {
        const at = lastFor(e.key, e.fileLast);
        if (at !== e.last) { e.last = at; changed = true; }
    }
    return changed;
}

function toEntry(entity) {
    return entity.type === 'group' ? groupEntry(entity.item) : characterEntry(entity.item, entity.id);
}

/** 닫힌 폴더에 든 것인지: 실리태번 목록이 숨기는 규칙 그대로(tags.js filterByTagState, 태그 걸러내기에서 그 폴더를 고른 동안은 보임) */
function hiddenByClosedFolder(entity, closedIds) {
    if (!closedIds.length) return false;
    const picked = entitiesFilter.getFilterData(FILTER_TYPES.TAG)?.selected || [];
    return closedIds.some(id => !picked.includes(id) && entitiesFilter.isElementTagged(entity, id));
}

/**
 * 창 하나를 그릴 자료를 한 번에 읽는다(창을 열 때 · 바꾼 뒤에만 부름).
 * 차례는 실리태번 목록과 같은 정렬(getEntitiesList 가 사용자가 고른 정렬로 줄 세움).
 * all = 캐릭터 · 그룹 전부, shown = 닫힌 폴더에 든 것을 뺀 것, folders = 실리태번 목록에 보이는 폴더.
 * 항목의 inFolder = 닫힌 폴더에 들어 shown 에서 빠진 것이면 그 폴더 이름, 아니면 빈 글
 */
export function readAll() {
    const entities = getEntitiesList({ doFilter: false });
    const tagEntities = entities.filter(e => e.type === 'tag');
    const closedTags = tagEntities.filter(e => TAG_FOLDER_TYPES[e.item.folder_type] === TAG_FOLDER_TYPES.CLOSED);
    const closedIds = closedTags.map(e => e.id);
    openChat = openChatNow();
    const all = [], shown = [];
    for (const entity of entities) {
        if (entity.type !== 'character' && entity.type !== 'group') continue;
        const entry = toEntry(entity);
        all.push(entry);
        const hidden = hiddenByClosedFolder(entity, closedIds);
        // 이름으로 찾으면 닫힌 폴더에 든 것도 나옴: 그때 어느 폴더에 들었는지 보여 줄 이름
        entry.inFolder = hidden ? closedTags.find(t => entitiesFilter.isElementTagged(entity, t.id))?.item.name || '' : '';
        if (!hidden) shown.push(entry);
    }
    const byKey = new Map(all.map(e => [e.key, e]));
    // 실리태번 목록은 안에 보일 것이 없는 폴더를 숨김(검색하지 않을 때)
    const folders = tagEntities.filter(e => e.entities?.length).map(e => ({
        id: e.id, name: e.item.name, type: e.item.folder_type, color: e.item.color || '', color2: e.item.color2 || '',
        items: e.entities.map(sub => byKey.get(sub.type === 'group' ? `g:${sub.id}` : `c:${sub.item.avatar}`)).filter(Boolean),
    }));
    return { all, shown, folders, byKey };
}

/**
 * readAll 뒤에 실리태번 캐릭터 번호가 밀렸는지. 실리태번은 캐릭터를 목록의 몇 번째인지로 가리켜서,
 * 창 밖에서 캐릭터가 늘거나 지워지면 들고 있던 번호가 다른 캐릭터를 가리킴
 */
export const idsMoved = (read) => read.all.some(e => e.type === 'character' && characters[e.id]?.avatar !== e.tagKey);

// 선반 줄마다 놓는 칸 수(정한 값, 잰 값 아님): 옆으로 미는 줄이라 이보다 많으면 끝까지 밀 일이 거의 없음
const RAIL_SIZE = 30;

/**
 * 선반: 즐겨찾기(핫스왑과 같은 자료 · 차례)와 세 줄.
 * 첫 줄은 배너 첫 장에 나온 캐릭터를 빼고 그다음부터(그 캐릭터뿐이면 그대로 둠).
 * heroSeen = 배너 자리마다 이미 나온 캐릭터(recommend.js), 다음에 창을 열 때 넘겨받음
 * 세 줄은 대화한 때 · 대화 수로 늘어놓는 줄이라 폴더 정리와 상관없음: 닫힌 폴더에 든 캐릭터도 넣음(all)
 */
export function shelfOf({ all }, seed = 0, seen = {}) {
    const chatted = all.filter(e => e.last > 0);
    const byRecent = [...chatted].sort((a, b) => b.last - a.last);
    const recent = byRecent.length > 1 ? byRecent.slice(1, RAIL_SIZE + 1) : byRecent;
    // 두 줄이 같은 목록을 앞뒤에서 자르므로 위 줄에 든 것을 빼야 캐릭터가 적을 때 두 줄에 겹쳐 나오지 않음
    const shown = new Set([...byRecent.slice(0, 1), ...recent]);
    const { heroes, seen: heroSeen } = recommend(all, byRecent, recent, seed, seen);
    return {
        heroes, heroSeen,
        favs: all.filter(e => e.fav),
        rails: [
            { title: '최근에 이야기한', items: recent },
            { title: '한동안 열지 않은', items: chatted.filter(e => !shown.has(e)).sort((a, b) => a.last - b.last).slice(0, RAIL_SIZE) },
            { title: '대화가 많은', items: all.filter(e => e.size > 0).sort((a, b) => b.size - a.size).slice(0, RAIL_SIZE) },
        ],
    };
}

/** 그 캐릭터 · 그룹에 붙은 태그 id */
export const tagIdsOf = (entry) => tag_map[entry.tagKey] || [];

// ── 정렬: 실리태번 캐릭터 목록의 정렬 고르기(#character_sort_order)와 같은 값 ──
export const SORTS = [
    { field: 'name', order: 'asc', label: '가나다순' },
    { field: 'name', order: 'desc', label: '가나다 역순' },
    { field: 'create_date', order: 'desc', label: '최근 만든 순' },
    { field: 'create_date', order: 'asc', label: '오래전에 만든' },
    { field: 'fav', order: 'desc', label: '즐겨찾기 먼저' },
    { field: 'date_last_chat', order: 'desc', label: '최근 대화순' },
    { field: 'chat_size', order: 'desc', label: '대화 많은 순' },
    { field: 'chat_size', order: 'asc', label: '대화 적은 순' },
    { field: 'data_size', order: 'desc', label: '토큰 많은 순' },
    { field: 'data_size', order: 'asc', label: '토큰 적은 순' },
    { field: 'name', order: 'random', label: '무작위' },
];
export const currentSort = () => SORTS.findIndex(s => s.field === power_user.sort_field && s.order === power_user.sort_order);

/** 실리태번 정렬 고르기 칸의 그 가지를 고른 것처럼: 실리태번이 power_user 에 저장하고 목록을 다시 그림(power-user.js 의 change 처리) */
export function setSort(index) {
    const sort = SORTS[index];
    const select = document.getElementById('character_sort_order');
    const option = select && [...select.options].find(o => o.dataset.field === sort.field && o.dataset.order === sort.order);
    if (!option) return false;
    option.selected = true;
    $(select).trigger('change');
    return true;
}

// ── 폴더 안 정렬: 폴더마다 따로 고른 것. 실리태번 정렬은 건드리지 않음 ──

/** 저장해 둔 { field, order } 가 SORTS 의 몇째인지. 고른 적 없거나 모르는 값이면 -1 */
export const sortIndex = (saved) => SORTS.findIndex(s => s.field === saved?.field && s.order === saved?.order);

/** 값 하나를 오름차순으로 견줌(실리태번 power-user.js compareFunc 와 같은 규칙) */
function compareField(field, a, b) {
    if (field === 'create_date') return sortMoments(timestampToMoment(b.create_date), timestampToMoment(a.create_date));
    if (field === 'fav') return Number(isFav(a)) - Number(isFav(b));
    const x = a[field], y = b[field];
    return typeof x == 'string' ? x.localeCompare(y) : x - y;
}

/** 그 정렬로 줄 세운 새 목록. 무작위는 자료를 읽을 때 뽑아 둔 값 차례라 화면을 다시 그려도 그대로 */
export function sortEntries(entries, { field, order }) {
    if (order === 'random') return [...entries].sort((a, b) => a.luck - b.luck);
    const way = order === 'asc' ? 1 : -1;
    // 그룹 차례와 자료는 줄 세우기 전에 한 번만 찾아 둠(견줄 때마다 groups 를 다시 훑지 않게)
    const groupAt = new Map(groups.map((g, i) => [g.id, i]));
    const rows = entries.map(e => (e.type === 'group'
        ? { e, rank: characters.length + (groupAt.get(e.id) ?? -1), item: groups[groupAt.get(e.id)] ?? {} }
        : { e, rank: e.id, item: characters[e.id] ?? {} }));
    return rows.sort((a, b) => a.rank - b.rank)
        // 최근 대화순은 창에 보이는 마지막 대화 시각으로(실리태번 값은 채팅 파일 수정 시각이라 날짜 글과 차례가 어긋남)
        .sort((a, b) => way * (field === 'date_last_chat' ? a.e.last - b.e.last : compareField(field, a.item, b.item)))
        .map(r => r.e);
}

// ── 고르기(실리태번 목록에서 누른 것과 같게) ──

/**
 * 실리태번 목록에서 누른 것과 똑같이 연다. 핫스왑 칸 안에 실리태번이 만드는 것과 같은 형식의 줄을 잠깐 만들어 누름:
 * 다른 확장이 핫스왑 누름을 잡아(문서 잡기 단계) 채팅 목록을 먼저 띄우는 경우가 있어서, 그런 확장이 있으면 그 확장이,
 * 없으면 실리태번 자체 처리(script.js · RossAscends-mods.js · group-chats.js 의 .character_select · .group_select 누름)가 받는다.
 */
export function openLikeList(entry) {
    const box = document.querySelector('#right-nav-panel .hotswap');
    if (!box) return false;
    const el = document.createElement('div');
    el.className = `avatar ${entry.type === 'group' ? 'group_select' : 'character_select'}`;
    el.dataset.type = entry.type;
    el.setAttribute(entry.type === 'group' ? 'data-grid' : 'data-chid', String(entry.id));
    el.style.display = 'none';
    box.append(el);
    el.click();
    setTimeout(() => el.remove(), 0);
    return true;
}

/**
 * 실리태번이 지금 그 캐릭터 · 그룹 채팅을 열어 둔 상태인지.
 * 다른 캐릭터 카드를 편집하는 동안은 this_chid 가 그 캐릭터라(peek.js) 채팅의 캐릭터 번호로 견줌
 */
export const isOpenNow = (entry) => (entry.type === 'group'
    ? selected_group === entry.id
    : !selected_group && String(chatCharacterId()) === String(entry.id));

/** 마지막 채팅 열기: 실리태번이 캐릭터를 고를 때 하는 일(다음에 열 때 그 캐릭터로 시작하게 적어 두기 + 고르기) */
export async function continueChat(entry) {
    if (entry.type === 'group') {
        setActiveCharacter(null);
        setActiveGroup(String(entry.id));
        saveSettingsDebounced();
        await openGroupById(entry.id);
    } else {
        setActiveCharacter(String(entry.id));
        setActiveGroup(null);
        saveSettingsDebounced();
        await selectCharacterById(entry.id);
    }
    return isOpenNow(entry);
}

/**
 * 지금 채팅의 캐릭터나 그룹 키(readAll 의 byKey 키). 채팅이 없으면(환영 화면) null.
 * 그룹은 답을 받는 중이면 null(실리태번이 그룹 답을 받는 동안 고르기를 막음). 1:1 은 답을 받는 중에도 키를 줌:
 * 지금 캐릭터를 다시 고르는 건 실리태번이 막지 않고 편집 칸만 보여 줌(그래서 보내는 중에 열어도 목록 대신 편집 화면)
 */
export function currentKey() {
    if (selected_group) return (is_send_press || is_group_generating) ? null : `g:${selected_group}`;
    const character = characters[chatCharacterId()];
    return character ? `c:${character.avatar}` : null;
}

/**
 * 실리태번 편집 칸을 지금 채팅의 캐릭터나 그룹으로 채우고 서랍 메뉴를 편집으로 바꿈.
 * 열려 있는 것을 다시 고를 때 실리태번이 하는 일만 부름: 채팅은 그대로고 서버 요청이 없음(continueChat 과 달리 설정 저장도 안 검)
 */
export async function fillCurrentEditor(entry) {
    if (entry.type === 'group') await openGroupById(entry.id);
    else await selectCharacterById(entry.id);
    return isOpenNow(entry);
}

/** 새 대화: 연 뒤에 실리태번 새 채팅(doNewChat). 답을 받는 중 등으로 못 열었으면 지금 채팅에 새 대화를 만들지 않음 */
export async function startNewChat(entry) {
    if (!(await continueChat(entry))) return false;
    await doNewChat({ deleteCurrentChat: false });
    return true;
}

// ── 즐겨찾기 ──

/**
 * 한 캐릭터의 즐겨찾기 켜고 끄기. 지금 열린 캐릭터는 실리태번이 편집 칸에 즐겨찾기 값을 들고 있다가 다음 저장 때 그 값으로 덮으니
 * 실리태번 별 버튼을 누름. 그 밖에는 실리태번 여러 개 고르기의 즐겨찾기와 같은 요청(merge-attributes)
 */
async function toggleCharacterFav(index) {
    const character = characters[index];
    const fav = !isFav(character);
    const editing = !selected_group && String(this_chid) === String(index)
        && document.getElementById('form_create')?.getAttribute('actiontype') !== 'createcharacter';
    if (editing && document.getElementById('favorite_button')) {
        $('#favorite_button').trigger('click');
    } else {
        const response = await fetch('/api/characters/merge-attributes', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({ avatar: character.avatar, fav, data: { extensions: { fav } } }),
        });
        if (!response.ok) throw new Error(`즐겨찾기 저장 ${response.status}`);
    }
    character.fav = fav;
    character.data ??= {};
    character.data.extensions ??= {};
    character.data.extensions.fav = fav;
    document.querySelectorAll(`#rm_print_characters_block .character_select[data-chid="${index}"]`).forEach(el => el.classList.toggle('is_fav', fav));
}

/** 그룹 즐겨찾기: 실리태번 그룹 별 버튼이 하는 저장(group-chats.js onFavoriteGroupClick: fav 를 바꾸고 editGroup) */
async function toggleGroupFav(id) {
    const group = groups.find(x => x.id === id);
    if (!group) return;
    group.fav = !isFav(group);
    await editGroup(id, true, false);
    document.querySelectorAll(`#rm_print_characters_block .group_select[data-grid="${id}"]`).forEach(el => el.classList.toggle('is_fav', group.fav));
}

/** 즐겨찾기 바꾸기. 못 바꾸면 알림만 띄우고 넘긴다(부르는 쪽은 다시 그리기만) */
export async function toggleFavorite(entry) {
    try {
        if (entry.type === 'group') await toggleGroupFav(entry.id);
        else await toggleCharacterFav(entry.id);
        await favsToHotswap();
    } catch (err) {
        console.warn('[Breeze] 즐겨찾기', err);
        toastr.error('즐겨찾기를 바꾸지 못했어요.');
        return;
    }
    // 실리태번 목록 칸에 별을 덧그리는 코드는 칸을 다시 그릴 때만 별을 고쳐 그려서, is_fav 만 바꾸면 옛 별이 남음.
    //   실리태번 목록을 다시 그려(모아서 한 번) 그 별도 같은 즐겨찾기 값으로 맞춤
    printCharactersDebounced();
}

// ── 정보 화면: 대화 수, 마지막 대사, 한 줄 소개 ──

/** 한 줄 소개(그룹은 없음). 정보 화면을 열 때만 만듦: 창을 열 때 캐릭터 수백 명의 메모를 다 걷지 않게 */
export function noteOf(entry) {
    return entry.type === 'character' ? noteLine(characters[entry.id]?.data?.creator_notes || '') : '';
}

/** 캐릭터 설명(그룹은 없음). 가벼운 캐릭터 자료에는 없어 loadFull 로 받은 뒤 다시 그릴 때 채워짐 */
export function descriptionOf(entry) {
    const character = entry.type === 'character' ? characters[entry.id] : null;
    return String(character?.description || character?.data?.description || '').trim();
}

// ── 정보 화면: 카드 정보 줄(만든 날 · 월드인포 · 그리팅 · 그룹 · 폴더 · 제작자 태그) ──

/** 실리태번이 적어 둔 만든 때(옛 카드는 '2024-1-15 @12h …' 형식도 있음)를 ms 로. 못 읽으면 0 */
function createdMs(value) {
    const time = timestampToMoment(value);
    return time.isValid() ? time.valueOf() : 0;
}

/**
 * 그리팅 수(첫 메시지 + 다른 그리팅). 가벼운 캐릭터 자료(실리태번 lazyLoadCharacters)에는 두 칸이 없어 null:
 * 정보 화면을 열 때 loadFull 로 받은 뒤 다시 그림
 */
function greetingCount(character) {
    if (character.shallow) return null;
    const first = String(character.first_mes ?? character.data?.first_mes ?? '').trim() ? 1 : 0;
    const others = character.data?.alternate_greetings;
    return first + (Array.isArray(others) ? others.filter(g => String(g ?? '').trim()).length : 0);
}

/** 그 캐릭터가 든 그룹과 넣을 수 있는 그룹. 그룹이 하나도 없으면 null(줄을 뺌) */
function groupPlaces(avatar) {
    if (!groups.length) return null;
    const toView = (g) => ({ id: g.id, name: g.name || '' });
    const has = (g) => Array.isArray(g.members) && g.members.includes(avatar);
    return { in: groups.filter(has).map(toView), out: groups.filter(g => !has(g)).map(toView) };
}

/** 폴더(종류가 목록에도 보임 · 폴더 안에만인 태그) 중 붙은 것과 붙일 수 있는 것. 폴더가 하나도 없으면 null */
function folderPlaces(entry) {
    const isFolder = (t) => TAG_FOLDER_TYPES[t.folder_type] === TAG_FOLDER_TYPES.OPEN || TAG_FOLDER_TYPES[t.folder_type] === TAG_FOLDER_TYPES.CLOSED;
    const folders = [...tags].sort(compareTagsForSort).filter(isFolder);   // 실리태번 태그 차례(사용자가 태그 관리에서 정한 차례)
    if (!folders.length) return null;
    const ids = tagIdsOf(entry);
    const toView = (t) => ({ id: t.id, name: t.name });
    return { in: folders.filter(t => ids.includes(t.id)).map(toView), out: folders.filter(t => !ids.includes(t.id)).map(toView) };
}

/** 정보 화면의 줄 값. 그룹에는 제작자 · 그리팅 · 그룹 줄이 없음 */
export function factsOf(entry) {
    if (entry.type === 'group') {
        const group = groups.find(x => x.id === entry.id);
        return { creator: '', version: '', created: createdMs(group?.create_date), world: '', greetings: 0, creatorTags: [], groups: null, folders: folderPlaces(entry) };
    }
    const character = characters[entry.id] || {};
    const data = character.data || {};
    return {
        creator: String(data.creator || ''),
        version: String(data.character_version || ''),
        created: createdMs(character.create_date),
        world: String(data.extensions?.world || ''),
        greetings: greetingCount(character),
        creatorTags: Array.isArray(data.tags) ? data.tags.map(String).filter(Boolean) : [],
        groups: groupPlaces(character.avatar),
        folders: folderPlaces(entry),
    };
}

/** 가벼운 캐릭터 자료면 실리태번 함수로 전체를 받음(그리팅 수). 받았으면 true */
export async function loadFull(entry) {
    if (entry.type !== 'character' || !characters[entry.id]?.shallow) return false;
    await unshallowCharacter(entry.id);
    return true;
}

/**
 * 그룹에 넣기: 실리태번 그룹 편집 칸의 넣기(group-chats.js modifyGroupMember)와 같은 일.
 * 구성원 맨 앞에 넣고, 그 그룹이 열려 있으면 구성원 자료를 가벼운 것에서 전체로 받은 뒤 그룹 저장(editGroup),
 * 그룹 사진(구성원 얼굴 모음)이 바뀌니 실리태번 목록을 다시 그리고 GROUP_UPDATED 를 알림
 */
export async function addToGroup(entry, groupId) {
    const group = groups.find(x => x.id === groupId);
    const avatar = characters[entry.id]?.avatar;
    if (!group || entry.type !== 'character' || !avatar) return false;
    group.members = Array.isArray(group.members) ? group.members : [];
    if (group.members.includes(avatar)) return false;
    group.members.unshift(avatar);
    if (groupId === openGroupId || groupId === selected_group) await unshallowGroupMembers(groupId);
    await editGroup(groupId, true, false);
    printCharactersDebounced();
    await eventSource.emit(event_types.GROUP_UPDATED);
    return true;
}

const post = (url, body) => fetch(url, { method: 'POST', headers: getRequestHeaders(), body: JSON.stringify(body) });

/**
 * 짝 서버 플러그인에게 채팅 파일 끝에서 캐릭터 메시지 하나만 받음(채팅을 통째로 받지 않음).
 * 플러그인이 없거나 실패하면 null(부른 쪽이 실리태번 요청으로 넘어감). 옛 플러그인은 characterOnly 를 몰라 마지막 메시지를 그대로 줌
 */
// 짝 서버 플러그인이 없으면(404) 새로고침할 때까지 다시 묻지 않음: 정보 화면을 열 때마다 헛요청이 가던 것
let peekMissing = false;

// 마지막 대사를 찾을 캐릭터 메시지 수(정한 값, 잰 값 아님): 마지막 메시지에 따옴표 말이 없으면 그 앞 메시지로
const SPOKEN_LOOKBACK = 10;

/** 메시지 원문들(가장 최근 것이 앞)에서 대사가 있는 첫 메시지의 대사 */
const firstSpoken = (texts) => texts.map(spokenLine).find(Boolean) || '';

async function peekLast(body) {
    if (peekMissing) return null;
    try {
        const response = await pluginPost('chat-peek', { ...body, lastOnly: true, characterOnly: true, recent: SPOKEN_LOOKBACK });
        if (response.status === 404) peekMissing = true;
        if (!response.ok) return null;
        const json = await response.json();
        // 옛 플러그인은 lasts 를 주지 않음: 마지막 메시지 하나로
        return { texts: Array.isArray(json?.lasts) ? json.lasts : [json?.last?.text ?? ''] };
    } catch {
        return null;
    }
}

/**
 * 정보 화면을 열 때 한 번만 요청. 대화 수는 실리태번 채팅 목록을 파일 이름만으로(simple),
 * 마지막 대사는 이어서 대화가 여는 채팅(실리태번이 다음에 열 채팅)의 캐릭터 메시지
 */
export async function chatSummary(entry) {
    if (entry.type === 'group') return groupSummary(entry.id);
    const character = characters[entry.id];
    const response = await post('/api/characters/chats', { avatar_url: character.avatar, simple: true });
    if (!response.ok) throw new Error(`채팅 목록 ${response.status}`);
    const list = await response.json();
    // 채팅 폴더가 없으면 실리태번이 { error: true } 를 줌(대화 0)
    if (!Array.isArray(list) || !list.length) return { count: 0, mes: '' };
    if (!character.chat || !list.some(c => c.file_id === character.chat)) return { count: list.length, mes: '' };
    const peek = await peekLast({ avatar_url: character.avatar, file: character.chat });
    if (peek) return { count: list.length, mes: firstSpoken(peek.texts) };
    // 플러그인이 없을 때 실리태번 전체 채팅 목록을 받으면 서버가 그 캐릭터 채팅 파일을 전부 끝까지 읽음:
    // 지금 열린 캐릭터만 이미 받아 둔 채팅에서 읽고, 다른 캐릭터는 마지막 대사 칸을 뺌
    return { count: list.length, mes: isOpenNow(entry) ? firstSpoken(recentCharacterTexts()) : '' };
}

/** 지금 열린 채팅에서 캐릭터가 한 메시지를 끝에서부터(가장 최근 것이 앞) */
function recentCharacterTexts() {
    return chat.filter(m => m && !m.is_user && !m.is_system).slice(-SPOKEN_LOOKBACK).reverse().map(m => String(m.mes ?? ''));
}

async function groupSummary(id) {
    const group = groups.find(x => x.id === id);
    const count = Array.isArray(group?.chats) ? group.chats.length : 0;
    if (!group?.chat_id) return { count, mes: '' };
    const peek = await peekLast({ group: true, file: group.chat_id });
    const texts = peek ? peek.texts : [await groupLastFromInfo(group.chat_id)];
    return { count, mes: firstSpoken(texts) };
}

/** 플러그인이 없을 때: 실리태번 그룹 채팅 요약(끝 메시지 하나) */
async function groupLastFromInfo(chatId) {
    const response = await post('/api/chats/group/info', { id: chatId });
    if (!response.ok) throw new Error(`그룹 채팅 ${response.status}`);
    const info = await response.json();
    return info?.chat_items ? String(info.mes ?? '') : '';
}

// ── 실리태번 오른쪽 서랍 · 원래 버튼 ──

export const drawerOpen = () => document.getElementById('right-nav-panel')?.classList.contains('openDrawer');

/** 실리태번 오른쪽 서랍 열기(맨 위 캐릭터 버튼을 누른 것과 같게). 창이 가로채지 않게 스크립트 누름(isTrusted 가 아님)으로 */
export function openDrawer() {
    if (!drawerOpen()) document.getElementById('unimportantYes')?.click();
}

/** 실리태번 캐릭터 목록 위 버튼(새 캐릭터, 뒤로, 새 그룹)을 대신 누름. 만드는 칸은 서랍에 뜨니 서랍도 엶 */
export function pressListButton(id, { withDrawer }) {
    const button = document.getElementById(id);
    if (!button) return false;
    if (withDrawer) openDrawer();
    button.click();
    return true;
}

// ── 캐릭터 추가 ──

export const avatarsNow = () => new Set(characters.map(c => c.avatar));

/** before(avatarsNow 값) 뒤에 생긴 캐릭터의 키들 */
export const keysSince = (before) => characters.filter(c => !before.has(c.avatar)).map(c => `c:${c.avatar}`);

const BUSY_NOTE = '답을 받는 중이에요. 다 받은 뒤 다시 넣어 주세요';
const FILE_TYPES = ['json', 'png', 'yaml', 'yml', 'charx', 'byaf'];
const generating = () => is_send_press || is_group_generating;

/** 파일을 실리태번 서버에 저장하고 새 캐릭터의 파일 이름을 돌려줌. 캐릭터가 아니면 null */
async function saveCharacterFile(file, type) {
    const body = new FormData();
    body.append('avatar', file);
    body.append('file_type', type);
    body.append('user_name', name1);
    const response = await fetch('/api/characters/import', { method: 'POST', headers: getRequestHeaders({ omitContentType: true }), body, cache: 'no-cache' });
    if (response.status === 400) return null;
    if (!response.ok) throw new Error(`/api/characters/import ${response.status}`);
    const saved = await response.json();
    return saved.file_name ? `${saved.file_name}.png` : null;
}

/** 방금 저장한 캐릭터 하나만 받아 실리태번 목록 끝에 붙임(끝이라 다른 캐릭터의 번호가 밀리지 않음). 받은 것은 실리태번 getCharacters 와 같게 다듬음 */
async function appendCharacter(avatar) {
    const response = await fetch('/api/characters/get', { method: 'POST', headers: getRequestHeaders(), body: JSON.stringify({ avatar_url: avatar }) });
    const character = response.ok ? await response.json() : null;
    // 하나만 받지 못하면 목록 전체를 새로 받음: 파일은 이미 저장됨
    if (character?.avatar !== avatar) return getCharacters();
    character.name = DOMPurify.sanitize(character.name);
    character.chat = String(character.chat || `${character.name} - ${humanizedDateTime()}`);
    if (!characters.some(c => c.avatar === avatar)) characters.push(character);
    printCharactersDebounced();
}

/**
 * 캐릭터 파일 하나 넣기. 실리태번 processDroppedFiles 와 같은 차례(저장, 목록에 넣기, 태그 가져오기)인데,
 * 그 함수는 부를 때마다 캐릭터 목록 전체를 새로 받아서 새 캐릭터 하나만 받게 따로 함
 */
export async function importFile(file) {
    const type = file.name.split('.').pop().toLowerCase();
    if (!FILE_TYPES.includes(type)) return { keys: [], note: '캐릭터 파일이 아니에요' };
    if (generating()) return { keys: [], note: BUSY_NOTE };
    const avatar = await saveCharacterFile(file, type);
    if (!avatar) return { keys: [], note: '캐릭터가 들어 있지 않거나 깨진 파일이에요' };
    // 여기부터는 캐릭터가 이미 저장됨: 태그를 못 가져와도 추가된 것
    try {
        await appendCharacter(avatar);
        await importTags(characters.find(c => c.avatar === avatar));
    } catch (err) {
        console.warn('[Breeze] 캐릭터 추가 뒤 정리', err);
    }
    return { keys: [`c:${avatar}`], note: '' };
}

/** 주소 하나 넣기: 실리태번 '주소로 가져오기'와 같은 함수. 월드인포 주소면 캐릭터는 생기지 않고 월드인포가 늘어남 */
export async function importUrl(url) {
    if (generating()) return { keys: [], note: BUSY_NOTE };
    const worldsBefore = world_names;
    const before = avatarsNow();
    try {
        await importFromExternalUrl(url);
    } catch (err) {
        // 저장한 뒤 태그 단계에서 오류가 나도 캐릭터는 생겨 있어서, 성공 여부는 앞뒤 목록으로 판정
        console.warn('[Breeze] 캐릭터 추가', err);
    }
    const keys = keysSince(before);
    const world = world_names?.find(name => !worldsBefore?.includes(name));
    if (world) return { keys, world, note: `월드인포로 추가했어요: ${world}` };
    // 덮어쓰면 이름은 그대로이고 실리태번이 월드인포 목록만 새로 받음(지운 뒤 넣다가 실패하면 이름이 하나 빠짐)
    const replaced = world_names !== worldsBefore && worldsBefore?.every(name => world_names.includes(name));
    if (replaced) return { keys, world: true, note: '있던 월드인포를 덮어썼어요' };
    return { keys, note: '이 주소에서 캐릭터를 가져오지 못했어요' };
}

/** 실리태번 새 캐릭터 화면을 서랍에 준비(서랍은 열지 않음). 치던 내용은 실리태번이 기억해 둠 */
export const openCreateForm = () => pressListButton('rm_button_create', { withDrawer: false });

/** 만들지 않고 나올 때: 실리태번 새 캐릭터 화면의 뒤로 버튼을 눌러 서랍을 목록으로 */
export const leaveCreateForm = () => pressListButton('rm_button_back', { withDrawer: false });

export const isCreateForm = () => document.getElementById('form_create')?.getAttribute('actiontype') === 'createcharacter';

// ── 여러 개 · 하나에 하는 일: 실리태번 여러 개 고르기(BulkEditOverlay.js)와 같은 함수 ──

/** 하나씩 한 일의 결과(Promise.allSettled)에서 안 된 것을 알리고 안 된 수를 돌려줌 */
function noticeFailed(results, text) {
    const failed = results.filter(r => r.status === 'rejected');
    for (const r of failed) console.warn('[Breeze]', text, r.reason);
    if (failed.length) toastr.error(`${failed.length}명은 ${text}`);
    return failed.length;
}

/** 즐겨찾기: 실리태번 여러 개 고르기처럼 하나하나 뒤집음(handleContextMenuFavorite). 그 함수는 실리태번 목록의 지금 쪽에 없는 캐릭터에서 오류가 나서 toggleCharacterFav 를 씀 */
export async function bulkFavorite(ids) {
    const results = await Promise.allSettled(ids.map(async (id) => { await toggleCharacterFav(id); return isFav(characters[id]); }));
    await favsToHotswap();
    printCharactersDebounced();
    noticeFailed(results, '즐겨찾기를 바꾸지 못했어요.');
    const count = (on) => results.filter(r => r.value === on).length;
    if (count(true)) toastr.success(`즐겨찾기에 ${count(true)}명을 넣었어요.`);
    if (count(false)) toastr.success(`즐겨찾기에서 ${count(false)}명을 뺐어요.`);
}

export async function duplicate(ids) {
    const results = await Promise.allSettled(ids.map(id => CharacterContextMenu.duplicate(id)));
    await getCharacters();
    const done = ids.length - noticeFailed(results, '복제하지 못했어요.');
    if (done) toastr.success(`${done}명을 복제했어요.`);
}

/** 페르소나로 만들기: 실리태번처럼 하나씩 차례로(이름 · 설명을 묻는 실리태번 창이 뜰 수 있음) */
export async function toPersona(ids) {
    for (const id of ids) {
        const name = characters[id]?.name;
        try {
            // 서버가 가벼운 자료만 준 캐릭터에는 설명이 없어 실리태번 함수가 오류로 멈춤: 전체를 먼저 받음
            await unshallowCharacter(id);
            await CharacterContextMenu.persona(id);
        } catch (err) {
            console.warn('[Breeze] 페르소나로 만들기', err);
            toastr.error('페르소나로 만들지 못했어요.', name);
        }
    }
}

/**
 * 삭제: 실리태번 여러 개 삭제 확인 창(채팅도 지울지 고르는 칸 포함)을 그대로 띄움. 그 창은 실리태번 고르기 목록을 읽어서
 * 고른 것을 잠깐 그 목록에 넣고 부른 뒤 비움(실리태번 목록이 고르기 모드가 아닐 때만: 그때는 그 목록이 비어 있음)
 */
export async function deleteCharacters(ids) {
    const overlay = characterGroupOverlay;
    if (overlay.selectedCharacters.length) {
        toastr.info('실리태번 캐릭터 목록에서 선택 중인 캐릭터가 있어요. 선택을 끝낸 뒤에 지워 주세요.');
        return false;
    }
    overlay.selectedCharacters.push(...ids);
    try {
        await overlay.handleContextMenuDelete();
    } finally {
        overlay.clearSelectedCharacters();
    }
    return true;
}

/** 그룹 삭제: 그 그룹을 연 뒤 실리태번 그룹 편집 칸의 삭제 버튼(확인 창을 실리태번이 띄움) */
export async function deleteGroup(entry) {
    if (!(await continueChat(entry))) return false;
    document.getElementById('rm_group_delete')?.click();
    return true;
}
