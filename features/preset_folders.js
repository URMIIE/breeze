// 프리셋 폴더: 채팅 완성 프리셋 칸을 누르면 폴더로 묶인 목록이 칸 밑에 펼쳐지고, 칸 옆 폴더 버튼은 자세히 보기 창을 연다.
// 본체는 ../preset_folders/(core 계산, model 저장값, list 칸 밑 목록, detail 자세히 보기 창, drag 줄 끌기, rows 줄 그리기).
// 이름 바꾸기와 휴지통은 서버 플러그인(preset-files.mjs)이 한다.
// 같은 일을 하는 다른 확장이 켜져 있으면 같은 칸을 둘이 다루므로 이쪽이 쉰다. 그 확장의 자료는 처음 켤 때 한 번 가져온다.
// 옵션: view, two, fold, noIcon(폴더 아이콘 쓰지 않기), noColor(폴더 색 쓰지 않기) 와 폴더 자료(model.js 맨 위 주석)
import { iconPicker, pickedIcon } from '../lib/icon-pick.js';
import * as qp from '../lib/quick-place.js';
import { appReady, shareStyle, unshareStyle } from '../lib/util.js';
import { overlapFor } from '../lib/overlap.js';
const LOG = '[Breeze] 프리셋 폴더';
const BUTTON_ID = 'etk-pf-button';
const STYLE_ID = 'etk-pf-style';
let api = null, M = null, list = null, detail = null, quick = null, wanted = false, barOn = true;
let ov = null;   // 겹침 판정(lib/overlap.js): 미룬 확장('확장 나중에 켜기')까지 켜진 뒤 프롬프트 박스를 한 번 더 봄

const REST_INFO = Object.freeze({
    saw: '따로 설치한 프롬 정리함 확장이 켜져 있어요.',
    who: { kind: 'ext', name: '프롬 정리함' },
    back: '프롬 정리함을 끄고 새로고침하면 폴더와 메모를 그대로 이어서 쓸 수 있어요.',
});
const promptBoxOn = () => !!document.getElementById('prompt-box-button');
// 폴더 아이콘 쓰지 않기(옵션 noIcon, 기본 꺼짐): body 표시 하나로 목록과 자세히 보기 창 모두
const setNoIcon = (on) => document.body.classList.toggle('etk-pf-noicon', !!on);
// 폴더 색 쓰지 않기(옵션 noColor, 기본 꺼짐)
const setNoColor = (on) => document.body.classList.toggle('etk-pf-nocolor', !!on);

function addButton() {
    const sel = document.getElementById('settings_preset_openai');
    const row = sel?.nextElementSibling;
    if (!row || document.getElementById(BUTTON_ID)) return;
    const b = document.createElement('div');
    b.id = BUTTON_ID;
    b.className = 'menu_button menu_button_icon';
    b.title = '프리셋 폴더';
    b.setAttribute('role', 'button');
    b.setAttribute('aria-label', '프리셋 폴더');
    b.tabIndex = 0;
    b.innerHTML = '<i class="fa-fw fa-solid fa-folder-open"></i>';
    b.addEventListener('click', () => detail.open());
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); detail.open(); } });
    row.prepend(b);
}

export async function start(a) {
    api = a;
    wanted = true;
    await appReady(api.ctx());
    if (!wanted) return;
    if (promptBoxOn()) { api.rest('same', REST_INFO); return; }
    ov = overlapFor(api);
    ov.later(() => { if (wanted && promptBoxOn()) api.rest('notice', REST_INFO); });   // 뒤늦게 켜졌으면 멈추고 쉼
    [M, list, detail] = await Promise.all([import('../preset_folders/model.js'), import('../preset_folders/list.js'), import('../preset_folders/detail.js')]);
    if (!wanted) return;
    shareStyle(STYLE_ID, new URL('../preset_folders/style.css', import.meta.url).href, 'pf');   // 연결 프로필 목록도 같은 CSS 를 씀
    M.init(api);
    M.placeNew();
    setNoIcon(api.options().noIcon === true);
    setNoColor(api.options().noColor === true);
    let noted = false;
    const other = async (el) => {
        if (noted || !api) return;
        const { fromMarks, isCoreOrBuiltIn } = await import('../lib/who.js');
        const who = await fromMarks(el).catch(() => null);
        if (noted || !api || !wanted || isCoreOrBuiltIn(who)) return;   // 실리태번이 띄운 목록은 같은 일이 아님
        noted = true;
        list?.quietOther?.();
        api.rest('notice', { saw: '프리셋 목록을 누르면 프리셋 목록 창이 하나 더 떠요.', who: who || { kind: 'unknown' } });
    };
    list.start({ detail: (o) => detail.open(o), other });
    addButton();
    quick = await import('../preset_folders/quick.js');
    quick.setIcon(api.options().icon);
    if (!wanted) return;
    // 버튼 자리(입력창 버튼 줄, 떠 있는 버튼, 입력창 위 줄)는 연결 프로필 목록과 따로 고름(lib/quick-place.js)
    qp.register('preset', {
        label: '프리셋', icon: () => pickedIcon(api.options().icon, quick.ICONS), name: () => M.current(),
        openFrom: list.openFrom, closeIfFrom: list.closeIfFrom, isOpenFrom: list.isOpenFrom,
        onChange: (fn) => M.onPresetChange(fn),
        showBar: (on) => { barOn = on; if (on && api.options().quick !== false) quick.mount(); else quick.unmount(); },
    }, api);
    console.debug(LOG, '켬');
}

export function stop() {
    wanted = false;
    ov?.stop(); ov = null;
    qp.unregister('preset');
    quick?.unmount();
    list?.stop();
    detail?.close();
    setNoIcon(false);
    setNoColor(false);
    document.getElementById(BUTTON_ID)?.remove();
    unshareStyle(STYLE_ID, 'pf');
}

export function options(box, a) {
    api ??= a;
    const o = api.options();
    box.innerHTML = `
        <label class="checkbox_label"><input type="checkbox" class="etk-pf-opt-fold"><span>지난 버전 접기</span></label>
        <small>같은 계열 프리셋이 여러 버전이면 가장 새 것만 보이고 나머지는 '지난 버전 n개'로 접혀요.</small>
        <label class="checkbox_label"><input type="checkbox" class="etk-pf-opt-noicon"><span>폴더 아이콘 쓰기</span></label>
        <small>끄면 폴더 아이콘을 숨기고 폴더 이름을 그 폴더 색으로 보여 줘요.</small>
        <label class="checkbox_label"><input type="checkbox" class="etk-pf-opt-nocolor"><span>폴더 색 쓰기</span></label>
        <small>끄면 폴더 아이콘과 이름을 색 없이 보여 줘요. 정해 둔 색은 그대로 남아요.</small>
        <label class="checkbox_label"><input type="checkbox" class="etk-pf-opt-quick"><span>입력창에 프리셋 버튼 두기</span></label>
        <div class="etk-flex"><div class="menu_button etk-pf-opt-open"><i class="fa-solid fa-folder-open"></i> 자세히 보기 열기</div></div>`;
    const fold = box.querySelector('.etk-pf-opt-fold');
    fold.checked = o.fold !== false;
    fold.addEventListener('change', () => { o.fold = fold.checked; api.save(); });
    const noicon = box.querySelector('.etk-pf-opt-noicon');
    noicon.checked = o.noIcon !== true;   // 칸은 '쓰기'(켜면 씀), 저장값은 그대로 noIcon(안 씀)
    noicon.addEventListener('change', () => { o.noIcon = !noicon.checked; api.save(); if (wanted) setNoIcon(o.noIcon); });
    const nocolor = box.querySelector('.etk-pf-opt-nocolor');
    nocolor.checked = o.noColor !== true;
    nocolor.addEventListener('change', () => { o.noColor = !nocolor.checked; api.save(); if (wanted) setNoColor(o.noColor); });
    // 입력창 버튼 넣기빼기, 기본 켜짐
    const qk = box.querySelector('.etk-pf-opt-quick');
    qk.checked = o.quick !== false;
    qk.addEventListener('change', () => { o.quick = qk.checked; api.save(); if (!quick || !wanted) return; if (qk.checked && barOn) quick.mount(); else quick.unmount(); });
    // 버튼 자리(연결 프로필 목록 설정 창과 같은 칸). 입력창 버튼 줄일 때만 '버튼 두기' 칸이 보임
    qk.closest('label').before(qp.placeOptions(document.createDocumentFragment(), api, 'preset', (v) => { qk.closest('label').hidden = v !== 'bar'; }));
    // 버튼 아이콘 고르기. 자세히 보기 버튼 줄 앞에 넣음
    import('../preset_folders/quick.js').then(({ ICONS }) => {
        const row = iconPicker(box, { label: '버튼 아이콘', groups: ICONS, value: o.icon, buttonId: 'etk-pf-quick', slot: '.dm-compact--button', onPick: (v) => { o.icon = v; api.save(); quick?.setIcon(v); qp.refresh(); } });
        qk.closest('label').after(row);
    });
    box.querySelector('.etk-pf-opt-open').addEventListener('click', () => {
        if (!detail) return toastr.info('기능을 켜면 열 수 있어요');
        detail.open();
    });
}
