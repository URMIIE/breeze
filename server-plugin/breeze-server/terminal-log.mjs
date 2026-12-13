// 터미널 기록 창: 실리태번 서버 창에 찍히는 줄과 사용자가 고른 기록 파일을 화면에 보낸다. 읽기만 한다.
// 서버 창 기록: 플러그인이 켜질 때 process.stdout, stderr 의 write 를 감싸 줄을 메모리에 모은다(그 전에 찍힌 시작 줄은 없음).
//   서버를 다시 켜면 새 프로세스라 기록도 새로 시작한다. 화면은 boot 값이 바뀐 것으로 알아챈다.
// 기록 파일: 화면이 지난번에 받은 바이트 자리(pos)와 파일 번호(ino)를 보내면 그 뒤에 붙은 줄만 돌려준다.
//   파일이 줄었거나(새로 쓰임) 다른 파일로 바뀌었으면(ino) 끝에서부터 다시 읽는다.
// 막는 것: 관리자 계정만, 끝이 .log 나 .txt 인 파일만(경로만 받으면 비밀 키 파일 같은 것도 읽힐 수 있어서).
// 한 줄은 MAX_LINE 자까지만 든다(그림 base64 같은 긴 줄이 쌓이면 메모리와 창 여는 양이 수백 MB 로 늘어서). 터미널에는 그대로 찍힌다.
// 폴더 보기(browse): 세부 설정의 '찾아보기' 창이 폴더와 .log, .txt 파일 이름만 받는다(내용은 안 읽음).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KEEP_LINES = 10000;           // 서버 창 기록을 메모리에 남기는 줄 수(화면 창도 탭마다 이만큼)
const KEEP_CHARS = 4_000_000;       // 줄 수보다 먼저 이 글자 수를 넘으면 앞줄을 버림(창을 처음 열 때 받는 양의 상한)
const MAX_LINE = 4000;              // 한 줄에 드는 글자 수
const TRIM_SLACK = 1000;            // 앞줄 버리기를 이만큼 넘쳤을 때 한 번에(줄마다 1만 줄 배열을 당기지 않게)
const FIRST_READ = 1024 * 1024;     // 파일을 처음 열 때 끝에서 읽는 양
const MAX_READ = 2 * 1024 * 1024;   // 한 번에 보내는 가장 큰 양(오래 안 본 사이 크게 늘었으면 앞은 건너뜀)
const MAX_LIST = 2000;              // 폴더 보기에서 보내는 항목 수
const FILE_EXT = new Set(['.log', '.txt']);

const BOOT = Date.now();
const kept = [];                    // { n: 줄 번호, s: 글, e: stderr 인지 }. n 은 1씩 늘어 kept[i].n = kept[0].n + i
let keptChars = 0, lastN = 0;
const rest = { out: '', err: '' };  // 아직 줄바꿈이 안 온 끝 조각
const undo = [];

export function clip(s) {
    if (s.length <= MAX_LINE) return s;
    // slice 는 원래 긴 글을 붙잡고 있어 복사해 끊는다(안 끊으면 100KB 줄이 그대로 메모리에 남음)
    const head = Buffer.from(s.slice(0, MAX_LINE), 'utf8').toString('utf8');
    return `${head} …(${(s.length - MAX_LINE).toLocaleString('en-US')}자 생략)`;
}

function take(name, chunk, encoding) {
    const text = rest[name] + (typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(typeof encoding === 'string' ? encoding : 'utf8'));
    const parts = text.split('\n');
    // 줄바꿈 없이 이어지는 출력(진행 표시)도 끝 조각이 끝없이 크지 않게: 앞은 남기고 뒤를 자를 때 쓸 만큼만
    const tail = parts.pop();
    rest[name] = tail.length > MAX_LINE * 2 ? tail.slice(-MAX_LINE * 2) : tail;
    for (const raw of parts) {
        const s = clip(raw.endsWith('\r') ? raw.slice(0, -1) : raw);
        kept.push({ n: ++lastN, s, e: name === 'err' });
        keptChars += s.length;
    }
    // 앞줄 버리기: 넘친 만큼을 한 번에(줄마다 splice 하면 1만 줄 배열을 매번 당김)
    if (kept.length > KEEP_LINES + TRIM_SLACK || keptChars > KEEP_CHARS + TRIM_SLACK * MAX_LINE / 10) {
        let drop = Math.max(0, kept.length - KEEP_LINES), chars = keptChars;
        for (let i = 0; i < drop; i++) chars -= kept[i].s.length;
        while (chars > KEEP_CHARS && drop < kept.length - 1) chars -= kept[drop++].s.length;
        kept.splice(0, drop);
        keptChars = chars;
    }
}

function wrapStream(stream, name) {
    const original = stream.write;
    stream.write = function (chunk, encoding, cb) {
        try { take(name, chunk, encoding); } catch { /* 기록이 실패해도 서버 창 출력은 그대로 */ }
        return original.call(this, chunk, encoding, cb);
    };
    undo.push(() => { stream.write = original; });
}

export function startCapture() {
    wrapStream(process.stdout, 'out');
    wrapStream(process.stderr, 'err');
}

export function stopCapture() {
    for (const fn of undo.splice(0).reverse()) { try { fn(); } catch { /* 끄는 중 */ } }
}

function serverLines(since) {
    const from = Number.isFinite(since) ? since : 0;
    // 줄 번호가 이어져 있어 자리를 바로 셈(1만 줄을 매번 훑지 않음)
    const at = kept.length ? Math.min(kept.length, Math.max(0, from - kept[0].n + 1)) : 0;
    const lines = kept.slice(at);
    return { boot: BOOT, last: lastN, cut: kept.length > 0 && kept[0].n > from + 1, lines };
}

function resolvePath(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;
    const expanded = text === '~' || text.startsWith('~/') ? path.join(os.homedir(), text.slice(1)) : text;
    return path.isAbsolute(expanded) ? path.normalize(expanded) : null;
}

function fileLines(raw, pos, ino) {
    const file = resolvePath(raw);
    if (!file) return { error: 'path' };
    if (!FILE_EXT.has(path.extname(file).toLowerCase())) return { error: 'ext' };
    let st;
    try { st = fs.statSync(file); } catch { return { error: 'missing' }; }
    if (!st.isFile()) return { error: 'missing' };
    const fresh = !Number.isFinite(pos) || pos > st.size || String(ino) !== String(st.ino);
    let start = fresh ? Math.max(0, st.size - FIRST_READ) : pos;
    let skipped = false;
    if (st.size - start > MAX_READ) { start = st.size - MAX_READ; skipped = true; }
    const length = st.size - start;
    if (length <= 0) return { ino: st.ino, pos: start, fresh, skipped, lines: [] };
    const buf = Buffer.alloc(length);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, length, start); } finally { fs.closeSync(fd); }
    // 끝 줄이 아직 덜 쓰였으면 다음에: 마지막 줄바꿈까지만 보내고 pos 도 거기까지
    const end = buf.lastIndexOf(0x0a);
    if (end < 0) return { ino: st.ino, pos: start, fresh, skipped, lines: [] };
    let text = buf.subarray(0, end).toString('utf8');
    // 파일 중간부터 읽었으면 첫 줄은 잘린 줄일 수 있어 버림
    if (start > 0 && (fresh || skipped)) { const cut = text.indexOf('\n'); text = cut < 0 ? '' : text.slice(cut + 1); }
    let lines = text ? text.split('\n') : [];
    if (lines.length > KEEP_LINES) lines = lines.slice(-KEEP_LINES);
    lines = lines.map(s => clip(s.endsWith('\r') ? s.slice(0, -1) : s));
    return { ino: st.ino, pos: start + end + 1, fresh, skipped, lines };
}

/** 폴더 하나의 하위 폴더와 .log, .txt 파일. 숨은 항목(. 으로 시작)은 hidden 이 참일 때만 */
async function listDir(raw, hidden) {
    const dir = raw ? resolvePath(raw) : os.homedir();
    if (!dir) return { error: 'path' };
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { return { error: e.code === 'EACCES' || e.code === 'EPERM' ? 'denied' : 'missing' }; }
    const dirs = [], files = [];
    for (const d of entries) {
        if (!hidden && d.name.startsWith('.')) continue;
        let isDir = d.isDirectory(), isFile = d.isFile();
        if (d.isSymbolicLink()) { try { const st = await fs.promises.stat(path.join(dir, d.name)); isDir = st.isDirectory(); isFile = st.isFile(); } catch { continue; } }
        if (isDir) dirs.push(d.name);
        else if (isFile && FILE_EXT.has(path.extname(d.name).toLowerCase())) files.push(d.name);
    }
    const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    dirs.sort(byName);
    files.sort(byName);
    const more = Math.max(0, dirs.length + files.length - MAX_LIST);
    const keepDirs = dirs.slice(0, MAX_LIST);
    const out = await Promise.all(files.slice(0, Math.max(0, MAX_LIST - keepDirs.length)).map(async (name) => {
        try { const st = await fs.promises.stat(path.join(dir, name)); return { name, size: st.size, mtime: st.mtimeMs }; } catch { return { name, size: 0, mtime: 0 }; }
    }));
    const parent = path.dirname(dir);
    return { dir, home: os.homedir(), parent: parent === dir ? null : parent, dirs: keepDirs, files: out, more };
}

/** 주소 세 개. 잠시 끄기 중이면 거절하고, 관리자가 아니면 403 */
export function terminalLogRoutes(router, { route, isPaused }) {
    const gate = (request, response) => {
        if (isPaused()) { response.status(503).send({ error: 'paused' }); return false; }
        if (!request.user?.profile?.admin) { response.status(403).send({ error: 'admin' }); return false; }
        return true;
    };
    router.post('/terminal-log/server', route((request, response) => {
        if (!gate(request, response)) return;
        response.send(serverLines(Number(request.body?.since)));
    }));
    router.post('/terminal-log/file', route((request, response) => {
        if (!gate(request, response)) return;
        const pos = request.body?.pos;
        response.send(fileLines(request.body?.path, typeof pos === 'number' ? pos : NaN, request.body?.ino));
    }));
    router.post('/terminal-log/browse', route(async (request, response) => {
        if (!gate(request, response)) return;
        response.send(await listDir(request.body?.dir, request.body?.hidden === true));
    }));
}
