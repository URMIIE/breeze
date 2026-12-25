// breeze 설정 파일(user/files/breeze-settings.json) 읽고 쓰기.
// 실리태번은 설정을 통째로 저장해서, 옛 설정을 들고 열려 있던 다른 탭(다른 기기 포함)이 저장하면 여기서 바꾼 값이 사라진다.
// 그래서 이 확장 설정을 작은 파일에도 남기고, 켤 때 파일 쪽이 더 최근이면 그걸 쓴다. 파일에 쓸 때는 그사이 다른 탭이 쓴 것과 합친다.
// 합친 결과가 파일에 있는 것과 같으면 쓰지 않는다: 눌렀다 되돌린 것, 이미 저장된 것까지 매번 파일 전체를 다시 올렸음.
// 파일을 못 읽었으면(서버 오류, 끊김) 쓰지 않는다: 무엇을 덮는지 모른 채 쓰면 다른 기기에서 바꾼 것이 사라진다. 잠시 뒤 다시 읽고 합쳐서 쓴다.
// 실리태번을 직접 부르지 않아 자동 시험(patches/tests)이 바로 부른다.
import { merge3, applyInPlace, isObj, same, clone } from './settings-merge.js';

const SAVE_WAIT_MS = 60000;     // 처음 바꾼 때부터 이만큼 모아서 한 번에 쓴다(바꿀 때마다 파일 전체를 쓰지 않게)
const READ_AGAIN_MS = 600;      // 못 읽었을 때 한 번 더 읽기 전에 기다리는 시간
const SAVE_AGAIN_MS = 30000;    // 끝내 못 읽거나 못 썼을 때 다시 저장하기까지

/**
 * 못 읽고 켰을 때의 기준: 켤 때의 설정에 없던 값 가운데 지금은 있고 파일에도 있는 것은 바꾸지 않은 것으로 친다.
 * 기능이 켜지면서 빈 값을 기본값으로 채우는데, 그것을 이 탭이 바꾼 것으로 보면 다른 기기에서 고른 값을 이긴다. 목록은 줄마다 합치므로 그대로 둔다
 */
function withFilled(start, now, remote) {
    const out = { ...start };
    for (const [key, value] of Object.entries(now)) {
        if (!(key in remote) || Array.isArray(value)) continue;
        if (isObj(value) && isObj(remote[key])) out[key] = withFilled(isObj(start[key]) ? start[key] : {}, value, remote[key]);
        else if (!(key in start)) out[key] = value;
    }
    return out;
}

/** 저장한 때만 빼고 내용이 같은가 */
const sameContent = (a, b) => same({ ...a, savedAt: 0 }, { ...b, savedAt: 0 });

/**
 * @param {object} hands
 * @param {() => Promise<object | null>} hands.read 파일 내용. 파일이 없거나 깨졌으면 null, 못 읽었으면 던진다
 * @param {(body: object) => Promise<any>} hands.write 못 쓰면 던진다
 * @param {() => object} hands.settings 지금 설정 객체(안을 고쳐 쓴다)
 * @param {() => void} hands.saveSettings 실리태번 설정 저장
 * @param {{ again?: number, retry?: number, wait?: number }} [times] 기다리는 시간(시험용)
 */
export function createSettingsStore({ read, write, settings, saveSettings }, { again = READ_AGAIN_MS, retry = SAVE_AGAIN_MS, wait = SAVE_WAIT_MS } = {}) {
    let base = null;      // 마지막으로 읽거나 쓴 파일 내용(합칠 때의 기준)
    let atStart = null;   // 켤 때의 설정: 파일을 못 읽은 채 켰으면 이것을 기준으로 합친다
    let sent = null;      // 쓰려고 보낸 것. 답을 못 받았어도 파일에는 쓰였을 수 있다
    let timer = null, dueAt = 0, storing = Promise.resolve();

    async function readData() {
        let body;
        try { body = await read(); } catch { await new Promise(done => setTimeout(done, again)); body = await read(); }
        return isObj(body?.data) ? body.data : null;
    }

    /** 합칠 때의 기준. 파일을 읽어 본 적이 없으면 켤 때의 설정, 다만 파일이 그보다 옛것이면 합치지 않는다(옛 값이 되살아난다) */
    function baseFor(remote) {
        if (sent && remote.savedAt === sent.savedAt) return sent;
        if (base) return base;
        return atStart && (remote.savedAt || 0) > (atStart.savedAt || 0) ? withFilled(atStart, settings(), remote) : null;
    }

    /** 파일에 이미 같은 내용이 있을 때: 쓰지 않고 기준과 저장한 때만 파일에 맞춘다 */
    function keepFile(remote) {
        base = remote;
        sent = null;
        settings().savedAt = remote.savedAt;
        saveSettings();
    }

    async function store() {
        const s = settings(), remote = await readData(), from = remote && baseFor(remote);
        if (from && !same(remote, from)) {
            const merged = merge3(from, clone(s), remote);
            if (!same(merged, s)) applyInPlace(s, merged);
        }
        if (remote && sameContent(s, remote)) return keepFile(remote);
        const data = { ...clone(s), savedAt: Date.now() };
        sent = data;
        await write({ data });
        s.savedAt = data.savedAt;   // 다 쓴 뒤에 적는다: 못 썼는데 적으면 다음에 켤 때 파일보다 최근인 줄 안다
        base = data;
        sent = null;
        saveSettings();
    }

    function storeNow() {
        clearTimeout(timer);
        timer = null;
        storing = storing.then(store).catch(error => {
            console.warn('[Breeze] 설정 파일 저장. 잠시 뒤 다시 해요', error);
            if (!timer) later(retry);   // 그사이 또 바꿔 곧 저장할 참이면 미루지 않는다
        });
    }

    /** 이미 그보다 먼저 쓰기로 했으면 그대로 둔다(잇따라 바꿔도 끝없이 밀리지 않게) */
    function later(ms) {
        const at = Date.now() + ms;
        if (timer && dueAt <= at) return;
        clearTimeout(timer);
        dueAt = at;
        timer = setTimeout(storeNow, ms);
    }

    /** 모아 둔 것이 있으면 기다리지 않고 지금 쓴다(탭을 떠날 때) */
    function flush() {
        if (timer) storeNow();
    }

    /** 바뀐 설정을 저장한다. 실리태번 설정에는 바로, 파일에는 모아서 한 번 */
    function save() {
        saveSettings();
        later(wait);
    }

    /** 켤 때 한 번: 파일이 더 최근이면 그 값을 쓴다. 못 읽었으면 지금 설정으로 켜고 파일은 건드리지 않는다 */
    async function load() {
        const s = settings();
        atStart = clone(s);
        const file = await readData();
        if (file && (file.savedAt || 0) > (s.savedAt || 0)) { applyInPlace(s, file); saveSettings(); }
        base = file ? clone(file) : null;
        // 저장한 때가 같은데 내용이 다르면 지난번에 바꾼 것을 파일에 못 쓴 채 닫은 것이다
        if (!file || !sameContent(s, file)) save();
    }

    return { load, save, flush };
}
