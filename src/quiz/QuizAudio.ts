// 音楽クイズの音（Web Audio API で直接鳴らす。曲の再生（Tone.js）とは別のオーディオコンテキスト）
// 音の高さは MIDI ノート番号（60 = C4）で受け取る

let ctx: AudioContext | null = null;
// 今鳴らしている音のまとめ先。新しい音を鳴らすとき・問題を替えるときに切り離して前の音を止める
let bus: GainNode | null = null;

function audio(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

// 鳴っている音（予約済みの音も含む）を止める
export function stopQuizSound(): void {
  if (!ctx || !bus) return;
  const old = bus;
  old.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
  setTimeout(() => old.disconnect(), 200);
  bus = null;
}

// 前の音を止めて、新しいまとめ先と開始時刻を返す
function begin(): { c: AudioContext; out: GainNode; t: number } {
  stopQuizSound();
  const c = audio();
  bus = c.createGain();
  bus.connect(c.destination);
  return { c, out: bus, t: c.currentTime + 0.03 };
}

function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

// ピアノ風の音（三角波に2倍音のサイン波を薄く重ねる）。length = 鳴り終わるまでの秒数
// 長くするときは、すぐ消えないように前半はゆっくり減らし（半分ほどの大きさまで）、終わりの 0.6 秒で消す
function pianoTone(c: AudioContext, dest: AudioNode, midi: number, t: number, level: number, length = 1.1): void {
  const freq = midiToFreq(midi);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.015);
  if (length > 1.1) gain.gain.exponentialRampToValueAtTime(level * 0.45, t + length - 0.6);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  gain.connect(dest);

  const osc = c.createOscillator();
  osc.type = "triangle";
  osc.frequency.value = freq;
  osc.connect(gain);

  const overtone = c.createOscillator();
  const overtoneGain = c.createGain();
  overtone.type = "sine";
  overtone.frequency.value = freq * 2;
  overtoneGain.gain.value = 0.3;
  overtone.connect(overtoneGain).connect(gain);

  [osc, overtone].forEach(o => { o.start(t); o.stop(t + length + 0.05); });
}

// 和音が大きくなりすぎないよう、音数に合わせて1音の音量を下げる
function chordLevel(count: number): number {
  return 0.26 / Math.sqrt(Math.max(1, count));
}

// ===== 音程・和音 =====

// 同時に鳴らす
export function playNotes(midis: number[]): void {
  const { c, out, t } = begin();
  midis.forEach(m => pianoTone(c, out, m, t, chordLevel(midis.length)));
}

// コードを鳴らす（響きを聴き分けやすいよう、同時に鳴らす音より長く伸ばす）
const CHORD_SECONDS = 2.6;
export function playChord(midis: number[]): void {
  const { c, out, t } = begin();
  midis.forEach(m => pianoTone(c, out, m, t, chordLevel(midis.length), CHORD_SECONDS));
}

// 下の音から1音ずつ足して、最後はコードにする（前の音は伸ばしたまま。全部そろってから CHORD_SECONDS 鳴らす）
export function playStacked(midis: number[], gap = 0.6): void {
  const { c, out, t } = begin();
  const sorted = [...midis].sort((a, b) => a - b);
  const end = t + (sorted.length - 1) * gap + CHORD_SECONDS;
  sorted.forEach((m, i) => {
    const start = t + i * gap;
    pianoTone(c, out, m, start, chordLevel(sorted.length), end - start);
  });
}

// 鍵盤を押したときの1音。問題の音と聴き比べられるよう、鳴っている音は止めずに重ねる
export function playKeyNote(midi: number): void {
  const c = audio();
  if (!bus) {
    bus = c.createGain();
    bus.connect(c.destination);
  }
  pianoTone(c, bus, midi, c.currentTime + 0.01, chordLevel(1));
}

// 1音ずつ順に鳴らす
// length = 1音の鳴る長さ（秒）
export function playMelody(midis: number[], gap = 0.55, length = 1.1): void {
  const { c, out, t } = begin();
  midis.forEach((m, i) => pianoTone(c, out, m, t + i * gap, chordLevel(1), length));
}

// 和音を順に鳴らす（コード進行）
export function playChords(chords: number[][], gap = 0.8): void {
  const { c, out, t } = begin();
  chords.forEach((midis, i) => midis.forEach(m => pianoTone(c, out, m, t + i * gap, chordLevel(midis.length))));
}

// ===== リズム =====

// クリック音の高さと大きさ（アクセント 0 = 弱拍、1 = 拍のまとまりの頭、2 = 小節の頭）
const CLICK_TONES = [{ freq: 900, level: 0.16 }, { freq: 1150, level: 0.24 }, { freq: 1500, level: 0.34 }];

// 1つのクリックの打つ時刻（開始からの秒数）とアクセント
export interface ClickHit { at: number; accent: number }

// 時刻を指定したクリック音を鳴らす（3連符・ずれた拍など、等間隔でないリズム用）
export function playHits(hits: ClickHit[]): void {
  const { c, out, t } = begin();
  hits.forEach(h => {
    const start = t + h.at;
    const tone = CLICK_TONES[h.accent];
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "square";
    osc.frequency.value = tone.freq;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(tone.level, start + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.09);
    osc.connect(gain).connect(out);
    osc.start(start);
    osc.stop(start + 0.1);
  });
}

// アクセントの並びを step 秒ごとのクリック音で鳴らす
export function playClicks(accents: number[], step: number): void {
  playHits(accents.map((accent, i) => ({ at: i * step, accent })));
}

// ===== 音響 =====

// ピンクノイズの RMS。Q が一定のバンドパスで切り出すと、どの帯域もおよそ −20dBFS になる
const PINK_RMS = 0.3;

// ピンクノイズ（1オクターブあたりの強さが同じノイズ。Paul Kellet のフィルター）を RMS が PINK_RMS になるように作る。
// ホワイトノイズは高い帯域ほど強く、切り出すと 40Hz と 14kHz で 20dB ほど差が出て、大きさで答えがわかってしまうため
function pinkNoise(data: Float32Array): void {
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, sum = 0;
  for (let i = 0; i < data.length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    data[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    sum += data[i] * data[i];
  }
  const scale = PINK_RMS / Math.sqrt(sum / data.length);
  for (let i = 0; i < data.length; i++) data[i] *= scale;
}

// 帯域を切り出したノイズ（trimDb = 聞こえ方をそろえる持ち上げ。EQ_BANDS の trim）
export function playBandNoise(freq: number, trimDb = 0, seconds = 1.2): void {
  const { c, out, t } = begin();
  const src = c.createBufferSource();
  const buffer = c.createBuffer(1, Math.floor(c.sampleRate * seconds), c.sampleRate);
  pinkNoise(buffer.getChannelData(0));
  src.buffer = buffer;

  const filter = c.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = freq;
  filter.Q.value = 1.1;

  // 鳴り始め・終わりは短いフェードでプチッという音を防ぐ
  const level = 10 ** (trimDb / 20);
  const gain = c.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.03);
  gain.gain.setTargetAtTime(0, t + seconds - 0.08, 0.02);

  src.connect(filter).connect(gain).connect(out);
  src.start(t);
  src.stop(t + seconds);
}
