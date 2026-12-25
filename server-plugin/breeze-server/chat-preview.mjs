// 채팅 목록 미리보기: 채팅 목록 응답을 기억해 두었다 다시 쓰고 미리보기 칸을 붙임, 채팅 파일 펼쳐 보기(/chat-peek)
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

// index.mjs 가 setupChats 때 넘기는 것
let isPaused = () => false;
// 다른 쪽이 같은 주소를 맡아 채팅 기억이 쉬는 중인지(index.mjs 의 resting). 쉬어도 미리보기 칸은 붙임
let memoResting = () => false;
let TAG = '[breeze]';

// ───────── 채팅 목록: 바뀌지 않았으면 다시 안 읽기 + 미리보기용 칸 ─────────
// 홈 화면 최근 채팅 · 캐릭터 채팅 목록은 열 때마다 채팅 파일을 처음부터 끝까지 읽는다(메시지 수 · 마지막 말을 알려고).
// 관련 채팅 파일들의 이름 · 수정 시각 · 크기가 그대로면 지난번 응답을 그대로 다시 보낸다.
// 새로 읽었을 땐 응답 항목마다 마지막 메시지의 보이는 번역문 · 내 말 여부 · 만든 프리셋을 덧붙여, 화면 쪽 확장이 미리보기를 화면처럼 만들 수 있게 한다.
const chatMemo = new Map();

// 기억 칸: 꺼낼 때 맨 뒤로 옮기고, 넣을 때 상한을 넘으면 가장 오래 안 쓴 것부터 뺌(같은 키는 바꿔 넣음)
function memoGet(map, key) {
    const hit = map.get(key);
    if (hit !== undefined) { map.delete(key); map.set(key, hit); }
    return hit;
}
function memoSet(map, key, value, max) {
    map.delete(key);
    map.set(key, value);
    while (map.size > max) map.delete(map.keys().next().value);
}

// 채팅 파일 조각 크기. 처음엔 작게 읽고 모자라면 4배씩 넓힘
const HEAD_CHUNK = 64 * 1024;          // 앞 조각 · 펼쳐 보기의 앞 · 끝 조각 첫 크기
const TAIL_CHUNK = 256 * 1024;         // 마지막 메시지 찾기의 끝 조각 첫 크기
const RECENT_MAX = 20;                 // 캐릭터 메시지 여러 개를 줄 때 상한
const CHUNK_LIMIT = 64 * 1024 * 1024;  // 미리보기 칸용으로 넓힐 상한. 넘으면 못 찾은 것으로
const PEEK_WHOLE_MAX = 512 * 1024;     // 펼쳐 보기: 이보다 작은 파일은 통째로 보냄

// 파일 앞(tail 이 거짓) 또는 끝에서 first 바이트 조각을 읽어 pick(글, 파일 전체인지)에 넘김.
// pick 이 undefined 를 돌려주면 조각을 4배로 넓혀 다시. 파일 전체를 읽었거나 조각이 max 에 이르면 그때 pick 이 준 값(undefined 일 수 있음). 읽기 오류는 던짐.
// 비동기로 읽음: 채팅 목록 하나에 파일 수십 개를 읽는 동안 서버가 다른 요청을 못 받고 멈추지 않게
async function readEdge(file, { tail = false, first, max = Infinity }, pick) {
    const fh = await fsp.open(file, 'r');
    try {
        const size = (await fh.stat()).size;
        for (let want = first; ; want *= 4) {
            const len = Math.min(size, want);
            const buf = Buffer.alloc(len);
            const { bytesRead: n } = await fh.read(buf, 0, len, tail ? size - len : 0);
            const whole = len === size;
            const out = pick(buf.subarray(0, n).toString('utf8'), whole);
            if (out !== undefined || whole || want >= max) return out;
        }
    } finally { await fh.close(); }
}

// 파일 끝 조각만 읽어 마지막 줄(마지막 메시지)을 얻음
async function lastMessage(file) {
    try {
        return await readEdge(file, { tail: true, first: TAIL_CHUNK, max: CHUNK_LIMIT }, (raw, whole) => {
            const text = raw.trimEnd();
            const at = text.lastIndexOf('\n');
            if (at < 0 && !whole) return undefined;
            try { return JSON.parse(text.slice(at + 1)); } catch { return null; }
        }) ?? null;
    } catch { return null; }
}

// 파일 끝 조각에서 거꾸로 올라가며 캐릭터가 한 마지막 메시지(내 말 · 시스템 글이 아닌 것)를 얻음.
// 캐릭터 목록 창 미리보기가 '그 캐릭터의 마지막 대사'를 보여 주는데, 맨 끝 줄이 내 말이면 내 말이 떴음.
// 조각 맨 앞 줄은 잘렸을 수 있어(파일 처음부터 읽은 게 아니면) 건너뛰고, 못 찾으면 조각을 넓혀 다시 읽음
async function lastCharacterMessage(file) {
    try {
        return await readEdge(file, { tail: true, first: TAIL_CHUNK, max: CHUNK_LIMIT }, (text, whole) => {
            const lines = text.split('\n');
            for (let i = lines.length - 1; i >= (whole ? 0 : 1); i--) {
                if (!lines[i].trim()) continue;
                let m;
                try { m = JSON.parse(lines[i]); } catch { continue; }
                if (m && typeof m.mes === 'string' && !m.is_user && !m.is_system && !('chat_metadata' in m)) return m;
            }
            return undefined;
        }) ?? null;
    } catch { return null; }
}

// 끝에서부터 캐릭터 메시지를 n 개까지(가장 최근 것이 앞). 마지막 메시지에 대사가 없을 때 그 앞 메시지에서 찾으려고
async function lastCharacterMessages(file, n) {
    try {
        return await readEdge(file, { tail: true, first: TAIL_CHUNK, max: CHUNK_LIMIT }, (text, whole) => {
            const lines = text.split('\n'), found = [];
            for (let i = lines.length - 1; i >= (whole ? 0 : 1) && found.length < n; i--) {
                if (!lines[i].trim()) continue;
                let m;
                try { m = JSON.parse(lines[i]); } catch { continue; }
                if (m && typeof m.mes === 'string' && !m.is_user && !m.is_system && !('chat_metadata' in m)) found.push(m);
            }
            return found.length >= n || whole ? found : undefined;
        }) ?? [];
    } catch { return []; }
}

// 파일 앞 조각만 읽어 첫 메시지(머리 줄 다음 줄)를 얻음. 채팅 이름의 날짜는 분기 채팅이면 원래 채팅 것이라 시작 날짜로 못 씀
async function firstMessage(file, withHead = false) {
    try {
        return await readEdge(file, { first: HEAD_CHUNK, max: CHUNK_LIMIT }, (text, whole) => {
            const lines = text.split('\n');
            if (lines.length <= 2 && !whole) return undefined;
            // 머리 줄(채팅 정보)은 크면 수백 KB 라 통째로 해석하지 않고 분기 표시(main_chat)가 있는지만 글자로 봄
            const head = withHead ? { branch: /"main_chat"\s*:\s*"[^"]/.test(lines[0]) } : null;
            for (const l of lines.slice(1, whole ? undefined : -1)) { try { const m = JSON.parse(l); if (m && typeof m.mes === 'string') return withHead ? { m, head } : m; } catch { /* 깨진 줄 */ } }
            return withHead ? { m: null, head } : null;
        }) ?? null;
    } catch { return null; }
}

// 채팅 파일 관리 창에 보내는 마지막 글 앞 · 뒤 조각 길이(글자)
const PREVIEW_CUT = 1500;
// 채팅 파일마다 마지막 메시지에서 뽑은 칸(+ 찾기 창이면 첫 메시지 날짜 · 분기 표시)을 파일 수정 시각 · 크기로 기억해 두고, 그대로면 파일을 다시 안 읽음.
// 뽑은 칸만 둠(스와이프 기록 등 메시지 전체는 안 둠). 이 수를 넘으면 가장 오래 안 쓴 것부터 뺌
const fileMemo = new Map();
const FILE_MEMO_MAX = 500;
async function previewOf(file, withSource) {
    const st = await fsp.stat(file).catch(() => null);
    if (!st) return null;
    const stamp = `${st.mtimeMs}:${st.size}`;
    let hit = memoGet(fileMemo, file);
    if (!hit || hit.stamp !== stamp) {
        const last = await lastMessage(file);
        const display = typeof last?.extra?.display_text === 'string' ? last.extra.display_text : '';
        hit = {
            stamp,
            last: last && typeof last === 'object' ? {
                display,
                isUser: !!last.is_user,
                preset: typeof last.extra?.regex_preset === 'string' ? last.extra.regex_preset : '',
                // 찾기 창은 번역문이 없을 때만 원문을 씀 → 번역문이 있으면 원문은 안 둠
                mes: !display && typeof last.mes === 'string' ? last.mes : '',
            } : null,
            first: undefined,
        };
        memoSet(fileMemo, file, hit, FILE_MEMO_MAX);
    }
    if (withSource && hit.last && hit.first === undefined) {
        const r = await firstMessage(file, true);
        hit.first = { date: r?.m?.send_date, branch: !!r?.head?.branch, born: st.birthtimeMs };
    }
    return hit;
}

// 항목을 몇 개씩 나눠 동시에 읽음(채팅 수백 개를 한꺼번에 열지 않게)
const READ_AT_ONCE = 8;
async function addPreviewFields(items, fileOf, withSource = false) {
    const todo = items.filter(item => item && typeof item === 'object' && item.file_name && !('display_mes' in item));
    let next = 0;
    const worker = async () => {
        while (next < todo.length) {
            const item = todo[next++];
            const file = fileOf(item);
            const memo = file ? await previewOf(file, withSource) : null;
            const last = memo?.last;
            if (!last) continue;
            item.display_mes = last.display;
            item.mes_is_user = last.isUser;
            item.mes_preset = last.preset;
            // 채팅 파일 관리 창(찾기): 마지막 글을 통째로 보내면 채팅 수십 개에 응답이 MB 단위로 커지고 화면 쪽에서 글마다 정규식을 돌려 창이 늦게 떴음
            // → 화면에 보일 글(번역문 먼저)의 앞 · 뒤 조각만. 앞은 줄의 마지막 글 두 줄, 뒤는 미리보기(끝 400자)에 씀
            if (withSource) {
                const src = item.display_mes || last.mes;
                item.preview_head = src.slice(0, PREVIEW_CUT);
                item.preview_tail = src.length > PREVIEW_CUT ? src.slice(-PREVIEW_CUT) : src;
                // 답이 앞 조각보다 긴 태그 덩어리(추론 글 등)로 시작하면 앞 조각이 통째로 그 덩어리라 화면에서 숨겨져 빈 줄이 됨
                // → 그 덩어리가 닫힌 뒤부터 한 조각 더(숨길지는 화면 쪽 정규식이 정함: 본문이 태그로 감싸인 답도 있어 여기서 지우지 않음)
                const open = /^\s*<([A-Za-z][\w-]*)[^>]*>/.exec(src);
                if (open) {
                    const close = src.toLowerCase().indexOf(`</${open[1].toLowerCase()}>`, open[0].length);
                    const end = close < 0 ? -1 : close + open[1].length + 3;
                    if (end > PREVIEW_CUT) item.preview_after = src.slice(end).trimStart().slice(0, PREVIEW_CUT);
                }
                item.display_mes = '';
                const first = memo.first;
                if (first?.date) item.first_date = first.date;   // 찾기 응답의 미리보기는 끝 400자로 잘려 있어 통째로 한 번 더
                // 분기 채팅은 모채팅 메시지(보낸 시각 포함)를 그대로 복사해 '마지막 대화'가 모채팅 시각이라, 방금 만든 분기도 '한 달 전'으로 · 최근순 아래에 떴음
                // → 분기 채팅이면 파일을 만든 시각도 보냄(화면에서 마지막 대화와 둘 중 늦은 쪽을 씀)
                if (first?.branch && first.born > 0) item.branch_born = Math.round(first.born);
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(READ_AT_ONCE, todo.length) }, worker));
}

// 기억해 둔 채팅 목록 응답 수 상한(사용자 · 캐릭터 · 찾기 글마다 하나씩 쌓임). 넘으면 가장 오래 안 쓴 것부터 뺌
const CHAT_MEMO_MAX = 400;
// memo: 꺼져 있으면 응답을 기억해 두었다 다시 쓰는 것만 안 하고, 미리보기 칸은 그대로 붙임
function cachedList(key, stampOf, fileOf, withSource = false, memo = true) {
    return async (request, response, next) => {
        if (isPaused()) return next();
        const useMemo = memo && !memoResting();
        let memoKey, stamp;
        try {
            memoKey = `${request.user.profile?.handle ?? ''}|${key}|${JSON.stringify(request.body ?? {})}`;
            stamp = useMemo ? await stampOf(request) : '';
        } catch { return next(); }
        const hit = useMemo && memoGet(chatMemo, memoKey);
        if (hit && hit.stamp === stamp) return response.type('application/json').send(hit.json);
        // 지문이 바뀐 옛 응답은 바로 뺌(새 응답이 200 이 아니어서 안 적혀도 옛 것이 남지 않게)
        if (hit) chatMemo.delete(memoKey);
        // 원래 처리기가 보내는 응답을 받아 적어 둠. 미리보기 칸은 파일을 비동기로 읽어 붙인 뒤 보냄
        const send = response.send.bind(response);
        response.send = (value) => {
            response.send = send;
            if (!(Array.isArray(value) && response.statusCode === 200)) return send(value);
            addPreviewFields(value, (item) => fileOf(request, item), withSource).then(() => {
                const json = JSON.stringify(value);
                if (useMemo) memoSet(chatMemo, memoKey, { stamp, json }, CHAT_MEMO_MAX);
                response.type('application/json').send(json);
            }).catch((e) => {
                console.warn(`${TAG} 채팅 목록 기억 실패: ${e.message}`);
                if (!response.headersSent) send(value);
            });
            return response;
        };
        next();
    };
}

// 폴더 지문(index.mjs 의 folderStamp 와 같은 형식)을 비동기로: 파일 이름 · 수정 시각 · 크기를 이어 붙인 글
async function folderStampAsync(dir, ext) {
    let names;
    try { names = await fsp.readdir(dir); } catch { return '(없음)'; }
    names = names.sort().filter(name => !ext || path.extname(name).toLowerCase() === ext);
    const stats = await Promise.all(names.map(name => fsp.stat(path.join(dir, name)).catch(() => null)));
    return names.map((name, i) => `${name}\t${stats[i] ? `${stats[i].mtimeMs}\t${stats[i].size}` : '?'}\n`).join('');
}

export async function setupChats({ load, putFirst, makeLayer, wanted, status, rest, same, resting, routeTaken, watchRoute, isPaused: paused, tag }) {
    isPaused = paused;
    memoResting = () => !!resting?.('chat_cache');
    TAG = tag;
    // 이 기능을 꺼도 채팅 목록 응답에 미리보기 칸(마지막 글 등)은 붙임: 화면 쪽 채팅 목록 미리보기 · 채팅 파일 관리 창이 그 칸을 씀.
    // 끄면 '바뀌지 않았으면 기억해 둔 응답 다시 쓰기'만 안 함
    const memo = wanted('chat_cache');
    status.chat_cache = memo ? 'on' : 'off';
    const fail = (why) => { if (memo) rest('chat_cache', why); else console.warn(`${TAG} 채팅 목록 미리보기 칸을 못 붙임: ${why}`); };
    let chatsRouter, charactersRouter;
    try { chatsRouter = (await load('src/endpoints/chats.js')).router; charactersRouter = (await load('src/endpoints/characters.js')).router; } catch (e) { return fail(`본체 모듈을 못 읽음(${e.message})`); }
    const has = (router, p) => router?.stack?.some(l => l.route?.path === p && l.route.methods?.post);
    if (!has(chatsRouter, '/recent') || !has(charactersRouter, '/chats')) return fail('채팅 목록 처리기를 못 찾음');
    const TAKEN = '다른 서버 플러그인이 이미 채팅 목록 불러오기를 맡고 있어요';
    if (memo && same && [[chatsRouter, '/recent'], [charactersRouter, '/chats'], [chatsRouter, '/search']].some(([r, p]) => routeTaken(r, p))) same('chat_cache', TAKEN);

    const charDir = (request, avatar) => path.join(request.user.directories.chats, String(avatar || '').replace('.png', ''));
    // 최근 채팅: 모든 캐릭터 채팅 폴더 + 그룹 채팅 + 그룹 정의 + 캐릭터 목록
    putFirst(chatsRouter, makeLayer('post', '/recent', cachedList('recent', async (request) => {
        const d = request.user.directories;
        const [chats, groupChats, groups, characters, entries] = await Promise.all([
            folderStampAsync(d.chats, '.jsonl'), folderStampAsync(d.groupChats, '.jsonl'), folderStampAsync(d.groups, '.json'),
            fsp.readdir(d.characters), fsp.readdir(d.chats, { withFileTypes: true }),
        ]);
        let out = chats + groupChats + groups + characters.filter(f => f.endsWith('.png')).sort().join('|');
        const dirs = entries.filter(e => e.isDirectory()).map(e => e.name);
        const stamps = await Promise.all(dirs.map(name => folderStampAsync(path.join(d.chats, name), '.jsonl')));
        dirs.forEach((name, i) => { out += `\n[${name}]\n${stamps[i]}`; });
        return out;
    }, (request, item) => (item.group
        ? path.join(request.user.directories.groupChats, item.file_name)
        : item.avatar ? path.join(charDir(request, item.avatar), item.file_name) : path.join(request.user.directories.chats, item.file_name)), false, memo)));
    // 캐릭터 채팅 목록: 그 캐릭터 폴더만
    putFirst(charactersRouter, makeLayer('post', '/chats', cachedList('chats', (request) => {
        if (!request.body?.avatar_url) throw new Error('no avatar');
        return folderStampAsync(charDir(request, request.body.avatar_url), '.jsonl');
    }, (request, item) => path.join(charDir(request, request.body.avatar_url), item.file_name), false, memo)));
    // 채팅 파일 관리 창(찾기): 그 캐릭터 폴더 또는 그룹 채팅 폴더. 항목의 file_name 은 확장자 없는 이름
    if (has(chatsRouter, '/search')) putFirst(chatsRouter, makeLayer('post', '/search', cachedList('search', (request) => {
        const d = request.user.directories;
        if (request.body?.group_id) return Promise.all([folderStampAsync(d.groupChats, '.jsonl'), folderStampAsync(d.groups, '.json')]).then(([a, b]) => a + b);
        if (!request.body?.avatar_url) throw new Error('no avatar');
        return folderStampAsync(charDir(request, request.body.avatar_url), '.jsonl');
    }, (request, item) => (request.body?.group_id
        ? path.join(request.user.directories.groupChats, `${item.file_name}.jsonl`)
        : path.join(charDir(request, request.body.avatar_url), `${item.file_name}.jsonl`)), true, memo)));
    if (watchRoute) for (const [r, p] of [[chatsRouter, '/recent'], [charactersRouter, '/chats'], [chatsRouter, '/search']]) watchRoute(r, p, ['chat_cache'], TAKEN);
}

// ───────── 마지막 메시지 시각(캐릭터 목록 창의 '마지막 대화') ─────────
// 실리태번의 date_last_chat 은 채팅 파일 수정 시각이라 백업을 풀거나 기기를 옮기면 대화 없이도 '오늘'이 됨.
// 채팅 파일마다 끝 조각에서 마지막 메시지의 send_date 를 글 그대로 읽어 줌(형식이 여럿이라 날짜로 바꾸는 건 화면이 실리태번 함수로).
// 파일의 수정 시각과 크기가 그대로면 다시 읽지 않음. 채팅 파일은 읽기만
const sentMemo = new Map();
const SENT_MEMO_MAX = 20000;
const SENT_READ_AT_ONCE = 16;   // 한 번에 여는 파일 수(정한 값, 잰 값 아님): 수백 개를 한꺼번에 열지 않게

/** 채팅 파일의 마지막 메시지 send_date. 메시지가 없거나(머리 줄만) 마지막 메시지에 send_date 가 없으면 null */
async function lastSentDate(file, st) {
    const key = `${st.mtimeMs}:${st.size}`;
    const hit = memoGet(sentMemo, file);
    if (hit && hit.key === key) return hit.sent;
    let sent = null;
    try {
        sent = await readEdge(file, { tail: true, first: TAIL_CHUNK, max: CHUNK_LIMIT }, (text, whole) => {
            const lines = text.split('\n');
            // 조각 맨 앞 줄은 잘렸을 수 있어(파일 처음부터 읽은 게 아니면) 건너뜀. 깨진 줄(쓰다 만 끝 줄)도 건너뜀
            for (let i = lines.length - 1; i >= (whole ? 0 : 1); i--) {
                if (!lines[i].trim()) continue;
                let m;
                try { m = JSON.parse(lines[i]); } catch { continue; }
                if (!m || typeof m !== 'object') continue;
                if ('chat_metadata' in m || !('mes' in m)) return null;   // 머리 줄까지 왔으면 메시지가 없음
                const at = m.send_date;
                return (typeof at === 'string' && at.trim()) || (typeof at === 'number' && Number.isFinite(at)) ? at : null;
            }
            return undefined;
        }) ?? null;
    } catch { sent = null; }
    memoSet(sentMemo, file, { key, sent }, SENT_MEMO_MAX);
    return sent;
}

/** 폴더 안 .jsonl 마다 [이름(확장자 뺌), send_date]. send_date 를 못 읽은 파일은 뺌 */
async function sentInFolder(dir) {
    let names;
    try { names = (await fsp.readdir(dir)).filter(name => path.extname(name).toLowerCase() === '.jsonl'); } catch { return []; }
    const out = [];
    for (let i = 0; i < names.length; i += SENT_READ_AT_ONCE) {
        const part = await Promise.all(names.slice(i, i + SENT_READ_AT_ONCE).map(async (name) => {
            const file = path.join(dir, name);
            const st = await fsp.stat(file).catch(() => null);
            return st?.isFile() ? [path.basename(name, path.extname(name)), await lastSentDate(file, st)] : null;
        }));
        for (const x of part) if (x && x[1] !== null) out.push(x);
    }
    return out;
}

/** { characters: { 채팅 폴더 이름: [send_date, …] }, groups: { 그룹 채팅 id: send_date } } */
export async function lastSentDates(directories) {
    const characters = {}, groups = {};
    let dirs = [];
    try { dirs = (await fsp.readdir(directories.chats, { withFileTypes: true })).filter(d => d.isDirectory()).map(d => d.name); } catch { /* 채팅 폴더 없음 */ }
    for (const name of dirs) {
        const found = await sentInFolder(path.join(directories.chats, name));
        if (found.length) characters[name] = found.map(x => x[1]);
    }
    for (const [id, sent] of await sentInFolder(directories.groupChats)) groups[id] = sent;
    return { characters, groups };
}

// 채팅 파일 관리 창의 펼쳐 보기: 채팅을 통째로 보내지 않고 처음 두 마디 · 끝 두 마디만(큰 채팅은 수십 MB 라 통째로 받아 읽으면 화면이 멈췄음).
// 앞은 파일 처음부터 줄 셋(머리 줄 + 두 마디)까지만, 끝은 파일 끝 조각만 읽음. 작은 파일은 통째로(all)
export function chatPeekRoutes(router, route) {
    router.post('/last-sent', route(async (request, response) => response.send(await lastSentDates(request.user.directories))));
    router.post('/chat-peek', route(async (request, response) => {
        const d = request.user.directories;
        const name = path.basename(String(request.body?.file || ''));
        if (!name || name.includes('..')) return response.sendStatus(400);
        const file = request.body?.group
            ? path.join(d.groupChats, `${name}.jsonl`)
            : path.join(d.chats, path.basename(String(request.body?.avatar_url || '')).replace(/\.png$/i, ''), `${name}.jsonl`);
        // avatar_url 이 '..' · '...png' 면 basename 을 거쳐도 '..' 가 남아 채팅 폴더 밖을 가리킴 → 폴더 안인지 한 번 더 봄
        if (!file.startsWith(d.chats) && !file.startsWith(d.groupChats)) return response.sendStatus(400);
        const st = fs.statSync(file, { throwIfNoEntry: false });
        if (!st) return response.sendStatus(404);
        const parse = (lines) => lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(x => x && typeof x === 'object');
        // 마지막 글 하나만(채팅 목록 미리보기가 비었을 때): 스와이프 기록까지 보내면 한 번에 MB 단위라 보일 글만
        if (request.body?.lastOnly) {
            // characterOnly: 내 말 · 시스템 글은 건너뛰고 캐릭터의 마지막 메시지(캐릭터 목록 창 미리보기)
            const m = request.body?.characterOnly ? await lastCharacterMessage(file) : await lastMessage(file);
            if (!m || typeof m.mes !== 'string') return response.send({ last: null });
            const shownOf = (x) => (typeof x.extra?.display_text === 'string' && x.extra.display_text ? x.extra.display_text : x.mes);
            const shown = shownOf(m);
            // recent: 캐릭터 메시지 여러 개(캐릭터 목록 창 마지막 대사). 옛 화면은 이 칸을 모르고 last 만 씀
            const recent = Math.min(Number(request.body?.recent) || 0, RECENT_MAX);
            const lasts = request.body?.characterOnly && recent > 1 ? (await lastCharacterMessages(file, recent)).map(shownOf) : undefined;
            return response.send({ lasts, last: { text: shown, is_user: !!m.is_user, preset: typeof m.extra?.regex_preset === 'string' ? m.extra.regex_preset : '' } });
        }
        if (st.size <= PEEK_WHOLE_MAX) return response.send({ all: parse(fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) });
        const headText = await readEdge(file, { first: HEAD_CHUNK }, (text, whole) => (whole || text.split('\n').length > 3 ? text : undefined));
        const tailText = await readEdge(file, { tail: true, first: HEAD_CHUNK }, (text, whole) => (whole || text.trimEnd().split('\n').length > 2 ? text : undefined));
        const head = parse(headText.split('\n').slice(0, 3));
        const tail = parse(tailText.trimEnd().split('\n').slice(-2));
        response.send({ head, tail });
    }));
}
