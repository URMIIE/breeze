// 테마 맞추기: 옛 버전이 저장한 셀렉터 고치기(한 번).
import { api, opts } from './settings.js';

// 예전 버전이 메시지에서 고른 칸을 '#chat img' · '#chat div.avatar img' 처럼 저장해, 같은 #chat 안에 그려지는 홈 화면 카드에도 걸렸음 → 메시지 안(.mes)으로 좁혀 한 번 고쳐 둠
export function migrateSelectors() {
    let changed = false;
    for (const t of Object.values(opts().themes)) for (const x of [...(t.styles || []), ...(t.fixes || [])]) {
        if (!/^#chat\s/.test(x.sel) || /\.mes\b|welcome|recent/i.test(x.sel)) continue;
        x.sel = x.sel === '#chat img' ? '#chat .mes div.avatar img' : x.sel.replace(/^#chat\s+/, '#chat .mes ');
        changed = true;
    }
    for (const t of Object.values(opts().themes)) if (t.noReset) { delete t.noReset; changed = true; }
    if (changed) api.save();
}
