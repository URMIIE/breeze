// 프리셋 파일 다루기(프리셋 폴더 기능의 서버 쪽): 이름 바꾸기, 휴지통으로 옮기기, 휴지통 목록, 되살리기, 휴지통에서 지우기, 같은 내용 찾기.
// 실리태번은 이름 바꾸기 주소가 없어 새 이름으로 /save 한 뒤 옛 파일을 /delete 한다(preset-manager.js renamePreset).
// 그러면 지금 화면에 올라온 값이 새 파일에 저장되고 옛 파일은 바로 지워진다(presets.js 의 /delete 는 unlink).
// 그래서 여기서는 파일 이름만 바꾸고(내용은 바이트째 그대로), 지우기는 지우지 않고 사용자 backups 폴더 아래 breeze-preset-trash 로 옮긴다.
// 휴지통: breeze-preset-trash/<api>/<시각>/<프리셋 이름>.json. 30일 지난 것은 목록을 볼 때 비운다.
// 프리셋 사본(preset-backup.mjs, breeze-presets/<api>/<이름>/)도 이름을 바꾸면 같이 옮겨 이력이 따라가게 한다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { DIR_OF_API, canonical } from './preset-backup.mjs';

// 실리태번 presets.js 의 getPresetSettingsByAPI 와 같은 짝(preset-backup.mjs 와 같음)
const TRASH = 'breeze-preset-trash';
const SNAPSHOTS = 'breeze-presets';
const TRASH_DAYS = 30;
const STAMP = /^\d{17}(-\d+)?$/;
const MAX_BATCH = 500;
const MAX_NAME = 200;

let sanitize = null;

// 같은 이름 판정: 한글 조합형(NFD)과 대소문자를 같게 본다(macOS 파일 이름은 대소문자를 안 가림)
const sameKey = (s) => String(s).normalize('NFC').toLowerCase();

function apiOf(body) {
    const api = canonical(String(body?.api || 'openai'));
    return Object.hasOwn(DIR_OF_API, api) ? api : null;   // 'constructor' 같은 물려받은 이름은 막음(경로를 못 만들어 서버가 꺼졌음)
}
// 사용자가 보낸 이름이 폴더 밖을 가리키거나 파일 이름으로 못 쓰는 글이 아닌지
function okName(name) {
    return typeof name === 'string' && name.trim() !== '' && name.length <= MAX_NAME && sanitize(name) === name;
}
const presetDir = (user, api) => user.directories[DIR_OF_API[api]];
const presetFile = (user, api, name) => path.join(presetDir(user, api), `${name}.json`);
const trashRoot = (user, api) => path.join(user.directories.backups, TRASH, api);

/** 폴더 안 프리셋 이름들(.json 뗌) */
function presetNames(user, api) {
    try { return fs.readdirSync(presetDir(user, api)).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)); } catch { return []; }
}

// 시각 이름: 2026-12-08 10:20:30.123 은 20261208102030123(같은 밀리초면 -1, -2 붙임)
function newStamp(root) {
    const d = new Date();
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    const base = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${pad(d.getMilliseconds(), 3)}`;
    let stamp = base;
    for (let i = 1; fs.existsSync(path.join(root, stamp)); i++) stamp = `${base}-${i}`;
    return stamp;
}
function stampTime(stamp) {
    const m = String(stamp).match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{3})/);
    return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6], +m[7]).getTime() : 0;
}

// ───────── 이름 바꾸기 ─────────
// pairs: [{ from, to }]. 하나씩 하고 결과를 돌려준다(한 개가 막혀도 나머지는 한다).
// 막는 것: 이름이 못 쓰는 글, 옛 파일 없음, 새 이름이 다른 파일과 같음(조합형과 대소문자 무시). 같은 파일의 대소문자만 바꾸는 건 됨.
function renameAll(user, api, pairs) {
    const taken = new Map(presetNames(user, api).map(n => [sameKey(n), n]));
    const out = [];
    for (const { from, to } of pairs) {
        if (!okName(from) || !okName(to)) { out.push({ from, to, ok: false, error: 'name' }); continue; }
        if (from === to) { out.push({ from, to, ok: true, same: true }); continue; }
        const src = presetFile(user, api, from);
        if (!fs.existsSync(src)) { out.push({ from, to, ok: false, error: 'missing' }); continue; }
        const holder = taken.get(sameKey(to));
        if (holder !== undefined && sameKey(holder) !== sameKey(from)) { out.push({ from, to, ok: false, error: 'exists' }); continue; }
        try {
            const dst = presetFile(user, api, to);
            if (sameKey(from) === sameKey(to)) {
                // 대소문자를 가리는 디스크(리눅스)에 Foo 와 foo 가 따로 있으면 덮어쓰게 됨: 새 이름 자리에 다른 파일이 있으면 막음
                if (otherFile(src, dst)) { out.push({ from, to, ok: false, error: 'exists' }); continue; }
                // 대소문자나 조합형만 다른 이름: 대소문자를 안 가리는 디스크에서 바로 바꾸면 그대로라 옆 이름을 거쳐 바꾼다
                const mid = path.join(presetDir(user, api), `.breeze-rename-${Date.now()}.json`);
                fs.renameSync(src, mid);
                fs.renameSync(mid, dst);
            } else {
                fs.renameSync(src, dst);
            }
            taken.delete(sameKey(from));
            taken.set(sameKey(to), to);
            moveSnapshots(user, api, from, to);
            out.push({ from, to, ok: true });
        } catch (e) {
            out.push({ from, to, ok: false, error: e.code || e.message });
        }
    }
    return out;
}
// dst 가 src 와 다른 파일로 따로 있는지(대소문자를 안 가리는 디스크에선 같은 파일이 보임)
function otherFile(src, dst) {
    const a = fs.statSync(src, { throwIfNoEntry: false }), b = fs.statSync(dst, { throwIfNoEntry: false });
    return !!b && !!a && (a.ino !== b.ino || a.dev !== b.dev);
}
// 프리셋 사본 폴더도 새 이름으로(새 이름 쪽에 이미 사본이 있으면 섞지 않고 둔다)
function moveSnapshots(user, api, from, to) {
    const base = path.join(user.directories.backups, SNAPSHOTS, api);
    const src = path.join(base, from);
    const dst = path.join(base, to);
    try { if (fs.existsSync(src) && !fs.existsSync(dst)) fs.renameSync(src, dst); } catch { /* 사본은 덤: 못 옮겨도 이름 바꾸기는 됨 */ }
}

// ───────── 휴지통 ─────────
function trashAll(user, api, names) {
    const root = trashRoot(user, api);
    const out = [];
    let stamp = null;
    for (const name of names) {
        if (!okName(name)) { out.push({ name, ok: false, error: 'name' }); continue; }
        const src = presetFile(user, api, name);
        if (!fs.existsSync(src)) { out.push({ name, ok: false, error: 'missing' }); continue; }
        try {
            // 한 번에 지운 것은 한 시각 폴더에(되살릴 때 같이 지운 것끼리 보이게)
            if (!stamp) { stamp = newStamp(root); fs.mkdirSync(path.join(root, stamp), { recursive: true }); }
            fs.renameSync(src, path.join(root, stamp, `${name}.json`));
            out.push({ name, ok: true, id: stamp });
        } catch (e) {
            out.push({ name, ok: false, error: e.code || e.message });
        }
    }
    return out;
}
// 30일 지난 시각 폴더를 비운다(목록을 볼 때만: 늘 도는 일 없음)
function pruneTrash(root) {
    const limit = Date.now() - TRASH_DAYS * 86400000;
    let stamps = [];
    try { stamps = fs.readdirSync(root).filter(s => STAMP.test(s)); } catch { return; }
    for (const s of stamps) if (stampTime(s) < limit) { try { fs.rmSync(path.join(root, s), { recursive: true, force: true }); } catch { /* 다음에 다시 */ } }
}
function trashList(user, api) {
    const root = trashRoot(user, api);
    pruneTrash(root);
    const items = [];
    let stamps = [];
    try { stamps = fs.readdirSync(root).filter(s => STAMP.test(s)); } catch { return items; }
    for (const id of stamps) {
        let files = [];
        try { files = fs.readdirSync(path.join(root, id)).filter(f => f.endsWith('.json')); } catch { continue; }
        for (const f of files) {
            const st = fs.statSync(path.join(root, id, f), { throwIfNoEntry: false });
            if (st) items.push({ id, name: f.slice(0, -5), size: st.size, at: stampTime(id), until: stampTime(id) + TRASH_DAYS * 86400000 });
        }
    }
    return items.sort((a, b) => b.at - a.at || a.name.localeCompare(b.name));
}
function restoreOne(user, api, { id, name }) {
    if (!STAMP.test(String(id)) || !okName(name)) return { ok: false, error: 'name' };
    const src = path.join(trashRoot(user, api), id, `${name}.json`);
    if (!fs.existsSync(src)) return { ok: false, error: 'missing' };
    const taken = presetNames(user, api).some(n => sameKey(n) === sameKey(name));
    if (taken) return { ok: false, error: 'exists' };
    const text = fs.readFileSync(src, 'utf8');
    fs.renameSync(src, presetFile(user, api, name));
    try { fs.rmdirSync(path.join(trashRoot(user, api), id)); } catch { /* 같이 지운 것이 남아 있음 */ }
    return { ok: true, name, text };
}

// 휴지통에서 아주 지우기. items: [{ id, name }]. 휴지통 시각 폴더 안의 .json 만 지운다(경로는 STAMP, okName 으로 막음)
function purgeTrash(user, api, items) {
    const root = trashRoot(user, api);
    const out = [];
    for (const { id, name } of items) {
        if (!STAMP.test(String(id)) || !okName(name)) { out.push({ id, name, ok: false, error: 'name' }); continue; }
        try { fs.unlinkSync(path.join(root, id, `${name}.json`)); } catch (e) { out.push({ id, name, ok: false, error: e.code === 'ENOENT' ? 'missing' : (e.code || e.message) }); continue; }
        try { fs.rmdirSync(path.join(root, id)); } catch { /* 같이 지운 것이 남아 있음 */ }
        out.push({ id, name, ok: true });
    }
    return out;
}

// ───────── 같은 내용 찾기 ─────────
// 파일 크기가 같은 것끼리만 내용을 읽어 지문을 견준다(프리셋을 늘 다 읽지 않게)
function duplicates(user, api) {
    const dir = presetDir(user, api);
    const bySize = new Map();
    for (const name of presetNames(user, api)) {
        const st = fs.statSync(path.join(dir, `${name}.json`), { throwIfNoEntry: false });
        if (!st) continue;
        if (!bySize.has(st.size)) bySize.set(st.size, []);
        bySize.get(st.size).push(name);
    }
    const groups = [];
    for (const names of bySize.values()) {
        if (names.length < 2) continue;
        const byHash = new Map();
        for (const name of names) {
            let hash;
            try { hash = crypto.createHash('sha1').update(fs.readFileSync(path.join(dir, `${name}.json`))).digest('hex'); } catch { continue; }
            if (!byHash.has(hash)) byHash.set(hash, []);
            byHash.get(hash).push(name);
        }
        for (const same of byHash.values()) if (same.length > 1) groups.push(same);
    }
    return groups;
}

/** 경로 붙이기. route 는 index.mjs 의 오류 감싸기, holdWhile 은 처리 중에 서버를 다시 켜지 않게 세는 것 */
export function presetFilesRoutes(router, { root, route, holdWhile, isPaused, isOff = () => false }) {
    sanitize = createRequire(path.join(root, 'package.json'))('sanitize-filename');
    const guard = (fn) => route((req, res) => {
        if (isPaused()) return res.status(503).send({ error: 'paused' });
        if (isOff()) return res.status(503).send({ error: 'off' });   // 서버 플러그인 화면에서 이 기능을 끔
        const api = apiOf(req.body);
        if (!api) return res.sendStatus(400);
        return fn(req, res, api);
    });
    const list = (v) => (Array.isArray(v) ? v.slice(0, MAX_BATCH) : []);
    router.post('/preset-files/rename', guard((req, res, api) => {
        const job = Promise.resolve().then(() => renameAll(req.user, api, list(req.body.pairs).map(p => ({ from: p?.from, to: p?.to }))));
        holdWhile('/preset-files/rename', job);
        return job.then(results => res.send({ results }));
    }));
    router.post('/preset-files/trash', guard((req, res, api) => {
        const job = Promise.resolve().then(() => trashAll(req.user, api, list(req.body.names)));
        holdWhile('/preset-files/trash', job);
        return job.then(results => res.send({ results, days: TRASH_DAYS }));
    }));
    router.post('/preset-files/trash-list', guard((req, res, api) => res.send({ items: trashList(req.user, api), days: TRASH_DAYS })));
    router.post('/preset-files/trash-delete', guard((req, res, api) => {
        const items = req.body.all ? trashList(req.user, api) : list(req.body.items);
        return res.send({ results: purgeTrash(req.user, api, items.map(x => ({ id: x?.id, name: x?.name }))) });
    }));
    router.post('/preset-files/restore', guard((req, res, api) => res.send(restoreOne(req.user, api, req.body || {}))));
    router.post('/preset-files/duplicates', guard((req, res, api) => res.send({ groups: duplicates(req.user, api) })));
}

export const forTest = { apiOf, renameAll, trashAll, trashList, restoreOne, purgeTrash, duplicates, sameKey, setSanitize: (f) => { sanitize = f; } };
