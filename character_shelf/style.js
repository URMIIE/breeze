// 캐릭터 목록 창 모양. 기능을 켤 때 <style> 로 붙이고 끌 때 뗀다(확장 공용 style.css 에 두면 꺼도 남음).
// 바탕 · 글자색은 테마 변수에서 섞어 만든다: 정해 둔 색으로 칠하면 어두운 테마에서 글자가 안 읽힘.
// 창은 요술봉 앱 서랍과 같은 층(z-index)에 뜬다: 화면에 떠 있는 다른 그림보다 위에 와야 함.

export const CSS = `
#bcs_win {
    --bcs-ink: var(--SmartThemeBodyColor);
    --bcs-mute: color-mix(in srgb, var(--SmartThemeBodyColor) 62%, transparent);
    --bcs-line: color-mix(in srgb, var(--SmartThemeBodyColor) 14%, transparent);
    --bcs-soft: color-mix(in srgb, var(--SmartThemeBodyColor) 7%, transparent);
    --bcs-pick: color-mix(in srgb, var(--SmartThemeBodyColor) 10%, transparent);
    --bcs-accent: color-mix(in srgb, var(--SmartThemeBodyColor) 62%, var(--SmartThemeBlurTintColor));
    --bcs-on-accent: var(--SmartThemeBlurTintColor);
    --bcs-bg: color-mix(in srgb, var(--SmartThemeBlurTintColor) 94%, transparent);
    --bcs-gold: #d9a54a;
    position: fixed; left: 0; top: 0; z-index: 2000010; box-sizing: border-box;
    display: flex; flex-direction: column; min-width: 280px; min-height: 320px;
    border-radius: 24px; overflow: clip; container-type: inline-size;
    color: var(--bcs-ink); background: var(--bcs-bg);
    border: 1px solid var(--bcs-line); box-shadow: 0 18px 50px rgba(0, 0, 0, .22);
    -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
    font-size: 14px; line-height: 1.45;
}
#bcs_win[hidden] { display: none !important; }
#bcs_win.bcs-moving { will-change: transform; }
/* 창에 옮겨 띄운 실리태번 편집 칸(.bcs-editor 안)은 빼고: 실리태번 입력 칸 · 체크칸 꾸밈을 이 초기화가 덮으면 모양이 깨짐 */
#bcs_win *:where(:not(.bcs-editor *)), #bcs_win *:where(:not(.bcs-editor *))::before, #bcs_win *:where(:not(.bcs-editor *))::after { box-sizing: border-box; }
/* 실리태번 기본 CSS 가 button · input 에 바탕과 테두리를 칠해서 창 안 것만 맨 모양으로.
   :where 로 감싸 우선순위를 낮춤(아니면 id 가 든 이 규칙이 아래 버튼 꾸밈의 여백 · 바탕을 덮었음) */
:where(#bcs_win) button:where(:not(.bcs-editor *)) { appearance: none; margin: 0; padding: 0; border: 0 !important; background: none; color: inherit; font: inherit; text-align: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }
:where(#bcs_win) input:where(:not(.bcs-editor *)) { appearance: none; margin: 0; padding: 0 !important; border: 0 !important; background: none !important; color: inherit; font: inherit; outline: none; box-shadow: none !important; min-width: 0; width: auto; height: auto; }

.bcs-head {
    flex: none; height: 34px; display: grid; grid-template-columns: minmax(min-content, 1fr) auto minmax(min-content, 1fr); align-items: center;
    padding: 0 8px; cursor: grab; touch-action: none; user-select: none;
}
.bcs-grip { justify-self: center; width: 38px; height: 4px; margin: 0 8px; border-radius: 2px; background: var(--bcs-line); }
.bcs-hl, .bcs-hr { display: flex; align-items: center; gap: 2px; }
.bcs-hl { margin-left: -4px; }   /* 돌아가기(<) 버튼을 4px 왼쪽으로 */
.bcs-hr { margin-right: -4px; }   /* 오른쪽도 같이 4px 바깥으로: 손잡이가 양쪽 버튼 가운데에 보이게 */
.bcs-hr { justify-self: end; }
.bcs-hbtn { position: relative; width: 30px; height: 30px; display: grid; place-items: center; border-radius: 50%; color: var(--bcs-mute); font-size: 14px; }
.bcs-hbtn.bcs-on { color: var(--bcs-ink); background: var(--bcs-pick); }
.bcs-hbtn::after { content: ''; position: absolute; inset: -4px 0; }
.bcs-body { flex: 1 1 auto; min-height: 0; position: relative; }

/* 얼굴(사진 한 장 또는 그룹 구성원 얼굴 모음, 사진이 없으면 이름 첫 글자) */
.bcs-face { position: relative; flex: none; display: grid; overflow: hidden; border-radius: 50%; background: var(--bcs-soft); }
.bcs-face img { width: 100%; height: 100%; min-width: 0; min-height: 0; object-fit: cover; object-position: center 20%; display: block; }
.bcs-face.bcs-c2 { grid-template-columns: 1fr 1fr; gap: 1px; }
.bcs-face.bcs-c3, .bcs-face.bcs-c4 { grid-template: 1fr 1fr / 1fr 1fr; gap: 1px; }
.bcs-face.bcs-c3 img:first-child { grid-row: span 2; }
.bcs-mono { place-items: center; color: var(--bcs-accent); font-weight: 700; }
.bcs-star { color: var(--bcs-gold); }

/* 선반 */
.bcs-shelf { height: 100%; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding-bottom: 14px; }
.bcs-search { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 12px; border-radius: 12px; background: var(--bcs-soft); color: var(--bcs-mute); }
.bcs-search input { flex: 1; color: var(--bcs-ink); }
.bcs-search input:focus-visible { outline: none; }   /* 실리태번이 입력칸에 거는 초점 테두리: 찾기 칸은 둥근 바탕이 이미 칸이라 겹쳐 보였음 */
.bcs-search input::placeholder { color: var(--bcs-mute); opacity: 1; }
/* 테마가 모든 입력칸에 테두리 · 바탕을 !important 로 거는 경우(위 :where 초기화는 우선순위가 0 이라 짐): 찾기 칸 안에 네모가 또 그려졌음 → 창 id 로 이 두 칸만 다시 정함 */
#bcs_win .bcs-search input { border: 0 !important; background: none !important; box-shadow: none !important; outline: none !important; }
#bcs_win .bcs-edit .bcs-name { border: 1px solid var(--bcs-line) !important; background: var(--SmartThemeBlurTintColor) !important; box-shadow: none !important; }
.bcs-strip { display: flex; gap: 14px; padding: 4px 16px 14px; overflow-x: auto; scrollbar-width: thin; overscroll-behavior-x: contain; }
/* 선반 맨 위 큰 배너: 사진 위 글 · 버튼이라 색은 테마를 따르지 않고 흰색 고정 */
.bcs-heroes { display: flex; gap: 16px; margin: 0 0 8px; padding: 0 16px 2px; overflow-x: auto; scroll-snap-type: x mandatory; scroll-padding-inline: 16px; overscroll-behavior-x: contain; scrollbar-width: thin; }
.bcs-hero { flex: none; display: block; position: relative; width: 100%; height: 200px; scroll-snap-align: start; border-radius: 14px; overflow: hidden; }
/* 배너 아래 점: 누르는 자리는 넉넉히(버튼 16px), 보이는 점은 작게. 지금 배너 점만 길고 진하게 */
.bcs-hero-dots { display: flex; justify-content: center; gap: 2px; margin: -4px 0 6px; }
.bcs-hero-dots button { width: 16px; height: 16px; display: grid; place-items: center; transition: width .2s; }
.bcs-hero-dots button::before { content: ''; width: 6px; height: 6px; border-radius: 3px; background: var(--bcs-line); transition: width .2s, background-color .2s; }
.bcs-hero-dots button.bcs-on { width: 24px; }
.bcs-hero-dots button.bcs-on::before { width: 16px; background: var(--bcs-mute); }
.bcs-hero .bcs-face { width: 100%; height: 100%; border-radius: 0; font-size: 48px; }
.bcs-hero-open { display: block; position: relative; width: 100%; height: 100%; }
.bcs-hero-open::after { content: ''; position: absolute; inset: 35% 0 0; background: linear-gradient(transparent, rgba(0, 0, 0, .75)); }
.bcs-hero-txt { position: absolute; z-index: 1; left: 16px; right: 130px; bottom: 14px; display: flex; flex-direction: column; }
.bcs-hero-txt b, .bcs-hero-txt small { color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* 줄 높이를 글마다 직접 줌: 묶음(span)의 줄 높이를 고정 길이로 바꾸는 확장이 있으면 그 값을 물려받아, 큰 이름 글자의 아래(g, y)가 잘렸음 */
.bcs-hero-txt b { font-size: 20px; line-height: 1.35; }
.bcs-hero-txt small { font-size: 12px; line-height: 1.45; }
.bcs-hero-go { position: absolute; z-index: 1; right: 14px; bottom: 16px; display: flex; align-items: center; height: 34px; padding: 0 14px; border-radius: 17px; background: #fff; color: #222; font-size: 12.5px; font-weight: 600; }
.bcs-list > .bcs-favs { margin: 0 -8px 4px; }   /* 목록 · 격자 칸의 좌우 여백(8px)을 빼서 선반과 같은 자리에 둠 */
.bcs-fav { width: 66px; flex: none; display: flex; flex-direction: column; align-items: center; gap: 5px; font-size: 11.5px; }
.bcs-fav .bcs-face { width: 62px; height: 62px; font-size: 20px; box-shadow: 0 0 0 2px var(--SmartThemeBlurTintColor), 0 0 0 3.5px var(--bcs-accent); margin-top: 4px; }
.bcs-fav > span:last-child, .bcs-folder > span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bcs-note { padding: 6px 16px 14px; color: var(--bcs-mute); font-size: 12.5px; }
.bcs-folder { width: 64px; flex: none; display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11.5px; }
.bcs-folder .bcs-face { width: 60px; height: 60px; border-radius: 16px; padding: 5px; gap: 3px; font-size: 20px; }
.bcs-folder .bcs-face img { border-radius: 6px; }
.bcs-folder small { margin-top: -4px; color: var(--bcs-mute); font-size: 11px; }
.bcs-rail-h { display: flex; justify-content: space-between; align-items: baseline; padding: 20px 16px 10px; font-weight: 700; font-size: 17px; }
.bcs-rail { display: flex; gap: 12px; padding: 0 16px 4px; overflow-x: auto; scrollbar-width: thin; overscroll-behavior-x: contain; }
.bcs-card { position: relative; width: 92px; flex: none; min-width: 0; }
.bcs-card .bcs-go { width: 100%; display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.bcs-card .bcs-go:disabled { opacity: .45; cursor: default; }
/* 사진은 비율로(선반 줄 폭 92 에서 높이 122): 격자에서 카드가 넓어져도 같은 세로 사진 */
/*   overflow 를 걸어야 비율이 지켜짐(사진 원래 높이만큼 칸이 늘어 사진 있는 카드만 키가 컸음) */
.bcs-photo { position: relative; aspect-ratio: 92 / 122; overflow: hidden; border-radius: 14px; margin-bottom: 4px; }
/* 사진 위에 겹친 버튼 칸: 사진과 같은 자리 · 같은 비율. 빈 곳 누름은 아래 카드로 지나감 */
.bcs-ov { position: absolute; left: 0; top: 0; width: 100%; aspect-ratio: 92 / 122; pointer-events: none; }
.bcs-ov > * { pointer-events: auto; }
.bcs-ov .bcs-info, .bcs-ov .bcs-tool {
    position: absolute; width: 20px; height: 20px; display: grid; place-items: center; border-radius: 50%;
    background: color-mix(in srgb, var(--SmartThemeBlurTintColor) 82%, transparent); color: var(--bcs-ink); font-size: 10px;
}
.bcs-ov .bcs-info::after, .bcs-ov .bcs-tool::after { content: ''; position: absolute; inset: -4px; }
/* 사진 아래쪽 정보 · 태그 버튼은 같은 옅은 바탕 */
.bcs-ov .bcs-info, .bcs-ov .bcs-tool-tag { opacity: .85; color: var(--bcs-mute); background: color-mix(in srgb, var(--SmartThemeBlurTintColor) 30%, transparent); }
.bcs-ov .bcs-info { right: 4px; bottom: 4px; }
.bcs-ov .bcs-tool-tag { right: 28px; bottom: 4px; }
/* 바탕 없이 사진 위에 바로 놓이므로 흰 별(어두운 사진에서 묻히지 않게) */
.bcs-ov .bcs-tool-fav { right: 4px; top: 4px; color: #fff; background: none; }
.bcs-ov .bcs-tool-fav.bcs-fav-on { color: var(--bcs-gold); }
.bcs-ov .bcs-tool.bcs-on { background: var(--SmartThemeBlurTintColor); }
.bcs-ov .bcs-check { position: absolute; left: 6px; top: 6px; width: 22px; height: 22px; background: color-mix(in srgb, var(--SmartThemeBlurTintColor) 82%, transparent); }
.bcs-ov .bcs-check.bcs-on { background: var(--bcs-accent); }
.bcs-photo .bcs-face { width: 100%; height: 100%; border-radius: 14px; font-size: 28px; }
.bcs-photo .bcs-star { position: absolute; right: 6px; top: 5px; font-size: 12px; }
/* 선반 줄 카드: 크게, 이름 · 때는 사진 아래쪽 어두운 면 위에 흰 글로 */
.bcs-rail .bcs-card { width: 136px; }
.bcs-rail .bcs-go { position: relative; }
.bcs-rail .bcs-photo, .bcs-rail .bcs-ov { aspect-ratio: 3 / 4; }
.bcs-rail .bcs-photo { margin-bottom: 0; border-radius: 12px; }
.bcs-rail .bcs-photo .bcs-face { border-radius: 12px; }
.bcs-rail .bcs-photo::after { content: ''; position: absolute; inset: 45% 0 0; background: linear-gradient(transparent, rgba(0, 0, 0, .72)); }
.bcs-rail .bcs-card b, .bcs-rail .bcs-card small { position: absolute; z-index: 1; left: 12px; right: 36px; color: #fff; text-align: left; }
.bcs-rail .bcs-card b { bottom: 25px; font-size: 14px; }
.bcs-rail .bcs-card small { bottom: 9px; opacity: .82; }
.bcs-rail .bcs-ov .bcs-info { right: 8px; bottom: 12px; opacity: 1; color: #fff; background: rgba(255, 255, 255, .22); }
.bcs-card b { font-size: 12.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bcs-card small { font-size: 11px; color: var(--bcs-mute); }
.bcs-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 14px 10px; padding: 4px 16px 0; }
.bcs-grid .bcs-card { width: auto; }
.bcs-folder-sort { padding: 0 16px 8px; }
.bcs-folder-sort .bcs-filters { margin-top: 0; }
.bcs-empty { padding: 28px 20px; text-align: center; color: var(--bcs-mute); font-size: 13px; }

/* 폴더 안 */
.bcs-folder-top { display: flex; align-items: center; gap: 10px; padding: 2px 16px 12px; }
.bcs-folder-top .bcs-face { width: 40px; height: 40px; border-radius: 12px; padding: 3px; gap: 2px; font-size: 16px; }
.bcs-folder-top .bcs-face img { border-radius: 4px; }
.bcs-folder-top b { font-size: 16px; }
.bcs-folder-top small { color: var(--bcs-mute); font-size: 12px; }
.bcs-kind { margin-left: auto; padding: 2px 8px; border-radius: 8px; background: var(--bcs-soft); color: var(--bcs-mute); font-size: 11.5px; white-space: nowrap; }

/* 태그 편집 칸 · 더하기 메뉴: 누른 자리 아래에 펼쳐지는 작은 칸 */
.bcs-edit { margin: 0 16px 14px; padding: 12px; border-radius: 16px; background: var(--bcs-soft); display: flex; flex-direction: column; gap: 10px; }
.bcs-edit label { display: flex; flex-direction: column; gap: 5px; font-size: 11.5px; color: var(--bcs-mute); }
.bcs-edit .bcs-name { height: 34px; padding: 0 10px !important; border-radius: 10px; background: var(--SmartThemeBlurTintColor) !important; border: 1px solid var(--bcs-line) !important; color: var(--bcs-ink); font-size: 14px; }
.bcs-swatches { display: flex; flex-wrap: wrap; gap: 8px; }
.bcs-sw { width: 26px; height: 26px; border-radius: 50%; border: 1px solid var(--bcs-line) !important; display: grid; place-items: center; font-size: 11px; color: var(--bcs-mute); }
.bcs-sw.bcs-on { box-shadow: 0 0 0 2px var(--SmartThemeBlurTintColor), 0 0 0 3.5px var(--bcs-accent); }
.bcs-seg { display: flex; padding: 3px; border-radius: 11px; background: var(--bcs-soft); }
.bcs-seg button { flex: 1; height: 30px; border-radius: 8px; color: var(--bcs-mute); font-size: 12.5px; text-align: center; }
.bcs-seg button.bcs-on { background: var(--SmartThemeBlurTintColor); color: var(--bcs-ink); font-weight: 600; box-shadow: 0 1px 2px rgba(0, 0, 0, .08); }
.bcs-help { font-size: 11.5px; color: var(--bcs-mute); }
.bcs-menu {
    margin-top: -4px; padding: 6px; border-radius: 16px; background: var(--SmartThemeBlurTintColor); border: 1px solid var(--bcs-line);
    display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
}
.bcs-menu button { width: 100%; height: 38px; display: flex; align-items: center; gap: 10px; padding: 0 10px; border-radius: 10px; font-size: 13.5px; }
.bcs-menu button i { width: 18px; text-align: center; color: var(--bcs-mute); }
.bcs-menu button:hover, .bcs-menu button:focus-visible { background: var(--bcs-soft); }

/* 전체 보기(한 칸 목록) */
.bcs-lib { height: 100%; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(0, 1fr) auto; }
.bcs-lib-top { padding: 2px 16px 12px; border-bottom: 1px solid var(--bcs-line); }
/* 선반은 바로 아래 배너가 칸을 나눠 줘서 선을 뺌 */
.bcs-lib-top-shelf { border-bottom: 0; }
.bcs-list { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 4px 8px 10px; }
.bcs-list-shelf { padding: 8px 0 14px; }   /* 선반 줄은 저마다 좌우 여백(16px)을 가짐 */
.bcs-sec { padding: 10px 8px 4px; font-size: 11.5px; color: var(--bcs-mute); }
.bcs-lib-folders { padding-inline: 8px; }
.bcs-row { display: flex; align-items: center; gap: 2px; padding-right: 4px; border-radius: 12px; }
.bcs-row:hover { background: var(--bcs-soft); }
.bcs-row .bcs-go { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 12px; }
.bcs-row .bcs-face { width: 36px; height: 36px; font-size: 15px; }
/* 줄 오른쪽 별 · 태그 · 정보 버튼 */
.bcs-tools { flex: none; display: flex; }
.bcs-tool, .bcs-tools .bcs-info { width: 26px; height: 26px; display: grid; place-items: center; border-radius: 50%; color: var(--bcs-mute); font-size: 11px; }
.bcs-tool.bcs-fav-on { color: var(--bcs-gold); }
.bcs-tool.bcs-on { background: var(--bcs-pick); color: var(--bcs-ink); }
.bcs-rowtags { display: flex; flex-direction: column; gap: 6px; padding: 2px 8px 10px 54px; }
/* 전체 보기 격자: 창 폭에 맞춰 칸 수가 바뀜(카드 최소 폭 92). 펼친 태그 칸은 한 줄 전체, 그 줄의 남은 자리는 뒤 카드가 메움(dense) */
.bcs-libgrid { padding: 4px 8px 8px; grid-auto-flow: row dense; }
.bcs-libgrid .bcs-rowtags { grid-column: 1 / -1; padding: 0 0 4px; }
.bcs-rowtags-name { font-size: 12px; font-weight: 600; }
.bcs-face.bcs-bubbles { display: flex; align-items: center; padding: 0; }
.bcs-bubbles-in { position: relative; display: block; width: 100%; aspect-ratio: 1; container-type: inline-size; }
/* 사진 칸 기본(.bcs-face img: 꽉 채움 · 둥근 네모)보다 앞서게 img 까지 적음 */
.bcs-face .bcs-bubbles-in > .bcs-bubble { position: absolute; height: auto; aspect-ratio: 1; border-radius: 50%; object-fit: cover; object-position: center 20%; }
.bcs-bubble-mono { display: flex; align-items: center; justify-content: center; background: color-mix(in srgb, var(--SmartThemeBodyColor) 9%, transparent); color: var(--bcs-mute); font-weight: 700; font-size: calc(var(--bcs-size) * .4cqw); }
.bcs-bubble-more { position: absolute; right: 2%; bottom: 3%; padding: 0 3px; border-radius: 6px; background: var(--SmartThemeBlurTintColor); color: var(--bcs-mute); font-size: 8.5px; font-weight: 700; line-height: 1.4; }
.bcs-folder .bcs-bubble-more { right: 3px; bottom: 3px; padding: 0 2px; border-radius: 5px; font-size: 7px; }
.bcs-layout { flex: none; display: flex; padding: 3px; border-radius: 12px; background: var(--bcs-soft); }
.bcs-layout button { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 9px; color: var(--bcs-mute); font-size: 13px; }
.bcs-layout button.bcs-on { background: var(--SmartThemeBlurTintColor); color: var(--bcs-ink); }
.bcs-row-txt { min-width: 0; flex: 1; display: flex; flex-direction: column; }
.bcs-row-txt b { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bcs-row-txt small { color: var(--bcs-mute); font-size: 12px; overflow-wrap: anywhere; }
/* 정보 화면 */
.bcs-info-view { height: 100%; display: flex; flex-direction: column; }
.bcs-pre { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; display: flex; flex-direction: column; gap: 12px; padding: 14px 18px 16px; }
/* 세로로 쌓은 칸이 기본값대로 줄어들면, 넘침을 숨기는 칸(마지막 대사 3줄 자르기)이 0까지 찌그러져 스크롤이 생기지 않았다 */
.bcs-pre > * { flex-shrink: 0; }
.bcs-pre-photo { flex: none; height: 180px; border-radius: 18px; overflow: hidden; background: var(--bcs-soft); }
@container (max-width: 400px) { .bcs-pre-photo { height: 170px; } }
.bcs-pre-photo .bcs-face { width: 100%; height: 100%; border-radius: 0; font-size: 48px; }
.bcs-pre-name { display: flex; align-items: center; gap: 6px; min-width: 0; }
.bcs-pre-name b { font-size: 20px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* 제작자 · 버전 줄: 아이콘은 line-height 1 인 정사각 칸(글 줄높이를 물려받으면 아이콘이 위아래로 어긋남) */
.bcs-byline { margin: -6px 0 0; display: flex; flex-wrap: wrap; gap: 4px 10px; color: var(--bcs-mute); font-size: 12.5px; line-height: 1.3; }
.bcs-byline span { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.bcs-byline i { flex: none; width: 14px; height: 14px; display: flex; align-items: center; justify-content: center; line-height: 1; font-size: 12px; }
.bcs-favbtn { width: 30px; height: 30px; display: grid; place-items: center; border-radius: 50%; color: var(--bcs-mute); font-size: 16px; flex: none; }
.bcs-favbtn.bcs-on { color: var(--bcs-gold); }
.bcs-morebtn { margin-left: auto; }
.bcs-tags { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.bcs-tag { display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 4px 0 10px; border-radius: 13px; background: var(--bcs-soft); font-size: 12px; max-width: 100%; }
.bcs-tag > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bcs-tag button { width: 20px; height: 20px; display: grid; place-items: center; border-radius: 50%; font-size: 10px; opacity: .6; }
.bcs-tag-add { height: 26px; padding: 0 10px; border-radius: 13px; border: 1px dashed var(--bcs-line) !important; color: var(--bcs-mute); font-size: 12px; }
.bcs-tagpick { display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 14px; background: var(--bcs-soft); }
.bcs-tagpick .bcs-search { height: 32px; background: var(--SmartThemeBlurTintColor); }
.bcs-tagopts { display: flex; flex-wrap: wrap; gap: 6px; }
.bcs-tagopts button { height: 26px; padding: 0 10px; border-radius: 13px; background: var(--SmartThemeBlurTintColor); font-size: 12px; }
.bcs-tagopts .bcs-new { color: var(--bcs-accent); font-weight: 600; }
.bcs-tiles { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.bcs-tile { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 10px 12px; border-radius: 14px; background: var(--bcs-soft); }
.bcs-tile i { margin-bottom: 4px; color: var(--bcs-accent); font-size: 12px; }
.bcs-tile b { font-size: 15px; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bcs-tile small { color: var(--bcs-mute); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* 카드 정보 줄: 아이콘 · 이름 · 값을 세로 가운데로, 아이콘은 line-height 1 인 정사각 칸 */
.bcs-facts { display: flex; flex-direction: column; padding: 2px 12px; border-radius: 14px; background: var(--bcs-soft); }
.bcs-fact { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 6px 0; border-bottom: 1px solid var(--bcs-line); font-size: 13px; line-height: 1.2; }
.bcs-fact:last-child { border-bottom: 0; }
.bcs-fact > i { flex: none; width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; line-height: 1; color: var(--bcs-accent); font-size: 12.5px; }
.bcs-fact > span { flex: none; width: 70px; color: var(--bcs-mute); }
.bcs-fact > b { flex: 1; min-width: 0; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bcs-fact-chips { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.bcs-fact-chips em { font-style: normal; max-width: 100%; padding: 2px 8px; border-radius: 9px; border: 1px solid var(--bcs-line); color: var(--bcs-mute); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bcs-fact-chips em.bcs-place-in { display: inline-flex; align-items: center; gap: 2px; padding-right: 3px; }
.bcs-place-in > span { overflow: hidden; text-overflow: ellipsis; }
.bcs-place-in > button { flex: none; width: 16px; height: 16px; display: grid; place-items: center; color: inherit; font-size: 10px; }
.bcs-fact-pick { margin: 0 -4px 8px; background: var(--SmartThemeBlurTintColor); }
.bcs-fact-pick .bcs-search, .bcs-fact-pick .bcs-tagopts button { background: var(--bcs-soft); }   /* 줄 칸 바탕 위에 뜬 고르기라 바탕 · 후보 색을 태그 고르기와 거꾸로 */
.bcs-sub-h { margin: 2px 0 -4px; color: var(--bcs-mute); font-size: 12px; }
.bcs-desc { border-radius: 14px; background: var(--bcs-soft); padding: 10px 12px; }
.bcs-desc p { margin: 0; font-size: 13px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }
/* 펼쳐도 높이를 넘으면 칸 안에서 스크롤: '접기'가 늘 바로 아래에 있음 */
.bcs-desc.bcs-on p { display: block; max-height: 260px; overflow-y: auto; scrollbar-width: thin; }
.bcs-desc button { display: block; padding: 6px 0 0; color: var(--bcs-mute); font-size: 12px; }
.bcs-memo { margin: 0; padding: 10px 12px; border-radius: 14px; background: var(--bcs-soft); font-size: 13px; line-height: 1.55; overflow-wrap: anywhere; }
/* 위아래 간격은 투명 테두리로: 세 줄 자르기는 넘친 줄을 안쪽 여백 바깥 선에서 자르므로, 여백이면 넷째 줄 윗부분이 비쳤음(바탕색은 테두리 밑까지 칠해짐) */
.bcs-quote { margin: 0; padding: 0 14px; border-block: 10px solid transparent; border-radius: 16px 16px 16px 4px; background: color-mix(in srgb, var(--SmartThemeBlurTintColor) 70%, white); box-shadow: 0 1px 3px rgba(0, 0, 0, .07); font-size: 13px; line-height: 1.55; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
/* 이어서 대화 · 새 대화는 정보가 길어도 늘 보이게 아래에 붙임(위 글은 흐리게 사라지며 밑으로 지나감).
   창 바탕(--bcs-bg)이 반투명이라 한 겹만 깔면 밑으로 지나가는 글이 버튼 아래에 비쳤음: 같은 색을 두 겹 */
.bcs-info-acts { position: sticky; bottom: -16px; margin: auto -18px -16px; padding: 28px 18px 16px; background: linear-gradient(transparent, var(--bcs-bg) 16px), linear-gradient(transparent 16px, var(--bcs-bg) 16px); }
.bcs-acts { display: flex; gap: 8px; }
.bcs-acts button { flex: 1; height: 40px; border-radius: 12px; border: 1px solid var(--bcs-line) !important; text-align: center; font-weight: 600; }
.bcs-acts .bcs-pri { background: var(--bcs-accent); border-color: var(--bcs-accent) !important; color: var(--bcs-on-accent); }

.bcs-lib-row { display: flex; gap: 8px; }
.bcs-lib-row .bcs-search { flex: 1; min-width: 0; }
.bcs-sec-pick { display: flex; align-items: center; justify-content: space-between; }
.bcs-pickbtn { position: relative; display: flex; align-items: center; gap: 5px; color: var(--bcs-ink); font-size: 12.5px; font-weight: 600; }
.bcs-pickbtn i { font-size: 11px; line-height: 1; }
.bcs-pickbtn::after { content: ''; position: absolute; inset: -8px -8px -6px -12px; }   /* 글자만 있는 버튼이라 누르는 자리를 넓힘 */
.bcs-filters { display: flex; gap: 6px; margin-top: 8px; overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain; }
.bcs-filters::-webkit-scrollbar { display: none; }
.bcs-chip { flex: none; display: flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 14px; border: 1px solid var(--bcs-line) !important; color: var(--bcs-mute); font-size: 12px; white-space: nowrap; }
.bcs-chip i { font-size: 11px; }
.bcs-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }   /* 태그 색은 점으로만: 바탕을 칠하면 켜진 거르기 버튼처럼 보였음 */
.bcs-chip.bcs-on { background: var(--bcs-ink); border-color: var(--bcs-ink) !important; color: var(--SmartThemeBlurTintColor); }
.bcs-chip.bcs-out { border-color: var(--bcs-ink) !important; color: var(--bcs-ink); }
.bcs-chip.bcs-out > span:last-child { text-decoration: line-through; }   /* 빼고 거르는 태그: 실리태번 목록처럼 지운 표시, 마우스 없이도 보이게 이름에 */
.bcs-sortbtn { color: var(--bcs-ink); }
.bcs-sortbtn.bcs-on { background: var(--bcs-pick); border-color: var(--bcs-line) !important; color: var(--bcs-ink); }
.bcs-sorts { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 4px; margin-top: 8px; padding: 6px; border-radius: 14px; background: var(--bcs-soft); }
.bcs-sorts button { display: flex; align-items: center; justify-content: space-between; height: 32px; padding: 0 10px; border-radius: 9px; font-size: 12.5px; }
.bcs-sorts button.bcs-on { background: var(--SmartThemeBlurTintColor); font-weight: 600; }
.bcs-sorts button i { font-size: 11px; color: var(--bcs-accent); }
.bcs-check { width: 20px; height: 20px; flex: none; display: grid; place-items: center; border-radius: 50%; border: 1.5px solid var(--bcs-line); font-size: 10px; }
.bcs-check.bcs-on { background: var(--bcs-accent); border-color: var(--bcs-accent); color: var(--bcs-on-accent); }
/* 동그라미를 누른 채 끌면 여러 칸을 고름(library.js): 휴대폰에서 동그라미에서 시작한 손가락만 스크롤 대신 끌기로 받음 */
.bcs-picking .bcs-check { touch-action: none; }
.bcs-check.bcs-off { visibility: hidden; }
.bcs-row .bcs-go:disabled { opacity: .45; cursor: default; }
.bcs-row .bcs-sq { border-radius: 10px; padding: 2px; gap: 2px; }
.bcs-row .bcs-sq img { border-radius: 4px; }
.bcs-dim { color: var(--bcs-mute); font-size: 11px; }
.bcs-pre { position: relative; }
/* 움직임(motion.js 와 같은 규칙): 누르면 살짝 눌렸다 돌아오고, 펼치는 것은 위에서 내려오며 나타남. 고르기 중에는 누름 움직임 없음(끌어서 고를 때 칸 자리가 흔들림) */
@media (prefers-reduced-motion: no-preference) {
    .bcs-lib:not(.bcs-picking) .bcs-go, .bcs-shelf .bcs-go, .bcs-hero, .bcs-fav, .bcs-folder, .bcs-acts button, .bcs-chip { transition: transform .18s cubic-bezier(.2, .8, .2, 1); }
    .bcs-lib:not(.bcs-picking) .bcs-go:active, .bcs-shelf .bcs-go:active, .bcs-fav:active, .bcs-folder:active, .bcs-chip:active { transform: scale(.95); }
    .bcs-lib:not(.bcs-picking) .bcs-row .bcs-go:active, .bcs-hero:active, .bcs-acts button:active { transform: scale(.98); }
    .bcs-sorts, .bcs-menu { animation: bcs-drop .18s cubic-bezier(.2, .8, .2, 1); }
}
@keyframes bcs-drop { from { opacity: 0; transform: translateY(-6px); } }
.bcs-more [data-act="delete"] { color: #c0504d; }
.bcs-more [data-act="delete"] i { color: inherit; }
.bcs-bulk { border-top: 1px solid var(--bcs-line); padding: 8px 12px 10px; display: flex; flex-direction: column; gap: 8px; }
.bcs-bulk-top { display: flex; align-items: center; gap: 12px; font-size: 12.5px; color: var(--bcs-mute); }
.bcs-bulk-top b { color: var(--bcs-ink); font-size: 14px; margin-right: 2px; font-variant-numeric: tabular-nums; }
.bcs-bulk-top button { position: relative; color: var(--bcs-accent); }
.bcs-bulk-top button::after { content: ''; position: absolute; inset: -8px -6px; }   /* 글자만 있는 버튼이라 누르는 자리를 넓힘 */
.bcs-bulk-top span { margin-right: auto; }
.bcs-bulk-acts { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
.bcs-bulk-acts button { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 7px 2px; border-radius: 12px; background: var(--bcs-soft); font-size: 11.5px; text-align: center; }
.bcs-bulk-acts button i { font-size: 14px; }
.bcs-bulk-acts button:disabled { opacity: .4; cursor: default; }
.bcs-bulk-acts .bcs-danger { color: #c0504d; }
.bcs-bulktags { display: flex; flex-direction: column; gap: 6px; }

/* 폴더 관리: 위는 제목 · 폴더 줄(안에서 스크롤), 아래 스위치 줄은 늘 보임 */
.bcs-fm { height: 100%; display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
.bcs-fm-list { overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 4px 0 8px; }
.bcs-fm-title { display: flex; align-items: center; gap: 8px; padding: 4px 16px 10px; }
.bcs-fm-title b { font-size: 18px; }
.bcs-fm-new { margin-left: auto; display: flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border-radius: 10px; background: var(--bcs-accent); color: var(--bcs-on-accent); font-weight: 600; font-size: 13px; }
.bcs-fm-sec { display: flex; justify-content: space-between; padding: 10px 18px 6px; font-size: 12px; color: var(--bcs-mute); }
.bcs-fm-group { position: relative; }   /* 끄는 줄의 offsetTop 기준 */
.bcs-fm-row { display: flex; align-items: center; gap: 10px; margin: 0 8px; padding: 8px 10px; border-radius: 12px; }
.bcs-fm-row.bcs-on, .bcs-fm-dragging .bcs-fm-row { background: color-mix(in srgb, var(--SmartThemeBlurTintColor) 70%, white); box-shadow: 0 1px 3px rgba(0, 0, 0, .08); }
.bcs-fm-dragging { position: relative; z-index: 2; }
.bcs-fm-drag { flex: none; position: relative; width: 12px; color: var(--bcs-mute); opacity: .55; font-size: 13px; cursor: grab; touch-action: none; }
.bcs-fm-drag::after { content: ''; position: absolute; inset: -12px -8px; }
.bcs-fm-go { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; }
.bcs-fm-row .bcs-face, .bcs-fm-empty { width: 40px; height: 40px; }
.bcs-fm-empty { flex: none; display: grid; place-items: center; border-radius: 50%; background: var(--bcs-soft); color: var(--bcs-mute); }
.bcs-fm-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.bcs-fm-txt b { font-weight: 600; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bcs-fm-txt small { color: var(--bcs-mute); font-size: 12px; }
.bcs-fm-chev { flex: none; color: var(--bcs-mute); font-size: 12px; }
.bcs-fm-open { margin: 4px 8px 8px; }
.bcs-fm-open .bcs-edit { margin: 0; }
.bcs-fm-acts { display: flex; gap: 8px; margin-top: 2px; }
.bcs-fm-acts button { flex: 1; height: 34px; border-radius: 10px; border: 1px solid var(--bcs-line) !important; background: var(--SmartThemeBlurTintColor); font-size: 13px; font-weight: 600; display: flex; align-items: center; justify-content: center; gap: 6px; }
.bcs-fm-acts button.bcs-on { background: var(--bcs-pick); }
.bcs-fm-acts .bcs-fm-del { color: #b4505a; }
.bcs-fm-ask { display: flex; flex-direction: column; gap: 8px; }
/* 찾기 칸이 편집 칸 안이라 편집 칸 이름표 꼴(세로 · 작은 글자)을 물려받았음 */
.bcs-fm-pick .bcs-search { flex-direction: row; gap: 8px; font-size: 13px; }
.bcs-fm-pick .bcs-tagopts { height: 132px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; align-content: flex-start; }
.bcs-fm-foot { padding: 14px 16px 24px; border-top: 1px solid var(--bcs-line); }
.bcs-fm-switch { width: 100%; display: flex; align-items: center; gap: 12px; padding: 0 12px; }
.bcs-fm-st { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.bcs-fm-st b { font-size: 14px; }
.bcs-fm-st small { color: var(--bcs-mute); font-size: 12px; }
/* 스위치 34×20: 버튼 높이로 키우지 않음 */
.bcs-fm-track { flex: none; position: relative; width: 34px; height: 20px; border-radius: 10px; background: color-mix(in srgb, var(--SmartThemeBodyColor) 24%, transparent); transition: background-color .15s; }
.bcs-fm-track::after { content: ''; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px; border-radius: 50%; background: var(--bcs-on-accent); box-shadow: 0 1px 2px rgba(0, 0, 0, .2); transition: transform .15s; }
.bcs-fm-switch[aria-checked="true"] .bcs-fm-track { background: var(--bcs-accent); }
.bcs-fm-switch[aria-checked="true"] .bcs-fm-track::after { transform: translateX(14px); }

/* 추가 화면 */
.bcs-add-pick { width: calc(100% - 32px); margin: 0 16px; padding: 22px 16px; display: flex; flex-direction: column; align-items: center; gap: 4px; border-radius: 16px; background: var(--bcs-soft); }
.bcs-add-pick:hover, .bcs-add-pick.bcs-on { background: var(--bcs-pick); }
.bcs-add-pick i { font-size: 22px; margin-bottom: 6px; }
.bcs-add-pick b { font-size: 14.5px; }
.bcs-add-pick small { color: var(--bcs-mute); font-size: 12px; }
@media (pointer: coarse) { .bcs-add-drop { display: none; } }
.bcs-add-url { display: flex; align-items: stretch; gap: 8px; margin: 10px 16px 0; }
#bcs_win .bcs-add-url textarea { flex: 1; min-width: 0; height: 56px; margin: 0; padding: 9px 12px; resize: none; border: 0; border-radius: 12px; background: var(--bcs-soft); color: var(--bcs-ink); font: inherit; font-size: 13px; line-height: 1.45; box-shadow: none; }
#bcs_win .bcs-add-url textarea::placeholder { color: var(--bcs-mute); opacity: 1; }
.bcs-add-url .bcs-fm-new { flex: none; height: auto; margin: 0; border-radius: 12px; }
.bcs-add-acts { margin: 10px 16px 0; }
.bcs-add-rows { padding: 14px 8px 0; }
.bcs-add-row { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 12px; }
.bcs-add-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; }
.bcs-add-row .bcs-face, .bcs-add-ic { flex: none; width: 40px; height: 40px; }
.bcs-add-ic { display: grid; place-items: center; border-radius: 50%; background: var(--bcs-soft); color: var(--bcs-mute); }
.bcs-add-fail .bcs-add-ic, .bcs-add-fail small { color: #b4505a; }
.bcs-add-go { flex: none; height: 32px; padding: 0 12px; border-radius: 10px; background: var(--bcs-soft); font-size: 12.5px; font-weight: 600; }
.bcs-add-go:hover { background: var(--bcs-pick); }

/* 실리태번 편집 칸(캐릭터 · 그룹)을 옮겨 띄우는 자리(editor.js). 위 칸 = 서랍 맨 위의 이름 · 토큰 수 줄, 아래 칸 = 편집 칸(칸이 스스로 세로 스크롤).
   서랍(.drawer-content)에서만 먹던 글자 크기 · select 꼴을 여기서도: 창의 14px · 줄 간격을 물려받으면 입력 칸이 테마 글자 크기와 어긋남 */
.bcs-editor { flex: 1 1 0; min-height: 0; min-width: 0; display: flex; flex-direction: column; padding: 0 8px 8px; font-size: var(--mainFontSize); line-height: normal; }
.bcs-editor[hidden] { display: none; }
.bcs-editor-top { flex: none; min-width: 0; padding: 0 4px 6px; }
.bcs-editor-main { flex: 1 1 0; min-height: 0; min-width: 0; overflow-x: hidden; overflow-y: auto; }
.bcs-editor select { width: 100%; font-size: calc(var(--mainFontSize) * .95); }
/* 편집하는 동안만 창을 실리태번 고급 정의 창(z-index 4001) · 내보내기 목록 · 태그 자동 완성보다 아래로: 그대로면 편집 칸에서 연 그 창들이 이 창 뒤로 숨음 */
#bcs_win.bcs-has-editor { z-index: 4000; }

.bcs-rs { position: absolute; right: 2px; bottom: 2px; width: 20px; height: 20px; cursor: nwse-resize; touch-action: none; z-index: 4; }
.bcs-rs::after { content: ''; position: absolute; inset: -10px; }
.bcs-rs-x { top: 40px; right: 0; bottom: 24px; width: 6px; height: auto; cursor: ew-resize; }
.bcs-rs-y { left: 24px; right: 24px; bottom: 0; width: auto; height: 6px; cursor: ns-resize; }
.bcs-rs-x::after, .bcs-rs-y::after { inset: 0; }
@media (pointer: coarse) { .bcs-rs-x { width: 10px; } .bcs-rs-y { height: 10px; } }
`;
