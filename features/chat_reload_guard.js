// 채팅을 다시 읽다가 실패하면 읽기 전 채팅으로 되살리기.
// 실리태번은 지금 채팅을 다시 읽을 때(정규식 · 페르소나 · 설정을 바꾼 뒤 등) 먼저 채팅을 비우고(clearChat clearData) 서버에서 다시 받는다.
// 받기가 실패하면(요청이 끊김 · 서버 오류 응답 · 깨진 응답) 비어 있는 채팅에 그리팅만 넣고 그대로 저장해,
// 채팅 파일이 그리팅 하나로 덮어써진다(혼자 채팅: getChat 의 catch → getChatResult, 단체 채팅: loadGroupChat 이 빈 목록을 돌려줌).
// → 다시 읽기를 시작할 때 들고 있던 메시지 목록을 잡아 두고, 그 다시 읽기의 채팅 받기 요청이 실패하면
//   실패 대신 잡아 둔 채팅을 답으로 돌려준다. 실리태번은 정상으로 받은 것처럼 그 채팅을 그리고, 끝난 뒤 한 번 저장한다.
//
// 일부러 비우는 경우와 가르는 법(세 겹):
// 1) 지켜보는 때를 '지금 채팅 다시 읽기'(reloadCurrentChat) 하나로 좁힘. 새 채팅 · 채팅 지우기 · 분기 · 캐릭터 바꾸기 · 다른 채팅 열기는
//    채팅 이름을 먼저 바꾼 뒤 getChat · getGroupChat 을 직접 부르고 이 다시 읽기를 거치지 않는다.
//    다시 읽기는 reloadChatMutex.update 가 그 객체의 callback 을 부르는 형식이라, 그 callback 만 감싼다.
// 2) 다시 읽기를 시작할 때의 채팅 이름(단체는 채팅 id, 혼자는 채팅 파일 이름 + 캐릭터 그림 이름)과 받기 요청에 실린 이름이 같을 때만.
// 3) 받기가 실제로 실패했을 때만: 요청이 끊김, 서버가 오류 응답, 응답이 JSON 이 아님, 메시지 목록이 아닌 것({})이 옴.
//    서버가 빈 목록([])을 주는 것은 파일이 없거나 비었다는 뜻이라(다른 곳에서 지운 경우 등) 실리태번 동작 그대로 둔다.
import { chat, chat_metadata, characters, this_chid, eventSource, event_types, getCurrentChatId, reloadChatMutex, saveChatConditional } from '../../../../../script.js';
import { calledByCore } from '../lib/core_caller.js';
import { wrapMethod } from '../lib/wrap.js';
import { urlPath, jsonBodyOf } from '../lib/util.js';
import { fromMadeResponse, isOther } from '../lib/who.js';
import { restOnce } from '../lib/rest-once.js';
// 겹침 감지: 다시 읽기의 채팅 받기 요청에 서버가 아닌 다른 확장이 지은 답이 오면(그쪽이 실패를 막아 주거나 채팅을 대신 줌) 같은 일 → 쉼.
// 지은 쪽은 그 요청 동안만 Response 를 한 겹 거쳐 봄(lib/who.js fromMadeResponse). 다시 읽기 때만이라 평소 비용 없음.
// 우리 위에 씌운 겹(우리 뒤에 감싼 쪽)이 실패를 고치는지는 우리 다음에 일어나 못 봄. 실리태번 안 확장이나 breeze 가 지은 답은 실리 기본으로 봄
// 자리 안 적음: callback(같은 함수를 감싸도 하는 일은 다를 수 있음. 예: 답을 받는 동안 다시 읽기를 기다리게만 하는 확장. 같은 일은 위의 지은 답 감지가 봄)
// 자리 안 적음: fetch(여러 확장이 늘 감싸는 공용 길이라 겹쳐도 같은 일이 아님, 같은 일은 위의 지은 답 감지가 봄)

const SOLO_PATH = '/api/chats/get';
const GROUP_PATH = '/api/chats/group/get';
const CORE_FILES = ['script.js', 'group-chats.js'];
const RESTORED_TEXT = '채팅을 다시 불러오지 못해서 원래 채팅으로 되돌렸어요.';   // 화면 글(임시)

let on = false, api = null;
const resting = restOnce(() => api);
let callbackHook = null, fetchHook = null;
let job = null;   // 지금 지켜보는 다시 읽기 하나(실리태번이 다시 읽기를 한 번에 하나만 돌려서 하나면 됨)

const pathOf = (input) => urlPath(typeof input === 'string' ? input : input?.url || '');

// 다시 읽기를 시작할 때 들고 있던 것. 메시지 객체는 그대로 붙잡고(배열만 새로), 실리태번이 배열을 비워도 남는다.
function capture() {
    const id = getCurrentChatId();
    if (!id || !chat.length) return null;
    const group = !!SillyTavern.getContext().groupId;
    return {
        id,
        group,
        avatar: group ? null : characters[this_chid]?.avatar,
        messages: chat.slice(),
        meta: chat_metadata,
        used: false,
        restored: false,
    };
}

// 아래 겹이 답을 다 받을 때까지 다시 읽기를 기다리게 하면, 그사이 온 메시지도 잡아 둔 목록에 넣음(빼면 되돌릴 때 새 답이 사라짐)
const NEW_MESSAGE = [event_types.MESSAGE_SENT, event_types.MESSAGE_RECEIVED];
function refreshJob() {
    if (!job || job.used || getCurrentChatId() !== job.id || chat.length <= job.messages.length) return;
    job.messages = chat.slice();
    job.meta = chat_metadata;
}

function sameChat(path, body, j) {
    if (!body) return false;
    if (j.group) return path === GROUP_PATH && body.id === j.id;
    return path === SOLO_PATH && body.file_name === j.id && body.avatar_url === j.avatar;
}

// 받은 파일과 같은 형식: 첫 줄은 chat_metadata 를 담은 머리, 그 뒤가 메시지
const payload = (j) => [{ chat_metadata: j.meta }, ...j.messages];

function restoredResponse(j, why) {
    j.restored = true;
    console.warn('[Breeze] 채팅 다시 읽기 실패, 읽기 전 채팅으로 되돌림:', why);
    return new Response(JSON.stringify(payload(j)), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

// 응답은 정상(200)인데 본문이 깨졌거나 메시지 목록이 아니면 잡아 둔 채팅을 줌. 본문은 실리태번이 읽을 때 한 번만 읽힘(따로 읽지 않음).
function guardBody(res, j) {
    const readJson = res.json.bind(res);
    res.json = async () => {
        let data;
        try {
            data = await readJson();
        } catch (error) {
            j.restored = true;
            console.warn('[Breeze] 채팅 다시 읽기 응답이 깨짐, 읽기 전 채팅으로 되돌림', error);
            return payload(j);
        }
        if (Array.isArray(data)) return data;
        j.restored = true;
        console.warn('[Breeze] 채팅 다시 읽기 응답이 메시지 목록이 아님, 읽기 전 채팅으로 되돌림', data);
        return payload(j);
    };
    return res;
}

async function guardedFetch(origFetch, self, args) {
    const [input, init] = args;
    const j = job;
    if (!on || resting.on || !j || j.used) return origFetch.apply(self, args);
    const path = pathOf(input);
    if ((path !== SOLO_PATH && path !== GROUP_PATH) || !sameChat(path, jsonBodyOf(init), j) || !calledByCore(CORE_FILES)) {
        return origFetch.apply(self, args);
    }
    j.used = true;   // 그 다시 읽기의 첫 받기 요청 하나만
    const got = {};
    const maker = await fromMadeResponse(() => origFetch.apply(self, args), got);
    if (isOther(maker)) {
        resting.rest('same', { saw: '채팅을 다시 불러오지 못해도 채팅이 그대로 남아 있어요.', who: maker });
        if (got.error) throw got.error;
        return got.res;
    }
    if (got.error) return restoredResponse(j, got.error?.message || got.error);
    const res = got.res;
    if (!res?.ok) return restoredResponse(j, `HTTP ${res?.status}`);
    return guardBody(res, j);
}

async function afterRestore() {
    await saveChatConditional();
    toastr.warning(RESTORED_TEXT, 'breeze');
}

// reloadChatMutex.update 가 this.callback 을 부르므로 그 자리를 감쌈. 잡아 두기 전에 await 하지 않아(원래 함수를 같은 흐름에서 바로 부름)
// 원래 함수를 부른 쪽의 스택이 그대로 이어진다.
async function reloadWithGuard(prevCallback, self, args) {
    if (!on) return prevCallback.apply(self, args);
    const j = capture();
    job = j;
    try {
        return await prevCallback.apply(self, args);
    } finally {
        if (job === j) job = null;
        if (j?.restored && on) await afterRestore();
    }
}

export function start(a) {
    api = a;
    // 실리태번이 다시 읽기 장치를 바꾸면 조용히 안 먹지 않게: 시작 실패로 던져 설정 창 칸에 오류로 보이게 함
    if (typeof reloadChatMutex?.callback !== 'function') throw new Error('실리태번의 채팅 다시 불러오기 장치를 찾지 못했어요');
    on = true;
    for (const type of NEW_MESSAGE) eventSource.on(type, refreshJob);
    if (!fetchHook?.active()) {
        const hook = wrapMethod(window, 'fetch', (orig) => function (...args) {
            return hook.active() ? guardedFetch(orig, this, args) : orig.apply(this, args);
        });
        fetchHook = hook;
    }
    if (!callbackHook?.active()) {
        const hook = wrapMethod(reloadChatMutex, 'callback', (prev) => function (...args) {
            return hook.active() ? reloadWithGuard(prev, this, args) : prev.apply(this, args);
        });
        callbackHook = hook;
    }
}

// 우리 뒤에 다른 쪽이 fetch · callback 을 또 감쌌으면 그쪽 것을 빼지 않게 그대로 두고 지나가게만 함(false: 새로고침해야 완전히 꺼짐)
export function stop() {
    on = false;
    for (const type of NEW_MESSAGE) eventSource.removeListener(type, refreshJob);
    resting.reset();
    job = null;
    const fetchBack = fetchHook ? fetchHook.unwrap() : true;
    const callbackBack = callbackHook ? callbackHook.unwrap() : true;
    fetchHook = null; callbackHook = null;
    return fetchBack && callbackBack;
}
