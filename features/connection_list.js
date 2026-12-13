// 연결 프로필 목록: 연결 프로필 칸이나 입력창의 플러그 버튼을 누르면 목록이 펼쳐진다. 편집에서 끌어 순서를 바꾸고, 구분선을 넣고, 이름을 바꾸고, 복사하고 지운다.
// 본체는 ../connection_list/(core 순서 계산, list 목록). 모양은 프리셋 폴더 CSS 를 같이 쓴다.
// 겹침: 없음(실리태번 기본 연결 프로필 칸에만 붙음. 같은 칸을 다루는 다른 확장은 아직 알려진 것이 없음)
// 옵션: order [{ p: 프로필 id } | { s: 구분선 id, label }], quick(입력창 플러그 버튼, 기본 켜짐. 2026-12-09 사용자 '버튼 넣기빼기 설정할수있으면')
import { iconPicker } from '../lib/icon-pick.js';
import { appReady, shareStyle, unshareStyle } from '../lib/util.js';
import * as qp from '../lib/quick-place.js';
const LOG = '[Breeze] 연결 프로필 목록';
// 프리셋 폴더 CSS 는 프리셋 폴더 기능과 같은 id 로 한 번만 붙임(lib/util.js shareStyle)
const STYLES = [['etk-pf-style', '../preset_folders/style.css'], ['etk-cp-style', '../connection_list/style.css']];
let api = null, list = null, wanted = false;

export async function start(a) {
    api = a;
    wanted = true;
    await appReady(api.ctx());
    if (!wanted) return;
    list = await import('../connection_list/list.js');
    if (!wanted) return;
    for (const [id, href] of STYLES) shareStyle(id, new URL(href, import.meta.url).href, 'cp');
    list.start(api);
    // 버튼 자리(입력창 버튼 줄, 떠 있는 버튼, 입력창 위 줄)는 프리셋 폴더와 같이 씀(lib/quick-place.js)
    qp.register('cp', {
        label: '연결 프로필', icon: list.iconNow, name: list.currentName,
        openFrom: list.openFrom, closeIfFrom: list.closeIfFrom, isOpenFrom: list.isOpenFrom,
        onChange: list.onNameChange, showBar: list.showBar,
    }, api);
    console.debug(LOG, '켬');
}

export function options(box, a) {
    box.innerHTML = '<label class="checkbox_label"><input type="checkbox" data-k="quick"><span>입력창에 연결 프로필 버튼 두기</span></label>';
    const cb = box.querySelector('[data-k="quick"]');
    // 버튼 자리(프리셋 폴더 설정 창과 같은 칸). 입력창 버튼 줄일 때만 '버튼 두기' 칸이 보임
    box.prepend(qp.placeOptions(document.createDocumentFragment(), a, 'cp', (v) => { cb.closest('label').hidden = v !== 'bar'; }));
    cb.checked = a.options().quick !== false;
    cb.addEventListener('change', () => { a.options().quick = cb.checked; a.save(); list?.setQuick(cb.checked); });
    // 버튼 아이콘 고르기(2026-12-09 사용자 '버튼 아이콘'). 후보는 list.js 의 ICONS, 기능이 꺼져 list 가 없으면 고른 값만 저장
    import('../connection_list/list.js').then(({ ICONS }) => iconPicker(box, { label: '버튼 아이콘', groups: ICONS, value: a.options().icon, buttonId: 'etk-cp-quick', slot: '#send_but', onPick: (icon) => { a.options().icon = icon; a.save(); list?.setIcon(icon); qp.refresh(); } }));
}

export function stop() {
    wanted = false;
    qp.unregister('cp');
    list?.stop();
    for (const [id] of STYLES) unshareStyle(id, 'cp');
}
