// 프로필 사진은 보일 때 불러오기.
// 캐릭터 목록 · 페르소나 목록 · 즐겨찾기 줄은 화면에 안 보이는 줄의 사진까지 한꺼번에 불러와, 목록이 길면 열 때 요청이 몰린다.
// 목록에 새로 붙는 사진 중 화면 밖인 것은 주소를 잠깐 떼어 두었다가, 스크롤해서 가까이 오면 붙인다.
// 다른 확장 · 테마가 이미 늦게 불러오게 해 둔 사진(loading="lazy" 이거나 주소가 비어 있음)은 건드리지 않는다.
import { fromMarks } from '../lib/who.js';
const LISTS = ['#rm_print_characters_block', '#user_avatar_block', '#rm_group_members', '#rm_group_add_members', '#HotSwapWrapper', '#persona_connections_list'];
const HOLD = 'data-etk-src';
// 목록마다 따로 판단(다른 쪽이 한 목록만 늦게 불러오는 경우가 있음): 그 목록 사진이 전부 다른 쪽 방식이면 그 목록만 맡김
const LIST_NAMES = { '#rm_print_characters_block': '캐릭터 목록', '#user_avatar_block': '페르소나 목록', '#rm_group_members': '그룹 멤버', '#rm_group_add_members': '그룹에 넣을 캐릭터', '#HotSwapWrapper': '즐겨찾기 줄', '#persona_connections_list': '페르소나 연결 목록' };
let listState = new Map();   // 목록 → 'others' | 'ours'
let otherSample = null;      // 다른 쪽 방식으로 늦게 불러와지던 사진 하나(누가 했는지 찾을 때 그 사진에 남은 표시를 봄)
let observers = [], viewer = null, api = null, clashed = false;
let refilled = new WeakSet(), refills = 0;   // 떼어 둔 사이 주소가 다시 들어온 사진
const whoLater = () => fromMarks(otherSample);
function report() {
    if (clashed) return;
    const others = [...listState].filter(([, v]) => v === 'others').map(([k]) => LIST_NAMES[k] || k);
    const ours = [...listState.values()].some(v => v === 'ours');
    const back = /^data:/.test(otherSample?.getAttribute('src') || '') ? PLACEHOLDER_BACK : '{who}을 끄고 새로고침하면 다시 작동해요.';
    if (!others.length) api?.rest(null);
    else if (!ours) api?.rest('same', { saw: '이미 프로필 사진을 화면에 보일 때만 불러오고 있어요.', who: { kind: 'unknown' }, whoLater, back });
    else api?.rest('part', { saw: `${others.join(', ')}에서는 이미 사진을 화면에 보일 때만 불러오고 있어서 그대로 둬요.`, who: { kind: 'unknown' }, whoLater, back });
}
// 사진 주소 대신 글자로 적은 그림(data:)을 먼저 넣어 두는 것 = 자리만 잡아 두고 나중에 진짜 사진을 붙이는 늦게 불러오기
const placeholder = (src) => /^data:/.test(src || '');
const PLACEHOLDER_BACK = '{who}에서 \'头像缩略图懒加载\'(프로필 사진 늦게 불러오기)를 끄고 새로고침하면 다시 작동해요.';

// 부딪침 점검(기다리지 않고 그때그때): 우리가 주소를 떼어 둔 사진에 다른 쪽이 주소를 다시 넣었거나, 붙인 주소가 깨진 주소면
// 다른 확장도 같은 사진의 주소를 만지는 것: 떼어 둔 사진을 전부 돌려놓고 이 기능은 쉼(둘이 겹치면 사진이 안 뜸)
// 다시 넣은 주소가 자리만 잡는 빈 그림이면 그쪽도 늦게 불러오는 중이라 같은 일: 물러남이 아니라 쉬는 중으로 알림
// 한두 장은 실리태번이 바꾼 사진을 새로 넣은 것일 수 있음(페르소나 사진 바꾸기): 그 사진만 놓아 주고, 세 장째부터 같은 일로 봄
const REFILLS = 3;
function clash(img) {
    if (clashed) return;
    img.removeAttribute(HOLD);
    viewer?.unobserve(img);
    if (!refilled.has(img)) { refilled.add(img); refills++; }
    if (refills < REFILLS) return;
    clashed = true;
    if (placeholder(img?.getAttribute('src'))) api?.rest('same', { saw: 'breeze가 나중에 불러오려고 비워 둔 사진 자리에 빈 그림이 들어가요.', who: fromMarks(img), back: PLACEHOLDER_BACK });
    else api?.rest('clash', { saw: 'breeze가 나중에 불러오려고 비워 둔 사진이 바로 다시 채워져요.', who: { kind: 'unknown' } });
    viewer?.disconnect();
    document.querySelectorAll(`img[${HOLD}]`).forEach(restore);
}

function restore(img) {
    const src = img.getAttribute(HOLD);
    if (src === null) return;
    img.removeAttribute(HOLD);
    // 예전 버전이 남긴 망가진 주소는 붙이지 않음. 지울 때: 그 버전의 HOLD 표시가 남은 페이지가 없을 때(떼어 둔 표시는 새로고침하면 사라지므로 그 버전이 나간 뒤 다음 버전부터)
    if (!src || src === 'null') return;
    if (img.getAttribute('src')) { clash(img); return; }   // 떼어 둔 사이 다른 쪽이 주소를 넣음
    img.src = src;
}

// 자리를 다 잰 뒤에 한꺼번에 떼어 냄: 하나씩 재고 떼면 뗄 때마다 화면 계산을 다시 해서 목록이 길면 수백 ms 멈췄음
// 같은 사진이 여러 변화 기록에 겹쳐 두 번 들어오면, 두 번째에서 이미 떼어 둔(빈) 주소를 'null' 로 덮어써 사진이 영영 안 떴음: 한 번씩만, 떼기 직전에 다시 확인
function holdAll(imgs, sel) {
    if (clashed || !viewer) return;   // 다음 화면을 기다리는 사이 껐으면 떼지 않음: 떼어도 다시 붙일 쪽이 없어 사진이 빈 채로 남음
    const far = [];
    let byOthers = 0, seen = 0;
    for (const img of new Set(imgs)) {
        if (!img.isConnected || img.hasAttribute(HOLD) || img.complete) continue;
        // 목록 줄의 프로필 사진이 아닌 그림(다른 확장이 줄 안에 따로 넣은 작은 그림)은 판단에서 뺌: 그런 그림이 늦게 불러와진다고 '프로필 사진을 다른 쪽이 맡았다'고 잘못 알렸음
        const avatar = !!img.closest('.avatar');
        if (!avatar && (img.loading === 'lazy' || !img.getAttribute('src'))) continue;
        seen++;
        if (img.loading === 'lazy' || !img.getAttribute('src') || /\/null$/.test(img.getAttribute('src')) || (avatar && placeholder(img.getAttribute('src')))) { byOthers++; otherSample ??= img; continue; }   // 다른 쪽이 이미 늦게 불러오게 해 둠
        const r = img.getBoundingClientRect();
        // 화면 안 · 가까운 것은 그대로 불러옴. 안 보이는 창(크기 0) 안의 사진은 떼어 둠
        if (r.width && r.bottom > -200 && r.top < innerHeight + 200) continue;
        far.push(img);
    }
    // 새로 붙은 사진이 전부 다른 쪽 방식으로 늦게 불러와지고 있으면 같은 일을 하는 쪽이 있는 것
    const was = listState.get(sel);
    if (seen >= 3 && byOthers === seen) listState.set(sel, 'others'); else if (far.length) listState.set(sel, 'ours');
    if (listState.get(sel) !== was) report();
    for (const img of far) {
        const src = img.getAttribute('src');
        if (!src || img.hasAttribute(HOLD)) continue;
        img.setAttribute(HOLD, src);
        img.removeAttribute('src');
        viewer.observe(img);
    }
}

export function start(a) {
    api = a; clashed = false; refilled = new WeakSet(); refills = 0; listState = new Map(); otherSample = null;
    viewer = new IntersectionObserver(entries => {
        for (const e of entries) if (e.isIntersecting) { viewer.unobserve(e.target); restore(e.target); }
    }, { rootMargin: '300px' });
    for (const sel of LISTS) {
        const list = document.querySelector(sel);
        if (!list) continue;
        const mo = new MutationObserver(records => {
            // 읽기(자리 재기)를 한데 모아 한 번에: 줄마다 재고 고치면 줄마다 화면 계산을 다시 함
            const imgs = [];
            for (const r of records) {
                // 우리가 떼어 둔 사진의 주소를 다른 쪽이 바꿈 → 부딪침
                if (r.type === 'attributes' && r.target.hasAttribute?.(HOLD) && r.target.getAttribute('src')) { clash(r.target); if (clashed) return; }
            }
            for (const r of records) for (const n of r.addedNodes) {
                if (n.nodeType !== 1) continue;
                if (n.tagName === 'IMG') imgs.push(n); else imgs.push(...n.querySelectorAll('img'));
            }
            if (imgs.length) requestAnimationFrame(() => holdAll(imgs, sel));
        });
        mo.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
        observers.push(mo);
    }
}

export function stop() {
    for (const mo of observers) mo.disconnect();
    observers = [];
    viewer?.disconnect(); viewer = null;
    document.querySelectorAll(`img[${HOLD}]`).forEach(restore);
}
