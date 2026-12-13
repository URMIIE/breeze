// 입력창의 프리셋 버튼: 누르면 프리셋 폴더 목록이 버튼 위아래로 떠서, 왼쪽 서랍을 열지 않고 채팅에서 바로 프리셋을 바꿈.
// 2026-12-09 사용자 '연결프로필처럼 채팅창에서 프롬도 바로 바꿀수있는 버튼', '전개지시 왼쪽에 오게'.
// 자리: 전개지시M 버튼(.dm-compact--button)이 있으면 그 바로 왼쪽, 없으면 입력창 오른쪽 버튼 줄 맨 앞.
// 전개지시 버튼은 입력칸과 오른쪽 버튼 줄 사이에 따로 있어 실리태번 버튼 줄 모양을 못 받으므로, 크기와 색은 옆 버튼에서 읽어 맞춤.
import * as list from './list.js';
import * as M from './model.js';
import { pickedIcon } from '../lib/icon-pick.js';
import { quickButton, keepPlaced } from '../lib/quick-button.js';

const ID = 'etk-pf-quick';
// 아이콘 후보(설정에서 고름). 2026-12-09 사용자 '억지아이콘이나 못생긴건 넣지마', '분위기라고 해도 말이안되잖아 저건 확실히 뜻이담겨있는건데'(가면),
// '간소화를 하랬어?', '내가 지적한것만 뺐네': 뜻이 따로 있는 것(가면, 슬레이트), 비슷한 것끼리 겹치는 것(갈피 꽂은 책, 펜), 프리셋과 상관없는 것(견본첩, 점검표, 신문, 지도책)만 빼고 나머지는 둠. '왜 빼기만하고 추가를안하냐고': 뜻이 닿는 것(공구, 연필, 형광펜, 글꼴, 문단, 분위기 아이콘)을 더함
// 2026-12-09 사용자 '더 귀여운아이콘없어? 왕관 이런거 누가쓰는데', '고양이도 이상하게생김', '이것도 개못생겼는데'(신호, 랜선): 왕관, 보석, 고양이, 잎, 신호, 랜선 빼고 귀여운 것(얼굴, 간식, 동물, 날씨)을 분위기에 더함
// 2026-12-09 사용자 '강아지, 새 (둘다), 종, 케이크, 얼굴 다 빼고 하트펄스 넣으셈 당근사과레몬 넣어주고 더 찾아줘'
// 2026-12-09 사용자 '볼트라이트닝이랑 페인트브러쉬랑 넣어줘 놀거리는 다 빼줘'(파라솔, 돛단배, 퍼즐, 게임기, 헤드폰, 기타, 카메라, 벙어리장갑)
// 2026-12-09 사용자 '이거랑 우산 빼줘 선물이랑 우산이랑 이 전개지시아이콘이랑 겹치는것도 빼줘': 구름 해, 구름 달, 무지개, 우산, 선물, 지팡이 셋(요술봉, 마술봉, 반짝 지팡이: 전개지시 버튼과 겹침), 비('이것도 빼줘'), 주사위('주사위도 빼줘')
// 2026-12-09 사용자 '순서를 종류별로바꿔줘': 묶음 안을 종류끼리(분위기: 마음, 하늘과 날씨, 식물, 먹을 것, 동물, 그 밖)
export const ICONS = [
    { group: '설정', items: [['fa-sliders', '조절 막대'], ['fa-gears', '톱니바퀴'], ['fa-filter', '거르개'], ['fa-layer-group', '겹친 판'], ['fa-bars-staggered', '들쭉 줄'], ['fa-folder', '폴더'], ['fa-palette', '팔레트'], ['fa-toolbox', '공구함'], ['fa-wrench', '스패너'], ['fa-screwdriver-wrench', '공구']] },
    { group: '글', items: [['fa-file-lines', '문서'], ['fa-file-pen', '쓰는 문서'], ['fa-scroll', '두루마리'], ['fa-note-sticky', '메모지'], ['fa-book', '책'], ['fa-book-open', '펼친 책'], ['fa-bookmark', '책갈피'], ['fa-quote-left', '따옴표'], ['fa-font', '글꼴'], ['fa-paragraph', '문단'], ['fa-pencil', '연필'], ['fa-pen-nib', '펜촉'], ['fa-pen-fancy', '만년필'], ['fa-highlighter', '형광펜'], ['fa-feather-pointed', '깃털']] },
    { group: '분위기', items: [['fa-star', '별'], ['fa-heart', '하트'], ['fa-heart-pulse', '뛰는 하트'], ['fa-sun', '해'], ['fa-moon', '달'], ['fa-bolt-lightning', '번개 줄기'], ['fa-fire', '불꽃'], ['fa-droplet', '물방울'], ['fa-snowflake', '눈송이'], ['fa-snowman', '눈사람'], ['fa-seedling', '새싹'], ['fa-clover', '클로버'], ['fa-tree', '나무'], ['fa-apple-whole', '사과'], ['fa-lemon', '레몬'], ['fa-carrot', '당근'], ['fa-cheese', '치즈'], ['fa-egg', '달걀'], ['fa-pizza-slice', '피자'], ['fa-cookie', '쿠키'], ['fa-candy-cane', '사탕'], ['fa-ice-cream', '아이스크림'], ['fa-mug-hot', '찻잔'], ['fa-fish', '물고기'], ['fa-paw', '발자국'], ['fa-ghost', '유령'], ['fa-hat-wizard', '마법사 모자'], ['fa-music', '음표'], ['fa-paintbrush', '붓']] },
];   // 아이콘 후보(설정에서 고름)
let icon = ICONS[0].items[0][0];
const DM = '.dm-compact--button';
let row = null, watch = null, recheck = 0, unPlace = null;

const titleOf = () => `프리셋: ${M.current() || '없음'}`;
const onPress = (e) => list.toggleFrom(e.currentTarget);
// 크기, 색, 흐림은 실리태번의 오른쪽 버튼 줄(#rightSendForm) 버튼에서: 테마가 입력창 버튼에 주는 값을 그대로 받음.
// 전개지시 버튼에서 받았더니, 그 버튼은 자기 CSS 로 입력줄 글자 크기의 절반(0.5em)이라 Classic Page - Dark 처럼
// 입력줄 글자가 작은 테마에선 10.8px 로 작아져 같이 작아졌음(2026-12-09 사용자 '왜 남기고', '왜 거긴 전개지시버튼이 작은건데')
function barRef() {
    const kids = [...document.querySelectorAll('#rightSendForm > div')].filter(el => el.id !== 'send_but' && el.id !== ID && el.id !== 'mes_stop');
    return kids.find(el => el.getBoundingClientRect().width > 0) ?? document.getElementById('mes_continue') ?? document.getElementById('extensionsMenuButton');
}
function looks(btn) {
    const ref = barRef();
    if (!ref) return;
    const c = getComputedStyle(ref), shown = ref.getBoundingClientRect().width > 0;
    Object.assign(btn.style, { width: shown ? c.width : '', height: shown ? c.height : '', fontSize: c.fontSize, color: c.color, opacity: c.opacity });
}
// 버튼 줄 규칙 옮겨 입히기: 실리태번과 테마가 #rightSendForm 버튼에 주는 모양(둥근 모서리, 배경, 그리고 hover 때 배경, 밝기, 흐림)을
// 전개지시 옆에 있는 이 버튼에도 같은 값으로. 자리와 크기에 관한 값은 빼고(자리는 place, 크기는 looks 가 맞춤), 버튼에 박은 값보다 앞서게 !important.
// 까닭: 2026-12-09 사용자 '프리셋폴더버튼누를땐 배경이안뜨는데 (hover할때)'. 버튼 줄 밖이라 테마의 hover 배경이 안 걸렸고,
//   looks 가 흐림을 버튼에 박아 실리태번 기본 hover(흐림 1, 밝게)도 막혔음
const MIRROR_ID = 'etk-pf-quick-mirror';
const SKIP_PROP = /^(order|margin|padding|position|top|left|right|bottom|inset|display|flex|width|height|min-|max-|align-self|place-self|justify-self|grid|visibility|content)/;
let mirrorKey = '';
// 셀렉터 한 조각이 버튼 줄 버튼 전부(또는 그 hover)만 가리키는지. 앞에 조건(body.어떤 모드)이 붙거나, 누를 때 · 초점 같은 다른 상태,
// 특정 버튼(#send_but, .mes_stop)만 가리키는 것은 뺌(넓게 옮겼더니 누를 때 배경, 고르기 모드 커서까지 따라왔음, 8001 Glasspane 에서 봄)
const BAR_PART = /^(?:#(?:send_form|form_sheld)\s*>?\s*)?(?:#rightSendForm|:is\([^()]*#rightSendForm[^()]*\))\s*>\s*(?:div|\*)?(:hover)?$/;
function barPart(part) {
    const plain = part.replace(/:not\([^()]*\)/g, '').trim();
    const m = BAR_PART.exec(plain);
    return m ? (m[1] ? 'hover' : 'rest') : null;
}
// 규칙의 선언을 적힌 그대로 하나씩: 줄여 쓴 값(background: color-mix(var(...)))은 낱 속성으로 읽으면 빈 값이라 글 그대로 나눔
function declsOf(text) {
    const out = [];
    let depth = 0, from = 0;
    for (let i = 0; i <= text.length; i++) {
        const c = text[i];
        if (c === '(') depth++;
        else if (c === ')') depth--;
        else if ((c === ';' || i === text.length) && depth === 0) {
            const d = text.slice(from, i).trim();
            from = i + 1;
            const at = d.indexOf(':');
            if (at > 0) out.push([d.slice(0, at).trim(), d.slice(at + 1).replace(/!important\s*$/i, '').trim()]);
        }
    }
    return out;
}
// 셀렉터를 쉼표로 나눔: 괄호 안 쉼표(:is(#a, #b))는 나누지 않음
function selectorParts(text) {
    const parts = [];
    let depth = 0, from = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (c === ',' && depth === 0) { parts.push(text.slice(from, i)); from = i + 1; }
    }
    parts.push(text.slice(from));
    return parts;
}
function* styleRules(rules) {
    for (const r of rules) {
        if (r.selectorText != null) yield r;
        if (r.cssRules?.length && r.selectorText == null) yield* styleRules(r.cssRules);   // @media, @supports, @layer 안
    }
}
function mirror() {
    const key = `${document.styleSheets.length}|${document.getElementById('custom-style')?.textContent.length ?? 0}`;
    if (key === mirrorKey && document.getElementById(MIRROR_ID)) return;
    mirrorKey = key;
    const out = { rest: [], hover: [] };
    for (const sheet of document.styleSheets) {
        if (sheet.ownerNode?.id === MIRROR_ID) continue;
        let rules;
        try { rules = sheet.cssRules; } catch { continue; }   // 다른 곳에서 온 시트는 못 읽음
        for (const r of styleRules(rules)) {
            const kinds = new Set(selectorParts(r.selectorText).map(barPart).filter(Boolean));
            if (!kinds.size) continue;
            const decl = declsOf(r.style.cssText).filter(([p, v]) => v && !SKIP_PROP.test(p)).map(([p, v]) => `${p}: ${v} !important`);
            if (decl.length) for (const k of kinds) out[k].push(decl.join('; '));
        }
    }
    const sel = '#send_form #etk-pf-quick.etk-pf-quick-loose';
    const css = out.rest.map(d => `${sel} { ${d} }`).concat(out.hover.map(d => `${sel}:hover { ${d} }`)).join('\n');
    let el = document.getElementById(MIRROR_ID);
    if (!el) document.head.append(el = Object.assign(document.createElement('style'), { id: MIRROR_ID }));
    if (el.textContent !== css) el.textContent = css;
}

// 간격: 전개지시 버튼과 그 오른쪽 버튼 사이 간격만큼만 띄움(입력줄 간격 5px 에 여백이 더해져 혼자 넓었음)
function evenGap(btn, dm) {
    btn.style.marginRight = '';
    const next = [...document.querySelectorAll('#rightSendForm > *')].find(el => el.getBoundingClientRect().width > 0);
    if (!next) return;
    const want = next.getBoundingClientRect().left - dm.getBoundingClientRect().right;
    const now = dm.getBoundingClientRect().left - btn.getBoundingClientRect().right;
    const fix = want - now;
    if (fix && Math.abs(fix) <= 12) btn.style.marginRight = `${parseFloat(getComputedStyle(btn).marginRight) + fix}px`;
}
function place() {
    const btn = document.getElementById(ID);
    if (!btn) return;
    const dm = document.querySelector(`#nonQRFormItems > ${DM}`);
    const bar = document.getElementById('rightSendForm');
    if (dm) { if (btn.nextElementSibling !== dm) dm.before(btn); btn.style.order = getComputedStyle(dm).order; btn.classList.add('etk-pf-quick-loose'); looks(btn); mirror(); requestAnimationFrame(() => evenGap(btn, dm)); }
    else if (bar) { if (btn.parentElement !== bar || bar.firstElementChild !== btn) bar.prepend(btn); btn.style.order = ''; btn.classList.remove('etk-pf-quick-loose'); Object.assign(btn.style, { width: '', height: '', fontSize: '', color: '', opacity: '', marginRight: '' }); }
}
const placeSoon = () => { clearTimeout(recheck); recheck = setTimeout(place, 50); };

export function setIcon(v) { icon = pickedIcon(v, ICONS); const b = document.getElementById(ID); if (b) b.className = `fa-solid ${icon} interactable${b.classList.contains('etk-pf-quick-loose') ? ' etk-pf-quick-loose' : ''}`; }
export function mount() {
    if (document.getElementById(ID)) return place();
    row = document.getElementById('nonQRFormItems');
    if (!row || !M.select()) return;
    row.append(quickButton({ id: ID, icon, title: titleOf(), onPress }));
    place();
    // 전개지시 버튼이 늦게 붙거나 다시 그려지면 따라감(입력창 줄의 바로 밑 칸만 봄)
    watch = new MutationObserver(placeSoon);
    watch.observe(row, { childList: true });
    offChange?.(); offChange = M.onPresetChange(onChange);
    // 테마를 바꾸거나(움직임이 끝난 0.6초 뒤) 창 폭이 바뀌면 크기와 간격을 다시 잼(연결 프로필 버튼과 같은 도우미)
    unPlace?.(); unPlace = keepPlaced(place, { themeDelay: 600 });
}
let offChange = null;
function onChange() { const b = document.getElementById(ID); if (b) b.title = titleOf(); }

export function unmount() {
    watch?.disconnect(); watch = null;
    clearTimeout(recheck);
    unPlace?.(); unPlace = null;
    offChange?.(); offChange = null;
    list.closeIfFrom(document.getElementById(ID));
    document.getElementById(ID)?.remove();
    document.getElementById(MIRROR_ID)?.remove(); mirrorKey = '';
    row = null;
}
