// 알림음 소리 만들기: 기본 소리(브라우저가 직접 만드는 음)와 내 소리 파일을 Web Audio 로 튼다.

export const isPhone = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));

// 기본 소리: notes = [주파수, 시작 초, (있으면) 미끄러져 닿을 주파수] 들.
// 얌전한 소리는 같은 방식에 세 가지만 더함: attack(소리가 차오르는 초, 길수록 부드럽게 시작) · len(꼬리가 사라질 때까지의 초) · gain(음이 겹쳐 울릴 때 음마다 줄일 크기)
export const TONES = {
    chime: { name: '맑은 두 음', notes: [[880, 0], [1320, 0.13]] },
    single: { name: '짧은 한 음', notes: [[1047, 0]] },
    soft: { name: '낮은 두 음', notes: [[523, 0], [659, 0.15]] },
    rise: { name: '올라가는 세 음', notes: [[659, 0], [880, 0.12], [1175, 0.24]] },
    low2: { name: '낮게 두 번', notes: [[392, 0], [392, 0.18]] },
    dull: { name: '둔탁하게 내려감', notes: [[330, 0], [262, 0.16]] },
    hum: { name: '낮고 길게 한 음', notes: [[294, 0]], attack: 0.09, len: 1.1 },
    drop: { name: '물방울', notes: [[660, 0, 1320]], attack: 0.008, len: 0.2 },
    wood: { name: '나무 두드림', notes: [[784, 0], [784, 0.15]], attack: 0.004, len: 0.07 },
    chord: { name: '잔잔한 화음', notes: [[392, 0], [494, 0.06], [587, 0.12]], attack: 0.07, len: 1.3, gain: 0.5 },
};
// 내 소리 파일도 알림음 오디오 컨텍스트(Web Audio)로 튼다: 파일을 그냥 틀면(new Audio) 아이폰은 크기를 못 바꾸고(늘 기기 음량) 듣던 노래도 멈춤.
// 한 번 읽은 파일은 기억해 둠. 읽지 못하는 파일(다른 사이트 주소 등)만 예전처럼 그냥 튼다
const fileBuffers = new Map();
// playOurs(a): 우리가 트는 소리라고 표시하고 a.play() 를 부름(다른 코드가 튼 소리와 가리려고, done_sound 의 playSilently)
export function playFile(ctx, url, volume, playOurs) {
    const fallback = () => { const a = new Audio(url); a.volume = volume; playOurs(a)?.catch(() => { /* 브라우저가 소리를 막음 */ }); };
    let buf = fileBuffers.get(url);
    if (!buf) {
        buf = fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
            .then(data => new Promise((ok, no) => ctx.decodeAudioData(data, ok, no)));
        fileBuffers.set(url, buf);
        buf.catch(() => fileBuffers.delete(url));
    }
    Promise.all([buf, ctx.state === 'running' ? null : ctx.resume?.()]).then(([decoded]) => {
        const src = ctx.createBufferSource(), gain = ctx.createGain();
        src.buffer = decoded;
        // 휴대폰은 노래에 묻혀서 파일 원래 크기의 2배까지(더 키우면 소리가 찢어짐)
        gain.gain.value = volume * (isPhone() ? 2 : 1);
        src.connect(gain).connect(ctx.destination);
        src.start();
    }).catch(fallback);
}
export function playNotes(ctxAudio, tone, o, volume) {
    const def = TONES[tone] || TONES[o.tone] || TONES.chime;
    const attack = def.attack ?? 0.02, len = def.len ?? 0.25;
    // 휴대폰은 노래와 섞여 울리면 묻혀서 더 크게(컴퓨터의 3배까지)
    const peak = volume * (isPhone() ? 0.9 : 0.3) * (def.gain ?? 1);
    const t0 = ctxAudio.currentTime;
    for (const [freq, at, slideTo] of def.notes) {
        const osc = ctxAudio.createOscillator(), gain = ctxAudio.createGain(), from = t0 + at;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, from);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, from + len * 0.4);
        gain.gain.setValueAtTime(0, from);
        gain.gain.linearRampToValueAtTime(peak, from + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, from + len);
        osc.connect(gain).connect(ctxAudio.destination);
        osc.start(from);
        osc.stop(from + len + 0.02);
    }
}
