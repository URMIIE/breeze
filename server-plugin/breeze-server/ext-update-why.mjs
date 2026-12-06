// 확장 업데이트가 실패한 까닭 찾기: 실리태번은 실패하면 'Internal Server Error' 한 줄만 돌려줌(extensions.js 의 /update).
// 그 처리기는 ① 폴더가 저장소 맨 위인지(checkIsRepo IS_REPO_ROOT) ② fetch origin ③ 지금 브랜치로 pull origin <브랜치> 를 한다.
// 여기서는 그 확장 폴더의 git 상태를 읽기만 해서(아무것도 받거나 바꾸지 않음) 어느 단계에서 왜 막혔는지 한두 줄로 알려 준다.
//   · git status 는 색인 파일을 고쳐 쓰는 일이 있어 GIT_OPTIONAL_LOCKS=0 으로 막음
//   · 원격 확인은 ls-remote(원격 목록을 묻기만, 내 저장소의 참조를 안 바꿈)
//   · 새 판 내용은 실리태번이 실패 직전에 받아 둔 것(fetch 결과)이 있을 때만 견줌
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';

const GLOBAL_DIR = path.join('public', 'scripts', 'extensions', 'third-party');
const LOCAL_TIMEOUT = 15 * 1000;
const NETWORK_TIMEOUT = 30 * 1000;   // 안 잰 값: 느린 연결에서도 ls-remote 한 번은 끝날 만큼
const SHOW_FILES = 3;

// 나온 글은 끝 줄바꿈만 뗌(status 의 첫 줄 앞 빈칸은 상태 글자라 남겨야 함)
function git(cwd, args, timeout = LOCAL_TIMEOUT) {
    const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' };
    return new Promise((resolve) => {
        execFile('git', ['-c', 'core.quotepath=off', ...args], { cwd, timeout, env, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
            resolve({ ok: !err, missing: err?.code === 'ENOENT', out: String(stdout || '').trimEnd(), err: String(stderr || err?.message || '').trim() });
        });
    });
}

const CAUSES = {
    missing: ['확장 폴더가 없어요.', '확장 관리 창을 닫았다 다시 열어 목록을 새로 받아 주세요.'],
    no_git: ['실리태번 서버가 있는 기기에 git이 없어 업데이트할 수 없어요.', 'git을 깔고 실리태번을 다시 켜 주세요.'],
    not_repo: ['확장 설치 주소로 깐 게 아니라 폴더째 넣은 확장이라 업데이트 기록(git)이 없어요.', '확장을 지우고 확장 관리 창의 확장 설치로 다시 깔아 주세요. 직접 고친 것이 있으면 사라져요.'],
    merge_stuck: ['지난 업데이트가 충돌로 멈춘 채 남아 있어요.', '확장을 지우고 다시 깔면 풀려요. 직접 고친 것이 있으면 사라져요.'],
    detached: ['브랜치가 아니라 특정 버전(커밋)에 고정된 확장이에요.', '확장 관리 창의 브랜치 바꾸기에서 브랜치를 골라 주세요.'],
    no_origin: ['처음 받아 온 저장소 주소(origin)가 폴더에 없어요.', '확장을 지우고 다시 깔아 주세요. 직접 고친 것이 있으면 사라져요.'],
    remote_gone: ['저장소에 들어갈 수 없어요. 저장소가 지워졌거나 비공개로 바뀌었어요.', '만든 사람 페이지에서 새 주소를 확인해 주세요.'],
    network: ['저장소에 연결하지 못했어요(인터넷이나 GitHub 연결).', '잠시 뒤 다시 해 보세요.'],
    no_remote_branch: ['저장소에 지금 쓰는 브랜치({branch})가 없어요. 지워졌거나 이름이 바뀌었어요.', '확장 관리 창의 브랜치 바꾸기에서 다른 브랜치를 골라 주세요.'],
    local_changes: ['직접 고친 파일({files})이 새 버전과 겹쳐 덮어쓸 수 없어요.', '지우고 다시 깔면 고친 내용이 사라질 수 있어요. 남길 게 있으면 폴더를 먼저 복사해 두세요.'],
    untracked_conflict: ['새 버전에 들어올 파일과 이름이 같은 파일({files})이 폴더에 이미 있어요.', '지우고 다시 깔면 고친 내용이 사라질 수 있어요. 남길 게 있으면 폴더를 먼저 복사해 두세요.'],
    diverged: ['이 폴더에서 만든 커밋 {count}개와 저장소의 새 커밋이 갈라졌어요.', '지우고 다시 깔면 고친 내용이 사라질 수 있어요. 남길 게 있으면 폴더를 먼저 복사해 두세요.'],
    local_changes_maybe: ['직접 고친 파일이 {count}개 있어요. 새 버전과 겹치면 업데이트가 멈춰요.', '지우고 다시 깔면 고친 내용이 사라질 수 있어요. 남길 게 있으면 폴더를 먼저 복사해 두세요.'],
    unknown: ['git 상태로는 까닭을 찾지 못했어요.', '실리태번 서버 창에서 Updating extension failed 다음 줄을 봐 주세요.'],
};
function cause(code, fill = {}) {
    const put = (s) => s.replace(/\{(\w+)\}/g, (_, k) => String(fill[k] ?? ''));
    const [text, fix] = CAUSES[code];
    return { code, text: put(text), fix: put(fix) };
}
const fileList = (names) => (names.length > SHOW_FILES ? `${names.slice(0, SHOW_FILES).join(', ')} 외 ${names.length - SHOW_FILES}개` : names.join(', '));

// 원격 확인이 실패한 글로 갈래: 저장소가 없거나 막힘 / 연결 문제
const GONE = /repository not found|authentication failed|could not read username|permission denied|access denied|\b40[134]\b/i;
const realOf = (p) => { try { return fs.realpathSync(p); } catch { return p; } };

// 1단계: 폴더 · 저장소 모양(실리태번 처리기의 checkIsRepo · branch 와 같은 자리)
async function checkLocal(dir) {
    if (!fs.existsSync(dir)) return { stop: cause('missing') };
    const top = await git(dir, ['rev-parse', '--show-toplevel']);
    if (top.missing) return { stop: cause('no_git') };
    if (!top.ok || realOf(top.out) !== realOf(dir)) return { stop: cause('not_repo') };
    for (const name of ['MERGE_HEAD', 'rebase-merge', 'rebase-apply']) {
        const p = await git(dir, ['rev-parse', '--git-path', name]);
        if (p.ok && fs.existsSync(path.resolve(dir, p.out))) return { stop: cause('merge_stuck') };
    }
    const branch = await git(dir, ['symbolic-ref', '-q', '--short', 'HEAD']);
    if (!branch.ok || !branch.out) return { stop: cause('detached') };
    const origin = await git(dir, ['remote', 'get-url', 'origin']);
    if (!origin.ok) return { stop: cause('no_origin') };
    return { branch: branch.out };
}

// 2단계: 원격에 그 브랜치가 있는지(pull origin <브랜치> 가 찾는 것)
async function checkRemote(dir, branch) {
    const ls = await git(dir, ['ls-remote', '--heads', 'origin', `refs/heads/${branch}`], NETWORK_TIMEOUT);
    if (!ls.ok) return { stop: cause(GONE.test(ls.err) ? 'remote_gone' : 'network') };
    const hash = ls.out.split(/\s+/)[0];
    if (!hash) return { stop: cause('no_remote_branch', { branch }) };
    return { hash };
}

// git status --porcelain: 앞 두 글자가 상태, '??' 는 저장소가 모르는 파일
async function localFiles(dir) {
    const st = await git(dir, ['status', '--porcelain', '--untracked-files=all']);
    const changed = [], untracked = [];
    for (const line of st.ok ? st.out.split('\n') : []) {
        if (!line) continue;
        const file = line.slice(3).split(' -> ').pop();
        (line.startsWith('??') ? untracked : changed).push(file);
    }
    return { changed, untracked };
}

// 3단계: 새 판과 겹치는 내 파일 · 갈라짐. 새 판 커밋이 이 폴더에 없으면(실리태번이 받기 전에 멈춤) 고친 파일 수만
async function checkMerge(dir, hash) {
    const { changed, untracked } = await localFiles(dir);
    const have = await git(dir, ['cat-file', '-e', `${hash}^{commit}`]);
    if (!have.ok) return changed.length ? [cause('local_changes_maybe', { count: changed.length })] : [];
    const out = [];
    const behindOnly = (await git(dir, ['merge-base', '--is-ancestor', 'HEAD', hash])).ok;
    const included = (await git(dir, ['merge-base', '--is-ancestor', hash, 'HEAD'])).ok;
    const base = behindOnly ? 'HEAD' : (await git(dir, ['merge-base', 'HEAD', hash])).out;
    if (base && !included) {
        const incoming = new Set((await git(dir, ['diff', '--name-only', base, hash])).out.split('\n').filter(Boolean));
        const hitChanged = changed.filter(f => incoming.has(f));
        const hitNew = untracked.filter(f => incoming.has(f));
        if (hitChanged.length) out.push(cause('local_changes', { files: fileList(hitChanged) }));
        if (hitNew.length) out.push(cause('untracked_conflict', { files: fileList(hitNew) }));
    }
    if (!behindOnly && !included) {
        const count = (await git(dir, ['rev-list', '--count', `${hash}..HEAD`])).out;
        out.push(cause('diverged', { count }));
    }
    return out;
}

async function diagnose(dir) {
    const local = await checkLocal(dir);
    if (local.stop) return [local.stop];
    const remote = await checkRemote(dir, local.branch);
    if (remote.stop) return [remote.stop];
    const found = await checkMerge(dir, remote.hash);
    return found.length ? found.slice(0, 2) : [cause('unknown')];
}

// 확장 폴더 찾기: 실리태번 /update 처리기와 같은 자리(전역 = 모두가 쓰는 폴더, 아니면 사용자 확장 폴더), 같은 이름 거르기
export function extUpdateWhyRoutes(router, root) {
    const sanitize = createRequire(path.join(root, 'package.json'))('sanitize-filename');
    router.post('/ext-update-why', async (request, response) => {
        try {
            const { extensionName, global } = request.body || {};
            const name = typeof extensionName === 'string' ? sanitize(extensionName) : '';
            if (!name) return response.sendStatus(400);
            if (global && !request.user?.profile?.admin) return response.sendStatus(403);
            const base = global ? path.join(root, GLOBAL_DIR) : request.user.directories.extensions;
            response.send({ causes: await diagnose(path.join(base, name)) });
        } catch (e) { response.status(500).send({ error: e.message }); }
    });
}
