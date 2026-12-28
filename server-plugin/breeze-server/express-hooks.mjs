// 익스프레스 끼어들기: 앱 단계에 처리 중인 요청 세기 · 같은 컴퓨터는 압축 없이 · 브라우저로 가는 파일 고쳐 보내기(조각, 탭 아이콘, 로딩 화면, 자리 지키기)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { CLIENT_PATCHES } from './client-patches.mjs';
import { guardCss, guardedFile } from './style-guard.mjs';

// index.mjs 가 setupApp 때 넘기는 것
let ROOT = process.cwd();
let TAG = '[breeze]';
let status = {};
let rest = () => {};
let same = () => {};

// breeze 모양 먼저: 서버 기능 → 지킬 자리(light-has.js PLACES 의 key). 화면 쪽 기능이 html 에 표시를 달 때만 효과가 있고,
// 표시가 없으면 고친 규칙도 원래와 똑같이 맞음
const OWN_PLACES = [['own_reasoning', 'reasoning'], ['own_extensions', 'extensions'], ['own_splash', 'splash']];

// ───────── 앱 전체에 걸치는 것: 압축 · 브라우저로 가는 파일 ─────────
// 플러그인은 앱 자체를 건네받지 못하므로, 듣기 시작한 서버의 요청 처리기에서 찾는다(못 찾으면 플러그인 주소로 온 첫 요청에서).
export function findApp() {
    for (const h of process._getActiveHandles?.() || []) {
        const fn = typeof h?.listeners === 'function' ? h.listeners('request')[0] : null;
        if (typeof fn === 'function' && fn._router?.stack) return fn;
    }
    return null;
}

// 같은 컴퓨터에서 도는 터널 · 대리 서버를 거쳐 온 요청은 주소가 127.0.0.1 로 보이지만 실제로는 먼 기기: 그런 요청은 넘겨 준 표시(헤더)가 있거나 부른 주소가 localhost 가 아님
const FORWARDED = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded', 'via', 'cf-connecting-ip'];
const isSameMachine = (req) => {
    const a = req.socket?.remoteAddress || '';
    if (!(a === '::1' || a.startsWith('127.') || a.startsWith('::ffff:127.'))) return false;
    if (FORWARDED.some(h => req.headers?.[h])) return false;
    return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])(:\d+)?$/i.test(String(req.headers?.host || ''));
};

const patchedFiles = new Map();   // url → { stamp, text, applied: 끼운 기능 이름들 }
// 한 파일에 여러 기능의 조각을 차례로 끼움. 기능마다 따로 맞춰 봐서, 한 기능의 자리가 안 맞아도 그 기능만 쉬고 나머지는 끼움
const patchesFor = (url) => CLIENT_PATCHES.filter(x => x.url === url && status[x.feature] === 'on');
// 확장 파일은 사용자 폴더에 깔린 것이 먼저(실리태번이 보내는 순서와 같게), 없으면 모두가 같이 쓰는 자리
const THIRD_PARTY = '/scripts/extensions/third-party/';
function fileFor(url, user) {
    if (url.startsWith(THIRD_PARTY) && user?.directories?.extensions) {
        const own = path.join(user.directories.extensions, url.slice(THIRD_PARTY.length));
        if (fs.existsSync(own)) return own;
    }
    return path.join(ROOT, 'public', url);
}
// 끼울 자리를 못 찾았을 때 가르기: 실리태번이 받은 원본(git 기록)에는 그 자리가 있으면 디스크 파일의 그 자리를 누가 고친 것(다른 쪽이 같은 곳을 이미 고침),
// 원본에도 없으면 실리태번 버전이 바뀐 것. git 이 없거나 기록에 없는 파일(남의 확장 파일 등)이면 모름 → 버전 탓으로 둠
const originals = new Map();   // 파일 → 원본 글 | null
function originalText(file) {
    if (originals.has(file)) return originals.get(file);
    let text = null;
    const rel = path.relative(ROOT, file);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        try {
            text = execFileSync('git', ['show', `HEAD:${rel.split(path.sep).join('/')}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).replace(/\r\n/g, '\n');
        } catch { /* git 이 없거나 기록에 없는 파일 */ }
    }
    originals.set(file, text);
    return text;
}
// 조각 하나를 글에 끼워 봄. 자리가 하나라도 없으면 null
function applyPatch(text, patch) {
    let t = text;
    for (const step of patch.steps) {
        // apply: 글자 그대로가 아니라 코드 모양으로 자리를 찾는 조각(압축돼서 버전마다 이름이 바뀌는 파일용). 못 찾으면 null
        if (step.apply) { const out = step.apply(t); if (out == null) return null; t = out; continue; }
        if (!t.includes(step.find)) return null;
        t = t.replace(step.find, () => step.replace);
    }
    return t;
}
const PATCH_TAKEN = '다른 쪽이 이 기능이 고칠 실리태번 코드를 이미 고쳐 두었어요';
function patchedText(url, user) {
    const file = fileFor(url, user);
    const st = fs.statSync(file, { throwIfNoEntry: false });
    if (!st) return null;
    const stamp = `${st.mtimeMs}:${st.size}`;
    const hit = patchedFiles.get(file);
    if (hit && hit.stamp === stamp) return hit.text;
    let text = fs.readFileSync(file, 'utf8'), changed = false;
    const applied = [];
    // 끼울 자리 글은 줄바꿈이 \n 인데, Windows 에서 받은 파일은 \r\n 이라 한 곳도 안 맞았음 → 찾기 전에 \n 으로 맞춤(브라우저에겐 같은 코드)
    if (text.includes('\r\n')) text = text.replace(/\r\n/g, '\n');
    for (const patch of patchesFor(url)) {
        const t = applyPatch(text, patch);
        if (t !== null) { text = t; changed = true; applied.push(patch.feature); continue; }
        const original = originalText(file);
        if (original !== null && applyPatch(original, patch) !== null) same(patch.feature, PATCH_TAKEN);
        else rest(patch.feature, `${url} 에 끼울 자리가 없음(코드가 바뀜)`);
    }
    text = changed ? text : null;
    patchedFiles.set(file, { stamp, text, applied });
    return text;
}

// ───────── 로딩 화면: 내가 고른 화면을 쓰는 동안 다른 로딩 화면 규칙을 끔 ─────────
// 로딩 화면은 확장보다 먼저 떠서 화면 쪽 표시(html.etk-own-splash)가 늦을 수 있음 → 내 화면을 쓰는 중이면(로딩 파일 맨 앞 표시)
// 서버가 남의 CSS 파일(css/user.css 로 읽는 파일 포함)을 보낼 때 로딩 화면 규칙을 표시와 상관없이 안 맞게 고쳐 보냄.
// 파일의 다른 규칙은 그대로라, 테마 전체를 user.css 로 읽는 사람도 로딩 화면 규칙만 빠짐. 디스크 파일은 그대로
const OWN_SPLASH_MARK = '/* breeze-own-splash */';
const ownSplashMemo = new Map();   // 로딩 파일 자리 → { stamp, on }
function ownSplashOn(user) {
    const file = user?.directories?.files && path.join(user.directories.files, 'breeze-splash.css');
    const st = file && fs.statSync(file, { throwIfNoEntry: false });
    if (!st) return false;
    const stamp = `${st.mtimeMs}:${st.size}`;
    const hit = ownSplashMemo.get(file);
    if (hit && hit.stamp === stamp) return hit.on;
    let on = false;
    try { on = fs.readFileSync(file, 'utf8').includes(OWN_SPLASH_MARK); } catch { /* 못 읽으면 끔 */ }
    ownSplashMemo.set(file, { stamp, on });
    return on;
}
// 주소(아직 풀지 않은 %xx 그대로) → 이 서버의 파일 자리(사용자 파일 · 사용자 확장 폴더만). 모르면 null
function importedFile(url, user) {
    let clean;
    try { clean = decodeURIComponent(String(url).split(/[?#]/)[0]); } catch { return null; }
    const within = (dir, rel) => { if (!dir) return null; const p = path.resolve(dir, rel); return p.startsWith(path.resolve(dir) + path.sep) ? p : null; };
    if (clean.startsWith('/user/files/')) return within(user?.directories?.files, clean.slice('/user/files/'.length));
    if (clean.startsWith('/scripts/extensions/third-party/')) return within(user?.directories?.extensions, clean.slice('/scripts/extensions/third-party/'.length));
    return null;
}
// 자리 지키기를 미리 해서 보낼 CSS 파일: 확장 폴더(사용자 · 모두 공용)와 사용자 파일의 .css. 아니면 null. p 는 풀지 않은 주소(한 번만 풂)
function guardTarget(p, user) {
    if (!p.endsWith('.css')) return null;
    const own = importedFile(p, user);
    if (own && fs.existsSync(own)) return own;
    let clean;
    try { clean = decodeURIComponent(p); } catch { return null; }
    if (!clean.startsWith('/scripts/extensions/third-party/')) return null;
    const shared = path.resolve(ROOT, 'public', `.${clean}`);
    return shared.startsWith(path.resolve(ROOT, 'public', 'scripts', 'extensions', 'third-party') + path.sep) ? shared : null;
}

// 조각을 끼워 보내는 파일 주소 → 그 파일에 조각을 끼우는 기능들(/status 로 화면에 알림: 화면이 그 파일을 받아 breeze 표시가 붙었는지 봄)
export function patchUrls() {
    const out = {};
    for (const p of CLIENT_PATCHES) if (status[p.feature] === 'on') (out[p.url] ??= []).includes(p.feature) || out[p.url].push(p.feature);
    return out;
}
// 보낸 파일에 다는 표시: 이 응답에 실제로 끼운 기능 이름들. 다른 쪽이 그 파일을 대신 보내면 이 머리글이 없음
export const PATCH_HEADER = 'X-Breeze-Patch';

// 압축 단계가 실리태번이 쓰는 압축 함수 그대로인지: 다른 플러그인이 같은 이름으로 바꿔 끼웠으면 함수 글이 다름. 압축 꾸러미를 못 읽으면 모름 → 그대로로 봄
function compressionReplaced(handle) {
    try {
        const make = createRequire(path.join(ROOT, 'package.json'))('compression');
        return Function.prototype.toString.call(handle) !== Function.prototype.toString.call(make());
    } catch { return false; }
}

export function setupApp(app, { makeLayer, countBusy, undo, wanted, isPaused, breezeInstalled, here: HERE, root, status: featureStatus, rest: restFeature, same: sameFeature, tag }) {
    ROOT = root;
    TAG = tag;
    status = featureStatus;
    rest = restFeature;
    if (sameFeature) same = sameFeature;
    const stack = app._router.stack;
    // 처리 중인 요청 세기는 맨 앞 겹(다른 단계가 답을 먼저 끝내도 세게). req.url 만 쓰므로 익스프레스 준비 단계 앞이어도 됨
    const counter = makeLayer(null, null, countBusy);
    stack.unshift(counter);
    undo.push(() => { const j = stack.indexOf(counter); if (j >= 0) stack.splice(j, 1); });
    const insertBefore = (name, layer) => {
        const i = stack.findIndex(l => l.handle?.name === name);
        if (i < 0) return false;
        stack.splice(i, 0, layer);
        undo.push(() => { const j = stack.indexOf(layer); if (j >= 0) stack.splice(j, 1); });
        return true;
    };

    // 같은 컴퓨터에서는 압축 없이: 압축에 드는 시간이 보내는 시간보다 김. 다른 기기에서 온 요청은 그대로 압축
    status.no_local_compression = wanted('no_local_compression') ? 'on' : 'off';
    if (wanted('no_local_compression')) {
        const layer = stack.find(l => l.handle?.name === 'compression');
        if (!layer) rest('no_local_compression', '압축 단계를 못 찾음');
        else if (compressionReplaced(layer.handle)) same('no_local_compression', '다른 서버 플러그인이 이미 압축 방식을 바꿔 두었어요');
        else {
            const original = layer.handle;
            layer.handle = function compression(req, res, next) { return !isPaused() && isSameMachine(req) ? next() : original(req, res, next); };
            undo.push(() => { layer.handle = original; });
        }
    }

    // 브라우저로 가는 본체 파일에 조각 끼우기 · 탭 아이콘 · 로딩 화면 CSS 읽기 줄
    status.regex_hook = wanted('regex_hook') ? 'on' : 'off';
    const iconDir = path.join(HERE, 'icons');
    const icons = wanted('tab_icon') && fs.existsSync(iconDir) ? new Set(fs.readdirSync(iconDir)) : new Set();
    // 탭 아이콘: 사용자가 설정 창에서 고른 그림(user/files/breeze-tab-<원래 파일 이름>)이 먼저, 없으면 icons 폴더, 둘 다 없으면 원래 아이콘
    status.tab_icon = wanted('tab_icon') ? 'on' : 'off';
    const TAB_ICON = /^(favicon\.ico|apple-icon-\d+x\d+\.png)$/;
    status.loading_screen = wanted('loading_screen') ? 'on' : 'off';
    status.light_chat_open = wanted('light_chat_open') ? 'on' : 'off';
    status.early_message_frames = wanted('early_message_frames') ? 'on' : 'off';
    status.settings_once = wanted('settings_once') ? 'on' : 'off';
    status.near_message_frames = wanted('near_message_frames') ? 'on' : 'off';
    status.light_has = wanted('light_has') ? 'on' : 'off';
    status.paint_first = wanted('paint_first') ? 'on' : 'off';
    status.claims_early = wanted('claims_early') ? 'on' : 'off';
    status.format_hooks = wanted('format_hooks') ? 'on' : 'off';
    status.extension_later = wanted('extension_later') ? 'on' : 'off';
    status.shared_context = wanted('shared_context') ? 'on' : 'off';
    for (const [f] of OWN_PLACES) status[f] = wanted(f) ? 'on' : 'off';
    const guardKeys = OWN_PLACES.filter(([f]) => status[f] === 'on').map(([, key]) => key);
    const patches = CLIENT_PATCHES.filter(p => status[p.feature] === 'on');
    for (const url of new Set(patches.map(p => p.url))) patchedText(url);   // 켤 때 한 번 맞춰 보고 안 맞으면 알림

    // 아래 처리기들은 맡은 요청이면 답하거나 넘긴 뒤 true, 아니면 false(다음 처리기로). 차례: 탭 아이콘 → 남의 CSS → user.css → JS 조각
    const serveTabIcon = (req, res, p) => {
        if (status.tab_icon !== 'on' || !(p === '/favicon.ico' || p.startsWith('/img/')) || !TAB_ICON.test(path.basename(p))) return false;
        const name = path.basename(p);
        const own = req.user?.directories?.files && path.join(req.user.directories.files, `breeze-tab-${name}`);
        if (own && fs.existsSync(own)) { res.set('Cache-Control', 'no-cache'); res.sendFile(own); return true; }
        if (icons.has(name)) { res.sendFile(path.join(iconDir, name)); return true; }
        return false;
    };
    // 남의 CSS 파일은 자리 지키기를 해서 보냄(브라우저가 다시 훑지 않게). 글은 파일이 바뀔 때만 다시 고침,
    // 응답 꼬리표(ETag)는 보내는 글로 만들어져서 옛 글을 304 로 받는 일이 없음
    // 못 고치면(파일을 못 읽음 등) 원래 처리로 넘김
    const serveGuardedCss = (req, res, p) => {
        if (!guardKeys.length || p === '/css/user.css') return false;
        let text = null;
        try {
            const file = guardTarget(p, req.user);
            const splashOff = guardKeys.includes('splash') && ownSplashOn(req.user);
            text = file && guardedFile(file, guardKeys, splashOff);
        } catch (e) { console.warn(`${TAG} 자리 지키기: ${p} 를 못 고침: ${e.message}`); }
        if (text == null) return false;
        res.set('Cache-Control', 'no-cache');
        res.type('text/css').send(text);
        return true;
    };
    const serveUserCss = (req, res, p, next) => {
        if (p !== '/css/user.css' || status.loading_screen !== 'on') return false;
        const splash = req.user?.directories?.files && path.join(req.user.directories.files, 'breeze-splash.css');
        if (!(splash && fs.existsSync(splash) && breezeInstalled(req.user))) { next(); return true; }
        const userCss = path.join(globalThis.DATA_ROOT || path.join(ROOT, 'data'), '_css', 'user.css');
        const line = '@import url("/user/files/breeze-splash.css");';
        res.set('Cache-Control', 'no-cache');
        // 자리 지키기한 글은 guardedFile 이 파일 수정 시각 · 크기 · 켜진 자리로 기억해 두어 그대로면 다시 고치지 않음(파일이 없으면 빈 글을 고친 것)
        let served = null;
        try { if (guardKeys.length) { const splashOff = guardKeys.includes('splash') && ownSplashOn(req.user); served = guardedFile(userCss, guardKeys, splashOff) ?? guardCss('', guardKeys, splashOff); } } catch (e) { console.warn(`${TAG} 자리 지키기: user.css 를 못 고침: ${e.message}`); }
        if (served === null) served = fs.existsSync(userCss) ? fs.readFileSync(userCss, 'utf8') : '';
        if (served.includes('breeze-splash.css')) { res.type('text/css').send(served); return true; }
        // @import 는 맨 앞 줄들에만 쓸 수 있고 뒤에 읽힌 것이 이기므로, 이미 있는 @import 줄들 바로 뒤에 넣음
        const lines = served.split('\n');
        let at = 0;
        while (at < lines.length && /^\s*(@import|@charset|$)/.test(lines[at])) at++;
        lines.splice(at, 0, line);
        res.type('text/css').send(lines.join('\n'));
        return true;
    };
    const servePatchedJs = (req, res, p, next) => {
        if (!patches.some(x => x.url === p && status[x.feature] === 'on')) { next(); return true; }
        let text = null;
        try { text = patchedText(p, req.user); } catch { /* 원본으로 */ }
        if (text === null) { next(); return true; }
        res.set('Cache-Control', 'no-cache');
        res.set(PATCH_HEADER, patchedFiles.get(fileFor(p, req.user))?.applied?.join(',') || '');
        res.type('application/javascript').send(text);
        return true;
    };
    const serve = (req, res, next) => {
        if (isPaused() || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
        const p = req.path;
        if (serveTabIcon(req, res, p) || serveGuardedCss(req, res, p) || serveUserCss(req, res, p, next)) return;
        servePatchedJs(req, res, p, next);
    };
    // 로딩 화면 CSS 는 사용자 CSS 단계보다, 나머지는 정적 파일 단계보다 앞에 있어야 함(사용자 CSS 단계가 더 앞이라 한 겹으로 충분)
    const layer = makeLayer(null, null, serve);
    if (!insertBefore('userCssMiddleware', layer) && !insertBefore('serveStatic', layer)) {
        for (const f of ['regex_hook', 'tab_icon', 'loading_screen', 'light_chat_open', 'early_message_frames', 'near_message_frames', 'settings_once', 'light_has', 'paint_first', 'own_reasoning', 'own_extensions', 'own_splash', 'extension_later', 'shared_context']) if (status[f] === 'on') rest(f, '정적 파일 단계를 못 찾음');
        if (status.lazy_load === 'on') rest('lazy_load', '정적 파일 단계를 못 찾음');
    }
}
