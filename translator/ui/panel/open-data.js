// 번역 설정 화면들이 그릴 자료를 쓰는 곳 셋(store/layers.js)과 채팅에서 만든다: 패널 머리 글, 연결 프로필, 나온 사람들과 그 그림.
// 실리태번 getContext() 의 값만 읽는다(저장하지 않는다).

import { ownerOf, castOf } from '../../job/sources.js';
import { seenSpeakers, recentSpeakers, spellingOwners } from '../../store/seen.js';
import { sourceLanguage } from '../../core/lang.js';
import { fold } from '../../core/find.js';
import { ID_MARK, resolve } from '../../core/people.js';
import { isMultiCast } from '../../store/multi-cast.js';
import { marksOf, isHidden } from '../../store/layers.js';
import { SETTINGS_KEY } from '../../store/settings.js';


const isAnswer = m => m && !m.is_user && !m.is_system && String(m.mes ?? '').trim();
const lastAnswer = chat => [...(chat || [])].reverse().find(isAnswer);

/** 패널 머리와 쓰는 곳 글에 쓸 이름 */
export function whereOf(context) {
    const owner = ownerOf(context);
    return owner?.group ? { group: owner.name } : { card: owner?.name || context.name2 || '' };
}

/** 지금 채팅의 답 언어(맨 끝 AI 답으로 가늠) */
const langNow = context => sourceLanguage(lastAnswer(context.chat)?.mes ?? '');

const hasChat = context => Boolean(context.getCurrentChatId?.());

/** 사람 하나 → 화면의 형식 */
function personRow(person, people, spoken) {
    const nameOf = id => { const p = people.find(x => x.id === id); return p ? (p.ko || p.names?.[0] || '') : String(id ?? ''); };
    // 짝 기록에는 사람 id('@id', core/people.js recordOf)로도, 옛 기록은 이름으로도 적혀 있다
    const hits = [...new Set([`${ID_MARK}${person.id}`, ...(person.names || []), person.ko].filter(Boolean).map(fold))].map(k => spoken.get(k)).filter(Boolean);
    const tones = [...(person.style ? [{ to: '', how: person.style }] : []), ...(person.to || []).map(t => ({ to: nameOf(t.who), how: t.style }))];
    return {
        id: person.id, src: person.names?.[0] ?? '', name: person.ko || '',
        alts: (person.names || []).slice(1), tones, lines: hits.reduce((sum, h) => sum + h.lines, 0),
        scope: person.place === 'chat' ? 'chat' : 'card', kind: 'person', used: new Set(hits.map(h => fold(h.name))),
        // 사람 화면에서 넣은 그림: 빠뜨리면 목록 줄은 저장한 그림을 몰라 캐릭터 카드 · 페르소나 그림만 찾았음(person.js faceOf)
        ...(person.face ? { face: person.face } : {}),
    };
}

/** 저장되지 않은 새 이름의 줄 */
const newRow = entry => ({ id: `new:${entry.name}`, src: '', name: entry.name, isNew: true, lines: entry.lines, scope: 'card', kind: 'person', seen: [{ text: entry.name, times: entry.lines, paras: entry.lines }] });
const byLines = (a, b) => b.lines - a.lines;

/**
 * 나온 사람들: 저장된 사람 + 캐릭터 · 페르소나 + 이 채팅의 번역 기록에서 말한 이름(사람 목록에 없으면 '새 이름'). 대사 많은 차례
 * @returns {object[]} settings.js 의 people 형식에 person.js 가 쓰는 칸(alts, scope, kind, lines, seen)을 더한 것
 */
export const peopleOf = (context, view) => gatherPeople(context, view).rows;

function gatherPeople(context, view) {
    const spoken = seenSpeakers(context.chat);
    // 여러 인물 카드는 카드 이름이 사람이 아니다: 전에 그 이름으로 저장한 사람도 목록에서 뺀다
    const title = isMultiCast(context) ? fold(context.name2 ?? '') : '';
    const people = view.people.filter(p => !title || !(p.names || []).some(n => fold(n) === title)).map(p => ({ ...p }));
    // 이미 있는 사람인지는 번역과 같은 기준(원문 표기와 한글 표기 둘 다)으로: 원문 표기만 보면 한글 표기가 페르소나 이름과 같은 사람이 두 줄로 보였음
    for (const { name } of castOf(context)) if (!resolve(people, name)) people.push({ id: fold(name), names: [name], ko: '', style: '', to: [], place: 'card' });
    const rows = people.map(p => personRow(p, people, spoken));
    const taken = new Set(rows.flatMap(r => [...r.used]));
    // 지금 목록에 없는 사람의 id 는 이름이 아니다
    const fresh = [...spoken].filter(([key]) => !taken.has(key) && !view.ignore.has(key) && !key.startsWith(ID_MARK));
    const owners = ownersOf(context, rows, fresh);
    for (const [key, entry] of fresh) {
        const owner = rows.find(row => row.id === owners.get(key));
        if (owner) { joinSpelling(owner, entry); continue; }
        rows.push(newRow(entry));
    }
    return { rows: rows.sort(byLines).map(({ used, guessLines, ...row }) => row), people, spoken, taken };
}

/**
 * 첫 화면의 나온 사람들: 보이는 사람과 사용자가 뺀 사람. 새 이름은 최근 답에서 거듭 말한 이름만(store/seen.js recentSpeakers).
 * 줄의 marks 는 빼기 · 되돌리기에 적을 것(이름이나 '@id')
 * @returns {{ shown: object[], hidden: object[] }}
 */
export function homePeople(context, view) {
    const { rows, people, spoken, taken } = gatherPeople(context, view), recent = recentSpeakers(context.chat);
    const byId = new Map(people.map(p => [p.id, p])), shown = [], hidden = [];
    for (const row of rows) {
        if (row.isNew) { if (recent.has(fold(row.name))) shown.push({ ...row, marks: [row.name] }); continue; }
        const person = byId.get(row.id);
        (isHidden(view, person) ? hidden : shown).push({ ...row, marks: marksOf(view, person) });
    }
    // 용어집에 넣은 이름은 사람이 아니라고 정한 것이라 뺀 사람으로 세지 않는다(사람 화면의 '사람이 아니에요'도 숨김 목록에 이름을 적는다)
    const terms = new Set(view.names.flatMap(n => [n.src, n.dst]).map(fold).filter(Boolean));
    for (const [key, entry] of spoken) {
        if (taken.has(key) || key.startsWith(ID_MARK) || terms.has(key) || !view.ignore.has(key) || !recent.has(key)) continue;
        hidden.push({ ...newRow(entry), marks: [entry.name] });
    }
    // 끌어서 정한 차례가 있으면 그 차례로, 거기 없는 사람(새로 나온 사람)은 그 아래에 대사 많은 차례로
    const order = Array.isArray(view.byPlace?.card?.order) ? view.byPlace.card.order : [];
    if (order.length) {
        const at = new Map(order.map((id, i) => [id, i])), rank = row => at.get(row.id) ?? order.length;
        shown.sort((a, b) => rank(a) - rank(b));
    }
    return { shown, hidden: hidden.sort(byLines) };
}

/**
 * 새 이름 가운데 목록에 있는 사람의 표기로 볼 근거가 있는 것(store/seen.js spellingOwners): 접은 이름 → 사람 id.
 * 한글 표기가 이미 적힌 사람도 본다: 번역이 그 사람을 표기의 일부(성 없이 이름만 등)로 적으면 같은 사람이 새 이름으로 한 번 더 떴다
 */
function ownersOf(context, rows, fresh) {
    const known = rows.filter(row => row.src).map(row => ({ id: row.id, names: [row.src, ...row.alts], ko: row.name }));
    const spellings = fresh.map(([, entry]) => entry.name);
    const sourceOf = m => context.substituteParams?.(m.mes, context.name1, m.name) ?? m.mes;
    return spellingOwners(context.chat, known, spellings, sourceOf);
}

/**
 * 그 사람의 표기로 본 새 이름을 그 사람 줄에 합친다: 대사 수를 더하고, 대사가 가장 많은 표기를 한글 이름 칸의 후보로(guess).
 * 저장하지 않는다: 사람 화면에서 저장을 눌러야 표기가 된다.
 */
function joinSpelling(row, entry) {
    const before = row.guessLines ?? 0;
    row.lines += entry.lines;
    // 한글 표기가 이미 정해진 사람과, 한글이 없는 이름(원문 표기)은 대사 수만 합친다(한글 이름 칸의 후보가 아니다)
    if ((row.name && !row.guess) || !/[가-힣]/.test(entry.name)) return;
    if (!row.guess || entry.lines > before) Object.assign(row, { name: entry.name, guess: true, guessLines: entry.lines });
}

/**
 * 사람 화면에서 넘어온 것 → 저장할 사람(core/people.js 형식).
 * cleared: 적혀 있던 말투를 비운 칸('style' 누구에게나, 'to' 상대별). 아래 쓰는 곳의 말투가 그 빈 칸을 다시 채우지 않게 한다(store/layers.js mergeInto)
 */
export function personFrom(draft, before, people) {
    const names = [draft.src, ...draft.alts].map(s => String(s ?? '').trim()).filter(Boolean);
    const ko = String(draft.name ?? '').trim();
    const idOf = name => people.find(p => p.ko === name || (p.names || []).includes(name))?.id ?? name;
    const style = draft.tones.find(t => !t.to)?.how ?? '', to = draft.tones.filter(t => t.to).map(t => ({ who: idOf(t.to), style: t.how }));
    const emptied = (key, now) => !now.length && (before?.[key]?.length > 0 || before?.cleared?.includes(key));
    const cleared = [['style', style], ['to', to]].filter(([key, now]) => emptied(key, now)).map(([key]) => key);
    return {
        id: before?.id && !String(before.id).startsWith('new:') ? before.id : fold(names[0] || ko),
        names, ko, gender: before?.gender ?? '',
        style, to, ...(cleared.length ? { cleared } : {}),
    };
}

/** 받침이 있으면 '과', 없으면 '와'. 한글로 끝나지 않으면 이름 그대로 */
function withParticle(name) {
    const code = name.charCodeAt(name.length - 1) - 0xAC00;
    return code < 0 || code > 11171 ? name : `${name}${code % 28 ? '과' : '와'}`;
}

/** 패널 머리의 작은 글: 이 패널이 어느 채팅의 것인지 */
export function headSub(context) {
    if (!hasChat(context)) return '';
    const where = whereOf(context), name = where.group ?? where.card;
    if (where.group) return `${name} 채팅은 지금 이렇게 번역돼요`;
    const joined = withParticle(name);
    return joined === name ? `${name} 채팅은 지금 이렇게 번역돼요` : `${joined}의 채팅은 지금 이렇게 번역돼요`;
}

/**
 * 연결 프로필: 목록과 지금 고른 것. 고른 것은 쓰는 곳 셋을 합친 값(없으면 옛 자리에서 고른 것).
 * @returns {{ profiles: { id: string, label: string, model: string, address: string }[], id: string, label: string, model: string }}
 *   label '' = 고른 프로필이 없음(또는 지워짐). model: 고른 프로필에 적힌 모델(모델 칸을 비워 두면 이것으로 보낸다)
 */
export function connectionOf(context, layers) {
    const es = context.extensionSettings;
    const profiles = (es.connectionManager?.profiles ?? []).map(p => {
        const name = p.name || p.id, model = String(p.model ?? '');
        return { id: p.id, label: model && !name.includes(model) ? `${name} (${model})` : name, model, address: `${p.api ?? ''} ${p['api-url'] ?? ''}` };
    });
    const id = layers.view().settings.model || es[SETTINGS_KEY]?.connection_profile_id || '';
    const chosen = profiles.find(p => p.id === id);
    return { profiles, id, label: chosen?.label ?? '', model: chosen?.model ?? '' };
}

/** 이 채팅에 나오는 캐릭터 · 그룹 멤버 · 페르소나의 그림 주소(이름 → 주소). 그림이 없는 이름은 없다 */
export function castFaces(context) {
    const faces = new Map(), put = (name, type, file) => { if (name && file && file !== 'none') faces.set(fold(name), `/thumbnail?type=${type}&file=${encodeURIComponent(file)}`); };
    const group = context.groups?.find(g => g.id === context.groupId);
    const cards = group ? context.characters.filter(c => group.members?.includes(c.avatar)) : [context.characters?.[context.characterId]].filter(Boolean);
    for (const card of cards) put(card.name, 'avatar', card.avatar);
    const personas = context.powerUserSettings?.personas ?? {};
    for (const [file, name] of Object.entries(personas)) if (name === context.name1) put(name, 'persona', file);
    return faces;
}

export { langNow, lastAnswer, hasChat };
