// 깔린 확장들에 새 버전이 있는지 한꺼번에 확인한다.
// 실리태번의 /api/extensions/version 은 요청 하나에 확장 하나이고, 그때마다 저장소를 두 번 받아 온다(fetch).
// 여기서는 받아 오지 않고 저장소의 최신 커밋 번호만 물어(ls-remote) 내 폴더에 이미 들어 있는 커밋인지 견준다. 파일도 참조도 바꾸지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { git, GLOBAL_DIR } from './ext-update-why.mjs';

const AT_ONCE = 12;   // 확장 75개: 3개씩 14초, 12개씩 3.7초
const NETWORK_TIMEOUT = 15 * 1000;   // 안 잰 값: 답이 없는 저장소 하나가 전체를 오래 붙들지 않을 만큼
const NO_GIT = Symbol('git 없음');

/** 실리태번의 사설 주소 차단(1.20부터). 그 파일이 없는 버전이면 막는 것도 없다 */
async function loadRemoteRules(root) {
    const file = path.join(root, 'src', 'git', 'remote-access.js');
    if (!fs.existsSync(file)) return { config: [], prepare: async (url) => url };
    const { getGitRemoteConfig, prepareGitRemoteUrl } = await import(pathToFileURL(file).href);
    return { config: getGitRemoteConfig().flatMap(value => ['-c', value]), prepare: prepareGitRemoteUrl };
}

/** 최신이면 true, 새 버전이 있으면 false, 알 수 없으면 null(주소 없음, 연결 실패, 브랜치 없음) */
export async function isUpToDate(dir, rules) {
    if (!fs.existsSync(path.join(dir, '.git'))) return fs.existsSync(dir) ? true : null;   // 폴더째 넣은 확장은 실리태번도 최신으로 답한다
    const branch = await git(dir, ['symbolic-ref', '-q', '--short', 'HEAD']);
    if (branch.missing) return NO_GIT;
    const origin = await git(dir, ['remote', 'get-url', 'origin']);
    if (!branch.ok || !origin.ok) return null;
    const url = await rules.prepare(origin.out).catch(() => null);
    if (!url) return null;
    const remote = url === origin.out ? 'origin' : url;
    const asked = await git(dir, [...rules.config, 'ls-remote', remote, `refs/heads/${branch.out}`], NETWORK_TIMEOUT);
    const latest = asked.ok ? asked.out.split(/\s+/)[0] : '';
    if (!latest) return null;
    return (await git(dir, ['merge-base', '--is-ancestor', latest, 'HEAD'])).ok;   // 내 폴더에 없는 커밋이면 실패로 끝난다
}

async function checkAll(dirs, rules) {
    const results = new Array(dirs.length);
    let next = 0;
    const worker = async () => {
        while (next < dirs.length) {
            const i = next++;
            results[i] = await isUpToDate(dirs[i], rules);
        }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, worker));
    return results;
}

// 폴더 자리와 이름 걸러내기는 실리태번 /version 처리기와 같다. route: 오류를 500 으로 답하는 감싸기(index.mjs)
export function extVersionsRoutes(router, root, route) {
    const sanitize = createRequire(path.join(root, 'package.json'))('sanitize-filename');
    router.post('/ext-versions', route(async (request, response) => {
        const list = request.body?.extensions;
        if (!Array.isArray(list)) return response.sendStatus(400);
        const known = list.filter(e => typeof e?.name === 'string' && sanitize(e.name));
        const dirs = known.map(e => path.join(e.global ? path.join(root, GLOBAL_DIR) : request.user.directories.extensions, sanitize(e.name)));
        const results = await checkAll(dirs, await loadRemoteRules(root));
        if (results.includes(NO_GIT)) return response.sendStatus(501);   // 화면이 실리태번에 하나씩 묻는다(git 이 없어도 되는 길)
        const versions = known.map((e, i) => ({ name: e.name, isUpToDate: results[i] })).filter(v => v.isUpToDate !== null);
        response.send({ versions });
    }));
}
