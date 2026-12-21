// 프리셋 사본: 실리태번은 프리셋을 저장할 때 파일을 통째로 덮어써서(presets.js 의 /save), 잘못 저장하면 앞 내용으로 돌아갈 길이 없음.
// → 저장 요청이 원래 처리기에 닿기 전에 지금 파일을 그대로 복사해 둔다. 새로 쓸 글이 지금 파일과 같거나, 지금 파일이 가장 최근 사본과 같으면 안 남김.
// 사본은 사용자 backups 폴더 아래 breeze-presets/<api>/<프리셋 이름>/<시각>.json. 사본 · 되돌리기 모두 파일을 글로 다시 만들지 않고 바이트째 복사한다.
// 사본을 남길지(enabled) · 프리셋마다 남길 개수(keep, 비면 기본 30)는 사용자마다 breeze-presets/settings.json, 메모는 notes.json.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

// 실리태번 presets.js 의 getPresetSettingsByAPI 와 같은 짝(그 함수는 밖으로 안 내보냄). koboldhorde 는 kobold 와 같은 폴더라 한 이름으로
// 프리셋 종류 → 실리태번 사용자 폴더 칸. preset-files.mjs 도 이 표를 씀(같은 표가 두 파일에 복사돼 있었음)
export const DIR_OF_API = {
    kobold: 'koboldAI_Settings', novel: 'novelAI_Settings', textgenerationwebui: 'textGen_Settings', openai: 'openAI_Settings',
    instruct: 'instruct', context: 'context', sysprompt: 'sysprompt', reasoning: 'reasoning',
};
export const canonical = (apiId) => (apiId === 'koboldhorde' ? 'kobold' : apiId);
const FOLDER = 'breeze-presets';
const SNAPSHOT_FILE = /^\d{17}(-\d+)?\.json$/;

let sanitize = null;
let hooked = false, whyNot = '';

const rootOf = (user) => path.join(user.directories.backups, FOLDER);
function readJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) ?? fallback; } catch { return fallback; }
}
// 쓰다 끊겨도 반쯤 쓴 파일이 남지 않게 옆 파일에 쓰고 이름을 바꿈
function writeJson(file, value) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
    fs.renameSync(tmp, file);
}
function settingsOf(user) {
    const s = readJson(path.join(rootOf(user), 'settings.json'), {});
    const keep = Number(s.keep);
    return { enabled: s.enabled === true, keep: Number.isInteger(keep) && keep > 0 ? keep : DEFAULT_KEEP };
}
const notesOf = (user) => readJson(path.join(rootOf(user), 'notes.json'), {});
const idOf = (api, name, file) => `${api}/${name}/${file}`;

// 사용자가 보낸 api · 이름 · 사본 파일 이름이 폴더 밖을 가리키지 않는지
function checkName(api, name) {
    if (!Object.hasOwn(DIR_OF_API, api) || typeof name !== 'string' || !name) return false;
    return sanitize(name) === name;
}
function checkTarget(body) {
    const api = canonical(String(body?.api || ''));
    const name = body?.name;
    const file = String(body?.file || '');
    if (!checkName(api, name) || !SNAPSHOT_FILE.test(file)) return null;
    return { api, name, file };
}

const presetFile = (user, api, name) => path.join(user.directories[DIR_OF_API[api]], `${name}.json`);
const snapshotDir = (user, api, name) => path.join(rootOf(user), api, name);
// 오래된 것부터: 시각 숫자, 같으면 뒤 번호(글자 순으로 두면 '-1' 이 번호 없는 것보다 앞에 옴)
const orderKey = (f) => { const m = f.match(/^(\d{17})(?:-(\d+))?/); return [m[1], Number(m[2] || 0)]; };
function byAge(a, b) {
    const [sa, na] = orderKey(a), [sb, nb] = orderKey(b);
    return sa === sb ? na - nb : (sa < sb ? -1 : 1);
}
function snapshotsIn(dir) {
    try { return fs.readdirSync(dir).filter(f => SNAPSHOT_FILE.test(f)).sort(byAge); } catch { return []; }
}

// 시각 이름: 2026-12-01 10:20:30.123 → 20261201102030123(같은 밀리초에 또 남기면 -1, -2 …)
function newSnapshotName(dir) {
    const d = new Date();
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    const base = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${pad(d.getMilliseconds(), 3)}`;
    let name = `${base}.json`;
    for (let i = 1; fs.existsSync(path.join(dir, name)); i++) name = `${base}-${i}.json`;
    return name;
}

// 지금 파일을 사본으로 남김. nextText 가 주어지면(저장 요청) 그 글이 지금 파일과 같을 때 안 남김.
// 비동기로 읽고, 크기가 다르면 내용도 다르므로 크기가 같을 때만 파일을 읽어 견줌(큰 프리셋에서 저장마다 파일을 통째로 읽지 않게)
async function snapshot(user, api, name, nextText = null) {
    const src = presetFile(user, api, name);
    const st = await fsp.stat(src).catch(() => null);
    if (!st?.isFile()) return null;   // 새로 만드는 프리셋: 남길 앞 내용이 없음
    let current = null;
    const readCurrent = async () => (current ??= await fsp.readFile(src));
    if (nextText !== null && st.size === Buffer.byteLength(nextText, 'utf8') && (await readCurrent()).equals(Buffer.from(nextText, 'utf8'))) return null;
    const dir = snapshotDir(user, api, name);
    const latest = snapshotsIn(dir).at(-1);
    if (latest) {
        const last = path.join(dir, latest);
        const lst = await fsp.stat(last).catch(() => null);
        if (lst?.size === st.size && (await readCurrent()).equals(await fsp.readFile(last))) return null;
    }
    await fsp.mkdir(dir, { recursive: true });
    const file = newSnapshotName(dir);
    await fsp.copyFile(src, path.join(dir, file), fs.constants.COPYFILE_EXCL);
    return file;
}

// 개수를 넘으면 오래된 것부터 지움. 메모 붙은 사본은 지우지도 세지도 않음. spare = 방금 되돌린 사본(되돌리자마자 사라지지 않게)
// 프리셋 하나를 하루 손보면 저장이 10~20번쯤 생김(프롬프트 저장마다 파일 저장) → 며칠 전으로 돌아갈 만큼
const DEFAULT_KEEP = 30;

// 최근 keep 개보다 오래된 것은 날마다 그날의 첫 사본(그날 손대기 전 모습) 하나씩, 최근 DAILY_KEEP 일치까지 남김.
// 개수로만 자르면 프롬프트를 자주 저장하는 날 며칠 전 사본이 하루 만에 다 밀려나, 뒤늦게 알아챈 실수로 돌아갈 사본이 없었음
const DAILY_KEEP = 30;
/** plain = 오래된 것부터 줄 세운 사본 파일 이름 → 지울 것 */
function toDelete(plain, keep) {
    const older = plain.slice(0, Math.max(0, plain.length - keep));
    const dayOf = (f) => f.slice(0, 8);
    const firstOfDay = older.filter((f, i) => i === 0 || dayOf(older[i - 1]) !== dayOf(f));
    const kept = new Set(firstOfDay.slice(-DAILY_KEEP));
    return older.filter(f => !kept.has(f));
}

function prune(user, api, name, keep, spare = '') {
    if (!keep) return;
    const dir = snapshotDir(user, api, name);
    const notes = notesOf(user);
    const plain = snapshotsIn(dir).filter(f => f !== spare && !notes[idOf(api, name, f)]);
    for (const f of toDelete(plain, keep)) fs.rmSync(path.join(dir, f), { force: true });
}

// 저장 요청이 겹치면 사본 이름이 겹치지 않게 차례로
let saveChain = Promise.resolve();
async function onSave(request, isInstalled) {
    const user = request.user;
    const body = request.body;
    if (!user?.directories?.backups || !body?.preset) return;
    if (!settingsOf(user).enabled || !isInstalled(user)) return;
    const api = canonical(String(body.apiId || ''));
    const name = sanitize(String(body.name || ''));
    if (!checkName(api, name)) return;
    // 실리태번이 파일에 쓰는 글과 같은 형식(presets.js: JSON.stringify(preset, null, 4))
    const file = await snapshot(user, api, name, JSON.stringify(body.preset, null, 4));
    if (file) prune(user, api, name, settingsOf(user).keep);
}

// 지우기 요청: 실리태번의 /delete 는 파일을 바로 지워서(presets.js), 지우기 전에 지금 파일을 사본으로 남김(같은 내용의 사본이 이미 있으면 안 남김).
// 전에는 저장할 때만 남겨서, 지우기 버튼으로 지운 프리셋은 지우기 직전 모습이 어디에도 없었음. 개수 정리는 하지 않음(다음 저장이 없으니 그대로 둠)
async function onDelete(request, isInstalled) {
    const user = request.user;
    if (!user?.directories?.backups || !settingsOf(user).enabled || !isInstalled(user)) return null;
    const api = canonical(String(request.body?.apiId || ''));
    const name = sanitize(String(request.body?.name || ''));
    if (!checkName(api, name)) return null;
    return snapshot(user, api, name);
}

// 그 프리셋의 사본을 모두 지움(메모 붙은 것도, 메모도 같이). 사본을 직접 지우는 길이 없어 지워서 없는 프리셋의 사본도 계속 남았음 → 지운 개수
function deleteAll(user, api, name) {
    const dir = snapshotDir(user, api, name);
    const files = snapshotsIn(dir);
    for (const f of files) fs.rmSync(path.join(dir, f), { force: true });
    try { fs.rmdirSync(dir); } catch { /* 다른 파일이 남아 있거나 폴더가 없음 */ }
    const notesFile = path.join(rootOf(user), 'notes.json');
    const notes = readJson(notesFile, {});
    const mine = Object.keys(notes).filter(id => files.some(f => id === idOf(api, name, f)));
    if (mine.length) { for (const id of mine) delete notes[id]; writeJson(notesFile, notes); }
    return files.length;
}

// 프리셋 저장 처리기 앞에 한 겹을 끼움. 끼울 자리를 못 찾으면 사본만 쉬고 이유를 settings 응답에 실음
export async function setupPresetBackup({ load, root, putFirst, makeLayer, isPaused, isInstalled, tag }) {
    try {
        sanitize = createRequire(path.join(root, 'package.json'))('sanitize-filename');
        const router = (await load('src/endpoints/presets.js')).router;
        if (!router?.stack?.some(l => l.route?.path === '/save' && l.route.methods?.post)) throw new Error('프리셋 저장 처리기를 못 찾음');
        // 사본을 다 남긴 뒤에 원래 처리기로 넘김(원래 처리기가 파일을 덮어쓰기 전에)
        putFirst(router, makeLayer('post', '/save', (request, response, next) => {
            if (isPaused()) return next();
            const run = saveChain.then(() => onSave(request, isInstalled)).catch((e) => console.warn(`${tag} 프리셋 사본을 남기지 못함: ${e.message}`));
            saveChain = run;
            run.then(() => next());
        }));
        // 지우기 처리기 앞에도 한 겹(없는 버전이면 저장 쪽만)
        if (router.stack.some(l => l.route?.path === '/delete' && l.route.methods?.post)) {
            putFirst(router, makeLayer('post', '/delete', (request, response, next) => {
                if (isPaused()) return next();
                const run = saveChain.then(() => onDelete(request, isInstalled)).catch((e) => console.warn(`${tag} 지우기 전 프리셋 사본을 남기지 못함: ${e.message}`));
                saveChain = run;
                run.then(() => next());
            }));
        }
        hooked = true;
    } catch (e) {
        whyNot = e.message;
        console.warn(`${tag} preset_backup: 이 실리태번 버전과 안 맞아 쉼: ${e.message}`);
    }
}

function listAll(user) {
    const notes = notesOf(user);
    const out = [];
    for (const api of Object.keys(DIR_OF_API)) {
        let names = [];
        try { names = fs.readdirSync(path.join(rootOf(user), api)); } catch { continue; }
        for (const name of names) {
            const dir = snapshotDir(user, api, name);
            for (const file of snapshotsIn(dir)) {
                const st = fs.statSync(path.join(dir, file), { throwIfNoEntry: false });
                if (st) out.push({ api, name, file, size: st.size, note: notes[idOf(api, name, file)] || '' });
            }
        }
    }
    return out;
}

// 되돌리기: 지금 파일도 사본으로 남긴 뒤(되돌린 것을 다시 되돌릴 수 있게), 사본을 옆 파일로 복사하고 이름을 바꿔 한 번에 갈아 끼움
async function restore(user, { api, name, file }) {
    const from = path.join(snapshotDir(user, api, name), file);
    if (!fs.existsSync(from)) return { status: 404 };
    const saved = await snapshot(user, api, name);
    const target = presetFile(user, api, name);
    const tmp = `${target}.breeze-restore`;
    fs.copyFileSync(from, tmp);
    fs.renameSync(tmp, target);
    const text = fs.readFileSync(target);
    const same = text.equals(fs.readFileSync(from));
    if (saved) prune(user, api, name, settingsOf(user).keep, file);
    return { ok: true, same, saved, text: text.toString('utf8') };
}

// 주소 처리기 공통: 준비가 안 됐으면 503. 오류를 500 으로 답하는 감싸기(route)는 index.mjs 가 넘겨 줌
const ready = (handler) => (request, response) => {
    if (!sanitize) return response.status(503).send({ error: whyNot || 'not ready' });
    return handler(request, response);
};

// 설정: enabled · keep 을 바꾸고 지금 값을 돌려줌. hooked = 저장 처리기에 끼웠는지
function settingsRoute(request, response) {
    const user = request.user;
    const file = path.join(rootOf(user), 'settings.json');
    const s = readJson(file, {});
    const body = request.body || {};
    let changed = false;
    if (typeof body.enabled === 'boolean') { s.enabled = body.enabled; changed = true; }
    if ('keep' in body) {
        const keep = Number(body.keep);
        if (Number.isInteger(keep) && keep > 0) s.keep = keep; else delete s.keep;
        changed = true;
    }
    if (changed) writeJson(file, s);
    // canDelete: 화면이 '사본 모두 지우기' 버튼을 보일지(이 주소가 없는 옛 서버에서는 안 보이게)
    response.send({ ...settingsOf(user), hooked, why: hooked ? '' : whyNot, canDelete: true });
}

// 미리 보기: 사본 글과 지금 파일 글(화면이 둘을 견줌)
function readRoute(request, response) {
    const t = checkTarget(request.body);
    if (!t) return response.sendStatus(400);
    const from = path.join(snapshotDir(request.user, t.api, t.name), t.file);
    if (!fs.existsSync(from)) return response.sendStatus(404);
    let current = null;
    try { current = fs.readFileSync(presetFile(request.user, t.api, t.name), 'utf8'); } catch { /* 프리셋 파일이 지워짐 */ }
    response.send({ text: fs.readFileSync(from, 'utf8'), current });
}

async function restoreRoute(request, response) {
    const t = checkTarget(request.body);
    if (!t) return response.sendStatus(400);
    const out = await restore(request.user, t);
    if (out.status) return response.sendStatus(out.status);
    response.send(out);
}

// 메모: 빈 글이면 지움. 메모를 지운 사본은 다음 저장 때부터 개수 정리 대상
function noteRoute(request, response) {
    const t = checkTarget(request.body);
    if (!t) return response.sendStatus(400);
    const file = path.join(rootOf(request.user), 'notes.json');
    const notes = readJson(file, {});
    const id = idOf(t.api, t.name, t.file);
    const note = String(request.body?.note ?? '').trim().slice(0, 200);
    if (note) notes[id] = note; else delete notes[id];
    writeJson(file, notes);
    response.send({ ok: true, note });
}

function deleteRoute(request, response) {
    const api = canonical(String(request.body?.api || ''));
    const name = request.body?.name;
    if (!checkName(api, name)) return response.sendStatus(400);
    response.send({ ok: true, removed: deleteAll(request.user, api, name) });
}

export function presetBackupRoutes(router, route) {
    const guard = (handler) => route(ready(handler));
    router.post('/preset-backups/settings', guard(settingsRoute));
    router.post('/preset-backups/list', guard((request, response) => response.send({ items: listAll(request.user) })));
    router.post('/preset-backups/read', guard(readRoute));
    router.post('/preset-backups/restore', guard(restoreRoute));
    router.post('/preset-backups/note', guard(noteRoute));
    router.post('/preset-backups/delete', guard(deleteRoute));
}

// 자동 시험(patches/tests)만 쓰는 손잡이. 동작에는 안 쓰임
export const forTest = { onDelete, deleteAll, snapshot, prune, toDelete, settingsOf, byAge, setSanitize: (f) => { sanitize = f; } };
