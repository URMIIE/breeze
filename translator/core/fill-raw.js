// 번역문에 원문 그대로 남아 있는 자료 블록의 줄에 상태창 번역을 채운다(번역문 복사가 쓴다). 글만 다룬다.
// 코드 블록으로 그려지는 자료는 번역이 메시지가 아니라 상태창 번역 기록에 있어서, 번역문만 복사하면 그 자리가 원문이었다.

const squash = text => text.replace(/\s+/g, ' ').trim();
const HANGUL = /\p{Script=Hangul}/u;
// 값과 값을 가르는 글자. 빈칸과 쉼표는 문장 안에도 있어 넣지 않는다: 넣으면 문장 속 낱말 하나에 다른 곳의 조각 번역이 들어간다.
// 빗금은 앞뒤를 띄운 것만: 띄우지 않은 것은 자료의 경로('/상태/위치')라 이름이 바뀌면 안 된다
const BETWEEN = /[:：／|｜(){}"#＃、×（）[\]\u3010\u3011\u201c\u201d]|\s[xX/]\s/g;

/** 가르는 글자로 나뉜 자리에서 기록과 똑같은 글을 앞에서부터, 긴 것부터 찾아 바꾼다 */
function fillText(text, pairs, longest) {
    const starts = [0], ends = [];
    for (const hit of text.matchAll(BETWEEN)) { ends.push(hit.index); starts.push(hit.index + hit[0].length); }
    ends.push(text.length);
    let out = '', from = 0;
    for (let i = 0; i < starts.length; i++) {
        if (starts[i] < from) continue;
        for (let j = ends.length - 1; j >= i; j--) {
            if (ends[j] - starts[i] > longest * 2) continue;
            const part = text.slice(starts[i], ends[j]), value = pairs.get(squash(part));
            if (value === undefined) continue;
            out += text.slice(from, starts[i]) + part.match(/^\s*/)[0] + value + part.match(/\s*$/)[0];
            from = ends[j];
            break;
        }
    }
    return out + text.slice(from);
}

/**
 * @param {string} text 번역문 전체
 * @param {Map<string, string>} pairs 원문 → 번역(store/status.js pairs)
 * @returns {string} 한글이 없는 줄에만 채운 글. 태그 안(속성)은 건드리지 않는다
 */
export function fillRaw(text, pairs) {
    if (!pairs.size) return text;
    let longest = 0;
    for (const key of pairs.keys()) longest = Math.max(longest, key.length);
    return text.split('\n').map(line => (HANGUL.test(line) || !line.trim() ? line
        : line.split(/(<[^>]*>)/).map((part, i) => (i % 2 ? part : fillText(part, pairs, longest))).join(''))).join('\n');
}
