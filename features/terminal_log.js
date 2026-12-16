// 터미널 기록: 요술봉 메뉴의 '터미널 기록' 줄을 누르면 서버 창 기록과 설정에 넣은 기록 파일을 보는 창이 뜬다. 읽기만 한다.
// 본체는 ../terminal_log/(view 창, themes 테마 목록과 고르는 칸). 서버 쪽은 서버 플러그인 terminal-log.mjs.
// 겹침: 없음(요술봉 메뉴에 줄 하나를 더하고, 창은 따로 띄움)
// 옵션: theme(themes.js 의 id, 기본 dark), files [{ name, path }](끝이 .log 나 .txt 인 파일의 전체 경로, ~ 는 홈 폴더)
// 세부 설정의 '찾아보기'는 서버 플러그인 terminal-log/browse 로 폴더를 눌러 들어가 파일을 고른다(이름 칸은 파일이 든 폴더 이름)
import { appReady, esc, shareStyle, unshareStyle } from '../lib/util.js';
import { pluginPost } from '../lib/plugin-api.js';

const LOG = '[Breeze] 터미널 기록';
const MENU_ID = 'etk-terminal-log-menu';
const STYLE_ID = 'etk-tl-style';
const STYLE_URL = new URL('../terminal_log/style.css', import.meta.url).href;
const SAVE_WAIT_MS = 400;
let api = null, view = null, wanted = false, menuTry = 0;

function addMenuItem() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu) return false;
    if (document.getElementById(MENU_ID)) return true;
    const item = document.createElement('div');
    item.id = MENU_ID;
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.tabIndex = 0;
    item.innerHTML = '<div class="fa-solid fa-terminal extensionsMenuExtensionButton"></div>터미널 기록';
    item.addEventListener('click', () => { globalThis.jQuery?.('#extensionsMenu').hide(); view?.open(); });
    menu.append(item);
    return true;
}
function tryMenu() { if (wanted && !addMenuItem() && menuTry++ < 40) setTimeout(tryMenu, 500); }

export async function start(a) {
    api = a;
    wanted = true;
    await appReady(api.ctx());
    if (!wanted) return;
    view = await import('../terminal_log/view.js');
    if (!wanted) return;
    view.init(api);
    shareStyle(STYLE_ID, STYLE_URL, 'tl');
    menuTry = 0;
    tryMenu();
    console.debug(LOG, '켬');
}

export function stop() {
    wanted = false;
    view?.stop();
    document.getElementById(MENU_ID)?.remove();
    unshareStyle(STYLE_ID, 'tl');
    unshareStyle(STYLE_ID, 'tlopt');
}

// ── 세부 설정: 테마 고르기와 기록 파일 목록
function fileRow(f = {}) {
    return `<div class="etk-tl-frow">
        <input type="text" class="text_pole etk-tl-fname" placeholder="이름" aria-label="탭 이름" value="${esc(f.name || '')}">
        <input type="text" class="text_pole etk-tl-fpath" placeholder="~/logs/server.log" aria-label="파일 경로" value="${esc(f.path || '')}" spellcheck="false" autocapitalize="off">
        <button type="button" class="menu_button etk-tl-fdel" aria-label="이 파일 빼기" title="빼기"><i class="fa-solid fa-trash-can"></i></button>
    </div>`;
}

export async function options(box, a) {
    shareStyle(STYLE_ID, STYLE_URL, 'tlopt');
    const opts = a.options();
    box.innerHTML = `<div class="etk-tl-opt">
        <div class="etk-tl-opt-h">테마</div>
        <div class="etk-tl-swgrid"></div>
        <div class="etk-tl-opt-h">기록 파일</div>
        <div class="etk-tl-opt-note">탭마다 파일 하나를 볼 수 있어요. 찾아보기로 폴더를 눌러 들어가 고르거나, 끝이 .log 나 .txt 인 파일의 전체 경로를 넣어 주세요(홈 폴더는 ~). 서버 탭은 늘 있어요.</div>
        <div class="etk-tl-files">${(Array.isArray(opts.files) ? opts.files : []).map(fileRow).join('')}</div>
        <div class="etk-tl-fbtns">
            <button type="button" class="menu_button etk-tl-fbrowse" aria-expanded="false"><i class="fa-solid fa-folder-open"></i><span>찾아보기</span></button>
            <button type="button" class="menu_button etk-tl-fadd"><i class="fa-solid fa-plus"></i><span>경로 직접 넣기</span></button>
        </div>
        <div class="etk-tl-browse" hidden>
            <div class="etk-tl-bhead">
                <button type="button" class="menu_button etk-tl-bup" aria-label="상위 폴더로" title="상위 폴더로"><i class="fa-solid fa-arrow-up"></i></button>
                <code class="etk-tl-bdir"></code>
            </div>
            <label class="checkbox_label etk-tl-bhidden"><input type="checkbox"><span>숨은 폴더도 보기</span></label>
            <div class="etk-tl-blist" role="list"></div>
        </div>
    </div>`;
    const { themePicker } = await import('../terminal_log/themes.js');
    themePicker(box.querySelector('.etk-tl-swgrid'), opts.theme, (id) => { a.options().theme = id; a.save(); view?.refresh(); });

    const list = box.querySelector('.etk-tl-files');
    let wait = 0;
    const saveFiles = () => {
        a.options().files = [...list.querySelectorAll('.etk-tl-frow')]
            .map(r => ({ name: r.querySelector('.etk-tl-fname').value.trim(), path: r.querySelector('.etk-tl-fpath').value.trim() }))
            .filter(f => f.name || f.path);
        a.save();
        view?.refresh();
    };
    list.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(saveFiles, SAVE_WAIT_MS); });
    list.addEventListener('click', (e) => {
        const del = e.target.closest('.etk-tl-fdel');
        if (!del) return;
        del.closest('.etk-tl-frow').remove();
        clearTimeout(wait);
        saveFiles();
    });
    box.querySelector('.etk-tl-fadd').addEventListener('click', () => {
        list.insertAdjacentHTML('beforeend', fileRow());
        list.lastElementChild.querySelector('.etk-tl-fpath').focus();
    });
    browser(box, list, () => { clearTimeout(wait); saveFiles(); });
}

// ── 찾아보기: 서버 플러그인이 보내 준 폴더와 .log, .txt 파일을 눌러 고른다(브라우저 파일 창은 경로를 알려 주지 않아서)
const BROWSE_ERRORS = {
    path: '열 수 없는 경로예요.',
    missing: '폴더를 찾을 수 없어요.',
    denied: '이 폴더는 읽을 권한이 없어요.',
    admin: '관리자 계정에서만 찾아볼 수 있어요.',
    paused: '서버 플러그인을 꺼 둬서 찾아볼 수 없어요.',
    plugin: '서버 플러그인을 업데이트하고 실리태번을 다시 켜면 쓸 수 있어요. 그 전엔 경로를 직접 넣어 주세요.',
    net: '서버에 연결하지 못했어요.',
};
const sizeText = (n) => n < 1024 ? `${n}B` : n < 1048576 ? `${(n / 1024).toFixed(0)}KB` : `${(n / 1048576).toFixed(1)}MB`;
const dateText = (ms) => { if (!ms) return ''; const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const tilde = (p, home) => (home && (p === home || p.startsWith(home + '/')) ? '~' + p.slice(home.length) : p);
const untilde = (p, home) => (home && (p === '~' || p.startsWith('~/')) ? home + p.slice(1) : p);

function browser(box, list, save) {
    const panel = box.querySelector('.etk-tl-browse'), toggle = box.querySelector('.etk-tl-fbrowse');
    const listBox = panel.querySelector('.etk-tl-blist'), dirBox = panel.querySelector('.etk-tl-bdir'), up = panel.querySelector('.etk-tl-bup');
    const hidden = panel.querySelector('.etk-tl-bhidden input');
    let here = null, home = '', ask = 0;

    async function go(dir, orHome = false) {
        const my = ++ask;
        listBox.innerHTML = '<div class="etk-tl-bnote"><i class="fa-solid fa-spinner fa-spin"></i>여는 중이에요</div>';
        let data;
        try {
            const res = await pluginPost('terminal-log/browse', { dir: dir || '', hidden: hidden.checked });
            data = await res.json().catch(() => ({}));
            if (!res.ok) data = { error: data.error || (res.status === 404 ? 'plugin' : 'net') };
        } catch { data = { error: 'net' }; }
        if (my !== ask) return;
        // 마지막 파일의 폴더가 없어졌으면 홈 폴더에서
        if (data.error && orHome && dir) return go('');
        if (data.error) {
            listBox.innerHTML = `<div class="etk-tl-bnote etk-tl-bbad"><i class="fa-solid fa-triangle-exclamation"></i>${esc(BROWSE_ERRORS[data.error] || BROWSE_ERRORS.net)}</div>`;
            if (here === null) { dirBox.textContent = ''; up.disabled = true; }
            return;
        }
        here = data; home = data.home || home;
        dirBox.textContent = tilde(data.dir, home);
        dirBox.title = data.dir;
        up.disabled = !data.parent;
        const rows = [
            ...data.dirs.map(n => `<button type="button" class="etk-tl-bitem" role="listitem" data-dir="${esc(n)}"><i class="fa-solid fa-folder"></i><span class="etk-tl-bname">${esc(n)}</span></button>`),
            ...data.files.map(f => `<button type="button" class="etk-tl-bitem etk-tl-bfile" role="listitem" data-file="${esc(f.name)}"><i class="fa-solid fa-file-lines"></i><span class="etk-tl-bname">${esc(f.name)}</span><span class="etk-tl-bmeta">${sizeText(f.size)} · ${dateText(f.mtime)}</span></button>`),
        ];
        listBox.innerHTML = rows.length
            ? rows.join('') + (data.more ? `<div class="etk-tl-bnote">${data.more}개가 더 있는데 여기에는 나오지 않아요</div>` : '')
            : '<div class="etk-tl-bnote">하위 폴더도 .log, .txt 파일도 없어요</div>';
        listBox.scrollTop = 0;
    }

    function pick(name) {
        const full = `${here.dir.replace(/\/$/, '')}/${name}`;
        const parent = here.dir.split('/').filter(Boolean).pop() || name;
        let row = [...list.querySelectorAll('.etk-tl-frow')].find(r => !r.querySelector('.etk-tl-fpath').value.trim());
        if (!row) { list.insertAdjacentHTML('beforeend', fileRow()); row = list.lastElementChild; }
        const nameIn = row.querySelector('.etk-tl-fname');
        if (!nameIn.value.trim()) nameIn.value = parent;
        row.querySelector('.etk-tl-fpath').value = tilde(full, home);
        save();
        setOpen(false);
        nameIn.focus();
        nameIn.select();
    }

    function setOpen(open) {
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        if (!open) return;
        // 마지막으로 넣은 파일의 폴더에서 시작, 없으면 홈 폴더
        const last = [...list.querySelectorAll('.etk-tl-fpath')].map(i => i.value.trim()).filter(Boolean).pop();
        go(last ? untilde(last, home).replace(/\/[^/]*$/, '') || '/' : '', true);
    }

    toggle.addEventListener('click', () => setOpen(panel.hidden));
    up.addEventListener('click', () => { if (here?.parent) go(here.parent); });
    hidden.addEventListener('change', () => go(here?.dir || ''));
    listBox.addEventListener('click', (e) => {
        const item = e.target.closest('.etk-tl-bitem');
        if (!item || !here) return;
        if (item.dataset.dir !== undefined) go(`${here.dir.replace(/\/$/, '')}/${item.dataset.dir}`);
        else pick(item.dataset.file);
    });
}
