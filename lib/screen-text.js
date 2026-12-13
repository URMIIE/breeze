// 채팅 메시지 원문을 화면에 보이는 글로: 추론 칸을 빼고 화면 표시용 정규식(전역 · 그 답의 프리셋 · 캐릭터 카드)을 돌린 뒤 보이는 글자만 남긴다.
// 채팅 목록 미리보기(features/chat_list_preview.js)와 채팅 파일 창 정리(features/chat_file_list.js)가 같이 쓴다.
import { presetRegexOf, wouldBlock } from './preset-regex.js';
import { runRegexScript, getScriptsByType, SCRIPT_TYPES, regex_placement } from '../../../regex/engine.js';
import { nfc } from './util.js';

function reasoningTags() {
    const r = SillyTavern.getContext().powerUserSettings?.reasoning || {};
    const pairs = [['<thinking>', '</thinking>'], ['<think>', '</think>'], ['<reasoning>', '</reasoning>']];
    if (r.prefix && r.suffix) pairs.push([r.prefix.trim(), r.suffix.trim()]);
    return pairs;
}

// 추론 글 안에서 닫는 태그를 `</think>` 처럼 백틱으로 싸 말하기도 함 → 앞뒤가 백틱인 것은 진짜 닫는 태그가 아니라 건너뜀
function closeAt(text, close, from) {
    let j = text.indexOf(close, from);
    while (j !== -1 && text[j - 1] === '`' && text[j + close.length] === '`') j = text.indexOf(close, j + close.length);
    return j;
}

export function dropReasoning(text, cut = null) {
    let t = text;
    for (const [open, close] of reasoningTags()) {
        // 모델이 <Think> 처럼 대소문자를 섞어 씀
        const lo = () => t.toLowerCase();
        const o = open.toLowerCase(), cl = close.toLowerCase();
        let i;
        while ((i = lo().indexOf(o)) !== -1) {
            const j = closeAt(lo(), cl, i + o.length);
            // 닫는 태그가 없으면 추론이 끝까지 이어진 것 — 뒤를 다 뺌
            if (j === -1 && cut) cut.tail = t.slice(i + o.length);   // 닫히지 않은 추론 글(끊긴 답)은 따로 둠
            t = j === -1 ? t.slice(0, i) : t.slice(0, i) + t.slice(j + cl.length);
        }
    }
    return t;
}

// 화면은 답마다 그 답을 만든 프리셋(extra.regex_preset, 허용된 것)의 정규식으로 그림 → 미리보기도 같게
function presetScriptsFor(name) {
    const c = SillyTavern.getContext();
    const pm = c.getPresetManager?.('openai');
    const current = pm?.getSelectedPresetName?.();
    if (pm && name && nfc(name) !== nfc(current)) {
        const allowed = c.extensionSettings.preset_allowed_regex?.openai || [];
        // 읽으면 화면이 멈추는(쓸 때만 받기) 프리셋은 서버 표가 올 때까지 지금 프리셋 정규식으로
        const scripts = wouldBlock(pm, name) ? null : presetRegexOf(pm, name);
        if (Array.isArray(scripts) && allowed.some(n => nfc(n) === nfc(name))) return scripts;
    }
    return getScriptsByType(SCRIPT_TYPES.PRESET, { allowedOnly: true });
}

function displayScripts(avatar, isUser, preset) {
    const c = SillyTavern.getContext();
    const placement = isUser ? regex_placement.USER_INPUT : regex_placement.AI_OUTPUT;
    const list = [...(c.extensionSettings.regex || []), ...presetScriptsFor(preset)];
    const ch = avatar ? c.characters.find(x => x.avatar === avatar) : null;
    if (ch && (c.extensionSettings.character_allowed_regex || []).includes(avatar)) list.push(...(ch.data?.extensions?.regex_scripts || []));
    // 저장된 글엔 ‘표시 전용 아님’ 정규식이 이미 걸려 있으므로 화면에서 더 거는 표시 전용만. 미리보기는 마지막 메시지 = 깊이 0.
    const scripts = list.filter(s => s && !s.disabled && s.markdownOnly && Array.isArray(s.placement) && s.placement.includes(placement)
        && !(Number.isFinite(s.minDepth) && s.minDepth > 0));
    return { scripts, name: ch?.name };
}

function visibleText(html) {
    const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    doc.querySelectorAll('style, script, template, iframe, noscript, [hidden]').forEach(n => n.remove());
    doc.querySelectorAll('[style]').forEach(n => { if (/display\s*:\s*none/i.test(n.getAttribute('style'))) n.remove(); });
    doc.querySelectorAll('br, p, div, li, tr, h1, h2, h3, h4, h5, h6').forEach(n => n.append(' '));
    const all = doc.body.textContent || '';
    // 정규식이 그린 카드(상태창 · 작업 메모 등 class · style 을 단 덩어리)를 빼고 본문 글만 — 미리보기 끝 400자가 카드 글로 채워지지 않게.
    // 본문까지 카드 안에 든 답이면 남는 게 거의 없으므로 그땐 카드 글까지 다 씀
    doc.querySelectorAll('[class], [style], details, table').forEach(n => n.remove());
    const prose = doc.body.textContent || '';
    return prose.replace(/\s+/g, '').length >= 40 ? prose : all;
}

// memo: 한 목록 응답 안에서 같은 (캐릭터, 내 말 여부, 프리셋)의 정규식 목록을 다시 구하지 않게 부르는 쪽이 넘기는 Map(응답마다 새로)
export function toScreen(raw, avatar, isUser, preset, memo) {
    if (typeof raw !== 'string' || !raw || raw.startsWith('[The ')) return raw;
    const cut = {};
    let t = dropReasoning(raw, cut);
    const { scripts, name } = memo ? memoScripts(memo, avatar, isUser, preset) : displayScripts(avatar, isUser, preset);
    for (const s of scripts) {
        try { t = runRegexScript(s, t, { characterOverride: name }); } catch { /* 깨진 정규식은 건너뜀 */ }
    }
    const cards = [];
    t = t.replace(/```[\s\S]*?```/g, m => {   // HTML 카드 코드 덩어리는 화면에선 카드
        if (!m.includes('<')) return m.replace(/```\w*/g, ' ');
        cards.push(m.replace(/```\w*/g, ' ').replace(/<head[\s>][\s\S]*?<\/head>/gi, ' '));
        return ' ';
    });
    t = screenText(t);
    // 답 전체가 HTML 카드 코드 덩어리 하나뿐이면 남는 글이 없어 빈 미리보기가 됨 → 카드 안에서 보이는 글로
    if (!t && cards.length) t = screenText(cards.join(' '));
    // 답이 추론 글 도중에 끊겨 추론 글뿐이면 빈칸 대신 그 추론 글(2026-12-09 사용자 '실제랑 다르게보이잖아', 권로든 채팅)
    if (!t && cut.tail) t = screenText(cut.tail);
    // 추론 칸 · 화면에서 지워지는 것만 있던 글이면 원문(태그째) 대신 빈 미리보기
    return t;
}

function memoScripts(memo, avatar, isUser, preset) {
    const key = JSON.stringify([avatar ?? null, !!isUser, preset ?? '']);
    if (!memo.has(key)) memo.set(key, displayScripts(avatar, isUser, preset));
    return memo.get(key);
}

function screenText(html) {
    return visibleText(html)
        .replace(/\*+/g, '')
        .replace(/◆\d+◆/g, ' ')   // 번역문 안의 칸 자리 표시(화면에선 원래 칸 모양으로 그려짐)
        .replace(/^\s*#{1,6}\s+/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
}
