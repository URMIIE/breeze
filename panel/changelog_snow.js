// 업데이트 내역 창의 눈 장면: 창 안에 눈이 내리고, 맨 아래에서 곰이 눈덩이 둘을 밀어 눈사람을 한 번 만든 뒤 둘이 번갈아 폴짝거림.
// CHANGELOG.json 의 그 버전에 "scene": "snow" 가 있을 때만 붙음. 움직임은 모두 CSS(style.css '눈 장면')라 창을 닫으면 같이 끝남.
// 그림에 적힌 자리가 다 만든 모습: 움직임을 줄인 기기에서는 그 모습 그대로 멈춰 있음

const FLAKES = 18;
const between = (low, high) => low + Math.random() * (high - low);

/** 눈 결정 한 가지의 선: 가운데서 뻗은 가지 여섯 개. twigs: 가지마다 [잔가지가 나는 자리, 잔가지 길이] */
function crystal(twigs) {
    const at = (angle, r) => `${(Math.cos(angle) * r).toFixed(1)} ${(Math.sin(angle) * r).toFixed(1)}`;
    const arm = (turn) => {
        const angle = turn * Math.PI / 3;
        const tip = (from, length, side) => {
            const x = Math.cos(angle) * from + Math.cos(angle + side) * length, y = Math.sin(angle) * from + Math.sin(angle + side) * length;
            return `${x.toFixed(1)} ${y.toFixed(1)}`;
        };
        const twig = ([from, length]) => `M${tip(from, length, Math.PI / 3)}L${at(angle, from)}L${tip(from, length, -Math.PI / 3)}`;
        return `M0 0L${at(angle, 10)}${twigs.map(twig).join('')}`;
    };
    return Array.from({ length: 6 }, (_, turn) => arm(turn)).join('');
}
const CRYSTALS = [[[6, 3.5]], [[3.8, 2.6], [7.4, 2.6]], [[4.5, 4.5]]].map(crystal);

/** 눈송이 하나: 셋 가운데 하나는 동그라미, 나머지는 결정. 가로 자리는 구간을 나눠 그 안에서 고름(한쪽에 몰리지 않게) */
function flake(i) {
    const round = i % 3 === 0;
    const seconds = between(7, 13);
    const place = `--x:${((i + Math.random()) / FLAKES * 100).toFixed(1)}%;--size:${(round ? between(3, 6) : between(11, 17)).toFixed(1)}px;`
        + `--drift:${between(-20, 20).toFixed(0)}px;--time:${seconds.toFixed(1)}s;--start:${(-seconds * Math.random()).toFixed(1)}s`;
    if (round) return `<i style="${place}"></i>`;
    const shape = CRYSTALS[Math.floor(Math.random() * CRYSTALS.length)];
    return `<i class="etk-snow-crystal" style="${place};--turn:${Math.random() < .5 ? -360 : 360}deg"><svg viewBox="-12 -12 24 24"><path d="${shape}"/></svg></i>`;
}

const BEAR = `<g class="etk-snow-bear"><g class="etk-snow-turn"><g class="etk-snow-step">
    <ellipse cx="-5" cy="-2" rx="4" ry="2.6" fill="#8a5f42"/><ellipse cx="4" cy="-2" rx="4" ry="2.6" fill="#8a5f42"/>
    <ellipse cx="-1" cy="-10" rx="9" ry="9" fill="#a87650"/><circle cx="-10" cy="-8" r="2.2" fill="#a87650"/>
    <circle cx="-6" cy="-31" r="3.4" fill="#a87650"/><circle cx="6" cy="-31" r="3.4" fill="#a87650"/>
    <circle cx="-6" cy="-31" r="1.7" fill="#e3b795"/><circle cx="6" cy="-31" r="1.7" fill="#e3b795"/>
    <ellipse cx="0" cy="-24" rx="10" ry="8.6" fill="#a87650"/>
    <ellipse cx="5" cy="-21.6" rx="4" ry="3" fill="#ecd0b6"/><ellipse cx="6.4" cy="-23" rx="1.5" ry="1.1" fill="#4a3326"/>
    <circle cx="1.2" cy="-25.4" r="1.1" fill="#4a3326"/><circle cx="7.6" cy="-26" r="1.1" fill="#4a3326"/>
    <circle cx="-1.6" cy="-22.2" r="1.7" fill="#e79a86" opacity=".7"/>
    <path d="M-8 -17.4q8 4 16 0l.4 3.2q-8.4 4-16.8 0z" fill="#d9534f"/><path d="M-7 -15.6l-5.6 5 3.6 1.4 4.4-4.4z" fill="#c4433f"/>
    <path d="M2 -12.5q5 -2 9 -1" stroke="#8a5f42" stroke-width="4.2" stroke-linecap="round" fill="none"/>
</g></g></g>`;

const SNOWMAN = `<g transform="translate(236 82)"><g class="etk-snow-roll1"><g class="etk-snow-spin1">
        <circle cy="-17" r="17" class="etk-snow-ball"/><path d="M-9 -25q4 -5 9 -5M6 -8q5 -2 6 -7" class="etk-snow-mark"/>
    </g></g></g>
    <g transform="translate(236 51)"><g class="etk-snow-roll2"><g class="etk-snow-spin2">
        <circle cy="-12" r="12" class="etk-snow-ball"/><path d="M-6 -18q3 -3 6 -3" class="etk-snow-mark"/>
    </g></g>
    <g class="etk-snow-pop" style="--at:8.7s"><circle cx="-4" cy="-14" r="1.5" fill="#3b3f4a"/><circle cx="4" cy="-14" r="1.5" fill="#3b3f4a"/></g>
    <g class="etk-snow-pop" style="--at:9s"><path d="M0 -11.5l-8 2.2 8 1.2z" fill="#ef8b3c"/></g>
    <g class="etk-snow-pop" style="--at:9.3s"><path d="M-10 -2.5q10 5 20 0v4.5q-10 5 -20 0z" fill="#4f8fc9"/><path d="M5 1l3.5 10 4 -1.5 -3 -9.5z" fill="#3f79ae"/></g>
    <g class="etk-snow-pop" style="--at:9.6s"><path d="M-14 11l-13 -8m4 2.5l-1 -6M14 11l13 -8m-4 2.5l1 -6" stroke="#80583d" stroke-width="2" stroke-linecap="round" fill="none"/></g>
    <g class="etk-snow-hat"><rect x="-11" y="-24" width="22" height="3" rx="1.5" fill="#3b3f4a"/><rect x="-7" y="-35" width="14" height="12" rx="2" fill="#3b3f4a"/><rect x="-7" y="-27.5" width="14" height="3" fill="#d9534f"/></g></g>`;

/** 내역 창(.etk-changelog)에 눈 장면을 붙임. 보기만 하는 그림이라 눌리지도 읽히지도 않음 */
export function addSnow(box) {
    if (!box) return;
    const sky = `<div class="etk-snow-sky" aria-hidden="true">${Array.from({ length: FLAKES }, (_, i) => flake(i)).join('')}</div>`;
    // 그림을 네 장으로 나눔: 끝없이 도는 폴짝거림을 svg 통째로 움직이면 다시 그리지 않아도 됨(svg 안쪽을 움직이면 화면마다 다시 그림)
    const sheet = (name, inside) => `<svg class="${name}" viewBox="0 0 340 92">${inside}</svg>`;
    const ground = `<div class="etk-snow-ground" aria-hidden="true">
        ${sheet('etk-snow-hill', '<path d="M0 80q46 -9 104 -3t118 0 118 -2v17H0z"/>')}${sheet('etk-snow-man', SNOWMAN)}${sheet('etk-snow-friend', BEAR)}
        ${sheet('etk-snow-front', '<path d="M0 87q60 -6 140 -2t200 -2v9H0z"/>')}</div>`;
    box.classList.add('etk-snow');
    box.insertAdjacentHTML('afterbegin', sky);
    box.insertAdjacentHTML('beforeend', ground);
}
