// 서버 다루기: 화면의 서버 다시 켜기 · 끄기(POST /restart · /shutdown). 처리 중인 요청이 끝나길 기다렸다가 실리태번의 끄기 처리를 부름
import { spawn } from 'node:child_process';

export function serverControlRoutes(router, { busyCount, busyList, boot: BOOT, stopOnly: STOP_ONLY, restartedEnv: RESTARTED_ENV, tag: TAG }) {
    // 서버 다시 켜기 · 끄기(화면의 버튼). 실리태번에는 다시 켜는 기능이 없어서 서버 창에 가서 껐다 켜야 했음.
    //   다시 켜기 순서: 응답을 보냄 → 실리태번의 끄기 처리(플러그인 정리 포함)를 그대로 부름 → 꺼지는 순간 새 서버를 띄움(이 서버가 포트를 놓은 뒤라 겹치지 않음).
    //   새 서버는 같은 창에 기록을 계속 찍지만 그 창의 앞 프로세스가 아니게 된다(창에서 Ctrl+C 로는 안 꺼짐).
    //   윈도우는 새 서버를 새 창에 띄움(기록은 그 새 창에 보임). 새 창도 처음 창도 Ctrl+C 로는 안 꺼짐(detached 로 띄운 프로세스의 자식은 Ctrl+C 를 무시함). 까닭은 spawnInNewWindow
    //   → 끄기는 화면의 '서버 끄기'(POST /shutdown): 같은 끄기 처리를 부르고 새 서버를 띄우지 않음.
    //   처리 중인 요청(busy)이 있으면 그것들이 끝날 때까지 기다렸다가 끔. 기다림 상한 RESTART_WAIT_MS 는 안 잰 값(긴 답 한 번이 몇 분 걸릴 수 있어 넉넉히 둠),
    //   상한이 지나면 남은 요청이 있어도 끔(끝나지 않는 요청 하나 때문에 영영 안 켜지지 않게). 화면은 waitLimit 만큼 더 기다림
    let stopping = null;   // null · 'restart' · 'shutdown'. 다시 켜기를 기다리는 동안 끄기가 오면 끄기로 바뀜(새 서버를 띄우지 않음). boot 는 화면이 '새 서버로 바뀌었는지' 알아보는 데 씀
    const RESTART_WAIT_MS = 5 * 60 * 1000;
    const IDLE_CHECK_MS = 500;   // 처리 중인 요청이 끝났는지 다시 보는 간격
    const EXIT_DELAY_MS = 300;   // 끄기 이벤트(SIGINT)를 보내기 전 기다림
    // 윈도우: detached 로 띄운 프로세스는 콘솔 창이 없는데 옛 창의 출력을 물려받으면 첫 기록에서 EBADF 로 바로 꺼짐.
    //   detached 를 빼면 옛 서버가 꺼질 때 같이 꺼짐 → cmd 의 start 로 새 창을 열어 그 창에서 돌게 함
    const spawnInNewWindow = (args, env) => {
        const quoted = [process.execPath, ...args].map(a => `"${a}"`);
        spawn('cmd.exe', ['/d', '/c', 'start', '"SillyTavern"', ...quoted], { cwd: process.cwd(), env, stdio: 'ignore', detached: true, windowsVerbatimArguments: true }).unref();
    };
    const spawnNext = () => {
        if (stopping !== 'restart') return;
        const args = [...process.execArgv, ...process.argv.slice(1)];
        const env = { ...process.env, [RESTARTED_ENV]: '1' };
        try {
            if (process.platform === 'win32') spawnInNewWindow(args, env);
            else spawn(process.execPath, args, { cwd: process.cwd(), env, stdio: ['ignore', 'inherit', 'inherit'], detached: true }).unref();
        }
        catch (e) { console.error(`${TAG} 새 서버를 띄우지 못했어요. 직접 다시 켜 주세요.`, e?.message || e); }
    };
    const stopWhenIdle = () => {
        const started = Date.now();
        const tick = () => {
            const busy = busyCount();
            if (busy > 0 && Date.now() - started < RESTART_WAIT_MS) { setTimeout(tick, IDLE_CHECK_MS); return; }
            if (busy > 0) console.warn(`${TAG} ${Math.round(RESTART_WAIT_MS / 60000)}분을 기다려도 처리 중인 요청 ${busy}개가 남아 그대로 ${stopping === 'restart' ? '다시 켜요' : '꺼요'}.`);
            process.once('exit', spawnNext);
            setTimeout(() => { if (process.listenerCount('SIGINT')) process.emit('SIGINT'); else process.exit(0); }, EXIT_DELAY_MS);
        };
        tick();
    };
    const STOP_LOG = { restart: '화면에서 서버 다시 켜기를 눌렀어요. 새 서버를 띄우고 이 서버를 꺼요.', shutdown: '화면에서 서버 끄기를 눌렀어요. 이 서버를 끄고 새 서버는 띄우지 않아요.' };
    // 끄기가 이미 정해졌으면 다시 켜기는 받지 않음(끄려던 사람의 뜻이 먼저)
    const stopRoute = (kind) => (req, res) => {
        const busy = busyCount();
        const reply = { ok: true, boot: BOOT, busy, busyList: busyList(), waitLimit: RESTART_WAIT_MS, stopping: stopping || kind };
        if (stopping === kind || stopping === 'shutdown') return res.send(reply);
        const first = !stopping;
        stopping = kind;
        res.send(reply);
        console.log(`${TAG} ${STOP_LOG[kind]}`);
        if (busy > 0) console.log(`${TAG} 처리 중인 요청 ${busy}개가 끝나면 ${kind === 'restart' ? '다시 켜요' : '꺼요'}.`);
        if (first) stopWhenIdle();
    };
    router.post('/restart', stopRoute(STOP_ONLY ? 'shutdown' : 'restart'));
    router.post('/shutdown', stopRoute('shutdown'));
}
