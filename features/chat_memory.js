// 이 채팅 기억: 채팅마다 쓰던 설정(프롬프트 · 연결 · 정규식 · 월드인포 · 페르소나 AU · 캐릭터 AU)을 기억했다가 그 채팅을 다시 열면 그대로 맞춘다.
// 본체는 ../chat_memory/. 설정과 기억 파일은 따로 깔아 쓰던 때의 자리 그대로(extension_settings.chatPresetMemory · user/files/chat-preset-memory.*.json).
// 같은 일을 하는 따로 깔린 확장이 올라와 있으면 이쪽은 쉰다(둘이 같이 돌면 채팅을 열 때 두 번 맞춘다). 설정 · 기억 파일 자리가 같아 어느 쪽이 돌든 같은 값을 쓴다.
let app = null, screen = null, resting = null;

export async function start(api) {
    app = await import('../chat_memory/app.js');
    screen = await import('../chat_memory/options.js');   // 세부 설정 칸은 열 때 바로 그려야 해서(breeze 가 그 뒤에 줄을 끼움) 미리 불러 둠
    const rest = () => { resting = app.REST_INFO; api.rest('same', resting); };
    resting = null;
    // 채팅을 열 때 프롬프트 켜짐을 다른 쪽도 맞추면(같은 토글을 번갈아 바꿈) 알리기만: 어느 프롬프트인지
    let clashNoted = false;
    // stacks: 그 토글 값을 써 넣은 호출 기록들(remember.js spyToggles) → breeze 가 아닌 첫 확장 · 테마가 누구
    const onClash = async (names, stacks = []) => {
        if (clashNoted || resting) return;
        clashNoted = true;
        let who = { kind: 'unknown' };
        try {
            const w = await import('../lib/who.js');
            for (const st of stacks) { const found = await w.fromStack(st); if (w.isOther(found)) { who = found; break; } }
        } catch { /* 못 찾으면 모름 */ }
        if (resting) return;
        api.rest('notice', { saw: `채팅을 열 때 그쪽도 프롬프트를 켜고 꺼서, 같은 프롬프트를 서로 다르게 맞췄어요: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ` 외 ${names.length - 5}개` : ''}`, who, back: '그쪽에서 이 프롬프트를 채팅에 묶어 두지 않으면 이 알림이 없어져요.' });
    };
    if (!(await app.start(rest, onClash)) && app.otherRunning()) rest();
}

export function stop() {
    app?.stop();
    resting = null;
}

export function options(box) {
    if (resting) { box.innerHTML = `<small>${resting.saw}. ${resting.back}</small>`; return; }
    screen?.fillOptions(box);
}
