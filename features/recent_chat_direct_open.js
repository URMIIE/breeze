// 홈의 최근 채팅을 누르면 그 채팅을 바로 열기.
// 실리태번은 먼저 그 캐릭터를 골라 ‘마지막으로 열었던 채팅’을 다 그린 다음, 누른 채팅으로 바꿔 한 번 더 그린다(긴 채팅이면 두 번 기다림).
// 누르는 순간 그 캐릭터의 ‘마지막으로 열었던 채팅’을 누른 채팅으로 적어 두면, 실리태번이 캐릭터를 고르면서 곧바로 그 채팅을 연다.
// 실리태번도 채팅을 열 때 같은 칸을 그 채팅으로 고쳐 적으므로 결과는 같고, 그리기만 한 번 줄어든다. 그룹 채팅은 그대로 둔다.
// 캐릭터를 늦게 불러오는 서버 설정(lazyLoadCharacters)에선 캐릭터가 요약본이라, 채팅을 열 때 실리태번이 전체를 새로 받아 그 칸을 덮어쓴다.
// 그럴 땐 누름을 잠깐 붙잡고 전체를 먼저 받은 뒤 칸을 적고, 같은 줄을 다시 눌러 실리태번이 여는 대로 둔다.
// 다른 코드가 문서 단계에서 이 누름을 먼저 받아 멈추면 아래 처리기는 안 불린다: 창 단계에서 먼저 받아 두고, 끝난 뒤 우리 처리기까지 왔는지 본다
// 채팅 저장 중이거나 답을 받는 중이면 실리태번은 캐릭터를 바꾸지 않고 넘어간 뒤, 누른 채팅 이름을 지금 캐릭터에 붙여 열어
// 엉뚱한 캐릭터 폴더에 빈 채팅이 생긴다(welcome-screen.js openRecentCharacterChat 이 바꾸기 실패를 확인하지 않음). 그때는 누름을 막는다.
import { isChatSaving, isGenerating } from '../../../../../script.js';
import { catchStop } from '../lib/stopped.js';
import { fromStack, isOther } from '../lib/who.js';
let replaying = false, api = null, reached = false;

const rowOf = (e) => {
    const row = e.target?.closest?.('.welcomePanel .recentChat');
    return row && !e.target.closest('button, .mes_button, input') ? row : null;   // 줄 안의 고정 · 이름 바꾸기 버튼은 그대로
};

// 누른 채팅이 한도 안에 열리면 fn
const OPEN_WAIT = 10000;
let offOpened = null, clicks = 0;
function whenOpened(file, fn) {
    offOpened?.();
    const { eventSource, eventTypes } = api.ctx();
    const seen = () => { if (String(api?.ctx().getCurrentChatId?.() || '') !== String(file || '')) return; offOpened?.(); fn(); };
    const timer = setTimeout(() => offOpened?.(), OPEN_WAIT);
    offOpened = () => { offOpened = null; clearTimeout(timer); eventSource.removeListener(eventTypes.CHAT_CHANGED, seen); };
    eventSource.on(eventTypes.CHAT_CHANGED, seen);
}

function onWindowClick(e) {
    if (replaying || !rowOf(e)) return;
    const stop = catchStop(e), file = rowOf(e).getAttribute('data-file'), turn = ++clicks;
    reached = false;
    // 누름을 잠깐 붙잡았다가(밀린 채팅 저장 등) 다시 눌러 주는 확장이 있다: 채팅은 그 다시 누름이 여는 것이라, 붙잡은 쪽을 같은 기능으로 보지 않는다
    offOpened?.();
    setTimeout(() => {
        if (turn !== clicks) return;
        // 실리태번은 이 줄 누름을 멈추지 않는다: 다른 코드가 멈췄고 그 뒤 누른 채팅이 정말 열리면 그쪽이 연 것(우리 처리기가 그보다 먼저 불렸어도).
        // 열리지 않으면 다른 일로 누름을 막은 것이라 쉬는 중으로 보지 않는다
        if (!stop.stack) { if (reached) api?.rest(null); return; }
        whenOpened(file, async () => {
            const who = await fromStack(stop.stack).catch(() => null);
            if (turn !== clicks || !isOther(who) || !api) return;
            api.rest('same', {
                saw: '홈 화면의 최근 채팅을 누르면 채팅이 바로 열려요.',
                who,
                back: '{who}에서 \'主页进入聊天优化\'(홈에서 채팅 들어가기 최적화)를 끄고 새로고침하면 다시 작동해요.',
            });
        });
    }, 0);
}

function onClick(e) {
    if (replaying) return;
    const row = rowOf(e);
    if (!row) return;
    reached = true;
    const avatar = row.getAttribute('data-avatar'), file = row.getAttribute('data-file');
    if (!avatar || !file || row.getAttribute('data-group')) return;
    const ctx = api.ctx();
    const index = ctx.characters.findIndex(x => x.avatar === avatar);
    // 다른 캐릭터로 바꿔야 할 때만 막는다(같은 캐릭터면 바꾸기를 건너뛰어 제 폴더에 열림)
    const switching = index !== -1 && (ctx.groupId || String(ctx.characterId) !== String(index));
    if (switching && (isChatSaving || isGenerating())) {
        e.preventDefault(); e.stopImmediatePropagation();
        toastr.info(isChatSaving ? '채팅 저장이 끝난 뒤 다시 눌러 주세요.' : '답을 다 받은 뒤 다시 눌러 주세요.');
        return;
    }
    const ch = ctx.characters[index];
    if (!ch) return;
    if (!ch.shallow) { if (ch.chat !== file) ch.chat = file; return; }
    e.preventDefault(); e.stopImmediatePropagation();
    const turn = clicks;
    Promise.resolve(ctx.unshallowCharacter?.(index)).catch(() => {}).finally(() => {
        // 기다리는 사이 다른 줄을 눌렀거나 목록을 떠났으면 마지막 채팅도 바꾸지 않는다.
        if (turn !== clicks || !row.isConnected || row.getAttribute('data-avatar') !== avatar || row.getAttribute('data-file') !== file) return;
        const full = api.ctx().characters.find(x => x.avatar === avatar);
        if (full && full.chat !== file) full.chat = file;
        replaying = true;
        try { row.click(); } finally { replaying = false; }
    });
}

export function start(a) {
    api = a;
    window.addEventListener('click', onWindowClick, true);
    document.addEventListener('click', onClick, true);
}
export function stop() {
    clicks++;
    offOpened?.();
    window.removeEventListener('click', onWindowClick, true);
    document.removeEventListener('click', onClick, true);
}
