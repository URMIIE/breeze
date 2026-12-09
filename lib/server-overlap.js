// 서버 플러그인 기능의 겹침을 서버 기능 줄(srv:*)에 알림.
// ① 서버가 알아챈 것: /status 의 기능 값이 'same: 까닭'(같은 주소를 다른 플러그인이 맡음, 고칠 자리를 다른 쪽이 이미 고침 등)
// ② 화면에서만 볼 수 있는 것: 서버가 조각을 끼워 보낸다고 한 파일(patchUrls)을 받아 보면 breeze 표시(머리글)가 없음
//    → 다른 서버 쪽이 그 파일을 breeze 보다 먼저 대신 보냄
// 탭 그림의 겹침은 탭 그림 지키기(lib/tab-icon.js)가 남의 바뀜을 되돌릴 때 알림
import { SERVER_FEATURES } from '../features.js';

const PATCH_HEADER = 'X-Breeze-Patch';
const SAME_BACK = '그쪽을 끄고 실리태번 서버를 다시 켜면 breeze가 다시 맡아요.';
const NOTICE_BACK = '그쪽을 끄고 새로고침하면 이 알림이 없어져요.';

const idsOf = (name) => SERVER_FEATURES.filter(f => f.server.includes(name)).map(f => f.id);
const isOn = (d, name) => d.features?.[name] === 'on';

function fromServer(d) {
    const out = new Map();   // srv id → 까닭들
    for (const [name, v] of Object.entries(d.features || {})) {
        const m = /^same:\s*(.*)$/.exec(String(v));
        if (m) for (const id of idsOf(name)) (out.get(id) || out.set(id, new Set()).get(id)).add(m[1]);
    }
    return out;
}

// 조각을 끼운다고 한 파일을 머리만 받아(HEAD) 끼운 기능 표시를 봄. 받지 못하면(연결 끊김 등) 모름 → 알리지 않음
async function servedByOther(d) {
    const missing = new Set();   // 서버 기능 이름
    await Promise.all(Object.entries(d.patchUrls || {}).map(async ([url, names]) => {
        let res;
        try { res = await fetch(url, { method: 'HEAD', cache: 'no-store' }); } catch { return; }
        if (!res.ok) return;
        const got = new Set(String(res.headers.get(PATCH_HEADER) ?? '').split(',').filter(Boolean));
        for (const name of names) if (isOn(d, name) && !got.has(name)) missing.add(name);
    }));
    return missing;
}

/** d: 서버 /status 답, report(id, kind, info): 기능 줄 상태 알리기, askAgain: 서버에 다시 묻기 */
export async function checkServerOverlap(d, { report, askAgain }) {
    if (!d?.features || d.paused) return;
    const found = fromServer(d);
    let missing = await servedByOther(d);
    // 머리만 받는 사이 서버가 그 자리를 처음 맞춰 보고 쉬게 됐을 수 있음 → 다시 물어 아직 켜져 있는 것만
    if (missing.size) {
        const again = await askAgain();
        missing = new Set([...missing].filter(name => isOn(again || {}, name)));
    }
    for (const name of missing) for (const id of idsOf(name)) (found.get(id) || found.set(id, new Set()).get(id)).add('다른 서버 플러그인이 이 기능이 고칠 실리태번 파일을 breeze보다 먼저 보내고 있어요');
    for (const [id, whys] of found) report(id, 'same', { saw: [...whys].join(' / '), who: { kind: 'unknown' }, back: SAME_BACK });

}

/** 탭 그림 지키기가 남의 바뀜을 되돌렸을 때 */
export function tabIconTaken(report, stack = '') {
    report('srv:tab_icon', 'notice', { saw: '다른 확장이나 테마가 탭 그림을 바꾸려 했어요. breeze가 고른 그림으로 되돌려 둬요', who: { kind: 'unknown' }, whoLater: stack ? () => import('./who.js').then(w => w.fromStack(stack)) : undefined, back: NOTICE_BACK });
}
