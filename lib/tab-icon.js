// 브라우저 탭 아이콘 · 홈 화면 아이콘을 사용자가 고른 그림으로.
// 고른 그림을 정사각형으로 잘라(가운데 기준) 크기별 PNG 와 탭 아이콘(ICO 안에 PNG 한 장)을 만들어 user/files 에 올리면,
// 서버 플러그인이 /favicon.ico · /img/apple-icon-*.png 요청에 이 파일을 먼저 내줌. 지금 열린 탭은 아이콘 줄만 바로 바꿈.
import { saveUserFile, removeUserFile } from './files.js';

const PREFIX = 'breeze-tab-';
const HOME_SIZES = [57, 72, 114, 144, 192, 512];

function loadImage(file) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('그림을 열 수 없음'));
        img.src = URL.createObjectURL(file);
    });
}

function square(img, n) {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d');
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, n, n);
    return c;
}

const toBlob = (canvas) => new Promise(resolve => canvas.toBlob(resolve, 'image/png'));

// ICO: 머리(6) + 항목(16) + PNG 한 장
async function icoFrom(canvas) {
    const png = new Uint8Array(await (await toBlob(canvas)).arrayBuffer());
    const out = new Uint8Array(22 + png.length), v = new DataView(out.buffer);
    v.setUint16(2, 1, true); v.setUint16(4, 1, true);
    out[6] = canvas.width >= 256 ? 0 : canvas.width; out[7] = canvas.height >= 256 ? 0 : canvas.height;
    v.setUint16(10, 1, true); v.setUint16(12, 32, true);
    v.setUint32(14, png.length, true); v.setUint32(18, 22, true);
    out.set(png, 22);
    return new Blob([out], { type: 'image/x-icon' });
}

function showNow(url) {
    let link = document.querySelector('link[rel~="icon"]');
    if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.append(link); }
    link.href = url;
}

/** 고른 그림으로 아이콘 파일들을 만들어 올림 */
export async function setTabIcon(file) {
    const img = await loadImage(file);
    try {
        await saveUserFile(`${PREFIX}favicon.ico`, await icoFrom(square(img, 64)));
        for (const n of HOME_SIZES) await saveUserFile(`${PREFIX}apple-icon-${n}x${n}.png`, await toBlob(square(img, n)));
        keeper.active = Promise.resolve(true);
        showNow(`/favicon.ico?v=${Date.now()}`);
    } finally { URL.revokeObjectURL(img.src); }
}

/** 원래 아이콘으로: 올린 파일들을 지움. 다른 확장 · 테마가 바꿔 두었던 아이콘이 있으면 그것으로 돌려 둠 */
export async function resetTabIcon() {
    for (const name of ['favicon.ico', ...HOME_SIZES.map(n => `apple-icon-${n}x${n}.png`)]) await removeUserFile(`${PREFIX}${name}`);
    keeper.active = Promise.resolve(false);
    showNow(keeper.othersHref || `/favicon.ico?v=${Date.now()}`);
}

/** 사용자가 고른 아이콘이 있는지 */
export async function hasTabIcon() {
    try { return (await fetch(`/user/files/${PREFIX}favicon.ico`, { method: 'HEAD', cache: 'no-store' })).ok; } catch { return false; }
}

// 고른 그림이 늘 이기게: 다른 확장 · 테마가 탭 아이콘 줄(link rel=icon)의 주소를 바꾸면 우리 주소로 되돌림.
// 서버가 /favicon.ico 에 고른 그림을 내주므로 우리 주소 = /favicon.ico. 남이 넣은 주소는 기억해 두었다가 '원래대로' 때 돌려 둠.
// 감시는 head 의 바로 아래 자식 붙음과 아이콘 줄의 href 바뀜만(드물게 일어나는 신호). 고른 그림이 있는지는 처음 바뀌었을 때 한 번 물음
const keeper = { isActive: null, active: null, othersHref: '', headWatch: null, iconWatch: null, onTaken: null, lastStack: '' };
const isOurs = (href) => { try { return new URL(href, location.href).pathname === '/favicon.ico'; } catch { return false; } };
const iconLinks = () => [...document.head.querySelectorAll('link[rel~="icon"]')];
const askActive = () => (keeper.active ??= Promise.resolve().then(keeper.isActive).then(Boolean, () => false));

// 누가 바꿨는지: 아이콘 줄 하나에만 주소 쓰기(setAttribute, href)를 거쳐 그때 호출 기록을 남김(드물게 일어나는 일이라 기록 비용은 그때만)
// 빠진 옛 줄의 덮개는 걷음(unspyGone): 다시 붙는 줄은 다시 얹음
const SPIED = new Map();   // 줄 → 얹은 setAttribute 함수, href 설정자
function unspyGone(keep) {
    for (const [link, mine] of SPIED) {
        if (keep.includes(link)) continue;
        SPIED.delete(link);
        // 그 위에 다른 쪽이 또 얹었으면 건드리지 않음(우리 것일 때만 지워 원래 것이 보이게)
        if (Object.getOwnPropertyDescriptor(link, 'setAttribute')?.value === mine.set) delete link.setAttribute;
        if (mine.href && Object.getOwnPropertyDescriptor(link, 'href')?.set === mine.href) delete link.href;
    }
}
function spyHref(link) {
    if (SPIED.has(link)) return;
    const set = link.setAttribute;
    const mySet = function (name, value) {
        if (String(name).toLowerCase() === 'href') keeper.lastStack = new Error().stack || '';
        return set.call(this, name, value);
    };
    link.setAttribute = mySet;
    const desc = Object.getOwnPropertyDescriptor(HTMLLinkElement.prototype, 'href');
    let myHref = null;
    if (desc?.set) {
        myHref = function (v) { keeper.lastStack = new Error().stack || ''; desc.set.call(this, v); };
        Object.defineProperty(link, 'href', { configurable: true, get() { return desc.get.call(this); }, set: myHref });
    }
    SPIED.set(link, { set: mySet, href: myHref });
}

async function takeBack(link) {
    const href = link.getAttribute('href') || '';
    const stack = keeper.lastStack;
    if (isOurs(href) || !(await askActive())) return;
    if ((link.getAttribute('href') || '') !== href) return;   // 묻는 사이 또 바뀌었으면 그 바뀜 쪽에서 처리
    keeper.othersHref = href;
    link.href = `/favicon.ico?v=${Date.now()}`;
    keeper.onTaken?.(stack);
}

function watchIcons() {
    keeper.iconWatch?.disconnect();
    keeper.iconWatch = new MutationObserver((list) => list.forEach(m => takeBack(m.target)));
    const links = iconLinks();
    unspyGone(links);
    for (const link of links) {
        spyHref(link);
        keeper.iconWatch.observe(link, { attributes: true, attributeFilter: ['href'] });
        takeBack(link);
    }
}

/** isActive: 서버가 고른 그림을 내주는 중인지 물을 함수(아이콘이 처음 남의 주소로 바뀌었을 때 한 번만 부름), onTaken: 남의 바뀜을 되돌렸을 때 */
export function keepTabIcon(isActive, onTaken = null) {
    if (keeper.headWatch) return;
    keeper.isActive = isActive;
    keeper.onTaken = onTaken;
    keeper.headWatch = new MutationObserver((list) => {
        const isIcon = (n) => n.localName === 'link' && /\bicon\b/i.test(n.rel);
        if (list.some(m => [...m.addedNodes].some(isIcon) || [...m.removedNodes].some(isIcon))) watchIcons();
    });
    keeper.headWatch.observe(document.head, { childList: true });
    watchIcons();
}
