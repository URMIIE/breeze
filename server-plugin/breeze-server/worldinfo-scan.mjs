// 월드인포 폴더 화면이 쓰는 것을 월드인포 파일에서 한 번에 읽어 둠: 월드인포마다 항목 수, 켜진 수, 상시 수, 수정 시각(summary)과
// 항목 제목, 키워드(find, 왼쪽 찾기 칸이 항목으로도 찾을 때 씀).
// 화면 쪽에서 월드인포를 하나씩 다 받으면 월드인포가 많을 때 요청이 수십 번이라 서버가 파일을 읽음. 파일이 그대로면(수정 시각, 크기) 지난번 값을 씀.
import fs from 'node:fs';
import path from 'node:path';

const memo = new Map();   // 파일 경로 → { key, summary, find }

function readBook(file) {
    let list = [];
    try {
        list = Object.values(JSON.parse(fs.readFileSync(file, 'utf8'))?.entries || {});
    } catch { /* 깨진 파일: 빈 월드인포로 */ }
    let enabled = 0, constant = 0;
    const find = [];
    for (const e of list) {
        if (!e?.disable) enabled++;
        if (e?.constant) constant++;
        const keys = Array.isArray(e?.key) ? e.key.map(String).filter(k => k.trim()) : [];
        find.push([String(e?.comment ?? ''), keys.join(', ')]);
    }
    return { summary: { entries: list.length, enabled, constant }, find };
}

/** 월드인포 폴더를 훑어 { 월드인포 이름: { summary, find } } 를 돌려줌 */
export function scanWorlds(dir) {
    const out = {};
    for (const f of fs.readdirSync(dir)) {
        if (path.extname(f).toLowerCase() !== '.json') continue;
        const file = path.join(dir, f);
        const st = fs.statSync(file, { throwIfNoEntry: false });
        if (!st) continue;
        const key = `${st.mtimeMs}|${st.size}`;
        let row = memo.get(file);
        if (!row || row.key !== key) {
            const { summary, find } = readBook(file);
            row = { key, summary: { ...summary, mtime: st.mtimeMs }, find };
            memo.set(file, row);
        }
        out[path.basename(f, path.extname(f))] = row;
    }
    return out;
}

const pick = (rows, field) => Object.fromEntries(Object.entries(rows).map(([name, row]) => [name, row[field]]));
export const worldSummary = (dir) => pick(scanWorlds(dir), 'summary');
export const worldFind = (dir) => pick(scanWorlds(dir), 'find');
