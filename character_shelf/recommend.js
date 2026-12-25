// 캐릭터 목록 창 맨 위 배너에 올릴 캐릭터 고르기. 실리태번을 읽지 않는 계산만 있음(누가 나왔는지 적는 곳은 library.js).
//   첫 장     마지막에 대화한 캐릭터
//   둘째, 셋째 많이 대화했는데 오래 안 연 캐릭터(old)
//   넷째      추가해 놓고 아직 대화하지 않은 캐릭터, 최근에 추가했을수록(new). 모두 대화해 봤으면 최근에 추가한 캐릭터
//   나머지    남은 캐릭터 전체에서 무작위, 많이 대화했을수록 잘 뽑힘(any). 앞 장에 맞는 캐릭터가 없어도 여기서 채움
// 많고 오래된 정도는 정한 숫자가 아니라 내 캐릭터끼리 견준 순위: 캐릭터 수와 대화 양이 사람마다 다름.

const HERO_COUNT = 5;   // 배너 수
const OLD_COUNT = 2;
// 아래 줄에 없는 후보가 이보다 적으면 아래 줄에 있는 캐릭터도 후보로(적은 후보만 쓰면 늘 같은 얼굴). 정한 값, 잰 값 아님
const POOL_MIN = 5;
// 이 안에 대화한 캐릭터는 '오랜만이에요'에 올리지 않음(캐릭터가 적으면 어제 대화한 캐릭터도 뒤쪽 절반에 듦). 정한 값, 잰 값 아님
const LONG_AGO_MS = 7 * 86400000;

/** 값마다 '나 이하인 값의 비율'(0 초과 1 이하). 같은 값은 같은 순위 */
function rankOf(list, value) {
    const sorted = list.map(value).sort((a, b) => a - b);
    const upTo = new Map();
    sorted.forEach((v, i) => upTo.set(v, (i + 1) / sorted.length));
    return (e) => upTo.get(value(e));
}

/** seed 와 키로 정해지는 0 초과 1 미만의 수: 창이 열린 동안 다시 그려도 같은 캐릭터가 뽑힘 */
function luckOf(seed, key) {
    let h = Math.floor(seed * 0xffffffff) ^ 0x9e3779b9;
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (((h ^ (h >>> 16)) >>> 0) + 0.5) / 4294967296;
}

/**
 * 점수에 비례해 count 명 뽑기(가중 무작위 표본, Efraimidis-Spirakis: luck^(1/점수) 가 큰 차례).
 * 이 자리에 이미 나온 캐릭터(seen)는 나머지가 다 나올 때까지 뒤로 밀림.
 * 운은 자리(kind)마다 따로: 같으면 앞 자리에서 떨어진 캐릭터가 뒷자리에서도 밀림.
 * 돌려주는 seen 은 이번에 뽑힌 것까지 더한 목록. 후보를 한 바퀴 다 돌았으면 이번 것만 남겨 새로 시작
 */
function draw(kind, pool, count, weight, seen, seed) {
    const ordered = pool.map(e => ({ e, at: luckOf(seed, `${kind}|${e.key}`) ** (1 / weight(e)) })).sort((a, b) => b.at - a.at).map(x => x.e);
    const fresh = ordered.filter(e => !seen.includes(e.key));
    const picks = [...fresh, ...ordered.filter(e => seen.includes(e.key))].slice(0, count);
    const keys = picks.map(e => e.key);
    return { picks, seen: fresh.length > count ? [...seen, ...keys] : keys };
}

/** 오래 안 연 쪽 절반 */
const olderHalf = (chatted) => [...chatted].sort((a, b) => a.last - b.last).slice(0, Math.ceil(chatted.length / 2));

/** 대화하지 않은 캐릭터. 없으면 추가한 때를 아는 것 가운데 최근 쪽 4분의 1 */
function newcomers(all) {
    const never = all.filter(e => !e.last);
    if (never.length) return never;
    const dated = all.filter(e => e.created > 0).sort((a, b) => b.created - a.created);
    return dated.slice(0, Math.ceil(dated.length / 4));
}

/**
 * @param all 캐릭터와 그룹 전부 { key, last, created, size }
 * @param recent 최근에 대화한 차례
 * @param below 배너 아래 '최근에 이야기한' 줄에 나오는 것
 * @param seen 자리마다 이미 나온 키 { old, new, any }
 * @returns { heroes: [{ entry, kind }], seen }
 */
export function recommend(all, recent, below, seed = 0, seen = {}, now = Date.now()) {
    const heroes = recent.slice(0, 1).map(entry => ({ entry, kind: 'recent' }));
    const used = new Set(recent.slice(0, 1)), low = new Set(below), nextSeen = {};
    const add = (kind, from, count, weightOf) => {
        const left = from.filter(e => !used.has(e)), apart = left.filter(e => !low.has(e));
        const pool = apart.length >= POOL_MIN ? apart : left;
        const { picks, seen: after } = draw(kind, pool, count, weightOf(pool), seen[kind] || [], seed);
        nextSeen[kind] = after;
        for (const entry of picks) { used.add(entry); heroes.push({ entry, kind }); }
    };
    const size = (e) => e.size || 0;
    add('old', olderHalf(recent.slice(1)).filter(e => now - e.last > LONG_AGO_MS), OLD_COUNT, (pool) => {
        const much = rankOf(pool, size), long = rankOf(pool, e => -e.last);
        return (e) => much(e) ** 2 * long(e);   // 오래됐기만 하고 몇 마디 안 한 캐릭터보다 많이 대화한 쪽을 더 침
    });
    add('new', newcomers(all), 1, (pool) => rankOf(pool, e => e.created || 0));
    add('any', all, HERO_COUNT - heroes.length, (pool) => rankOf(pool, size));
    return { heroes, seen: nextSeen };
}
