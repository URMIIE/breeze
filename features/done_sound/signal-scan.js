// 다른 확장의 '일 끝남' 이벤트 이름 미리 찾기: 깔린 확장의 코드를 읽어 끝 이벤트 이름과 AI 요청을 보내는지를 찾고 결과를 브라우저에 기억한다.
import { readStore, writeStore } from '../../lib/util.js';

// 깔린 확장의 코드에서 ‘끝남’ 이벤트 이름을 미리 찾음: 그 일을 한 번 시켜 볼 때까지 기다리지 않고 목록에 나오게.
// 확장마다 처음 읽는 파일과 그 파일이 바로 불러오는 파일까지만 봄(설정 칸을 처음 열 때 한 번, 결과는 기억)
let scanned = null;
// 확장마다 찾은 이벤트 이름을 브라우저에 기억해 두는 키({ '폴더@버전': [이벤트 이름] }). 깨진 값이면 빈 표로
const SCAN_STORE = 'etk-signal-scan-2';
const readScan = () => { const v = readStore(SCAN_STORE, {}); return v && typeof v === 'object' ? v : {}; };
const DONE_WORD = /(done|finish|complete|end(ed)?|ready|arriv|success|stop)(\b|_|-|:|$)/i;
// 끝나기 직전 · 화면 그리기 · 내보내기 · 불러오기 같은 이벤트는 ‘일이 끝나 알려 줄 때’가 아니라서 뺌
// 생성(generation) 끝은 이 기능이 원래 알아서 알리므로, 다른 확장이 따로 내는 생성 끝 이벤트는 겹쳐서 뺌
const NOT_DONE = /before|render|iframe|export|import|start|begin|init|load|open|update|change|generation/i;
export const isDoneName = (n) => DONE_WORD.test(n) && !NOT_DONE.test(n);
// getCtx = 실리태번 context 를 돌려주는 함수(처음 찾을 때만 부름), own = breeze 폴더 이름(자기 자신은 뺌)
export function scanSignals(getCtx, own) {
    if (scanned) return scanned;
    const c = getCtx();
    const core = new Set(Object.values(c.eventTypes || {}));
    // AI 요청을 보낼 수 있는 확장도 미리 알아 둠(코드에 생성 요청을 부르는 곳이 있는지): 요청을 한 번 보낸 뒤에야 목록에 오르면,
    //   처음 쓰는 확장은 한 번은 소리 없이 지나가고 나서야 켤 수 있었음. '::ai' 는 이벤트 이름이 될 수 없는 표시
    const AI_CALL = /generateRaw|generateQuietPrompt|ConnectionManagerRequestService|sendRequest\s*\(|\/api\/backends\/[\w-]+\/generate|chat-completions\/generate|\/api\/openai\/generate/;
    const grab = (code, out) => {
        if (AI_CALL.test(code)) out.add('::ai');
        for (const m of code.matchAll(/(?:\.emit|\.emitAndWait|new CustomEvent|dispatchEvent\(\s*new Event)\(\s*['"`]([\w:.\-]{3,60})['"`]/g)) if (isDoneName(m[1]) && !core.has(m[1])) out.add(m[1]);
    };
    scanned = (async () => {
        const found = new Map();   // 이벤트 이름 → 확장 폴더
        let list = [];
        try { list = (await (await fetch('/api/extensions/discover')).json()).filter(x => x.type !== 'system').map(x => x.name.replace(/^third-party\//, '')); } catch { return found; }
        const off = new Set((c.extensionSettings.disabledExtensions || []).map(x => x.replace(/^third-party\//, '')));
        // 지난번 결과는 한 번만 읽음(확장마다 자기 칸만 보므로 찾는 사이 다른 확장이 적은 것은 필요 없음)
        const cache = readScan();
        await Promise.all(list.filter(x => x !== own && !off.has(x)).map(async folder => {
            const base = `/scripts/extensions/third-party/${encodeURIComponent(folder)}/`;
            try {
                const man = await (await fetch(`${base}manifest.json`)).json();
                if (!man?.js) return;
                // 확장 버전이 같으면 지난번 결과를 씀(큰 확장은 파일이 수백 개라 매번 다 읽으면 느림)
                const cacheKey = `${folder}@${man.version || ''}`;
                let names;
                if (Array.isArray(cache[cacheKey])) names = new Set(cache[cacheKey]);
                else {
                    names = new Set();
                    // 그 확장 폴더 안에서 불러오는 파일을 끝까지 따라감(몇 단계에서 멈추면, 기능 파일을 수백 개로 나눠 묶는 확장의 안쪽 이벤트를 못 찾음)
                    const root = new URL(base, location.origin).pathname, seenUrl = new Set();
                    const sub = (code, from) => [...code.matchAll(/['"](\.{1,2}\/[^'"\s]+\.js)['"]/g)].map(m => new URL(m[1], location.origin + from).pathname).filter(u => u.startsWith(root) && !seenUrl.has(u) && seenUrl.add(u));
                    let level = [new URL(base + man.js, location.origin).pathname];
                    seenUrl.add(level[0]);
                    while (level.length && seenUrl.size <= 800) {
                        const next = [];
                        for (let i = 0; i < level.length; i += 24) {   // 한 번에 24개씩 받아 서버에 몰리지 않게
                            await Promise.all(level.slice(i, i + 24).map(async u => { try { const code = await (await fetch(u)).text(); grab(code, names); next.push(...sub(code, u)); } catch { /* 없음 */ } }));
                        }
                        level = next;
                    }
                    // 확장 여러 개를 한꺼번에 읽으므로 적기 직전에 다시 읽어 그 확장 칸만 더함: 처음 읽어 둔 것에 적으면 먼저 끝난 확장의 결과를 지웠음(다음에 또 다 읽음). 옛 버전 칸은 지움
                    const now = readScan();
                    for (const k of Object.keys(now)) if (k.startsWith(`${folder}@`)) delete now[k];
                    now[cacheKey] = [...names];
                    writeStore(SCAN_STORE, now);
                }
                // 같은 이벤트를 여러 확장이 내기도 함(번역 이벤트를 다른 번역 확장도 그대로 냄): 확장들을 모두 적어 둠
                for (const n of names) found.set(n, [...new Set([...(found.get(n) || '').split('|').filter(Boolean), folder])].sort().join('|'));
            } catch { /* 못 읽음 */ }
        }));
        return found;
    })();
    return scanned;
}
