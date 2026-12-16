// 목록 기억: 테마 이름표와 봇 목록. index.mjs 가 부르고, 이 파일이 없으면 index.mjs 는 예전처럼 전부 읽는다
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

// ───────── 테마 이름표 ─────────
// '쓸 때만 받기'로 테마를 보낼 때 나머지 테마는 이름만 보내는데, 이름이 파일 안에 있어서 전에는 매번 전부 열었다.
// 파일마다 수정 시각, 크기, 이름을 기억해 두고 달라진 파일만 다시 연다. 지금 테마는 그 파일 하나만 읽어 내용째 보낸다.
// 표는 테마 폴더 경로마다 따로(사용자마다 폴더가 다름)
const themeTables = new Map();   // 폴더 → Map(파일 → { mtimeMs, size, broken, name })
const THEME_TABLES_MAX = 16;
export const themeStats = { opened: 0 };   // 시험용: 연 파일 수

function readJson(file) {
    themeStats.opened++;
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

// 실리태번 readAndParseFromDirectory 와 같은 순서, 같은 건너뛰기(깨진 JSON 은 뺌)
export function lazyThemeList(dir, currentTheme) {
    const files = fs.readdirSync(dir).filter(x => path.parse(x).ext == '.json').sort();
    let table = themeTables.get(dir);
    if (table) themeTables.delete(dir); else table = new Map();
    themeTables.set(dir, table);
    while (themeTables.size > THEME_TABLES_MAX) themeTables.delete(themeTables.keys().next().value);

    const seen = new Set();
    const list = [];
    for (const file of files) {
        seen.add(file);
        const full = path.join(dir, file);
        const st = fs.statSync(full, { throwIfNoEntry: false });
        if (!st) continue;
        let hit = table.get(file);
        let data;
        if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
            try { data = readJson(full); hit = { mtimeMs: st.mtimeMs, size: st.size, broken: false, name: data?.name }; } catch { hit = { mtimeMs: st.mtimeMs, size: st.size, broken: true }; }
            table.set(file, hit);
        }
        if (hit.broken) continue;
        if (currentTheme != null && hit.name === currentTheme) {
            // 다시 읽다 실패하면(그 사이 지워짐, 쓰는 중) 실리태번처럼 그 파일은 뺌
            if (data === undefined) { try { data = readJson(full); } catch { continue; } }
            list.push(data);
            continue;
        }
        list.push({ name: hit.name, __lazyFile: file });
    }
    for (const file of table.keys()) if (!seen.has(file)) table.delete(file);
    return list;
}
export function forgetThemes() { themeTables.clear(); }

// ───────── 봇 목록 ─────────
// 봇 목록(/api/characters/all)은 새로고침마다 캐릭터 카드를 전부 읽고 해석한다(실리태번 설정 lazyLoadCharacters 를 켜도 다 읽은 뒤 칸만 줄임).
// 얕은 목록일 때만, 목록에 들어가는 것(캐릭터 카드 파일과 그 봇의 채팅 파일들의 수정 시각, 크기)이 그대로면 지난번 목록 글을 다시 쓴다
async function statLine(file) {
    const st = await fsp.stat(file).catch(() => null);
    return st ? `${st.mtimeMs}\t${st.ctimeMs}\t${st.size}` : '?';
}
export async function charactersStamp(directories) {
    let names;
    try { names = (await fsp.readdir(directories.characters)).filter(f => f.endsWith('.png')).sort(); } catch { return '(없음)'; }
    const parts = await Promise.all(names.map(async (name) => {
        const png = await statLine(path.join(directories.characters, name));
        // 실리태번 calculateChatSize 처럼 그 봇 채팅 폴더의 모든 파일
        const chatDir = path.join(directories.chats, name.replace('.png', ''));
        let chats = [];
        try { chats = (await fsp.readdir(chatDir)).sort(); } catch { /* 채팅 없음 */ }
        const lines = await Promise.all(chats.map(async c => `${c}\t${await statLine(path.join(chatDir, c))}`));
        return `${name}\t${png}\n${lines.join('\n')}`;
    }));
    return parts.join('\n');
}

const charMemo = new Map();   // 사용자 → { stamp, json }
const charBuilding = new Map();   // 사용자 → { stamp, promise }: 기억이 빈 채로 동시에 오면 한 번만 만들고 같이 기다림
const CHAR_MEMO_MAX = 16;
export const charStats = { built: 0 };   // 시험용: 원래 처리기를 부른 수

// 원래 처리기를 가짜 응답으로 돌려 목록을 얻는다. 실패면 { code, body }, 원래 처리기가 다음 처리기로 넘기면 { passed: true }
function runOriginal(original, request) {
    return new Promise((resolve) => {
        let code = 200;
        const res = {
            status(c) { code = c; return res; },
            send(body) { resolve({ code, body }); return res; },
            sendStatus(c) { resolve({ code: c, body: undefined }); return res; },
            json(body) { resolve({ code, body }); return res; },
            type() { return res; }, set() { return res; }, setHeader() { return res; },
        };
        Promise.resolve(original(request, res, () => resolve({ passed: true }))).catch(() => resolve({ code: 500, body: undefined }));
    });
}

export async function charactersList(original, request) {
    const who = request.user?.profile?.handle ?? '';
    const stamp = await charactersStamp(request.user.directories);
    const hit = charMemo.get(who);
    if (hit && hit.stamp === stamp) { charMemo.delete(who); charMemo.set(who, hit); return { code: 200, json: hit.json }; }
    const building = charBuilding.get(who);
    if (building && building.stamp === stamp) return building.promise;
    const promise = buildCharacters(original, request, who, stamp).finally(() => {
        if (charBuilding.get(who)?.promise === promise) charBuilding.delete(who);
    });
    charBuilding.set(who, { stamp, promise });
    return promise;
}
async function buildCharacters(original, request, who, stamp) {
    charStats.built++;
    const out = await runOriginal(original, request);
    if (out.passed || out.code !== 200 || !Array.isArray(out.body)) { charMemo.delete(who); return out; }
    const json = JSON.stringify(out.body);
    // 목록을 만드는 사이에 바뀌었으면 기억하지 않음(다음에 다시 만듦)
    if (await charactersStamp(request.user.directories) === stamp) {
        charMemo.delete(who);
        charMemo.set(who, { stamp, json });
        while (charMemo.size > CHAR_MEMO_MAX) charMemo.delete(charMemo.keys().next().value);
    }
    return { code: 200, json };
}
export function forgetCharacters() { charMemo.clear(); charBuilding.clear(); }

// ───────── 실리태번 config.yaml 의 얕은 봇 목록(performance.lazyLoadCharacters) ─────────
// 봇 목록 기억은 얕은 목록일 때만 일한다. breeze 에서 그 기능을 켜고 끌 때 이 값도 같이 바꾼다.
// 주석과 다른 줄은 그대로 두고 그 한 줄만 고친다. 실리태번은 이 값을 켤 때 한 번 읽으므로 서버를 다시 켜야 바뀐다
const LAZY_KEY = /^(\s+)lazyLoadCharacters:(\s*)([^#\s]*)/;
function performanceBlock(lines) {
    const start = lines.findIndex(l => /^performance:\s*(#.*)?$/.test(l));
    if (start < 0) return null;
    let end = start + 1;
    while (end < lines.length && (/^\s/.test(lines[end]) || /^\s*(#.*)?$/.test(lines[end]))) end++;
    return { start, end };
}
/** true, false, 또는 null(파일이나 값이 없음) */
export function readLazyCharacters(file) {
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
    const lines = text.split(/\r?\n/), block = performanceBlock(lines);
    if (!block) return null;
    for (let i = block.start + 1; i < block.end; i++) {
        const m = lines[i].match(LAZY_KEY);
        if (m) return m[3] === 'true' ? true : m[3] === 'false' ? false : null;
    }
    return null;
}
/** 값을 on 으로 맞춘다. 이미 같으면 쓰지 않고 false. 못 쓰면 throw */
export function writeLazyCharacters(file, on) {
    const text = fs.readFileSync(file, 'utf8');
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/), block = performanceBlock(lines), value = on ? 'true' : 'false';
    let done = false;
    if (block) {
        for (let i = block.start + 1; i < block.end && !done; i++) {
            const m = lines[i].match(LAZY_KEY);
            if (!m) continue;
            if (m[3] === value) return false;
            lines[i] = lines[i].replace(LAZY_KEY, `$1lazyLoadCharacters:${m[2] || ' '}${value}`);
            done = true;
        }
        if (!done) {
            const child = lines.slice(block.start + 1, block.end).find(l => /^\s+\S/.test(l) && !/^\s*#/.test(l));
            lines.splice(block.start + 1, 0, `${child ? child.match(/^\s+/)[0] : '  '}lazyLoadCharacters: ${value}`);
        }
    } else {
        if (lines.length && lines[lines.length - 1] === '') lines.pop();
        lines.push('performance:', `  lazyLoadCharacters: ${value}`, '');
    }
    const tmp = `${file}.breeze-tmp`;
    fs.writeFileSync(tmp, lines.join(eol));
    fs.renameSync(tmp, file);
    return true;
}
