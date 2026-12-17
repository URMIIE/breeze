// 이름 맨 앞 이모지의 색: 프롬프트 토글 그룹과 프리셋 폴더가 같이 씀
export const LEAD_EMOJI = /^\s*((?:\p{Regional_Indicator}{2})|(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*))/u;

// 이모지 색은 한 번 뽑으면 브라우저에 기억 (다음에 열 때 캔버스로 다시 안 그림)
const EMOJI_KEY = 'promptFolders.emojiColors.v1';
const emojiCache = new Map((() => { try { return Object.entries(JSON.parse(localStorage.getItem(EMOJI_KEY) || '{}')); } catch { return []; } })());
let emojiSaveTimer = null;
const saveEmojiCache = () => {
    clearTimeout(emojiSaveTimer);
    emojiSaveTimer = setTimeout(() => { try { localStorage.setItem(EMOJI_KEY, JSON.stringify(Object.fromEntries(emojiCache))); } catch { /* 저장 못 해도 동작엔 지장 없음 */ } }, 1000);
};
/** 이름 맨 앞 이모지를 작은 캔버스에 그려 가장 많은 색을 뽑고, 차분한 톤으로 맞춤 (무채색 이모지는 회색) */
export function emojiColor(name) {
    const m = String(name || '').match(LEAD_EMOJI);
    if (!m) return null;
    const emoji = m[1];
    if (emojiCache.has(emoji)) return emojiCache.get(emoji);
    let out = null;
    try {
        const c = document.createElement('canvas');
        c.width = c.height = 32;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.font = '26px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(emoji, 16, 17);
        const px = g.getImageData(0, 0, 32, 32).data;
        // 색상(hue)을 채도로 가중 평균 (원 위의 평균)
        let x = 0, y = 0, w = 0, n = 0;
        for (let k = 0; k < px.length; k += 4) {
            if (px[k + 3] < 140) continue;
            const r = px[k] / 255, gg = px[k + 1] / 255, b = px[k + 2] / 255;
            const max = Math.max(r, gg, b), min = Math.min(r, gg, b), d = max - min;
            n++;
            if (d < 0.12) continue;
            let h = max === r ? ((gg - b) / d) % 6 : max === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
            h = h * Math.PI / 3;
            x += Math.cos(h) * d; y += Math.sin(h) * d; w += d;
        }
        if (n) out = w / n < 0.08 ? '#8c93a3' : hslHex((Math.atan2(y, x) * 180 / Math.PI + 360) % 360, 52, 60);
    } catch { out = null; }
    emojiCache.set(emoji, out);
    saveEmojiCache();
    return out;
}

function hslHex(h, s, l) {
    s /= 100; l /= 100;
    const f = n => {
        const k = (n + h / 30) % 12;
        const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(c * 255).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
}
