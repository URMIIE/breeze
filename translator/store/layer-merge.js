// 한 쓰는 곳의 자료(store/layers.js)를 다른 화면이 그사이 저장한 것과 합친다. 글만 다룬다.
//
// 캐릭터 파일은 통째로 저장된다. 두 화면(다른 기기, 다른 탭)이 같은 파일을 읽어 두고 각자 저장하면 나중 것이 앞 것을 지운다.
// 그래서 마지막으로 읽거나 쓴 것(base)을 기준으로 이 화면이 바꾼 것(mine)과 파일에 있는 것(theirs)을 견줘 합친다(lib/settings-merge.js merge3).
// merge3 은 객체의 칸마다 견주므로, 목록은 줄마다 이름표를 붙인 객체로 바꿔 견준 뒤 다시 목록으로 되돌린다.
// 같은 칸을 양쪽이 다르게 바꿨으면 이 화면의 것이 남는다.

import { fold } from '../core/find.js';
import { ID_MARK } from '../core/people.js';
import { merge3 } from '../../lib/settings-merge.js';

/** 그 사람의 원문 표기들(견주는 형식) */
export const keysOf = person => new Set((person.names || []).map(fold).filter(Boolean));

/** 같은 사람인가: id 가 같거나 원문 표기가 하나라도 같으면(한글 표기만 같은 것은 다른 사람일 수 있어 보지 않는다) */
export function samePerson(a, b) {
    if (a.id && a.id === b.id) return true;
    const mine = keysOf(a);
    return [...keysOf(b)].some(key => mine.has(key));
}

const LISTS = ['people', 'names', 'rules', 'ignore'];

/** 목록 → { 이름표: 줄 }. 이름표가 숫자뿐이면 객체가 차례를 바꾸므로 앞에 몇 번째로 나온 이름표인지를 붙인다(이름표가 같은 줄이 둘이어도 둘 다 남는다) */
function labeled(list, labelOf) {
    const out = {}, seen = new Map();
    for (const item of list || []) {
        const label = labelOf(item), nth = seen.get(label) ?? 0;
        seen.set(label, nth + 1);
        out[`${nth}:${label}`] = item;
    }
    return out;
}

/**
 * 사람마다 이름표를 붙이는 함수. 같은 사람이면 어느 쪽 목록의 것이든 같은 이름표를 받는다(두 화면이 같은 사람을 따로 만들면 id 가 다르다).
 * 한 목록 안에서는 같은 이름표를 두 번 주지 않는다: 원래 따로 있던 두 줄이 하나로 합쳐져 사라지지 않게
 */
function peopleLabels() {
    const known = [];
    return () => {
        const used = new Set();
        return person => {
            const free = known.filter(one => !used.has(one));
            let one = free.find(k => person.id && k.person.id === person.id) ?? free.find(k => samePerson(k.person, person));
            if (!one) known.push(one = { person, label: known.length });
            used.add(one);
            return one.label;
        };
    };
}

/** 사람 한 줄에서 목록인 칸(원문 표기, 일부러 비운 칸)도 하나씩 견주게 */
const openPerson = person => ({ ...person, names: labeled(person.names, fold), ...(person.cleared ? { cleared: labeled(person.cleared, String) } : {}) });
const closePerson = person => ({ ...person, names: Object.values(person.names ?? {}), ...(person.cleared ? { cleared: Object.values(person.cleared) } : {}) });

/**
 * @param {object | null} base 마지막으로 읽거나 쓴 것  @param {object} mine 이 화면의 것  @param {object} theirs 지금 파일에 있는 것
 * @returns {object} 합친 것(새 객체. mine 과 theirs 는 고치지 않는다)
 */
export function mergeLayer(base, mine, theirs) {
    const labels = peopleLabels();
    const open = data => {
        const labelOf = labels();
        return {
            ...data, people: labeled((data.people || []).map(person => ({ ...openPerson(person), label: labelOf(person) })), row => row.label),
            names: labeled(data.names, n => fold(n.src)), rules: labeled(data.rules, r => r.id), ignore: labeled(data.ignore, fold),
        };
    };
    const local = open(mine), old = open(base ?? {}), remote = open(theirs);
    // 양쪽이 따로 만든 같은 사람은 빈 줄을 기준으로 견준다: 한쪽이 비워 둔 칸이 다른 쪽이 채운 칸을 이기지 않게
    for (const key of Object.keys(local.people)) if (remote.people[key]) old.people[key] ??= { names: {}, ko: '', gender: '', style: '', to: [] };
    const out = structuredClone(merge3(old, local, remote));
    // 두 화면이 따로 만들어 id 가 다른 사람은 한 id 만 남는다: 다른 id 로 가리키던 곳(말투의 상대, 차례, 뺀 사람)도 남은 id 로
    const kept = new Map(Object.entries(remote.people).flatMap(([key, { id }]) => (id && out.people[key]?.id && out.people[key].id !== id ? [[id, out.people[key].id]] : [])));
    for (const key of LISTS) out[key] = Object.values(out[key] ?? {});
    if (kept.size) {
        const idNow = id => kept.get(id) ?? id;
        for (const person of out.people) person.to = person.to?.map(one => ({ ...one, who: idNow(one.who) }));
        if (out.order) out.order = [...new Set(out.order.map(idNow))];
        out.ignore = out.ignore.map(name => (String(name).startsWith(ID_MARK) ? `${ID_MARK}${idNow(String(name).slice(ID_MARK.length))}` : name));
    }
    out.people = out.people.map(({ label, ...person }) => closePerson(person));
    return out;
}
