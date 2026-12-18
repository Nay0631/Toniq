import * as A from "../QuizAudio";
import {
  EQ_BANDS, LISTEN, group, startWith, pickFrom, enabledOf, choice, fixedChoice, pick, rand,
} from "../QuizCore";
import type { QuizMode } from "../QuizCore";

// 音楽クイズ「リズム・音響」の出題モード（カテゴリの並びは QuizModes.ts）

// ===== リズム・音響 =====

// accents: 1小節のアクセント（2 = 小節の頭、1 = 拍のまとまりの頭、0 = 弱拍）、step: 1つあたりの秒数
const METERS = [
  { name: "4/4", accents: [2, 0, 1, 0],          step: 0.42, desc: "1小節に4拍。いちばんよく使われる拍子です。Toniq の曲も初期は 4/4 です（カスタムモードの「もっと調整」で 3/4 や3連符にもできます）。" },
  { name: "3/4", accents: [2, 0, 0],             step: 0.42, desc: "1小節に3拍。ワルツの「ズン・チャッ・チャッ」の拍子です。Toniq ではジャンル「ワルツ」がこの拍子で、カスタムモードの「もっと調整」でも選べます。" },
  { name: "5/4", accents: [2, 0, 0, 1, 0],       step: 0.42, desc: "1小節に5拍。3拍＋2拍のまとまりで数えると取りやすい拍子です。" },
  { name: "6/8", accents: [2, 0, 0, 1, 0, 0],    step: 0.24, desc: "8分音符6つで1小節。3つずつのまとまりが2回で、揺れるようなノリになります。" },
  { name: "7/8", accents: [2, 0, 1, 0, 1, 0, 0], step: 0.24, desc: "8分音符7つで1小節。2＋2＋3のまとまりで数えることが多い拍子です。" },
];

export const meterEar = ((): QuizMode => {
  const meters = startWith(group("出題する拍子", METERS.map(m => m.name)), ["4/4", "3/4"]);
  return {
    id: "meter_ear", title: "拍子判定", settings: [meters],
    hint: "最初は 4/4 と 3/4 だけを出題します。いちばん高いクリックが小節の頭です。慣れたら「出題する拍子」を増やしてみましょう。",
    question() {
      const meter = pickFrom(meters, METERS);
      const bars = meter.step < 0.3 ? 4 : 3;
      return {
        label: "拍子を聴き取ってください", prompt: LISTEN,
        answer: choice(meter.name, enabledOf(meters, METERS).map(m => m.name), METERS.map(m => m.name)),
        explain: `${meter.name}：${meter.desc}`,
        sounds: [{
          label: "リズムを再生",
          play: () => A.playClicks(Array.from({ length: bars }, () => meter.accents).flat(), meter.step),
        }],
      };
    },
  };
})();

// ===== BPM当て =====

// feel = BPM の目安（回答後の解説）
const BPMS = [
  { bpm: 60,  feel: "時計の秒針と同じ速さです。ゆったりしたバラードくらい。" },
  { bpm: 80,  feel: "ゆっくり歩くくらいの速さです。ローファイなど落ち着いた曲に多い速さです。" },
  { bpm: 100, feel: "ふつうに歩くくらいの速さです。" },
  { bpm: 120, feel: "1秒にちょうど2拍。ハウスやポップスでよく使われる速さです。" },
  { bpm: 140, feel: "速めのダンス曲の速さです。トランスやテクノに多い速さです。" },
  { bpm: 160, feel: "かなり速い曲の速さです。" },
  { bpm: 180, feel: "走るような速さです。160 との違いは、拍を2つずつまとめて数えるとわかりやすくなります。" },
];

// 4/4 の2小節分の拍のクリック（小節の頭は高い音）
export function beatHits(bpm: number, bars = 2): A.ClickHit[] {
  const beat = 60 / bpm;
  return Array.from({ length: bars * 4 }, (_, i) => ({ at: i * beat, accent: i % 4 === 0 ? 2 : 1 }));
}

export const bpmEar = ((): QuizMode => {
  const bpms = startWith(group("出題するBPM", BPMS.map(b => String(b.bpm))), ["60", "100", "140", "180"]);
  return {
    id: "bpm_ear", title: "BPM当て", settings: [bpms],
    hint: "最初は 40 ずつ離れた4つの速さだけを出題します。「基準の BPM 120」と聴き比べるとわかりやすくなります。慣れたら「出題するBPM」を増やしてみましょう。",
    question() {
      const b = pickFrom(bpms, BPMS);
      return {
        label: "リズムを聴いて、BPM（1分間の拍の数）を選んでください", prompt: LISTEN,
        answer: choice(String(b.bpm), enabledOf(bpms, BPMS).map(x => String(x.bpm)), BPMS.map(x => String(x.bpm))),
        explain: `BPM ${b.bpm}：1拍は約 ${(60 / b.bpm).toFixed(2)} 秒。${b.feel}`,
        sounds: [
          { label: "リズムを再生", play: () => A.playHits(beatHits(b.bpm)) },
          { label: "基準の BPM 120", play: () => A.playHits(beatHits(120)) },
        ],
      };
    },
  };
})();

// ===== 3連符？8分？ =====

// split = 1拍をいくつに分けるか
const SUBDIVISIONS = [
  { name: "8分音符（1拍を2つ）",  split: 2, desc: "1拍を2つに分けたリズム。「タ・タ」とまっすぐに進みます。" },
  { name: "3連符（1拍を3つ）",   split: 3, desc: "1拍を3つに分けたリズム。「タ・タ・タ」と転がるように進みます。Toniq ではジャンル「6/8バラード」「シャッフル」がこの刻みです。" },
  { name: "16分音符（1拍を4つ）", split: 4, desc: "1拍を4つに分けたリズム。細かく、せわしなく進みます。" },
];
const SUB_TEMPOS = [["slow", "ゆっくり（BPM 70）"], ["normal", "ふつう（BPM 100）"]] as [string, string][];

// 拍のクリック（小節の頭は高い音）と、拍を split 個に分けた弱いクリックを2小節分
export function subdivisionHits(split: number, bpm: number, bars = 2): A.ClickHit[] {
  const beat = 60 / bpm;
  const hits: A.ClickHit[] = [];
  for (let b = 0; b < bars * 4; b++) {
    for (let k = 0; k < split; k++) {
      hits.push({ at: (b + k / split) * beat, accent: k > 0 ? 0 : b % 4 === 0 ? 2 : 1 });
    }
  }
  return hits;
}

export const subdivisionEar = ((): QuizMode => {
  const kinds = startWith(group("出題するリズム", SUBDIVISIONS.map(d => d.name)), [SUBDIVISIONS[0].name, SUBDIVISIONS[1].name]);
  const tempos = startWith(group("テンポ", SUB_TEMPOS), ["ゆっくり（BPM 70）"]);
  return {
    id: "subdivision_ear", title: "3連符？8分？", settings: [kinds, tempos],
    hint: "最初は8分音符と3連符をゆっくりのテンポで出題します。高いクリックが拍の頭なので、拍と拍の間にいくつ音があるかを数えてみましょう。慣れたら16分音符・ふつうのテンポも選んでみましょう。",
    question() {
      const d = pickFrom(kinds, SUBDIVISIONS);
      const bpm = pick(tempos) === "normal" ? 100 : 70;
      // 選択肢は出題範囲のリズム（遅い順）。1つしか選んでいなければ、8分音符と3連符も加えて2択以上にする
      const shown = SUBDIVISIONS.filter((x, i) => kinds.enabled.has(String(i)) || (kinds.enabled.size < 2 && x.split <= 3));
      return {
        label: "拍と拍の間の刻み方を聴いて選んでください", prompt: LISTEN,
        sub: "高いクリックが拍の頭、低いクリックが拍を分けた音です",
        answer: fixedChoice(d.name, shown.map(x => x.name)),
        explain: `${d.name}：${d.desc}`,
        sounds: [{ label: "リズムを再生", play: () => A.playHits(subdivisionHits(d.split, bpm)) }],
      };
    },
  };
})();

// ===== ずれた音を探す =====

const TIMING_BPM = 100;
const SHIFTS = [
  { name: "大きい（0.1秒）",   sec: 0.1 },
  { name: "ふつう（0.06秒）",  sec: 0.06 },
  { name: "小さい（0.035秒）", sec: 0.035 },
];
const BEAT_CHOICES = ["1拍目", "2拍目", "3拍目", "4拍目"];

// 1小節目はずれのない見本、2小節目は beat 拍目（0 始まり）だけを shift 秒ずらす（負 = 早い）
export function timingHits(beat: number, shift: number, bpm = TIMING_BPM): A.ClickHit[] {
  return beatHits(bpm).map((h, i) => (i === 4 + beat ? { ...h, at: h.at + shift } : h));
}

export const timingEar = ((): QuizMode => {
  const shifts = startWith(group("出題するずれの大きさ", SHIFTS.map(s => s.name)), [SHIFTS[0].name]);
  return {
    id: "timing_ear", title: "ずれた音を探す", settings: [shifts],
    hint: "最初はずれの大きい問題だけを出題します。1小節目の見本と比べて、つまずいたように聴こえる拍を探しましょう。慣れたら小さいずれも選んでみましょう。",
    question() {
      const size = pickFrom(shifts, SHIFTS);
      const beat = rand(4);
      const early = rand(2) === 0;
      const shift = early ? -size.sec : size.sec;
      return {
        label: "2小節目で、タイミングがずれている拍を選んでください", prompt: LISTEN,
        sub: "1小節目はずれのない見本です。高いクリックが小節の頭です",
        answer: fixedChoice(BEAT_CHOICES[beat], BEAT_CHOICES),
        explain: `2小節目の${BEAT_CHOICES[beat]}が ${size.sec} 秒${early ? "早く" : "遅く"}鳴っていました。曲ではこのくらいのずれでも、ノリが崩れて聴こえます。`,
        sounds: [
          { label: "リズムを再生", play: () => A.playHits(timingHits(beat, shift)) },
          { label: "ずれのないリズム", play: () => A.playHits(beatHits(TIMING_BPM)), afterAnswer: true },
        ],
      };
    },
  };
})();

export const eqEar = ((): QuizMode => {
  const bands = startWith(group("出題する帯域", EQ_BANDS.map(b => b.name)), ["低域（60〜250Hz）", "中域（500Hz〜2kHz）", "高域（4k〜10kHz）"]);
  return {
    id: "eq_ear", title: "周波数帯域", settings: [bands],
    hint: "最初は低域・中域・高域の3つだけを出題します。サブベースはノートPCのスピーカーではほとんど聴こえないので、ヘッドホンで聴くのがおすすめです。",
    question() {
      const band = pickFrom(bands, EQ_BANDS);
      return {
        label: "聴こえる周波数帯を選んでください", prompt: LISTEN,
        sub: "どの帯域も同じくらいの大きさで鳴ります。音の高さ（こもった音か、シャリシャリした音か）で聴き分けてください",
        answer: choice(band.name, enabledOf(bands, EQ_BANDS).map(b => b.name), EQ_BANDS.map(b => b.name)),
        explain: `${band.name}：${band.desc}`,
        sounds: [{ label: "帯域を再生", play: () => A.playBandNoise(band.freq, band.trim) }],
      };
    },
  };
})();
