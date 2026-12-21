// 번역 이어 받기(translate_hold): 번역기가 표시 칸(breeze_hold)을 실어 보낸 번역 요청을 서버가 끝까지 받는다.
// 까닭: 실리태번은 요청을 보낸 브라우저 연결이 끊기면(새로고침 · 창 닫기) 모델 요청도 같이 끊고(chat-completions.js 의 연결 close → abort),
//       화면은 받던 번역을 잃는다.
// 하는 일: 본체 /generate 처리기 앞 한 겹에서 표시 칸을 떼고, 같은 몸통을 같은 머리글(쿠키 · CSRF 토큰 · 인증)로 이 서버에 한 번 더 보낸다.
//   이 안쪽 요청은 브라우저와 상관없이 끝까지 간다. 받은 바이트는 브라우저에 그대로 흘려 주면서 일(job)에 모으고 디스크에도 적는다.
//   새로고침한 화면이 다시 붙으면(표시 칸의 attach) 모아 둔 바이트를 처음부터 보내고, 아직 받는 중이면 이어서 흘린다.
//   attach 요청은 어떤 경우에도 본체로 넘기지 않는다(넘기면 모델 요청이 새로 나간다). 일이 없거나 '전부 잠시 끄기' 중이면 409.
// 디스크(data/<사용자>/breeze-held/)에는 답 바이트(.raw)와 일 정보(.json: 상태 · 바이트 수 · 화면이 준 meta)만 적는다.
//   몸통 · 쿠키 · 프록시 비밀번호는 다시 보내는 동안 메모리에만 있다. 키는 본체가 secret_id 로 읽는다.
// 지우기: 화면이 끝났다고 알리면(done) 바로, 아무도 찾아가지 않은 일은 3일 뒤. 일 하나는 16MB 까지(넘으면 끊는다).
// 서버가 꺼질 때 받는 중이던 일은 interrupted 로 적는다: 받은 데까지는 붙일 수 있고, 저절로 다시 보내지 않는다.
// 표시 칸이 없는 요청은 손대지 않는다(번역기에서 이 기능을 끄면 본체 원래 길).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';

const FIELD = 'breeze_hold';
const PROTOCOL = 1;
const ID = /^[A-Za-z0-9_-]{8,64}$/;
const DIR_NAME = 'breeze-held';
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 16 * 1024 * 1024;
// 다시 붙는 탭 하나만 붙게: 먼저 맡은 탭의 몫은 이 시간 동안 다른 탭이 못 가져간다
const CLAIM_MS = 60 * 1000;
// 끝난 일의 바이트를 메모리에 두는 시간. 그 뒤로 다시 붙으면 디스크에서 읽는다
const MEMORY_MS = 2 * 60 * 1000;
// 화면이 준 meta 의 크기 상한(일 정보 파일이 커지지 않게)
const META_MAX = 4096;
// 받은 조각을 디스크에 모아 적는 간격. 끝날 때는 남은 것을 바로 적는다
const FLUSH_MS = 500;
// 안쪽 요청에 옮기는 머리글. 본체가 사람을 알아보는 것(쿠키 · CSRF 토큰 · 기본 인증)과 주소 확인에 쓰는 host 만
const PASS_HEADERS = ['cookie', 'x-csrf-token', 'authorization', 'host', 'user-agent', 'accept', 'accept-language'];
// 이 주소로는 안 닿는다: 다음 주소로
const NEXT_HOST = new Set(['ECONNREFUSED', 'EADDRNOTAVAIL', 'EAFNOSUPPORT', 'ENETUNREACH', 'EHOSTUNREACH']);

const jobs = new Map();   // `${폴더}|${id}` → 일
const pruned = new Map();   // 폴더 → 마지막으로 옛 일을 지운 시각
let paused = () => false;
let tag = '[breeze]';

// ───────── 본체 /generate 앞 한 겹 ─────────
export async function setupTranslateHold({ load, putFirst, makeLayer, isPaused, tag: t }) {
    if (t) tag = t;
    if (isPaused) paused = isPaused;
    const router = (await load('src/endpoints/backends/chat-completions.js')).router;
    if (!router?.stack?.some(l => l.route?.path === '/generate' && l.route.methods?.post)) throw new Error('번역 요청 처리기를 못 찾음');
    putFirst(router, makeLayer('post', '/generate', onGenerate));
}

function onGenerate(request, response, next) {
    const body = request.body;
    if (!body || typeof body !== 'object' || !(FIELD in body)) return next();
    const hold = body[FIELD];
    delete body[FIELD];
    if (hold && typeof hold === 'object' && hold.attach === true) return attach(request, response, hold);
    // 전부 잠시 끄기 중이면 표시 칸만 떼고 본체 원래 길
    if (paused()) return next();
    const own = readHold(hold), dir = own && jobDir(request);
    if (!own || !dir || jobs.has(keyOf(dir, own.id)) || fs.existsSync(jsonPath(dir, own.id))) return next();
    prune(dir);
    let job;
    try { job = newJob(dir, own); } catch (e) {
        console.warn(`${tag} translate_hold: 일을 적을 자리를 못 만들어 원래 길로 넘김: ${e.message}`);
        return next();
    }
    jobs.set(keyOf(dir, job.id), job);
    addClient(job, response);
    startUpstream(job, request, upstreamHosts(request));
}

// 화면이 실어 보낸 표시 칸. 모양이 다르면 이 기능은 손을 뗀다
function readHold(hold) {
    if (!hold || typeof hold !== 'object' || hold.v !== PROTOCOL || !ID.test(String(hold.id ?? ''))) return null;
    let meta = hold.meta && typeof hold.meta === 'object' ? hold.meta : {};
    try { if (JSON.stringify(meta).length > META_MAX) meta = {}; } catch { meta = {}; }
    return { id: String(hold.id), meta };
}

function jobDir(request) {
    const root = request.user?.directories?.root;
    if (!root) return null;
    const dir = path.join(root, DIR_NAME);
    try { fs.mkdirSync(dir, { recursive: true }); } catch { return null; }
    return dir;
}
const keyOf = (dir, id) => `${dir}|${id}`;
const jsonPath = (dir, id) => path.join(dir, `${id}.json`);
const rawPath = (dir, id) => path.join(dir, `${id}.raw`);

function newJob(dir, { id, meta }) {
    const job = {
        id, dir, meta,
        state: 'running',   // running → done | failed | aborted | interrupted
        head: null,         // 본체가 돌려준 { status, type }
        chunks: [], bytes: 0,
        clients: new Set(),
        upReq: null, upRes: null, fd: null,
        pending: [], filePos: 0, flushTimer: null, writing: Promise.resolve(), openFd: null,
        createdAt: Date.now(), endedAt: 0, error: '', claim: null,
        abortAsked: false, removed: false,
    };
    job.fd = fs.openSync(rawPath(dir, id), 'w');
    job.openFd = job.fd;
    writeInfo(job);
    return job;
}

// 일 정보 파일의 내용(화면에 주는 목록과 같은 형식). 몸통 · 머리글은 없다
function infoOf(job) {
    return { id: job.id, state: job.state, head: job.head, bytes: job.bytes, createdAt: job.createdAt, endedAt: job.endedAt, error: job.error, claim: job.claim, meta: job.meta };
}
function writeInfo(job) {
    if (job.removed) return;
    try { fs.writeFileSync(jsonPath(job.dir, job.id), JSON.stringify(infoOf(job))); } catch (e) { console.warn(`${tag} translate_hold: 일 정보를 적지 못함: ${e.message}`); }
}

// ───────── 안쪽 요청 ─────────
// 같은 서버로 다시 보냄: 먼저 127.0.0.1(기본 허용 목록), 안 되면 이 연결이 들어온 주소
function upstreamHosts(request) {
    const local = String(request.socket?.localAddress || '').replace(/^::ffff:/, '');
    return [...new Set(['127.0.0.1', local].filter(Boolean))];
}

function startUpstream(job, request, hosts) {
    const payload = Buffer.from(JSON.stringify(request.body));
    const headers = { 'content-type': 'application/json', 'content-length': String(payload.length), 'accept-encoding': 'identity' };
    for (const name of PASS_HEADERS) if (request.headers[name]) headers[name] = request.headers[name];
    const transport = request.socket?.encrypted ? https : http;
    const attempt = (at) => {
        // 연결은 보통 Agent 를 직접 만들어 쓴다. agent: false 는 Node 가 전역 Agent 와 같은 종류를 기본값으로 새로 만드는데,
        // 실리태번이 사설 주소 차단을 켜면 전역 Agent 가 차단기라서 허용 목록이 빈 차단기가 생기고 127.0.0.1 이 막힌다
        const req = transport.request({ host: hosts[at], port: request.socket?.localPort, method: 'POST', path: request.originalUrl, headers, agent: new transport.Agent(), rejectUnauthorized: false });
        job.upReq = req;
        req.on('response', res => onUpstream(job, res));
        req.on('error', (e) => {
            if (!job.head && !job.abortAsked && at + 1 < hosts.length && NEXT_HOST.has(e.code)) return attempt(at + 1);
            finish(job, job.abortAsked ? 'aborted' : 'failed', e.code || e.message);
        });
        req.end(payload);
    };
    attempt(0);
}

function onUpstream(job, res) {
    if (job.state !== 'running') { res.destroy(); return; }
    job.upRes = res;
    job.head = { status: res.statusCode || 500, type: res.headers['content-type'] || '' };
    writeInfo(job);
    for (const client of job.clients) writeHead(job.head, client);
    const ok = job.head.status >= 200 && job.head.status < 300;
    res.on('data', buf => onChunk(job, buf));
    res.on('end', () => finish(job, ok ? 'done' : 'failed', ok ? '' : `HTTP ${job.head.status}`));
    res.on('error', e => finish(job, job.abortAsked ? 'aborted' : 'failed', e.message));
    res.on('close', () => { if (!res.complete) finish(job, job.abortAsked ? 'aborted' : 'failed', '안쪽 요청이 끊김'); });
}

function onChunk(job, buf) {
    if (job.state !== 'running') return;
    job.bytes += buf.length;
    job.chunks?.push(buf);
    // 디스크에는 0.5초마다 모아서 비동기로(조각마다 동기로 적으면 스트리밍 동안 서버가 자주 멈춤). 서버가 꺼질 때는 exitTranslateHold 가 받은 것을 다 적는다
    if (job.fd !== null) {
        job.pending.push(buf);
        if (!job.flushTimer) { job.flushTimer = setTimeout(() => flushFile(job), FLUSH_MS); job.flushTimer.unref?.(); }
    }
    for (const client of job.clients) { client.write(buf); client.flush?.(); }
    if (job.bytes > MAX_BYTES) {
        job.abortAsked = true;
        stopUpstream(job);
        finish(job, 'failed', '16MB 를 넘어 끊음');
    }
}

function stopUpstream(job) {
    try { job.upReq?.destroy(); } catch { /* 이미 끊김 */ }
    try { job.upRes?.destroy(); } catch { /* 이미 끊김 */ }
}
// 파일의 정해진 자리에 적음(자리를 정해 두어 앞 쓰기가 끝나기 전에 다음 쓰기가 나가도 순서가 섞이지 않음)
function writeAt(fd, buf, at) {
    return new Promise((ok, fail) => {
        const step = (off) => fs.write(fd, buf, off, buf.length - off, at + off, (e, n) => {
            if (e) return fail(e);
            if (off + n < buf.length) return step(off + n);
            ok();
        });
        step(0);
    });
}
// 모아 둔 조각을 파일 뒤에 이어 적음(비동기, 앞 쓰기 다음에)
function flushFile(job) {
    if (job.flushTimer) { clearTimeout(job.flushTimer); job.flushTimer = null; }
    if (job.fd === null || !job.pending.length) return;
    const data = job.pending.length === 1 ? job.pending[0] : Buffer.concat(job.pending);
    job.pending = [];
    const fd = job.fd, at = job.filePos;
    job.filePos += data.length;
    job.writing = job.writing.then(() => writeAt(fd, data, at)).catch((e) => console.warn(`${tag} translate_hold: 받은 글을 적지 못함: ${e.message}`));
}
// 남은 조각을 적고, 앞 쓰기가 다 끝난 뒤 닫음. 지울 일(done)이면 남은 조각은 버림
function closeFile(job) {
    if (job.fd === null) return;
    if (job.removed) job.pending = [];
    flushFile(job);
    const fd = job.fd;
    job.fd = null;
    job.writing = job.writing.then(() => new Promise(ok => fs.close(fd, () => ok()))).then(() => { if (job.openFd === fd) job.openFd = null; });
}

function finish(job, state, why = '') {
    if (job.state !== 'running') return;
    job.state = state;
    job.error = why;
    job.endedAt = Date.now();
    closeFile(job);
    writeInfo(job);
    for (const client of job.clients) client.end();
    job.clients.clear();
    if (state === 'failed' && why) console.warn(`${tag} translate_hold: 번역 요청이 끝나지 못함: ${why}`);
    setTimeout(() => {
        job.chunks = null;
        if (jobs.get(keyOf(job.dir, job.id)) === job) jobs.delete(keyOf(job.dir, job.id));
    }, MEMORY_MS).unref?.();
}

// ───────── 브라우저 쪽 ─────────
// 본체는 스트리밍 답에 content-type 을 안 붙임(util.js forwardFetchResponse) → 받은 것만 그대로 옮김(그래야 압축 단계도 본체 때처럼 건너뜀).
// 401 은 브라우저의 기본 인증을 지워 버려서 본체도 400 으로 바꿔 보냄 → 같게
function writeHead(head, res) {
    if (res.headersSent) return;
    res.statusCode = head.status === 401 ? 400 : head.status;
    if (head.type) res.setHeader('Content-Type', head.type);
    res.flushHeaders?.();
}

function addClient(job, res) {
    job.clients.add(res);
    res.on('close', () => {
        job.clients.delete(res);
        if (!res.writableFinished && job.state === 'running' && !job.clients.size) console.info(`${tag} translate_hold: 화면 연결이 끊김, 서버가 번역을 끝까지 받음`);
    });
    if (job.head) writeHead(job.head, res);
}

// 다시 붙기: 모아 둔 바이트를 처음부터, 받는 중이면 이어서
function attach(request, response, hold) {
    const id = String(hold.id ?? ''), dir = ID.test(id) ? jobDir(request) : null;
    const job = dir && !paused() ? jobOf(dir, id) : null;
    if (!job || (!job.head && job.state !== 'running')) return response.status(409).send({ error: 'no held translation' });
    if (job.chunks) {
        if (job.head) writeHead(job.head, response);
        if (job.bytes) response.write(Buffer.concat(job.chunks));
        if (job.state === 'running') { addClient(job, response); response.flush?.(); return; }
        return response.end();
    }
    writeHead(job.head, response);
    const file = rawPath(dir, id);
    if (!fs.existsSync(file)) return response.end();
    fs.createReadStream(file).on('error', () => response.end()).pipe(response);
}

// 메모리의 일, 없으면 디스크의 일 정보(바이트는 파일에). 서버가 갑자기 꺼져 running 으로 남은 것은 interrupted
function jobOf(dir, id) {
    const live = jobs.get(keyOf(dir, id));
    if (live && !live.removed) return live;
    let info;
    try { info = JSON.parse(fs.readFileSync(jsonPath(dir, id), 'utf8')); } catch { return null; }
    if (!info || typeof info !== 'object') return null;
    if (info.state === 'running') {
        info.state = 'interrupted';
        info.error = info.error || '서버가 꺼져 끊김';
        info.endedAt = info.endedAt || Date.now();
        try { fs.writeFileSync(jsonPath(dir, id), JSON.stringify(info)); } catch { /* 다음에 다시 */ }
    }
    return { ...info, dir, chunks: null, stored: true };
}

function removeFiles(dir, id) {
    for (const file of [jsonPath(dir, id), rawPath(dir, id)]) { try { fs.rmSync(file, { force: true }); } catch { /* 없음 */ } }
}

// 이 사용자의 일 목록. 오래된 것(끝난 지 또는 만든 지 3일)은 지우고 뺀다
function listJobs(dir) {
    let names = [];
    try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch { return []; }
    const out = [], now = Date.now();
    for (const name of names) {
        const id = name.slice(0, -5);
        if (!ID.test(id)) continue;
        const job = jobOf(dir, id);
        if (!job) continue;
        if (job.stored && now - (job.endedAt || job.createdAt || 0) > KEEP_MS) { removeFiles(dir, id); continue; }
        out.push(infoOf(job));
    }
    return out.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

// 새 일을 만들 때 한 시간에 한 번 옛 일을 지운다
function prune(dir) {
    if (Date.now() - (pruned.get(dir) || 0) < 60 * 60 * 1000) return;
    pruned.set(dir, Date.now());
    listJobs(dir);
}

// ───────── 화면이 부르는 주소 ─────────
// route: 오류를 500 으로 답하는 감싸기(index.mjs)
export function translateHoldRoutes(router, route) {
    const withJob = (handler) => route((request, response) => {
        const id = String(request.params.id || ''), dir = jobDir(request);
        if (!ID.test(id) || !dir) return response.status(400).send({ error: 'bad id' });
        return handler(request, response, dir, id);
    });
    router.get('/held/jobs', route((request, response) => {
        const dir = jobDir(request);
        response.send({ jobs: dir ? listJobs(dir) : [] });
    }));
    // 맡기: 새로고침한 탭 하나만 그 일을 붙이게. 다른 탭이 60초 안에 맡았으면 409
    router.post('/held/claim/:id', withJob((request, response, dir, id) => {
        const job = jobOf(dir, id);
        if (!job) return response.status(404).send({ error: 'not found' });
        const owner = String(request.body?.owner ?? '').slice(0, 64);
        if (job.claim && job.claim.owner !== owner && Date.now() - (job.claim.at || 0) < CLAIM_MS) return response.status(409).send({ claimedBy: job.claim.owner });
        job.claim = { owner, at: Date.now() };
        if (job.stored) { try { fs.writeFileSync(jsonPath(dir, id), JSON.stringify(infoOf(job))); } catch { /* 다음에 다시 */ } } else writeInfo(job);
        response.send({ ok: true, state: job.state });
    }));
    // 멈추기: 안쪽 요청을 끊는다(파일은 done 이 지운다)
    router.post('/held/abort/:id', withJob((request, response, dir, id) => {
        const job = jobs.get(keyOf(dir, id));
        if (job && job.state === 'running') {
            job.abortAsked = true;
            stopUpstream(job);
            finish(job, 'aborted');
        }
        response.send({ ok: true });
    }));
    // 끝: 화면이 붙였거나 쓰지 않기로 했다. 받는 중이면 끊고 파일을 지운다
    router.post('/held/done/:id', withJob((request, response, dir, id) => {
        const job = jobs.get(keyOf(dir, id));
        if (job) {
            job.removed = true;
            if (job.state === 'running') { job.abortAsked = true; job.state = 'aborted'; stopUpstream(job); }
            closeFile(job);
            for (const client of job.clients) client.end();
            job.clients.clear();
            job.chunks = null;
            jobs.delete(keyOf(dir, id));
        }
        // 파일은 닫힌 뒤에 지움(열린 파일은 윈도에서 안 지워짐)
        if (job) job.writing.then(() => removeFiles(dir, id)); else removeFiles(dir, id);
        response.send({ ok: true });
    }));
}

// 서버가 꺼질 때: 받는 중이던 일은 interrupted 로 적는다(받은 데까지 붙일 수 있게)
// 파일이 아직 열려 있는(비동기 쓰기가 남았을 수 있는) 일은 메모리에 모아 둔 바이트 전체를 같은 자리에 동기로 다시 적는다.
// 같은 자리에 같은 바이트라 아직 안 끝난 비동기 쓰기와 겹쳐도 내용이 같다. 닫히는 중인 번호를 쓰지 않게 파일을 새로 열어 적음
function writeAllNow(job) {
    if (job.removed || job.openFd === null || !job.chunks) return;
    if (job.flushTimer) { clearTimeout(job.flushTimer); job.flushTimer = null; }
    job.pending = [];
    let fd = null;
    try {
        const data = Buffer.concat(job.chunks);
        fd = fs.openSync(rawPath(job.dir, job.id), 'r+');
        let off = 0;
        while (off < data.length) off += fs.writeSync(fd, data, off, data.length - off, off);
    } catch (e) { console.warn(`${tag} translate_hold: 받은 글을 적지 못함: ${e.message}`); }
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* 이미 닫힘 */ } }
}
export function exitTranslateHold() {
    for (const job of jobs.values()) {
        writeAllNow(job);
        if (job.state !== 'running') continue;
        job.state = 'interrupted';
        job.error = '서버가 꺼져 끊김';
        job.endedAt = Date.now();
        closeFile(job);
        writeInfo(job);
        stopUpstream(job);
    }
}
