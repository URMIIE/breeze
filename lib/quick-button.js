// 입력창 줄에 붙이는 작은 버튼(연결 프로필 플러그 버튼, 프리셋 버튼)이 같이 쓰는 것.
// 버튼 만들기와, 테마나 창 폭이 바뀌거나 옆 버튼이 늦게 붙을 때 자리를 다시 맞추기. 자리 잡는 방법은 버튼마다 달라(보내기 버튼 옆, 전개지시 버튼 옆) 각자 place 로 넘긴다.
// 까닭: 두 파일에 같은 코드가 복사돼 있었고, 한쪽은 끌 때 창 크기 감시와 타이머를 안 떼어 다시 켜면 쌓였음(2026-12-09 배포 전 점검).
import { onThemeCss } from './theme-css.js';

/** 입력창 줄 버튼 하나. 누르거나 Enter, Space 로 onPress(e) */
export function quickButton({ id, icon, title = '', onPress }) {
    const btn = document.createElement('div');
    btn.id = id;
    btn.className = `fa-solid ${icon} interactable`;
    btn.tabIndex = 0;
    btn.setAttribute('role', 'button');
    if (title) btn.title = title;
    const press = (e) => {
        if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        if (e.type === 'keydown') e.stopPropagation();   // 실리태번도 .interactable 의 Enter 를 클릭으로 바꿔 한 번 더 눌렀음(열자마자 닫힘, 2026-12-09)
        onPress(e);
    };
    btn.addEventListener('click', press);
    btn.addEventListener('keydown', press);
    return btn;
}

/** 테마가 바뀌면(themeDelay 뒤, 테마의 움직임이 끝난 뒤), 창 폭이 바뀌면(200ms 모아서), 붙인 지 2초 뒤(옆 버튼이 늦게 붙음) place 를 다시 부른다.
 *  돌려준 함수를 부르면 감시와 타이머를 모두 뗀다 */
export function keepPlaced(place, { themeDelay = 0 } = {}) {
    const timers = new Set();
    const later = (ms) => { const t = setTimeout(() => { timers.delete(t); place(); }, ms); timers.add(t); };
    let resize = 0;
    const onResize = () => { clearTimeout(resize); resize = setTimeout(place, 200); };
    const unTheme = onThemeCss(() => (themeDelay ? later(themeDelay) : place()));
    window.addEventListener('resize', onResize);
    later(2000);
    return () => {
        unTheme?.();
        window.removeEventListener('resize', onResize);
        clearTimeout(resize);
        timers.forEach(clearTimeout);
        timers.clear();
    };
}
