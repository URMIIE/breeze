// QR 책장 데이터: 대상 캐릭터(여러 인물 카드), 카테고리, 빠른 답장 세트 · QR 목록 모으기
import { ctx, S, save, getTarget, DEFAULT_CATEGORIES, LOG, keyOf, shelfState } from './state.js';

// ---------- target character (for multi-character cards) ----------
export function cardName() { return ctx().substituteParams('{{char}}'); }
export function setTarget(name) {
    const c = ctx();
    c.chatMetadata.qrShelfTarget = name || '';
    shelfState.dtNames = null;
    c.saveMetadataDebounced();
}
export function castList() {
    const av = currentAvatar();
    return av ? (S().cast[av] ?? []) : [];
}
export function setCastList(list) {
    const av = currentAvatar();
    if (!av) return;
    S().cast[av] = [...new Set(list.map(x => String(x).trim()).filter(Boolean))];
    save();
}
/** Name the result message should carry, or null to leave it alone. */
export function speakerName() {
    const s = S();
    if (s.speakerMode === 'custom' && s.speakerName.trim()) return s.speakerName.trim();
    if (s.speakerMode === 'target' && getTarget()) return getTarget();
    return null;
}

/** Applies send mode, speaker and target to a QR's command text before running it. */
export function prepareMessage(text) {
    const s = S();
    const CARD = '\u0001CARD\u0001';
    let t = String(text ?? '');
    if (s.sendMode) t = toSendMode(t);
    else t = toGenMode(t);
    const target = getTarget();
    const quote = v => `"${String(v).replace(/"/g, '\\"')}"`;
    // avatars must keep pointing at the real card, even when {{char}} is swapped
    t = t.replace(/avatar=("?)\{\{char\}\}\1/gi, `avatar=${quote(CARD)}`);
    t = t.replace(/\/sendas(\s+)name=("[^"]*"|[^\s|]+)/g, (m, ws, nameArg, offset, all) => {
        const usesChar = /\{\{char\}\}/i.test(nameArg);
        let next = null;
        if (s.speakerMode === 'custom' && s.speakerName.trim()) next = s.speakerName.trim();
        else if (s.speakerMode === 'card' && usesChar) next = CARD;
        else if (s.speakerMode === 'target' && usesChar && target) next = target;
        if (next === null) return m;
        const rest = all.slice(offset + m.length).split('|')[0];
        const avatar = next !== CARD && !/\bavatar=/.test(rest) ? ` avatar=${quote(CARD)}` : '';
        return `/sendas${ws}name=${quote(next)}${avatar}`;
    });
    if (target) t = t.replace(/\{\{char\}\}/gi, target);
    return t.replaceAll(CARD, '{{char}}');
}

// A line starting with "#" opens a group; the category lines under it belong to that group
// (shown as one top tab with the categories as a second row). Lines before any "#" have no group.
// 책장을 그릴 때 QR 마다 불림 → 분류 글이 바뀔 때만 다시 읽음(돌려주는 목록은 고치지 말 것)
let catCache = { text: null, list: [] };
export function categories() {
    const text = String(S().categoriesText || DEFAULT_CATEGORIES);
    if (catCache.text !== text) catCache = { text, list: parseCategories(text) };
    return catCache.list;
}
function parseCategories(text) {
    let group = '';
    const out = [];
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line) continue;
        if (line.startsWith('#')) { group = line.replace(/^#+/, '').trim(); continue; }
        const i = line.indexOf(':');
        const label = (i >= 0 ? line.slice(0, i) : line).trim();
        const hint = i >= 0 ? line.slice(i + 1).trim() : '';
        if (label) out.push({ label, hint, group });
    }
    return out;
}
/** Top-level tab entries: a group, or a category outside any group. */
export function categoryTops() {
    const tops = [];
    for (const c of categories()) {
        if (!c.group) { tops.push({ id: `cat:${c.label}`, label: c.label }); continue; }
        let g = tops.find(t => t.id === `grp:${c.group}`);
        if (!g) { g = { id: `grp:${c.group}`, label: c.group, cats: [] }; tops.push(g); }
        g.cats.push(c.label);
    }
    return tops;
}
export function groupOfTab(tab) {
    if (tab?.startsWith('grp:')) return tab.slice(4);
    if (tab?.startsWith('cat:')) return categories().find(c => c.label === tab.slice(4))?.group || '';
    return '';
}

// ---------- Quick Reply data ----------
export async function loadApi() {
    try {
        const mod = await import('/scripts/extensions/quick-reply/index.js');
        shelfState.qrApi = mod.quickReplyApi || globalThis.quickReplyApi || null;
    } catch (e) {
        console.debug(LOG, '빠른 답장 모듈을 못 불러 전역 값으로 찾음', e);
        shelfState.qrApi = globalThis.quickReplyApi || null;
    }
    return shelfState.qrApi;
}

export function allSets() {
    if (!shelfState.qrApi) return [];
    return [...new Set(shelfState.qrApi.listSets())].map(n => shelfState.qrApi.getSetByName(n)).filter(Boolean);
}

export function currentAvatar() {
    const c = ctx();
    if (c.groupId || c.characterId === undefined) return null;
    return c.characters[c.characterId]?.avatar ?? null;
}
export function charNameByAvatar(avatar) {
    return ctx().characters.find(ch => ch.avatar === avatar)?.name ?? avatar?.replace(/\.png$/i, '') ?? '?';
}

/** Where does each set belong right now? */
function linkInfo() {
    const st = shelfState.qrApi?.settings;
    const current = new Set();
    for (const l of [...(st?.chatConfig?.setList ?? []), ...(st?.charConfig?.setList ?? [])]) {
        if (l?.set?.name) current.add(l.set.name);
    }
    const owners = {}; // setName -> Set(charName)
    const curAv = currentAvatar();
    for (const [avatar, cfg] of Object.entries(st?.characterConfigs ?? {})) {
        for (const l of cfg?.setList ?? []) {
            const n = l?.set?.name;
            if (!n) continue;
            if (avatar === curAv) current.add(n);
            (owners[n] ??= new Set()).add(charNameByAvatar(avatar));
        }
    }
    for (const [n, info] of Object.entries(S().setInfo)) {
        if (!info?.owner) continue;
        if (info.owner === curAv) current.add(n);
        (owners[n] ??= new Set()).add(charNameByAvatar(info.owner));
    }
    return { current, owners };
}

/** Flat list of every QR with its section. withHidden: 하나씩 숨긴 QR 도 hidden 표시를 달아 넣음 */
export function collect({ withHidden = false } = {}) {
    const { current, owners } = linkInfo();
    const s = S();
    const items = [];
    const hiddenSets = new Set(s.hiddenSets ?? []);
    const hiddenQrsSet = new Set(s.hiddenQrs ?? []);
    for (const set of allSets()) {
        if (hiddenSets.has(set.name)) continue;
        const info = s.setInfo[set.name] ?? {};
        let section = 'general';
        if (current.has(set.name)) section = 'current';
        else if (owners[set.name] || info.scope === 'world') section = 'world';
        for (const qr of set.qrList) {
            if (qr.isHidden && !s.showHidden) continue;
            const key = keyOf(set, qr);
            const hidden = hiddenQrsSet.has(key);
            if (hidden && !withHidden) continue;
            items.push({
                set, qr, key, section, hidden,
                meta: s.meta[key] ?? null,
                worldName: info.world || (owners[set.name] ? [...owners[set.name]].join(', ') : '') || set.name,
            });
        }
    }
    return items;
}
/** QR 하나만 collect() 와 같은 형식으로(책장에 안 보이는 QR 이면 null). 하나 찾으려고 목록 전체를 만들지 않게 */
export function shelfItemOf(set, qr) {
    const s = S();
    if ((s.hiddenSets ?? []).includes(set.name)) return null;
    if (qr.isHidden && !s.showHidden) return null;
    const key = keyOf(set, qr);
    if ((s.hiddenQrs ?? []).includes(key)) return null;
    const { current, owners } = linkInfo();
    const info = s.setInfo[set.name] ?? {};
    const section = current.has(set.name) ? 'current' : (owners[set.name] || info.scope === 'world') ? 'world' : 'general';
    return {
        set, qr, key, section, hidden: false,
        meta: s.meta[key] ?? null,
        worldName: info.world || (owners[set.name] ? [...owners[set.name]].join(', ') : '') || set.name,
    };
}

// ---------- running QRs ----------
function toSendMode(text) {
    const re = /\/gen\b((?:\s+[\w-]+=(?:"[^"]*"|\S+))*)\s+([\s\S]*?)\|\s*\/sendas\b(?:\s+[\w-]+=(?:"[^"]*"|\S+))*\s*(?:\{\{pipe\}\})?/g;
    return String(text).replace(re, (m, _args, prompt) => {
        let p = prompt.trim().replace(/\|+\s*$/, '').trim();
        // /gen 과 /sendas 사이에 다른 명령이 끼어 있으면(결과를 변수에 담아 검사한 뒤 올리는 QR) 그대로 둠: 그 명령까지 지시문으로 삼키면 스크립트가 깨짐
        if (/\|\s*\/[a-z][\w-]*/i.test(p)) return m;
        // 말하는 이름이 캐릭터가 아닌 QR(내 이름 · 따로 지은 이름)도 그대로 둠: /trigger 의 답은 늘 캐릭터 이름으로 나옴
        const speaker = (m.slice(m.lastIndexOf('/sendas')).match(/\bname=("[^"]*"|[^\s|]+)/) || [])[1];
        if (speaker && !/\{\{char\}\}/i.test(speaker)) return m;
        if (p.length > 1 && p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1);
        return `/send ${p} | /trigger await=true `;
    });
}

// /send 로 지시를 채팅에 올리고 /trigger 로 답을 받는 QR 을 /gen 형식으로 바꿈: 내 메시지가 채팅에 안 생김.
// 올린 지시를 나중에 지우거나 숨기는 줄은 /gen 에선 다른 메시지를 건드리므로 같이 바꾸거나 뺌:
//  · /trigger 뒤 '/sub {{lastMessageId}} 1 | /cut {{pipe}}' → 뺌
//  · /send 와 /trigger 사이 '/setvar key=X {{lastMessageId}}' + 뒤의 '/hide|/cut {{getvar::X}}' → 뺌
//  · /trigger 뒤 '/setvar key=V {{lastMessage}}' + '/add {{lastMessageId}} -1 | /setvar key=W {{pipe}} | /cut {{getvar::W}}-{{lastMessageId}}'
//    (답을 변수에 담고 지시 · 답을 둘 다 지움) → 답을 V 에만 담고 채팅엔 안 올림
function toGenMode(text) {
    const SEP = String.raw`\s*\|\|?\s*`;
    const ARGS = String.raw`(?:\s+[\w-]+=(?:"[^"]*"|[^\s|]+))*`;
    const re = new RegExp(String.raw`\/send\b(?![\w-])` + ARGS + String.raw`([^|]*?)` + SEP
        + String.raw`((?:\/setvar\s+key=("?)([^\s"|]+)\3\s+\{\{lastMessageId\}\}` + SEP + String.raw`)?)`
        + String.raw`\/trigger\b` + ARGS
        + String.raw`(?:\s*\|\s*\/sub\s+\{\{lastMessageId\}\}\s+1\s*\|\s*\/cut\s+\{\{pipe\}\})?`
        + String.raw`(?:` + SEP + String.raw`\/setvar\s+key=("?)([^\s"|]+)\5\s+\{\{lastMessage\}\}\s*\|\s*\/add\s+\{\{lastMessageId\}\}\s+-1\s*\|\s*\/setvar\s+key=("?)([^\s"|]+)\7\s+\{\{pipe\}\}\s*\|\s*\/cut\s+\{\{getvar::\8\}\}-\{\{lastMessageId\}\})?`, 'g');
    let promptVars = [];
    let out = String(text).replace(re, (_m, body, mid, _q1, pvar, _q2, keepVar) => {
        if (pvar) promptVars.push(pvar);
        const p = body.trim() || '{{pipe}}';
        return keepVar ? `/gen ${p} | /setvar key=${keepVar} {{pipe}}` : `/gen ${p} | /sendas name={{char}} {{pipe}} `;
    });
    for (const v of promptVars) {
        const pattern = v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        out = out.replace(new RegExp(String.raw`\/(?:hide|cut)\s+\{\{getvar::` + pattern + String.raw`\}\}\s*(?:\|\|?)?`, 'g'), '');
    }
    return out;
}
