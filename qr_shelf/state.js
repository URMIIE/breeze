// QR 책장의 바탕: 설정 기본값, 실행 상태(shelfState), 아래 파일이 위 파일을 부를 때 쓰는 연결(shelfHooks), 작은 도우미와 이름 바꾸기

// 실행 상태: 여러 파일이 읽고 바꾸는 값을 한 곳에(파일 사이에선 let 을 바꿀 수 없어서 객체 속성으로)
export const shelfState = {
    qrApi: null,
    busy: false,               // a shelf-run QR is executing
    replyHold: null,           // 첫 줄로(features/reply_jump_start.js)가 지금 첫머리를 지키는 답 메시지(qr_shelf/messages.js 가 지울 때 그 자리를 지킴)
    midRerun: false,           // 중간 메시지의 QR 답을 넘겨서 다시 돌리는 중(features/reply_jump_start.js 가 손대지 않게)
    curRun: null,              // { run, item, aside, chatId }: 답이 들어오는 순간 바로 QR 이름을 적음
    runAside: false,           // the running QR's output is a side activity (gets hidden/archived)
    tidying: 0,                // QR 실행 뒤 뒷정리(보낸 말 자르기, 기록으로 치우기)가 도는 수. 그동안 다른 치우기는 기다림
    folding: false,            // a fold to the QR line is running (two end signals must not fold the same answers twice)
    runInstructions: [],       // send-mode instruction messages posted during the current run
    organizing: false,
    stopOrganize: false,
    needArchive: false,
    searchText: '',
    currentTab: null,
    adding: false,             // 넣기 칸이 열려 있는지(열려 있어도 카드를 누르면 그대로 실행)
    addCat: null,              // 넣은 QR 의 카테고리: null 은 지금 보는 탭을 따름, '' 은 미분류
    editMode: false,           // drawer mode: tapping a card opens the quick editor
    dtNames: null,             // displayNames 가 이번 일 동안 다시 쓰는 이름(substituteParams 가 느려서)
    slashMod: null,            // '/scripts/slash-commands.js': 지금 입력칸에서 도는 스크립트의 제어기를 읽음
};
// 아래 파일(먼저 읽히는 파일)이 위 파일의 함수를 부를 때: 순환 import 를 만들지 않게 index.js 가 읽힐 때 채워 둔다
export const shelfHooks = {};

export const SRC_FALLBACK_KEY = 'qrbox';   // 예전 답에 남은 출처 표시 자리(읽기만)

export const MODULE = 'qrShelf';           // 예전부터 쓰던 설정 자리 그대로(정리 결과 · 분류 · 즐겨찾기가 이어짐)
export const LOG = '[Breeze] QR 책장';

export const DEFAULT_CATEGORIES = [
    '💕 연애·관계 : 연애, 감정, 관계 분석 (수위 없는 것)',
    '🔞 수위 : 성적인 내용, 19금 묘사, 수위 높은 상황극',
    '🎉 재미·이벤트 : what-if 상황극, 게임, 패러디, 미니 이벤트',
    '🔍 분석·정보 : 분석, 상태창, 요약, 프로필, 검진, 리포트',
    '🛠️ 시스템·편의 : 설정, 대필, 진행 지시, 스킵, 세트 전환 같은 도구',
    '📦 기타 : 어디에도 안 맞는 것',
].join('\n');

export const DEFAULTS = {
    openMode: 'handle',        // 'handle' | 'icon'
    handlePos: 'center',       // 'center' | 'left' | 'right'(예전 값 'auto' 는 가운데로 봄)
    profileId: '',             // connection profile for organizing ('' = current API)
    qrProfileId: '',           // connection profile to switch to while a QR runs ('' = stay as is)
    tabOrder: [],              // user-defined tab order (tab ids)
    hiddenTabs: [],            // tab ids the user hid
    pickExcluded: [],          // 아무 QR 뽑기에서 뺀 것: 'cat:카테고리' · 'uncat' · 'current' · 'world'
    hiddenQrs: [],             // single QR keys hidden from the shelf only
    hiddenSets: [],            // set names hidden from the shelf only (the Quick Reply data is untouched)
    recent: [],                // most recently run card keys (newest first)
    cardOrder: {},             // "tab|group" -> [card keys] user-defined order inside a tab
    hideQrBar: true,
    favRows: 1,                // 0..2 rows of favorites under the handle
    categoriesText: DEFAULT_CATEGORIES,
    outputLang: 'Korean',
    charWord: '깡통',          // how names/descriptions call the bot ('' = real name)
    userWord: '깡캐',          // how they call the user's character ('' = real name)
    batchSize: 20,
    concurrency: 3,            // organize batches sent at the same time
    autoArchive: true,
    archiveSystem: false,      // also archive /sys messages
    restoreAtUse: false,       // QR 기록 '채팅에 넣기'를 맨 끝 대신 QR 을 쓴 자리에(끼우면 뒤 메시지 번호가 밀림)
    excludePending: true,      // keep pending QR results out of the next prompt
    sendMode: false,           // rewrite "/gen ... | /sendas" into "/send ... | /trigger"
    showHidden: false,
    hideFromMemory: true,      // hide QR results from memory/summary extensions right away
    speakerMode: 'target',     // 'target' | 'card' | 'custom' : who /sendas posts as
    speakerName: '',
    cast: {},                  // card avatar -> [character names] for multi-character cards
    meta: {},                  // "set::id" -> { name, desc, cat, hash }
    setInfo: {},               // setName -> { scope: 'general'|'world', world, owner? }
    favorites: [],             // ["set::id"]
    qrOverride: {},            // "set::id" -> { archive: 'never' | 'always' }
    lastTab: null,
    lastScroll: null,          // 닫을 때 보던 목록 자리 { tab, q, top }: 마지막 한 자리만
};
// 답을 뒤에서 받는 설정에선 /gen 이 나가자마자 QR 스크립트가 끝난 것처럼 보이고 답(/sendas 등)은 나중에 온다.
// 그런 실행은 스크립트가 정말 끝날 때까지 여기 두고, 그동안 오는 답을 이 QR 의 답으로 적는다
export const lateRuns = new Set();

export const ctx = () => SillyTavern.getContext();
export const S = () => ctx().extensionSettings[MODULE];
export const save = () => ctx().saveSettingsDebounced();

// ---------- helpers ----------
export function hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
}
// 책장을 열 때마다 QR 전부의 글 전체를 다시 해시하면 느림 → 이름 · 내용이 그대로면 지난 값을 씀
const qrHashes = new WeakMap();
export function qrHash(qr) {
    const c = qrHashes.get(qr);
    if (c && c.label === qr.label && c.message === qr.message) return c.h;
    const h = hash(qr.label + qr.message);
    qrHashes.set(qr, { label: qr.label, message: qr.message, h });
    return h;
}
export function keyOf(set, qr) { return `${set.name}::${qr.id}`; }
export function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
}
export function isGenerating() {
    const stop = document.getElementById('mes_stop');
    // ST shows/hides the stop button with an inline display style; reading it avoids a style recalc
    const d = stop?.style.display;
    return !!d && d !== 'none';
}
// substituteParams 는 느린데 책장 한 번 그릴 때 displayText 가 카드 수백 개만큼 불림 → 이름은 한 번 찾아 이번 일이 끝날 때까지 다시 씀
function displayNames() {
    if (shelfState.dtNames) return shelfState.dtNames;
    const c = ctx();
    const st = S();
    shelfState.dtNames = {
        char: getTarget() || c.substituteParams('{{char}}'),
        user: c.substituteParams('{{user}}'),
        charWord: String(st.charWord ?? '').trim(),
        userWord: String(st.userWord ?? '').trim(),
    };
    setTimeout(() => { shelfState.dtNames = null; }, 0);
    return shelfState.dtNames;
}
export function displayText(s) {
    // [CHAR]/[USER] placeholders become the real names (the 🎭 target wins for [CHAR]).
    // The plain words 캐릭터/유저 (e.g. "캐릭터 해리포터" vs "유저 해리포터") use the community's words (깡통/깡캐).
    let t = String(s ?? '');
    if (!t) return t;
    const n = displayNames();
    t = swapWord(t, '[CHAR]', n.char);
    t = swapWord(t, '[USER]', n.user);
    if (n.charWord) t = swapWord(t, '캐릭터', n.charWord);
    if (n.userWord) t = swapWord(t, '유저', n.userWord);
    return t;
}

/** Replace a word and fix the Korean particle after it (깡통이 / 깡캐가, 을/를, 은/는 …). */
const JOSA = [['이', '가'], ['을', '를'], ['은', '는'], ['과', '와'], ['이랑', '랑'], ['으로', '로']];
function hasBatchim(word) {
    const ch = String(word).trim().slice(-1);
    const code = ch.charCodeAt(0) - 0xAC00;
    if (code < 0 || code > 11171) return false; // not Hangul: treat like a vowel ending
    return code % 28 !== 0;
}
function swapWord(text, from, to) {
    if (!text.includes(from)) return text;
    const pattern = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${pattern}(이랑|랑|으로|로|이|가|을|를|은|는|과|와)?`, 'g');
    const batchim = hasBatchim(to);
    return text.replace(re, (_m, josa) => {
        if (!josa) return to;
        const pair = JOSA.find(([a, b]) => a === josa || b === josa);
        // 으로/로: ㄹ받침(종성 번호 8)은 '로'
        if (pair && pair[0] === '으로') return to + (batchim && (String(to).slice(-1).charCodeAt(0) - 0xAC00) % 28 !== 8 ? '으로' : '로');
        return to + (pair ? (batchim ? pair[0] : pair[1]) : josa);
    });
}
/** '' means "use the card itself". Stored per chat. */
export function getTarget() { return String(ctx().chatMetadata?.qrShelfTarget ?? '').trim(); }
