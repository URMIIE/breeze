// 코드가 일부러 채팅에서 메시지를 뺄 때 그 사실을 저장 앞 보관 검사에 알린다.
// 채팅 파일 창 정리는 저장이 나가기 전에 서버 파일의 마지막 메시지가 저장본에 남는지 보고, 없으면 덮어쓰기로 여겨 채팅 사본을 보관함에 남긴다.
// 그런데 기능이 스스로 메시지를 빼는 저장(QR 답을 기록으로 옮기기 등)도 똑같이 마지막 메시지가 빠지는 형식이라 그때마다 사본이 쌓였다.
// 빼는 쪽이 이 함수로 감싸면, 감싼 동안 나가는 그 채팅 파일의 저장 한 번이 '빠진 마지막 메시지가 바로 이 메시지들'일 때만 사본을 건너뛴다.
// 사용자가 직접 지우는 것(실리태번 지우기 · /del · /cut)은 여기를 거치지 않으니 그대로 사본이 남는다.

let notes = [];   // { chat: '대상|파일 이름', messages }

/** 지금 열린 채팅의 키. 채팅 파일 창 정리의 chatKey 와 같은 형식(캐릭터는 c:아바타, 단체는 g:단체 id). 채팅 파일 창 정리도 씀 */
export function currentChat() {
    const c = SillyTavern.getContext();
    const who = c.groupId ? `g:${c.groupId}` : `c:${c.characters?.[c.characterId]?.avatar}`;
    return `${who}|${c.getCurrentChatId()}`;
}

/** messages 를 빼는 일(run)을 하는 동안만 알림을 걸어 둔다. 끝나면(실패해도) 쓰이지 않은 알림은 지운다 */
export async function removeOnPurpose(messages, run) {
    const note = { chat: currentChat(), messages };
    notes.push(note);
    try {
        return await run();
    } finally {
        notes = notes.filter(x => x !== note);
    }
}

/** 이 채팅 저장에서 빠지는 것이 일부러 뺀 메시지인가. 맞으면 그 알림을 써 버린다(저장 한 번에 한 번) */
export function takePlannedRemoval(chat, isAmong) {
    const note = notes.find(x => x.chat === chat && isAmong(x.messages));
    if (!note) return false;
    notes = notes.filter(x => x !== note);
    return true;
}
