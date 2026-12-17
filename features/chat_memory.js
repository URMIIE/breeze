// 이 채팅 기억: 채팅마다 쓰던 설정(프롬프트 · 연결 · 정규식 · 월드인포 · 페르소나 AU · 캐릭터 AU)을 기억했다가 그 채팅을 다시 열면 그대로 맞춘다.
// 본체는 ../chat_memory/. 설정과 기억 파일은 따로 깔아 쓰던 때의 자리 그대로(extension_settings.chatPresetMemory · user/files/chat-preset-memory.*.json).
// 같은 일을 하는 따로 깔린 확장이 올라와 있으면 이쪽은 쉰다(둘이 같이 돌면 채팅을 열 때 두 번 맞춘다). 설정 · 기억 파일 자리가 같아 어느 쪽이 돌든 같은 값을 쓴다.
let app = null, screen = null, resting = null;

export async function start(api) {
    app = await import('../chat_memory/app.js');
    screen = await import('../chat_memory/options.js');   // 세부 설정 칸은 열 때 바로 그려야 해서(breeze 가 그 뒤에 줄을 끼움) 미리 불러 둠
    const rest = () => { resting = app.REST_INFO; api.rest('same', resting); };
    resting = null;
    // 채팅을 열 때 프롬프트 켜짐을 다른 쪽도 맞추면(같은 토글을 번갈아 바꿈) 설정 칸에 한 줄만: 어느 프롬프트인지.
    // 쉬지 않음: 쉬면 겹치지 않는 연결, 정규식, 월드인포 기억까지 다 멈춤. 바꾼 쪽이 다른 확장임을 찾았을 때만 적음(2026-12-17)
    let clashNoted = false;
    // stacks: 그 토글 값을 써 넣은 스택들(remember.js spyToggles) → breeze 가 아닌 첫 확장 · 테마가 누구
    const onClash = async (names, stacks = []) => {
        if (clashNoted || resting) return;
        let who = null;
        try {
            const w = await import('../lib/who.js');
            for (const st of stacks) { const found = await w.fromStack(st); if (w.isOther(found)) { who = found; break; } }
        } catch { /* 못 찾으면 모름 */ }
        if (resting || clashNoted || !who) return;
        clashNoted = true;
        api.note(`이 채팅에 기억해 둔 프롬프트 토글이 채팅을 열 때 다시 바뀌어요: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` 외 ${names.length - 5}개` : ''}. {who}에서 바꾸고 있어요.`, who);
    };
    if (!(await app.start(rest, onClash)) && app.otherRunning()) rest();
}

export function stop() {
    app?.stop();
    resting = null;
}

export function options(box, a) {
    if (resting) { box.innerHTML = `<small>${a.restText(resting)}</small>`; return; }
    screen?.fillOptions(box);
}
