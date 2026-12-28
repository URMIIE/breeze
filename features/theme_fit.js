// 겹침: 없음(더 센 값에 덮인 것은 쉬지 않고 이 기능의 설정 칸에만 한 줄 적음, 아래 lookOther)
// 테마 맞추기(시험 버전): 테마가 내 화면과 안 맞는 곳을 화면을 보면서 바로 고친다. 테마 파일은 건드리지 않고 breeze 설정에만 저장.
// 지팡이 메뉴 '테마 맞추기' → 화면 위 작은 막대와 레이아웃 창(결과만 고르는 조절)이 뜨고, 그걸로 안 되는 곳은 창 맨 아래 '화면에서 고르기'로 누른 자리 옆에 맞는 조절을 띄운다.
// 설정 창에서 값을 바꾸고 창을 닫고 그 자리에 가서 확인하던 길(시험 버전 첫 버전)이 번거로웠음 → 조절은 모두 화면 위에서, 바꾸는 즉시 반영.
// 조절하는 것:
// - 화면 값(기기마다 따로, 기본은 모든 테마 · 이 테마만도 가능): 설정 패널 · 양옆 패널 최소 폭, 채팅 폭, 글자 크기.
//   실리태번은 위쪽 설정 패널 폭을 채팅 폭에 맞추고 양옆 패널은 남은 폭을 나눠 써서, 채팅 폭이 좁거나 넓은 테마는 패널 안이 넘치거나 잘렸음
// - 테마별: 테마 글꼴 끄기, 테마의 '모든 요소 여백 0' 규칙 끄기, 메시지 아바타 최대 폭, 고른 칸 숨기기 · 누름 통과.
// 이 파일은 켜기 · 끄기 · 설정 창 · 지팡이 메뉴 줄만, 나머지는 theme_fit/ 아래(settings 설정 저장 · area-css 영역 CSS · element-style · element-walk · card · handles 고른 칸 조절 ·
// bar · fit-window · picking · history · area-panel · list-panel 화면 위 막대와 창 · hide 숨기기 · fit-file 내보내기 · 불러오기 · migrate-selectors 옛 셀렉터 고치기).
import { onThemeCss } from '../lib/theme-css.js';
import { api, fittedThemes, forgetTheme, setApi, screenVal } from './theme_fit/settings.js';
import { styledBy, isCoreOrBuiltIn } from '../lib/who.js';
import { mode } from './theme_fit/session.js';
import { build, dropAvatarWork, refresh, resetNoMes, setStyle, style, removeStyles, themeFontOff } from './theme_fit/area-css.js';
import { paintBar, paintTint } from './theme_fit/bar.js';
import { closeFit, openFit } from './theme_fit/fit-window.js';
import { redrawOpen } from './theme_fit/history.js';
import { migrateSelectors } from './theme_fit/migrate-selectors.js';

export { openFit };   // patches/perf-check 시험 스크립트가 이 파일에서 openFit 을 부름

let off = null, offChat = null, styleWatch = null, checkTimer = 0, noticed = false;

// 다른 쪽이 더 센 규칙으로 덮었는지 알아채기(계속 하면서 이 기능의 설정 칸에만 한 줄 적음, api.note): 우리가 정한 화면 값(채팅 폭, 글자 크기)을 쓴 뒤 다음 화면에서
// 실제 계산된 값이 우리 값과 다르면 더 센 규칙이 있는 것. 우리 <style> 이 바뀔 때마다 한 번(그 뒤 0.7초), 값 두 개와 요소 둘만 읽음.
// 누구인지는 어긋날 때만 시트를 훑어 찾음(styledBy). 실리태번 본체 규칙이면 우리 규칙 세기 문제라 이 알림에서는 뺌
function lookOther() {
    checkTimer = 0;
    const bad = [];
    const chatW = screenVal('chat'), sheld = document.getElementById('sheld');
    if (chatW > 0 && sheld?.offsetWidth) {
        const want = Math.min(chatW * innerWidth / 100, innerWidth), got = parseFloat(getComputedStyle(sheld).width);
        if (Math.abs(got - want) > 2) bad.push({ el: sheld, prop: 'width', saw: `채팅 폭을 화면의 ${chatW}%로 정했는데 실제로는 더 ${got < want ? '좁게' : '넓게'} 나와요` });
    }
    const fontV = screenVal('font'), text = document.querySelector('#chat .mes .mes_text');
    if (fontV > 0 && text) {
        const got = parseFloat(getComputedStyle(text).zoom);
        if (Number.isFinite(got) && Math.abs(got - fontV) > 0.01) bad.push({ el: text, prop: 'zoom', saw: `글자 크기를 ${fontV}배로 정했는데 실제로는 ${got}배로 나와요` });
    }
    if (!bad.length) { if (noticed) { noticed = false; api?.note(''); } return; }
    const first = bad[0];
    styledBy(first.el, first.prop, v => !!v).then(who => {
        if (isCoreOrBuiltIn(who)) return;
        noticed = true;
        api?.note(`${bad.map(b => b.saw).join('. ')}. {who}에서 정한 값이 대신 적용돼요.`, who);
    }).catch(() => { });
}
const lookSoon = () => { clearTimeout(checkTimer); checkTimer = setTimeout(lookOther, 700); };

// ── 지팡이 메뉴 한 줄
function addMenuItem() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu) return false;
    if (document.getElementById('etk-tf-menu-item')) return true;
    const item = document.createElement('div');
    item.id = 'etk-tf-menu-item';
    item.className = 'list-group-item flex-container flexGap5 interactable';
    item.tabIndex = 0;
    item.innerHTML = '<div class="fa-solid fa-wand-magic-sparkles extensionsMenuExtensionButton"></div>테마 맞추기';
    item.addEventListener('click', () => { globalThis.jQuery?.('#extensionsMenu').hide(); openFit(); });
    menu.append(item);
    return true;
}
let chatTimer = 0, addTimer = 0;   // 채팅을 연 뒤 다시 재기 · 지팡이 메뉴 줄 넣기 다시 해 보기(끌 때 지움)
export function start(a) {
    setApi(a);
    try { migrateSelectors(); } catch (e) { console.warn('[Breeze] 테마 맞추기 셀렉터 고침', e); }
    setStyle(Object.assign(document.createElement('style'), { id: 'etk-theme-fit' }));
    document.head.append(style);
    styleWatch = new MutationObserver(lookSoon);
    styleWatch.observe(style, { childList: true, characterData: true, subtree: true });
    lookSoon();
    off = onThemeCss(() => { dropAvatarWork(); refresh(); paintBar(); paintTint(); lookSoon(); redrawOpen(); if (mode?.list) { mode.list.remove(); mode.list = null; } });
    // 채팅을 열면 아직 못 잰 메시지 사이 간격(이 기기)을 다시 잼
    const { eventSource, eventTypes: ev } = a.ctx();
    const onChat = () => { resetNoMes(); clearTimeout(chatTimer); chatTimer = setTimeout(build, 500); lookSoon(); };
    if (ev?.CHAT_CHANGED) { eventSource.on(ev.CHAT_CHANGED, onChat); offChat = () => eventSource.removeListener(ev.CHAT_CHANGED, onChat); }
    let n = 0;
    const tryAdd = () => { if (!addMenuItem() && n++ < 40) addTimer = setTimeout(tryAdd, 500); };
    tryAdd();
}

export function stop() {
    clearTimeout(chatTimer); clearTimeout(addTimer); chatTimer = addTimer = 0;
    styleWatch?.disconnect(); styleWatch = null; clearTimeout(checkTimer); checkTimer = 0; noticed = false;
    closeFit();
    document.getElementById('etk-tf-menu-item')?.remove();
    off?.(); off = null; offChat?.(); offChat = null;
    themeFontOff(false); removeStyles();
}

// breeze 설정 창: 들어가는 버튼과 고친 목록만(조절은 화면 위에서)
export function options(box, a) {
    if (api == null) setApi(a);
    box.innerHTML = `
        <div class="etk-sub">요술봉 메뉴의 '테마 맞추기'를 누르거나 아래 버튼으로 시작할 수 있어요. 화면에 작은 막대와 레이아웃 창이 떠요. 줄 간격, 메시지 사이 간격, 사진 크기를 고르고, 그걸로 안 되는 곳은 '화면에서 고르기'를 눌러 직접 고칠 수 있어요</div>
        <div class="menu_button etk-tf-open"><i class="fa-solid fa-wand-magic-sparkles"></i> 지금 테마 맞추기</div>
        <div class="etk-tf-saved"></div>`;
    box.querySelector('.etk-tf-open').addEventListener('click', openFit);
    const saved = box.querySelector('.etk-tf-saved');
    const draw = () => {
        const names = fittedThemes();
        saved.innerHTML = names.length ? '<div class="etk-sub">맞춰 둔 테마</div>' : '';
        for (const n of names) {
            const row = document.createElement('div');
            row.className = 'etk-flex';
            row.innerHTML = '<small></small><div class="fa-solid fa-xmark interactable etk-known-del" title="이 테마 맞춤 지우기"></div>';
            row.querySelector('small').textContent = n;
            row.querySelector('div').addEventListener('click', () => { forgetTheme(n); a.save(); refresh(); draw(); });
            saved.append(row);
        }
    };
    draw();
}
