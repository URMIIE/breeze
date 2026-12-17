// breeze의 짝 서버 플러그인.
// 실리태번 본체 파일을 디스크에서 고치지 않는다. 서버가 켜져 있는 동안 메모리에서만 처리기를 끼워 넣으므로,
// 이 폴더를 빼고 서버를 다시 켜면 아무 흔적 없이 원래대로 돌아가고 실리태번 업데이트(git pull)도 막지 않는다.
// 기능마다 끼울 자리를 못 찾으면(다른 실리태번 버전) 그 기능만 쉬고 서버 창에 한 줄 알린다.
// 켜고 끌 기능은 같은 폴더 config.json 의 "features" (없으면 전부 켬).
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

export const info = {
    id: 'breeze-server',
    name: 'Everyday Toolkit server',
    description: 'Faster startup and lists for SillyTavern, plus hooks used by the Everyday Toolkit extension. Changes nothing on disk.',
};

// 주소(file:///…)의 pathname 을 그대로 쓰면 한글 · 띄어쓰기가 %XX 로 남고 윈도우는 앞에 /C: 가 붙어 파일을 못 찾음 → fileURLToPath 로 바꿈
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.cwd();
const TAG = '[breeze]';
// 우리 주소 처리기 감싸기: 처리기가 던지거나(async 면 거절하면) 500 { error } 로 답함(화면이 이 형식을 읽음)
const route = (handler) => (req, res, next) => {
    const fail = (e) => res.status(500).send({ error: e.message });
    try { const out = handler(req, res, next); if (typeof out?.catch === 'function') out.catch(fail); } catch (e) { fail(e); }
};
// 플러그인 버전: breeze 확장 버전(manifest.json)과 따로 매김. 서버 플러그인이 바뀐 배포에서만 올림.
// 화면과 자동 업데이트가 이 값으로 새 버전을 견주고, versionOf 가 이 줄을 글자 형식으로 읽으므로 형식(const PLUGIN_VERSION = '…';)을 바꾸지 않음
const PLUGIN_VERSION = '1.2.18';
const BOOT = Date.now();
const verNum = (v) => (typeof v === 'number' ? v : String(v || '').split('.').slice(0, 3).reduce((a, n) => a * 1000 + (Number(n) || 0), 0));
// 이 줄은 새 버전의 applyUpdate 가 글자 형식으로 읽어 복사할 파일을 정함(filesOf). 형식(한 줄, 작은따옴표 파일 이름)을 바꾸지 않음
const PLUGIN_FILES = ['index.mjs', 'client-patches.mjs', 'light-has.js', 'claims-early.js', 'style-guard.mjs', 'paint-first.mjs', 'preset-backup.mjs', 'ext-update-why.mjs', 'preset-prompt.mjs', 'translate-hold.mjs', 'chat-preview.mjs', 'express-hooks.mjs', 'server-control.mjs', 'third-party-patches.mjs', 'preset-files.mjs', 'terminal-log.mjs', 'list-memo.mjs', 'package.json'];
let updatedTo = 0;
// 디스크에 있는 플러그인 파일 내용의 지문. /status 가 보내고, 화면은 새 버전으로 저절로 다시 켤 때 같은 까닭으로 두 번 켜지 않게 이 값을 키로 쓴다.
// /status 는 자주 불려서 파일마다 수정 시각 · 크기가 그대로면 지난번 지문을 다시 씀
let codeStampMemo = { key: null, hash: '' };
function codeStamp() {
    const key = PLUGIN_FILES.map(f => {
        try { const st = fs.statSync(path.join(HERE, f), { throwIfNoEntry: false }); return st ? `${st.mtimeMs}:${st.size}` : '-'; } catch { return '?'; }
    }).join('|');
    if (key === codeStampMemo.key) return codeStampMemo.hash;
    const hash = crypto.createHash('sha1');
    for (const f of PLUGIN_FILES) {
        hash.update(`${f}\0`);
        try { hash.update(fs.readFileSync(path.join(HERE, f))); } catch { hash.update('(없음)'); }
    }
    codeStampMemo = { key, hash: hash.digest('hex') };
    return codeStampMemo.hash;
}
// 새로고침 때 저절로 다시 켤지는 버전 번호로만 정함: 파일 내용이 바뀔 때마다(손으로 고치는 중에도) 켜면 새로고침할 때마다 서버가 다시 켜짐.
// 자동 업데이트가 새 버전을 이 폴더에 덮어썼으면(디스크의 버전 번호가 지금 도는 버전과 다름) 참.
// /status 마다 index.mjs 를 통째로 읽지 않게 수정 시각 · 크기가 그대로면 지난번 답을 다시 씀
let diskVersionMemo = { key: null, changed: false };
function newVersionOnDisk() {
    const file = path.join(HERE, 'index.mjs');
    let key;
    try { const st = fs.statSync(file, { throwIfNoEntry: false }); key = st ? `${st.mtimeMs}:${st.size}` : '-'; } catch { key = '?'; }
    if (key !== diskVersionMemo.key) diskVersionMemo = { key, changed: String(versionOf(file)) !== String(PLUGIN_VERSION) };
    return diskVersionMemo.changed;
}
// 이 서버가 화면의 다시 켜기로 뜬 것인지: 새 서버를 띄울 때 환경 변수를 붙임.
// 그 표시가 없던 버전이 띄운 서버도 알아보게, 입력은 끊기고(stdio 'ignore') 출력은 창에 그대로인 모양도 같이 봄(창에서 바로 켜면 입력 · 출력이 다 창)
const RESTARTED_ENV = 'BREEZE_RESTARTED';
const RESTARTED_BY_BREEZE = process.env[RESTARTED_ENV] === '1' || (!!process.stdout.isTTY && !process.stdin.isTTY);
// 안드로이드 앱이 자기 안에 든 node 로 직접 띄운 서버인지. 앱에 넣는 실행 파일은 lib….so 형식이라야 하고, 이름은 앱마다 달라 node 가 든 것을 봄. 이런 앱은 자기가 띄운 프로세스 하나만 지켜봐서,
// 새로 띄운 서버는 앱에서 끌 수 없고 앱에서 다시 시작하면 포트가 겹침 → 다시 켜기를 받아도 끄기만 하고, 켜는 건 앱에 맡김
const STOP_ONLY = /^lib\w*node\w*\.so$/.test(path.basename(process.execPath)) && (process.platform === 'android' || !!process.env.ANDROID_ROOT);
// 처리 중인 요청 수: 서버를 다시 켜면 실리태번 끄기 처리가 process.exit 로 끝나 받는 중인 답 · 저장이 그 자리에서 끊김
// → 화면이 보낸 쓰기 요청(GET · HEAD 아닌 /api/ 요청, 우리 주소 빼고)을 세어 두고 다시 켜기는 이게 0 이 될 때 함
// 끝나지 않은 요청: 주소는 다시 켜기를 기다리는 동안 화면이 무엇을 기다리는지 보여 주려고(주소 뒤 ? 이하는 뺌)
const pending = new Map();
let pendingSeq = 0;
// 실리태번의 몇몇 답 받기 요청(Claude 등)은 처음에 연결의 close 이벤트를 모두 떼고 자기 것만 달아서(socket.removeAllListeners('close')),
//   브라우저가 끊은 요청은 res 의 close 가 오지 않아 끝난 줄 모르고 며칠씩 남았음 → 셀 때 브라우저와의 연결이 이미 끊긴 요청은 뺌
function busyCount() {
    for (const [id, p] of pending) if (p.socket?.destroyed) pending.delete(id);
    return pending.size;
}
const busyList = () => { busyCount(); return [...pending.values()].map(p => ({ path: p.path, sec: Math.round((Date.now() - p.since) / 1000) })); };
function countBusy(req, res, next) {
    const url = req.url || '';
    if (req.method === 'GET' || req.method === 'HEAD' || !url.startsWith('/api/') || url.startsWith('/api/plugins/breeze-server/')) return next();
    const id = ++pendingSeq;
    pending.set(id, { path: url.split('?')[0], since: Date.now(), socket: req.socket });
    const end = () => pending.delete(id);
    res.once('finish', end);
    res.once('close', end);
    next();
}
// 일 하나를 끝날 때까지 처리 중으로 센다. breeze 주소는 위에서 빼지만, 오래 걸리며 파일을 쓰는 일(다른 앱과 맞추기)은 스스로 부른다.
// 요청이 아니라 일(promise)에 묶어, 화면을 닫아 연결이 끊겨도 일이 끝날 때까지 센다
function holdWhile(label, job) {
    const id = ++pendingSeq;
    pending.set(id, { path: label, since: Date.now(), socket: null });
    const end = () => { pending.delete(id); };
    Promise.resolve(job).then(end, end);   // 실패도 여기서 받음(.finally 는 실패를 다시 던져, 받을 곳 없는 실패로 서버가 꺼졌음)
}

// 업데이트: 확장을 업데이트해도 실리태번 plugins 폴더의 이 사본은 그대로라, 새 기능을 쓰려면 사람이 다시 복사해야 했음.
// 확장 폴더들 안의 server-plugin/breeze-server 중 버전이 가장 높은 것을 찾아 이 폴더를 덮어씀(지금 도는 코드는 그대로, 서버를 다시 켜면 새 버전).
// 버전이 같거나 낮으면 손대지 않음(사용자 폴더가 여럿이고 옛 확장이 남아 있어도 내려가지 않게). 설정(config.json) · 아이콘은 건드리지 않음.
// 설정 창의 '지금 업데이트'(POST /update) 또는 '자동 업데이트'(config.json autoUpdate)
function versionOf(file) {
    // 예전 형식(숫자 3 · 4)도 읽음: 숫자는 버전 형식(1.2.0)보다 늘 낮게 견줘짐
    try { const m = fs.readFileSync(file, 'utf8').match(/const PLUGIN_VERSION = (?:'([\d.]+)'|(\d+));/); return m ? (m[1] || Number(m[2])) : 0; } catch { return 0; }
}
function pluginCopies() {
    const roots = [];
    const dataRoot = globalThis.DATA_ROOT || path.join(ROOT, 'data');
    try { for (const u of fs.readdirSync(dataRoot, { withFileTypes: true })) if (u.isDirectory() && !u.name.startsWith('_')) roots.push(path.join(dataRoot, u.name, 'extensions')); } catch { /* 자료 폴더 못 읽음 */ }
    roots.push(path.join(ROOT, 'public', 'scripts', 'extensions', 'third-party'));
    const out = [];
    for (const r of roots) {
        let names;
        try { names = fs.readdirSync(r); } catch { continue; }
        for (const n of names) { const dir = path.join(r, n, 'server-plugin', 'breeze-server'); if (fs.existsSync(path.join(dir, 'index.mjs'))) out.push(dir); }
    }
    return out;
}
const hereDir = () => fs.realpathSync(HERE);
function newestCopy() {
    const here = hereDir();
    let best = null, bestVersion = verNum(updatedTo) > verNum(PLUGIN_VERSION) ? updatedTo : PLUGIN_VERSION;
    for (const dir of pluginCopies()) {
        let real; try { real = fs.realpathSync(dir); } catch { continue; }
        if (real === here) continue;
        const v = versionOf(path.join(dir, 'index.mjs'));
        if (verNum(v) > verNum(bestVersion)) { best = dir; bestVersion = v; }
    }
    return best ? { dir: best, version: bestVersion } : null;
}
// 새 버전이 가진 파일 목록: 그 버전의 index.mjs 에 적힌 PLUGIN_FILES 를 읽는다. 지금 도는 버전의 목록으로 복사하면
// 새 버전에서 늘어난 파일이 빠져, 다시 켤 때 그 파일을 못 찾아 플러그인 전체가 안 뜸. 못 읽으면 지금 버전의 목록
function filesOf(dir) {
    try {
        const m = fs.readFileSync(path.join(dir, 'index.mjs'), 'utf8').match(/const PLUGIN_FILES = \[([^\]]*)\]/);
        const list = m ? [...m[1].matchAll(/'([\w.-]+)'/g)].map(x => x[1]) : [];
        return list.includes('index.mjs') ? list : PLUGIN_FILES;
    } catch { return PLUGIN_FILES; }
}
function applyUpdate() {
    const found = newestCopy();
    if (!found) return 0;
    const here = hereDir();
    for (const f of filesOf(found.dir)) { const src = path.join(found.dir, f); if (fs.existsSync(src)) fs.copyFileSync(src, path.join(here, f)); }
    updatedTo = found.version;
    console.log(`${TAG} 서버 플러그인을 ${found.version} 버전으로 바꿔 두었어요. 실리태번 서버를 다시 켜면 적용돼요.`);
    return found.version;
}
function readConfig() { try { return JSON.parse(fs.readFileSync(path.join(HERE, 'config.json'), 'utf8')) || {}; } catch { return {}; } }
function writeConfig(json) { fs.writeFileSync(path.join(HERE, 'config.json'), `${JSON.stringify(json, null, 2)}\n`); }
function updateInfo(cfg = readConfig()) {
    let available = 0;
    try { available = newestCopy()?.version || 0; } catch { /* 못 찾음 */ }
    return { plugin: PLUGIN_VERSION, updated: updatedTo, available, autoUpdate: cfg.autoUpdate === true };
}

// 나눠 둔 파일(chat-preview · express-hooks · server-control · third-party-patches)은 정적 import 하지 않음:
// 1.2.11 이하 버전의 업데이트는 자기 버전의 PLUGIN_FILES 만 복사해서, 그 버전에서 올라오면 이 index.mjs 만 새것이고 나눠 둔 파일은 없음
// → 정적 import 면 플러그인 전체가 안 뜸. 읽기 전에 빠진 파일을 같은 버전의 확장 폴더 사본에서 채우고(있는 파일은 건드리지 않음),
// 그래도 못 읽으면 서버 창에 한 줄 알리고 그 파일이 맡은 기능만 쉼
function fillMissingFiles() {
    const here = hereDir();
    const missing = PLUGIN_FILES.filter(f => !fs.existsSync(path.join(here, f)));
    if (!missing.length) return;
    const from = pluginCopies().find(dir => {
        try { return fs.realpathSync(dir) !== here && String(versionOf(path.join(dir, 'index.mjs'))) === String(PLUGIN_VERSION); } catch { return false; }
    });
    if (!from) { console.warn(`${TAG} 업데이트 때 빠진 파일(${missing.join(', ')})을 채울 같은 버전 사본을 못 찾았어요.`); return; }
    const filled = missing.filter(f => fs.existsSync(path.join(from, f)));
    for (const f of filled) fs.copyFileSync(path.join(from, f), path.join(here, f));
    if (filled.length) console.log(`${TAG} 업데이트 때 빠진 파일(${filled.join(', ')})을 채웠어요.`);
}
try { fillMissingFiles(); } catch (e) { console.warn(`${TAG} 빠진 파일 채우기 실패: ${e.message}`); }
const optionalModule = (file) => import(`./${file}`).catch((e) => { console.warn(`${TAG} ${file} 을 못 읽어 그 기능은 쉼: ${e.message}`); return null; });
const chatPreview = await optionalModule('chat-preview.mjs');
const expressHooks = await optionalModule('express-hooks.mjs');
const serverControl = await optionalModule('server-control.mjs');
const listMemo = await optionalModule('list-memo.mjs');   // 테마 이름표, 봇 목록 기억. 없으면 예전처럼 전부 읽음
const FEATURES = ['lazy_load', 'folder_cache', 'theme_cache', 'character_cache', 'chat_cache', 'no_local_compression', 'regex_hook', 'tab_icon', 'loading_screen', 'light_chat_open', 'early_message_frames', 'near_message_frames', 'settings_once', 'light_has', 'paint_first', 'own_reasoning', 'own_extensions', 'own_splash', 'translate_hold', 'preset_files', 'claims_early', 'format_hooks', 'extension_later'];
/** 기능 → 'on' | 'off' | 'mismatch: 까닭' | 'same: 까닭'(다른 쪽이 같은 일을 이미 해서 쉼, 까닭은 화면에 그대로 보이는 글) */
const status = {};
// 잠시 끔: breeze 설정 창의 '전부 잠시 끄기'가 켜고 끔. 켜져 있으면 가로챈 요청을 전부 원래 처리기로 넘기고 파일도 원본 그대로 보냄
// (서버를 다시 켜지 않아도, 화면을 새로고침하면 원본을 받아 감). 화면이 따로 부르는 우리 주소(/status · /chat-peek 등)는 그대로 답함
let paused = readConfig().paused === true;
const undo = [];   // 서버를 끌 때 되돌릴 일
let translateHold = null;   // 번역 이어 받기(translate-hold.mjs). 못 불러왔으면 null
let terminalLog = null;     // 터미널 기록 창(terminal-log.mjs). 못 불러왔으면 null

// 다른 기능이 쓰는 받침(연결 지점 · 로딩 화면 파일 읽기)은 설정과 상관없이 늘 켬: 화면에 줄이 없어 꺼 둔 채로 남으면 켤 길이 없음
// translate_hold 는 번역기 설정 창의 '번역 이어 받기'가 켜고 끈다(표시 칸을 실은 요청만 맡으므로 서버 쪽은 늘 켜 둠)
// claims_early 는 자리 장부(겹침 감지)가 쓰는 받침이라 늘 켬
// format_hooks 는 메시지별 정규식 유지가 쓰는 받침이라 늘 켬
// extension_later 는 화면 쪽 '확장 나중에 켜기'가 켜고 끔(서버를 다시 켜지 않아도 되게). 서버 쪽은 늘 켜 두고, 꺼져 있으면 시간만 적음
const ALWAYS_ON = new Set(['regex_hook', 'loading_screen', 'translate_hold', 'claims_early', 'format_hooks', 'extension_later']);
// cfg: 이미 읽은 config.json(여러 기능을 한 번에 볼 때 파일을 한 번만 읽게)
// character_cache 는 config.json 에 적힌 값이 없으면 실리태번 config.yaml 의 얕은 봇 목록 값을 따름(켜고 끄면 그 값도 같이 바꿈)
const ST_CONFIG = path.resolve(globalThis.COMMAND_LINE_ARGS?.configPath || path.join(ROOT, 'config.yaml'));
// config.yaml 은 /status 마다 다시 읽지 않고 수정 시각이 바뀔 때만 읽음
let lazyYaml = { at: null, on: false };
function lazyCharactersInYaml() {
    const at = fs.statSync(ST_CONFIG, { throwIfNoEntry: false })?.mtimeMs ?? 0;
    if (at !== lazyYaml.at) lazyYaml = { at, on: listMemo?.readLazyCharacters(ST_CONFIG) === true };
    return lazyYaml.on;
}
const wanted = (name, cfg = readConfig()) => ALWAYS_ON.has(name)
    || ((cfg.features || {})[name] ?? (name === 'character_cache' ? lazyCharactersInYaml() : true)) !== false;
const wantedAll = (cfg = readConfig()) => Object.fromEntries(FEATURES.map(f => [f, wanted(f, cfg)]));
function rest(name, why) { status[name] = `mismatch: ${why}`; console.warn(`${TAG} ${name}: 이 실리태번 버전과 안 맞아 쉼: ${why}`); }
function same(name, why) { status[name] = `same: ${why}`; console.warn(`${TAG} ${name}: 다른 쪽이 같은 일을 해서 쉼: ${why}`); }
const resting = (name) => String(status[name]).startsWith('same');
// 서버를 다시 켜지 않아도 켜고 끄기가 바로 듣는 기능은 지금 상태를 켜 둔 값대로(준비에 실패해 쉬는 것은 그대로)
const LIVE = ['preset_files'];
function liveStatus(cfg) { for (const f of LIVE) if (status[f] === 'on' || status[f] === 'off') status[f] = wanted(f, cfg) ? 'on' : 'off'; }

// 같은 주소를 맡은 다른 처리기: 실리태번 처리기는 주소마다 하나라, 같은 주소 POST 처리기가 둘 넘게 있으면 다른 플러그인이 끼운 것.
// 끼우기 전에 이미 있으면 그 기능은 끼우지 않고 쉼(routeTaken). 플러그인은 서버를 켤 때 차례로 불려 우리보다 늦게 끼우는 쪽도 있어서,
// 끼운 뒤의 처리기 목록을 적어 두었다가 화면이 처음 /status 를 물을 때 새로 생긴 처리기가 있는지 한 번 더 봄(checkRoutes)
const postLayers = (router, p) => (router?.stack || []).filter(l => l.route?.path === p && l.route.methods?.post);
const routeTaken = (router, p) => postLayers(router, p).length > 1;
const routeWatch = [];   // { router, p, known: Set(처리기), names, why }
function watchRoute(router, p, names, why) { routeWatch.push({ router, p, known: new Set(postLayers(router, p)), names, why }); }
let routesChecked = false;
function checkRoutes() {
    if (routesChecked) return;
    routesChecked = true;
    for (const w of routeWatch) {
        if (!postLayers(w.router, w.p).some(l => !w.known.has(l))) continue;
        for (const name of w.names) if (status[name] === 'on') same(name, w.why);
    }
}
const SETTINGS_TAKEN = '다른 서버 플러그인이 이미 실리태번 설정 불러오기를 맡고 있어요';

const load = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);

// ───────── 처리기 한 겹 만들기 ─────────
// 실리태번이 플러그인에게 준 라우터에 잠깐 등록했다 꺼내 쓴다(익스프레스를 따로 불러오지 않아도 되게).
let scratch = null;
function makeLayer(method, routePath, handler) {
    if (method) scratch[method](routePath, handler); else scratch.use(handler);
    return scratch.stack.pop();
}
function putFirst(router, layer) {
    router.stack.unshift(layer);
    undo.push(() => { const i = router.stack.indexOf(layer); if (i >= 0) router.stack.splice(i, 1); });
}

// 바뀌지 않은 폴더 알아보기: 파일 이름 · 수정 시각 · 크기를 이어 붙인 글
function folderStamp(dir, ext = '.json') {
    let out = '';
    let names;
    try { names = fs.readdirSync(dir); } catch { return '(없음)'; }
    for (const name of names.sort()) {
        if (ext && path.extname(name).toLowerCase() !== ext) continue;
        const st = fs.statSync(path.join(dir, name), { throwIfNoEntry: false });
        out += `${name}\t${st ? `${st.mtimeMs}\t${st.size}` : '?'}\n`;
    }
    return out;
}

// ───────── 설정 묶음: 바뀌지 않은 폴더는 다시 안 읽기 + 프리셋 · 테마는 쓸 때만 ─────────
// 실리태번은 켤 때마다(그리고 여러 확장이 따로) 설정 묶음을 통째로 받는데, 그때마다 프리셋 · 테마 등 폴더 열몇 개의 파일을 전부 다시 읽는다.
// 폴더마다 내용이 그대로면 지난번에 만든 그 폴더 몫 글을 다시 쓰고, 화면이 청하면(lazy…) 지금 쓰는 프리셋 · 테마만 내용째 보낸다.
const PRESET_DIRS = [   // [폴더, 내용 키, 이름 키]
    ['koboldAI_Settings', 'koboldai_settings', 'koboldai_setting_names'],
    ['novelAI_Settings', 'novelai_settings', 'novelai_setting_names'],
    ['openAI_Settings', 'openai_settings', 'openai_setting_names'],
    ['textGen_Settings', 'textgenerationwebui_presets', 'textgenerationwebui_preset_names'],
];
const PARSED_DIRS = [   // [폴더, 키]
    ['themes', 'themes'], ['movingUI', 'movingUIPresets'], ['quickreplies', 'quickReplyPresets'],
    ['instruct', 'instruct'], ['context', 'context'], ['sysprompt', 'sysprompt'], ['reasoning', 'reasoning'],
];
const KNOWN_DIRS = new Set([...PRESET_DIRS.map(x => x[0]), ...PARSED_DIRS.map(x => x[0]), 'worlds', 'root']);
const KNOWN_KEYS = new Set(['settings', 'world_names', ...PRESET_DIRS.flatMap(x => [x[1], x[2]]), ...PARSED_DIRS.map(x => x[1])]);

// 원래 처리기를 빈 폴더로 한 번 돌려서: 우리가 모르는 폴더를 읽는지 · 모르는 목록 칸이 생겼는지 확인하고, 폴더와 상관없는 나머지 칸을 얻는다.
function probeSettingsHandler(original) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'etk-probe-'));
    try {
        const empty = path.join(tmp, 'empty');
        fs.mkdirSync(empty);
        fs.writeFileSync(path.join(tmp, 'settings.json'), '{}');
        const touched = new Set();
        const directories = new Proxy({}, { get: (_t, key) => { touched.add(String(key)); return key === 'root' ? tmp : empty; } });
        let sent;
        const response = { send: (v) => { sent = v; return response; }, sendStatus: () => response, type: () => response, status: () => response, set: () => response, setHeader: () => response };
        original({ user: { directories, profile: { handle: 'probe' } }, body: {} }, response);
        if (typeof sent === 'string') sent = JSON.parse(sent);
        if (!sent || typeof sent !== 'object') return { why: '설정 응답 꼴이 다름' };
        const unknownDir = [...touched].find(k => !KNOWN_DIRS.has(k));
        if (unknownDir) return { why: `모르는 폴더를 읽음(${unknownDir})` };
        for (const k of KNOWN_KEYS) if (!(k in sent)) return { why: `응답에 ${k} 칸이 없음` };
        const rest = {};
        for (const [k, v] of Object.entries(sent)) {
            if (KNOWN_KEYS.has(k)) continue;
            if (Array.isArray(v)) return { why: `모르는 목록 칸(${k})` };
            rest[k] = v;
        }
        return { rest };
    } catch (e) {
        return { why: `확인 중 오류(${e.message})` };
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

// breeze 확장이 그 사용자 확장 폴더나 전역 확장 폴더에 아직 있는지(폴더 이름은 사람마다 달라 로딩 화면 기능 파일로 알아봄).
// 확장을 지웠는데 남은 로딩 화면 파일 때문에 로딩 화면이 계속 바뀌어 있지 않게
// 로딩 화면 · 프리셋 저장 요청마다 불려서, 확장 폴더들의 수정 시각(폴더를 넣거나 빼면 바뀜)이 그대로면 지난번 답을 다시 씀
const installedMemo = new Map();   // 확장 폴더들 → { stamp, on }
const INSTALLED_MEMO_MAX = 16;
function breezeInstalled(user) {
    const roots = [user?.directories?.extensions, path.join(ROOT, 'public', 'scripts', 'extensions', 'third-party')].filter(Boolean);
    const key = roots.join('|');
    const stamp = roots.map(root => { try { return String(fs.statSync(root).mtimeMs); } catch { return '-'; } }).join('|');
    const hit = installedMemo.get(key);
    if (hit && hit.stamp === stamp) return hit.on;
    const on = scanInstalled(roots);
    installedMemo.delete(key);
    installedMemo.set(key, { stamp, on });
    if (installedMemo.size > INSTALLED_MEMO_MAX) installedMemo.delete(installedMemo.keys().next().value);
    return on;
}
function scanInstalled(roots) {
    for (const root of roots) {
        let names = [];
        try { names = fs.readdirSync(root); } catch { continue; }
        if (names.some(n => fs.existsSync(path.join(root, n, 'features', 'loading_screen.js')) && fs.existsSync(path.join(root, n, 'manifest.json')))) return true;
    }
    return false;
}

// 폴더 몫 글 기억. 키에 지금 프리셋 · 테마 이름이 들어가 바꿀 때마다 늘어서, 이 수를 넘으면 가장 오래 안 쓴 것부터 뺌
const partMemo = new Map();
const PART_MEMO_MAX = 64;
function part(key, stamp, build) {
    const hit = partMemo.get(key);
    if (hit) partMemo.delete(key);
    if (hit && hit.stamp === stamp) { partMemo.set(key, hit); return hit.json; }
    const json = build();
    partMemo.set(key, { stamp, json });
    while (partMemo.size > PART_MEMO_MAX) partMemo.delete(partMemo.keys().next().value);
    return json;
}

// 프리셋 폴더: 실리태번과 같은 순서 · 같은 건너뛰기(JSON 이 아닌 파일은 뺌). 내용은 글 그대로, 이름은 확장자 뺀 것
function readPresets(dir) {
    const contents = [], names = [];
    for (const file of fs.readdirSync(dir).sort((a, b) => a.localeCompare(b)).filter(x => path.parse(x).ext == '.json')) {
        try {
            const text = fs.readFileSync(path.join(dir, file), 'utf8');
            JSON.parse(text);
            contents.push(text);
            names.push(file.replace(/\.[^/.]+$/, ''));
        } catch { /* 실리태번도 건너뜀 */ }
    }
    return { contents, names };
}
function readParsed(dir) {
    const out = [];
    for (const file of fs.readdirSync(dir).filter(x => path.parse(x).ext == '.json').sort()) {
        try { out.push({ file, data: JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8')) }); } catch { /* 건너뜀 */ }
    }
    return out;
}

function settingsBody(request, restJson, lazyOk) {
    const d = request.user.directories;
    const who = request.user.profile?.handle ?? '';
    const settings = fs.readFileSync(path.join(d.root, 'settings.json'), 'utf8');
    const lazyThemes = lazyOk && !!request.body?.lazyThemes;
    const lazyPresets = lazyOk && !!request.body?.lazyPresets;
    let current = null;
    if (lazyThemes || lazyPresets) { try { const s = JSON.parse(settings); current = { theme: s?.power_user?.theme ?? null, preset: s?.oai_settings?.preset_settings_openai ?? null }; } catch { current = {}; } }

    const pieces = [`"settings":${JSON.stringify(settings)}`];
    for (const [dirKey, contentsKey, namesKey] of PRESET_DIRS) {
        const lazy = lazyPresets && dirKey === 'openAI_Settings';
        pieces.push(part(`${who}|${contentsKey}|${lazy ? `lazy:${current.preset}` : 'full'}`, folderStamp(d[dirKey]), () => {
            const { contents, names } = readPresets(d[dirKey]);
            // 번호가 어긋나지 않게 목록 · 순서는 그대로 두고, 지금 프리셋이 아닌 것만 표시로 바꿈
            const list = lazy ? contents.map((c, i) => (names[i] === current.preset ? c : '{"__lazyPreset":true}')) : contents;
            return `"${contentsKey}":${JSON.stringify(list)},"${namesKey}":${JSON.stringify(names)}`;
        }));
    }
    pieces.push(part(`${who}|world_names`, folderStamp(d.worlds), () => `"world_names":${JSON.stringify(
        fs.readdirSync(d.worlds).filter(f => path.extname(f).toLowerCase() === '.json').sort((a, b) => a.localeCompare(b)).map(f => path.parse(f).name))}`));
    for (const [dirKey, key] of PARSED_DIRS) {
        const lazy = lazyThemes && dirKey === 'themes';
        // 지금 테마만 내용째 보낼 땐 파일마다 기억한 이름표로: 테마를 바꾸거나 하나 저장해도 전부 다시 열지 않음
        if (lazy && listMemo && status.theme_cache === 'on') { pieces.push(`"${key}":${JSON.stringify(listMemo.lazyThemeList(d[dirKey], current.theme))}`); continue; }
        pieces.push(part(`${who}|${key}|${lazy ? `lazy:${current.theme}` : 'full'}`, folderStamp(d[dirKey]), () => {
            const items = readParsed(d[dirKey]);
            const list = lazy ? items.map(x => (x.data?.name === current.theme ? x.data : { name: x.data?.name, __lazyFile: x.file })) : items.map(x => x.data);
            return `"${key}":${JSON.stringify(list)}`;
        }));
    }
    if (restJson) pieces.push(restJson);
    return `{${pieces.join(',')}}`;
}

async function setupSettings() {
    const cache = wanted('folder_cache'), lazy = wanted('lazy_load'), themeMemo = wanted('theme_cache');
    status.folder_cache = cache ? 'on' : 'off';
    status.lazy_load = lazy ? 'on' : 'off';
    status.theme_cache = themeMemo ? 'on' : 'off';
    if (themeMemo && !listMemo) rest('theme_cache', 'list-memo.mjs 를 못 읽음');
    else if (themeMemo && !lazy) same('theme_cache', '프리셋과 테마를 쓸 때만 불러오기가 꺼져 있어 할 일이 없어요');
    if (!cache && !lazy) return;
    const memoOn = () => status.theme_cache === 'on';
    const both = (why) => { if (cache) rest('folder_cache', why); if (lazy) rest('lazy_load', why); if (memoOn()) rest('theme_cache', why); };
    let settingsRouter, themesRouter;
    try { settingsRouter = (await load('src/endpoints/settings.js')).router; themesRouter = (await load('src/endpoints/themes.js')).router; } catch (e) { return both(`본체 모듈을 못 읽음(${e.message})`); }
    const original = settingsRouter?.stack?.find(l => l.route?.path === '/get' && l.route.methods?.post)?.route?.stack?.[0]?.handle;
    if (typeof original !== 'function') return both('설정 읽기 처리기를 못 찾음');
    const bothSame = (why) => { if (cache) same('folder_cache', why); if (lazy) same('lazy_load', why); if (memoOn()) same('theme_cache', why); };
    if (settingsRouter.stack.some(l => l.route?.path === '/get-preset')) return bothSame('다른 쪽이 이미 프리셋을 쓸 때만 불러오게 바꿔 두었어요');
    if (routeTaken(settingsRouter, '/get')) return bothSame(SETTINGS_TAKEN);
    const probe = probeSettingsHandler(original);
    if (probe.why) return both(probe.why);
    const restJson = JSON.stringify(probe.rest).slice(1, -1);

    putFirst(settingsRouter, makeLayer('post', '/get', (request, response, next) => {
        // 켜 둔 일이 모두 다른 쪽에 맡겨졌으면 원래 처리기로
        if (paused || ((!cache || resting('folder_cache')) && (!lazy || resting('lazy_load')))) return next();
        // 폴더 기억을 껐으면 화면이 ‘쓸 때만’을 청한 요청만 맡고, 나머지는 원래 처리기로
        if (!cache && !(request.body?.lazyThemes || request.body?.lazyPresets)) return next();
        let body;
        try {
            if (!cache) partMemo.clear();
            if (status.theme_cache !== 'on') listMemo?.forgetThemes();
            body = settingsBody(request, restJson, status.lazy_load === 'on');   // 화면 쪽 조각이 안 맞아 쉬게 됐으면 전부 내용째
        } catch (e) {
            console.warn(`${TAG} 설정 묶음을 만들지 못해 원래 처리기로 넘김: ${e.message}`);
            return next();
        }
        response.type('application/json').send(body);
    }));
    watchRoute(settingsRouter, '/get', ['folder_cache', 'lazy_load', 'theme_cache'], SETTINGS_TAKEN);
    if (!lazy) return;
    putFirst(settingsRouter, makeLayer('post', '/get-preset', (request, response) => {
        const name = request.body?.name;
        if (typeof name !== 'string' || !name || /[\\/]|\.\./.test(name)) return response.sendStatus(400);
        const file = path.join(request.user.directories.openAI_Settings, `${name}.json`);
        if (!fs.existsSync(file)) return response.sendStatus(404);
        response.type('application/json').send(fs.readFileSync(file, 'utf8'));
    }));
    putFirst(themesRouter, makeLayer('post', '/get', (request, response) => {
        const name = path.basename(String(request.body?.file || ''));
        if (!name || path.extname(name) !== '.json') return response.sendStatus(400);
        const file = path.join(request.user.directories.themes, name);
        if (!fs.existsSync(file)) return response.sendStatus(404);
        response.type('application/json').send(fs.readFileSync(file, 'utf8'));
    }));
}

// 봇 목록 기억(character_cache): 얕은 목록(실리태번 config.yaml 의 lazyLoadCharacters)일 때 캐릭터 카드와 채팅 파일이 그대로면
// 지난번 목록을 다시 씀(list-memo.mjs). 내용째 목록은 수십~수백 MB 라 기억하지 않음. 이 기능을 켜고 끄면 config.yaml 의 그 값도 같이 바꿈(POST /features)
const CHARACTERS_TAKEN = '다른 서버 플러그인이 이미 봇 목록 불러오기를 맡고 있어요';
async function setupCharacters() {
    const on = wanted('character_cache');
    status.character_cache = on ? 'on' : 'off';
    if (!on) return;
    if (!listMemo) return rest('character_cache', 'list-memo.mjs 를 못 읽음');
    let charactersRouter, shallow;
    try {
        charactersRouter = (await load('src/endpoints/characters.js')).router;
        shallow = !!(await load('src/util.js')).getConfigValue('performance.lazyLoadCharacters', false, 'boolean');
    } catch (e) { return rest('character_cache', `본체 모듈을 못 읽음(${e.message})`); }
    if (!shallow) return same('character_cache', '실리태번 config.yaml 의 lazyLoadCharacters 가 꺼져 있어요. 이 기능을 다시 켜고 서버를 다시 켜면 돼요');
    // 주소에 처리기가 하나일 때만(앞에 미들웨어가 끼면 그걸 원래 처리기로 잘못 잡음)
    const allRoute = charactersRouter?.stack?.find(l => l.route?.path === '/all' && l.route.methods?.post)?.route;
    const original = allRoute?.stack?.length === 1 ? allRoute.stack[0].handle : null;
    if (typeof original !== 'function') return rest('character_cache', '봇 목록 처리기를 못 찾았거나 처리기가 여럿이에요');
    if (routeTaken(charactersRouter, '/all')) return same('character_cache', CHARACTERS_TAKEN);
    // 우리보다 늦게 켜진 플러그인이 같은 주소를 맡으면 요청 때 알아채고 비킴
    let known = null;
    putFirst(charactersRouter, makeLayer('post', '/all', async (request, response, next) => {
        if (known && !resting('character_cache') && postLayers(charactersRouter, '/all').some(l => !known.has(l))) same('character_cache', CHARACTERS_TAKEN);
        if (paused || status.character_cache !== 'on') return next();
        let out;
        try { out = await listMemo.charactersList(original, request); } catch (e) {
            console.warn(`${TAG} 봇 목록 기억 실패, 원래 처리기로 넘김: ${e.message}`);
            return next();
        }
        if (out.passed) return next();
        if (out.json !== undefined) return response.type('application/json').send(out.json);
        return out.body === undefined ? response.sendStatus(out.code) : response.status(out.code).send(out.body);
    }));
    known = new Set(postLayers(charactersRouter, '/all'));
}

export async function init(router) {
    scratch = router;
    if (readConfig().autoUpdate === true) { try { applyUpdate(); } catch (e) { console.warn(`${TAG} 플러그인 자동 업데이트 실패: ${e.message}`); } }
    for (const f of FEATURES) status[f] = 'off';
    try { await setupSettings(); } catch (e) { console.warn(`${TAG} 설정 묶음 준비 실패: ${e.message}`); }
    try { await setupCharacters(); } catch (e) { console.warn(`${TAG} 봇 목록 기억 준비 실패: ${e.message}`); }
    try { if (!chatPreview) throw new Error('chat-preview.mjs 를 못 읽음'); await chatPreview.setupChats({ load, putFirst, makeLayer, wanted, status, rest, same, resting, routeTaken, watchRoute, isPaused: () => paused, tag: TAG }); } catch (e) { console.warn(`${TAG} 채팅 목록 준비 실패: ${e.message}`); }
    // 프리셋 사본 · 업데이트 실패 까닭은 따로 둔 파일: 그 파일이 빠진 설치여도 나머지 기능은 돌게 불러오다 실패하면 그 일만 쉼
    try {
        const backup = await import('./preset-backup.mjs');
        await backup.setupPresetBackup({ load, root: ROOT, putFirst, makeLayer, isPaused: () => paused, isInstalled: breezeInstalled, tag: TAG });
        backup.presetBackupRoutes(router, route);
    } catch (e) { console.warn(`${TAG} 프리셋 사본 준비 실패: ${e.message}`); }
    try { (await import('./ext-update-why.mjs')).extUpdateWhyRoutes(router, ROOT, route); } catch (e) { console.warn(`${TAG} 업데이트 실패 까닭 찾기 준비 실패: ${e.message}`); }
    try { await (await import('./preset-prompt.mjs')).presetPromptRoutes(router, { load, root: ROOT, route }); } catch (e) { console.warn(`${TAG} 프리셋 프롬프트 하나만 저장 준비 실패: ${e.message}`); }
    // 프리셋 이름 바꾸기와 휴지통: 서버 플러그인 화면에서 끄면 그 주소들이 거절한다(요청마다 config 를 보므로 서버를 다시 켜지 않아도 바로)
    try { (await import('./preset-files.mjs')).presetFilesRoutes(router, { root: ROOT, route, holdWhile, isPaused: () => paused, isOff: () => !wanted('preset_files') }); status.preset_files = 'on'; } catch (e) { rest('preset_files', e.message); }
    // 터미널 기록 창: 서버 창 줄 모으기와 기록 파일 읽기. 따로 둔 파일이라 빠진 설치여도 나머지는 돎
    try { terminalLog = await import('./terminal-log.mjs'); terminalLog.startCapture(); terminalLog.terminalLogRoutes(router, { route, isPaused: () => paused }); } catch (e) { console.warn(`${TAG} 터미널 기록 준비 실패: ${e.message}`); }
    // 번역 이어 받기: 따로 둔 파일이라 빠진 설치여도 나머지는 돎. 끼울 자리를 못 찾으면 이 기능만 쉼
    try {
        translateHold = await import('./translate-hold.mjs');
        translateHold.translateHoldRoutes(router, route);
        await translateHold.setupTranslateHold({ load, putFirst, makeLayer, isPaused: () => paused, tag: TAG });
        status.translate_hold = 'on';
    } catch (e) { rest('translate_hold', e.message); }

    let appDone = false;
    const withApp = (app) => {
        if (appDone || !app?._router?.stack) return;
        appDone = true;
        try { if (!expressHooks) throw new Error('express-hooks.mjs 를 못 읽음'); expressHooks.setupApp(app, { makeLayer, countBusy, undo, wanted, isPaused: () => paused, breezeInstalled, here: HERE, root: ROOT, status, rest, same, tag: TAG }); } catch (e) { console.warn(`${TAG} 앱 단계 준비 실패: ${e.message}`); }
        const on = FEATURES.filter(f => status[f] === 'on');
        console.log(`${TAG} 켜진 기능: ${on.join(', ') || '없음'}`);
    };
    // 서버가 듣기 시작한 뒤에야 찾을 수 있어 잠깐씩 다시 봄(최대 1분)
    const FIND_APP_EVERY_MS = 500, FIND_APP_TRIES = 120;
    let tries = 0;
    const timer = setInterval(() => { withApp(expressHooks?.findApp()); if (appDone || ++tries > FIND_APP_TRIES) clearInterval(timer); }, FIND_APP_EVERY_MS);
    timer.unref?.();
    undo.push(() => clearInterval(timer));

    // 모든 프리셋의 정규식만(breeze의 프리셋 모양 유지 · 미리보기가 씀): 프리셋 전체를 하나씩 받지 않게. 폴더가 그대로면 지난번 것
    router.post('/preset-regex', route((request, response) => {
        const dir = request.user.directories.openAI_Settings;
        const json = part(`${request.user.profile?.handle ?? ''}|preset-regex`, folderStamp(dir), () => {
            const { contents, names } = readPresets(dir);
            const out = {};
            names.forEach((n, i) => { try { const r = JSON.parse(contents[i])?.extensions?.regex_scripts; out[n] = Array.isArray(r) ? r : []; } catch { out[n] = []; } });
            return JSON.stringify(out);
        });
        response.type('application/json').send(json);
    }));

    // 채팅 파일 관리 창의 펼쳐 보기: chat-preview.mjs
    chatPreview?.chatPeekRoutes(router, route);

    // breeze가 상태를 물어보는 주소. 여기까지 온 첫 요청으로도 앱을 찾음
    // wanted = config.json 에 적힌 켜짐(다음에 서버를 켤 때 쓸 값, ALWAYS_ON 기능은 적힌 값과 상관없이 늘 참). 지금 상태(features)와 다르면 서버를 다시 켜야 바뀜
    // codeChanged: 디스크의 플러그인 버전이 지금 도는 버전과 다른지(화면이 새로고침 때 서버를 저절로 다시 켤지 정함), codeStamp: 디스크 파일 지문, busy: 처리 중인 요청 수
    // canShutdown: POST /shutdown 이 있는 버전, restartedByBreeze: 이 서버가 다시 켜기로 뜬 것(켰던 창에서 Ctrl+C 로 안 꺼짐, 화면이 안내 한 줄)
    // stopOnly: 다시 켜기를 받아도 끄기만 하는 서버. 이때 codeChanged 는 늘 거짓(저절로 다시 켜기를 모르고 시키는 예전 화면이 서버를 꺼 버리지 않게)
    router.get('/status', (req, res) => {
        withApp(req.app);
        const disk = codeStamp();
        const cfg = readConfig();
        liveStatus(cfg);
        checkRoutes();
        res.send({ version: 2, ...updateInfo(cfg), features: status, patchUrls: expressHooks?.patchUrls?.() || {}, wanted: wantedAll(cfg), paused, boot: BOOT, codeChanged: !STOP_ONLY && newVersionOnDisk(), codeStamp: disk, busy: busyCount(), busyList: busyList(), canShutdown: true, restartedByBreeze: RESTARTED_BY_BREEZE, stopOnly: STOP_ONLY });
    });
    // 월드인포 폴더 화면: 월드인포마다 항목 수 · 켜진 수 · 상시 수 · 수정 시각(화면 쪽이 토큰 수를 다시 셀지 정함).
    // 화면 쪽에서 월드인포를 하나씩 다 받아 세면 월드인포가 많을 때 열 때마다 수십 번 요청 → 서버가 파일을 읽어 한 번에(파일이 그대로면 지난번 값)
    const wiMemo = new Map();
    router.get('/worldinfo-summary', route((request, response) => {
        const dir = request.user.directories.worlds;
        const out = {};
        for (const f of fs.readdirSync(dir)) {
            if (path.extname(f).toLowerCase() !== '.json') continue;
            const file = path.join(dir, f);
            const st = fs.statSync(file, { throwIfNoEntry: false });
            if (!st) continue;
            const key = `${file}|${st.mtimeMs}|${st.size}`;
            let row = wiMemo.get(file);
            if (!row || row.key !== key) {
                let entries = 0, enabled = 0, constant = 0;
                try {
                    const list = Object.values(JSON.parse(fs.readFileSync(file, 'utf8'))?.entries || {});
                    entries = list.length;
                    for (const e of list) { if (!e?.disable) enabled++; if (e?.constant) constant++; }
                } catch { /* 깨진 파일 */ }
                row = { key, data: { entries, enabled, constant, mtime: st.mtimeMs } };
                wiMemo.set(file, row);
            }
            out[path.basename(f, path.extname(f))] = row.data;
        }
        response.send(out);
    }));

    // 설정 창: 지금 업데이트 · 자동 업데이트 켜고 끄기
    router.post('/update', route((req, res) => {
        if (typeof req.body?.auto === 'boolean') { const json = readConfig(); json.autoUpdate = req.body.auto; writeConfig(json); }
        if (req.body?.apply === true) applyUpdate();
        res.send(updateInfo());
    }));
    // 서버 다시 켜기 · 끄기(화면의 버튼): server-control.mjs
    serverControl?.serverControlRoutes(router, { busyCount, busyList, boot: BOOT, stopOnly: STOP_ONLY, restartedEnv: RESTARTED_ENV, tag: TAG });
    // 잠시 끄기 · 다시 켜기: 바로 바뀜(화면은 새로고침해야 원본 파일을 받아 감). config.json 에도 적어 서버를 다시 켜도 그대로
    router.post('/pause', route((req, res) => {
        if (typeof req.body?.on !== 'boolean') return res.status(400).send({ error: 'bad request' });
        paused = req.body.on;
        const json = readConfig(); if (paused) json.paused = true; else delete json.paused; writeConfig(json);
        res.send({ version: 2, features: status, wanted: wantedAll(json), paused });
    }));
    // 기능 켜고 끄기: config.json 에 적어 둠. 기능은 서버가 켜질 때 한 번 끼우므로 서버를 다시 켜야 바뀜
    router.post('/features', route((req, res) => {
        const { name, on } = req.body || {};
        if (!FEATURES.includes(name) || typeof on !== 'boolean') return res.status(400).send({ error: 'bad request' });
        const json = readConfig();
        json.features = { ...(json.features || {}), [name]: on };
        writeConfig(json);
        liveStatus(json);
        // 봇 목록 기억은 실리태번 config.yaml 의 얕은 봇 목록도 같이 켜고 끔(그 값이 꺼져 있으면 봇 목록 기억이 일할 수 없음)
        let configError;
        if (name === 'character_cache') {
            try { if (!listMemo) throw new Error('list-memo.mjs 를 못 읽음'); listMemo.writeLazyCharacters(ST_CONFIG, on); }
            catch (e) { configError = e.message; console.warn(`${TAG} config.yaml 의 lazyLoadCharacters 를 못 바꿈: ${e.message}`); }
        }
        res.send({ version: 2, features: status, wanted: wantedAll(json), ...(configError ? { configError } : {}) });
    }));
}

export async function exit() {
    try { terminalLog?.stopCapture(); } catch (e) { console.warn(`${TAG} 터미널 기록 정리 실패: ${e.message}`); }
    try { translateHold?.exitTranslateHold(); } catch (e) { console.warn(`${TAG} 번역 이어 받기 정리 실패: ${e.message}`); }
    for (const fn of undo.reverse()) { try { fn(); } catch { /* 끄는 중 */ } }
}
