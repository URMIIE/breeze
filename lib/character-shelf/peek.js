// 캐릭터 목록 창에서 지금 채팅이 아닌 캐릭터의 카드 편집 칸을 열 때, 채팅은 그대로 두고 편집 칸만 그 캐릭터로 채우는 곳.
// 실리태번이 그룹 채팅에서 구성원 카드를 열어 볼 때 하는 일(group-chats.js openCharacterDefinition)과 같다:
//   고른 캐릭터 번호(this_chid)만 잠깐 그 캐릭터로 바꾸고 편집 칸을 채움. 편집 칸이 닫히면(editor.js 가 칸을 되돌릴 때) 원래 번호로.
// this_chid 는 실리태번 곳곳에서 '지금 채팅의 캐릭터'로도 읽혀서, 바꿔 둔 동안 그렇게 읽는 곳을 막는다:
//   - 카드 저장 끝의 첫 인사말 다시 쓰기(script.js createOrEditCharacter): 그룹이 아니고 채팅에 첫 인사말만 있으면
//     지금 채팅을 this_chid 캐릭터의 첫 인사말로 바꿔 저장함 → chat_metadata.tainted 를 참으로 보이게 덮음
//   - 답 받기(Generate): 시작 신호가 this_chid 로 카드를 읽기 전에 오므로, 그때 편집 칸을 닫아 원래 번호로 되돌림
//   - 채팅에 묶인 버튼(채팅 설정 덮어쓰기 · 채팅 로어북 · 외부 미디어 · 연결된 페르소나 · 카드 바꾸기): 지금 채팅 정보를 this_chid 캐릭터의
//     채팅 파일로 저장하거나 this_chid 캐릭터 채팅을 다시 읽어 와서 숨김(그룹에서 열어 볼 때 실리태번이 채팅 설정 덮어쓰기를 숨기는 것과 같은 까닭).
//     카드 바꾸기는 끝에 '지금 채팅'을 다시 여는데, 도중에 실리태번이 서랍을 목록으로 바꿔 편집 칸이 먼저 닫히면 원래 캐릭터에 엿본 캐릭터 채팅 이름을 적음
// 카드 저장은 1초 미뤄서 하므로(saveCharacterDebounced) 닫기 직전에 고친 것은 닫을 때 그 캐릭터 번호로 바로 저장한 뒤 편집 칸을 되돌림.
import {
    characters, this_chid, chat_metadata, setCharacterId, select_selected_character, unshallowCharacter,
    createOrEditCharacter, saveCharacterDebounced, setMenuType, selectRightMenuWithAnimation, is_send_press,
    eventSource, event_types,
} from '../../../../../../script.js';
import { selected_group, is_group_generating } from '../../../../../group-chats.js';
import { applyTagsOnCharacterSelect } from '../../../../../tags.js';
import { RA_CountCharTokens } from '../../../../../RossAscends-mods.js';
import { cancelDebounce } from '../../../../../utils.js';

const CHAT_BUTTONS = [
    '#set_chat_character_settings', '#character_open_media_overrides', '#char_connections_button',
    '#form_create .form_create_bottom_buttons_block .chat_lorebook_button', '#replace_update',
].join(', ');

/**
 * 열어 둔 것: { peekAvatar, origAvatar, cover, hidden, edits, sent, saved, chatChanged, ending, onGenerate, offs }.
 * 번호가 아니라 avatar 로 기억: 실리태번이 캐릭터 목록을 다시 받으면(getCharacters, 복제 등) 번호가 바뀜
 */
let S = null;
/** 닫을 때 바로 한 저장이 끝나 편집 칸을 원래 캐릭터로 다시 채울 때까지. 다음 편집은 이것을 기다림 */
let settling = Promise.resolve();

const indexOf = (avatar) => {
    const index = avatar === undefined ? -1 : characters.findIndex(c => c.avatar === avatar);
    return index < 0 ? undefined : String(index);
};

/** 편집 칸이 아직 그 캐릭터로 열려 있는지(실리태번이 다른 캐릭터 · 채팅으로 바꾸지 않았는지) */
export const isPeeking = () => !!S && !S.ending && characters[this_chid]?.avatar === S.peekAvatar;

/** 지금 채팅의 캐릭터 번호: 편집 칸을 여는 동안 this_chid 는 편집하는 캐릭터라 원래 캐릭터 번호를 줌 */
export const chatCharacterId = () => (S && !S.ending ? indexOf(S.origAvatar) : this_chid);

// ── 첫 인사말 다시 쓰기 막기 ──

/**
 * chat_metadata.tainted 를 참으로 보이게 덮음. 열거되지 않는 접근자라 채팅 저장({ ...chat_metadata })에는 실리지 않음.
 * 그동안 실리태번이 값을 넣으면 덮개를 벗기고 그 값을 그대로 둠(답을 받아 채팅이 정말 쓰인 것)
 */
function coverGreeting(meta) {
    if (meta.tainted) return null;
    const cover = { meta, own: Object.hasOwn(meta, 'tainted'), before: meta.tainted, get: () => true, set: null };
    cover.set = (value) => {
        uncover(cover);
        meta.tainted = value;
    };
    Object.defineProperty(meta, 'tainted', { configurable: true, enumerable: false, get: cover.get, set: cover.set });
    return cover;
}

function uncover(cover) {
    if (!cover || Object.getOwnPropertyDescriptor(cover.meta, 'tainted')?.get !== cover.get) return;
    delete cover.meta.tainted;
    if (cover.own) cover.meta.tainted = cover.before;
}

// ── 채팅에 묶인 버튼 ──

/** 숨기기 전 style.display 를 적어 둠: 실리태번이 다시 채우지 않는 길(채팅이 바뀜)에서도 원래대로 */
function hideChatButtons() {
    const hidden = [...document.querySelectorAll(CHAT_BUTTONS)].map(el => ({ el, display: el.style.display }));
    for (const { el } of hidden) el.style.display = 'none';
    return hidden;
}

function showChatButtons(hidden) {
    for (const { el, display } of hidden) el.style.display = display;
}

// ── 고친 것이 저장됐는지 세기 ──
// edits = 카드 칸을 고친 수, sent = 저장을 보낼 때(form submit)의 edits, saved = 저장이 끝났을 때(CHARACTER_EDITED)의 sent.
// edits > saved 이면 아직 저장 안 된(미뤄 둔 · 가는 중인) 고침이 있음

/** 저장되는 칸: form_create 에 딸린 이름 있는 칸(고급 정의 창 칸은 form 속성으로 딸림), 캐릭터 관리 고르기 */
const isCardField = (t) => (!!t?.name && t.form?.id === 'form_create') || t?.id === 'char-management-dropdown';

function onFieldEvent(e) {
    if (S && !S.ending && isCardField(e.target)) S.edits++;
}

/** 즐겨찾기 · 월드(카드에 든 로어북 가져오기)는 누름으로 저장을 미룸 */
function onButtonClick(e) {
    if (S && !S.ending && e.target.closest?.('#favorite_button, #world_button')) S.edits++;
}

function onSubmit(e) {
    if (S && e.target?.id === 'form_create') S.sent = S.edits;
}

function onEdited() {
    if (S) S.saved = S.sent;
}

function onChatChanged() {
    if (S) S.chatChanged = true;
}

/** 답 받기가 시작되면(연습 계산 dryRun 제외) 편집 칸을 닫아 원래 번호로: 다른 길로 보낸 답(단축키 · 명령 · 자동)도 여기서 막힘 */
function onGenerationStarted(_type, _options, dryRun) {
    if (dryRun || !S || S.ending) return;
    S.onGenerate?.();
    end();
}

function listen(s) {
    const add = (target, type, fn) => {
        target.addEventListener(type, fn, true);
        s.offs.push(() => target.removeEventListener(type, fn, true));
    };
    add(document, 'input', onFieldEvent);
    add(document, 'change', onFieldEvent);
    add(document, 'click', onButtonClick);
    add(document, 'submit', onSubmit);
    eventSource.on(event_types.CHARACTER_EDITED, onEdited);
    eventSource.on(event_types.CHAT_CHANGED, onChatChanged);
    eventSource.makeFirst(event_types.GENERATION_STARTED, onGenerationStarted);
    s.offs.push(() => {
        eventSource.removeListener(event_types.CHARACTER_EDITED, onEdited);
        eventSource.removeListener(event_types.CHAT_CHANGED, onChatChanged);
        eventSource.removeListener(event_types.GENERATION_STARTED, onGenerationStarted);
    });
}

// ── 열기 · 닫기 ──

/**
 * 편집 칸을 그 캐릭터로 채움(채팅은 그대로). 답을 받는 중이면 false.
 * 가벼운 캐릭터 자료(lazyLoadCharacters)면 전체를 받은 뒤: 빈 칸으로 채운 채 저장하면 카드 내용이 지워짐
 * @param {{ id: number }} entry
 * @param {{ onGenerate: () => void }} hooks onGenerate = 답 받기가 시작돼 편집 칸을 닫아야 할 때(창 닫기)
 */
export async function begin(entry, { onGenerate }) {
    await settling;
    const busy = () => !!S || is_send_press || is_group_generating;
    const avatar = characters[entry.id]?.avatar;
    if (busy() || !avatar) return false;
    // 전체를 받으면 실리태번이 그 자리의 캐릭터 자료를 새것으로 갈아 끼움(getOneCharacter): 같은 캐릭터인지는 avatar 로
    await unshallowCharacter(entry.id);
    if (busy() || characters[entry.id]?.avatar !== avatar) return false;
    const origAvatar = this_chid === undefined ? undefined : characters[this_chid]?.avatar;
    S = {
        peekAvatar: avatar, origAvatar, cover: coverGreeting(chat_metadata), hidden: [],
        edits: 0, sent: 0, saved: 0, chatChanged: false, ending: false, onGenerate, offs: [],
    };
    const chid = String(entry.id);
    setCharacterId(chid);
    select_selected_character(chid);
    S.hidden = hideChatButtons();
    applyTagsOnCharacterSelect();
    // 토큰 수: 1:1 에서는 select_selected_character 가 이름 줄을 바꿔 실리태번 감시(RossAscends-mods.js)가 다시 셈.
    // 그룹에서는 이름 줄을 안 바꿔서 실리태번이 열어 볼 때처럼 직접 셈
    if (selected_group) RA_CountCharTokens();
    listen(S);
    return true;
}

/** 미뤄 둔 카드 저장을 지금: 저장할 칸 값은 createOrEditCharacter 가 첫 await 전에 읽으므로 부른 뒤 번호를 바꿔도 그 캐릭터 값이 감 */
function saveNow() {
    cancelDebounce(saveCharacterDebounced);
    return createOrEditCharacter();
}

/** 서랍의 편집 칸을 원래대로: 1:1 채팅이면 원래 캐릭터로 다시 채우고, 아니면(그룹 · 채팅 없음) 캐릭터 목록으로 */
function showOriginal(s) {
    const chid = indexOf(s.origAvatar);
    if (chid !== undefined && !selected_group) {
        select_selected_character(chid, { switchMenu: false });
        applyTagsOnCharacterSelect();
        return;
    }
    setMenuType('characters');
    selectRightMenuWithAnimation('rm_characters_block');
}

function finish(s, { refill }) {
    uncover(s.cover);
    showChatButtons(s.hidden);
    for (const off of s.offs) off();
    if (S === s) S = null;
    // 저장을 기다리는 동안 실리태번이 채팅 · 캐릭터를 바꿨으면 그쪽이 편집 칸을 채웠으니 건드리지 않음
    if (refill && !s.chatChanged && this_chid === indexOf(s.origAvatar)) showOriginal(s);
}

/**
 * 편집 칸을 닫을 때(editor.js 가 칸을 되돌릴 때 부름). 원래 캐릭터 번호로 바로 되돌림.
 * 실리태번이 그동안 채팅을 바꿨거나(chatChanged · 이름 바꾸기 · 지우기) this_chid 를 직접 바꿨으면 그쪽이 맞으니 번호는 그대로.
 * 저장 안 된 고침이 있으면 먼저 그 캐릭터로 저장을 보내고, 편집 칸을 원래 캐릭터로 다시 채우는 것은 그 저장이 끝난 뒤:
 *   createOrEditCharacter 가 await 뒤에 편집 칸의 다른 그리팅 번호를 읽어서, 먼저 채우면 원래 캐릭터 그리팅이 실림
 */
export function end({ chatChanged = false } = {}) {
    if (!S || S.ending) return;
    const s = S;
    s.ending = true;
    if (chatChanged || s.chatChanged || characters[this_chid]?.avatar !== s.peekAvatar) {
        finish(s, { refill: false });
        return;
    }
    const flush = s.edits > s.saved ? saveNow() : null;
    setCharacterId(indexOf(s.origAvatar));
    if (!flush) {
        finish(s, { refill: true });
        return;
    }
    settling = flush.catch(err => console.warn('[Breeze] 캐릭터 목록 창 편집 저장', err)).then(() => finish(s, { refill: true }));
}
