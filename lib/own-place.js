// breeze 기능이 맡은 화면 자리(추론 칸 · 확장 설정 칸 · 로딩 화면)를 html 표시로 알림.
// 짝 서버 플러그인이 페이지를 열 때 다른 CSS(테마 사용자 CSS · 다른 확장 CSS · css/user.css)의 그 자리 규칙에
// 'html 에 이 표시가 없을 때만' 조건을 붙여 둠(light-has.js 자리 지키기) → 표시를 달면 그 규칙만 빠지고, 떼면 원래 모양으로.
const PLACES = { reasoning: 'etk-own-reasoning', extensions: 'etk-own-extensions', splash: 'etk-own-splash' };

/** 서버 플러그인이 이 자리의 남의 CSS 규칙을 실제로 고쳐 두었는지: 서버가 첫 스크립트 맨 앞에 붙인 표시로 앎(요청 없음).
 *  서버 플러그인이 없거나 그 기능('breeze 모양 먼저')을 껐거나 옛 서버면 false → 기능은 예전처럼 테마에 양보 */
export function placeGuarded(name) {
    return globalThis.__breezeEarlyStyles?.[name] === true;
}

// 서버 플러그인이 CSS 파일을 보낼 때 더하는 것(server-plugin/breeze-server/style-guard.mjs guardCss): 선택자 끝의 조건, 맨 끝의 표시 규칙
const GUARD_CONDITION = /:where\(:not\(html\.etk-own-[\w-]+ (?:\*|:is\([^()]*\))\)\)/g;
const GUARD_MARK = /\n#etk-guarded-sheet \{\}\n$/;
/** 서버에서 받은 CSS 글에서 서버가 더한 것을 뺀다: 저장해 둔 파일과 같은지 견줄 때 씀 */
export const withoutGuard = (css) => css.replace(GUARD_MARK, '').replace(GUARD_CONDITION, '');

// 로딩 화면 표시는 다음에 페이지를 열 때 확장보다 먼저 달아야 해서 적어 둠(light-has.js 가 읽음)
const OWN_SPLASH_KEY = 'breeze.ownSplash';

/** name: 'reasoning' | 'extensions' | 'splash', on: 이 기능이 그 자리를 맡는지 */
export function claimPlace(name, on) {
    document.documentElement.classList.toggle(PLACES[name], !!on);
    if (name !== 'splash') return;
    try {
        if (on) localStorage.setItem(OWN_SPLASH_KEY, '1');
        else localStorage.removeItem(OWN_SPLASH_KEY);
    } catch { /* 못 적으면 다음에 열 때 화면 쪽이 켜질 때 붙임 */ }
}
