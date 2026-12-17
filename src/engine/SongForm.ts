import { getState, Section } from "./AppState";
import { ChordDegree, ChordProgression } from "../data/types";
import {
  MelodyNote, generateMelody, noteToMidi, midiToNote,
  timeToUnits, durationToUnits, unitsToTime, unitsToDuration,
} from "./MelodyGenerator";
import { defaultSections, isArrangementBypassed, isArrangedAt, LAYERS } from "./LoopArranger";
import { NOTE_INDEX, scaleTriad } from "../data/degree_resolver";
import { unitsPerBar } from "./Meter";

// 曲の構成：セクション（Aメロ／サビ）・エンディング・ドラムのフィルの位置。
// 各パートには、コード進行1周ではなく曲全体の並び（songProgression / songMelody）を渡す。
// 試聴・サンプル中（アレンジの判定を外しているとき）は、今までどおりコード進行1周をそのまま使う

// ===== 周回とセクション =====

// コード進行1周の長さ（小節）
export function loopBars(): number {
  return getState().chordPattern?.length_bars ?? 4;
}

// 曲全体の周回数（最後の周回が途中で終わっても1周と数える）
export function songLoops(): number {
  return Math.max(1, Math.ceil(getState().bars / loopBars()));
}

// サビの進行として使えるか（Aメロの進行と同じ長さ・スケールで、別の進行）
export function chorusFits(chorus: ChordProgression | null, base: ChordProgression | null): boolean {
  return !!chorus && !!base && chorus.id !== base.id
      && chorus.length_bars === base.length_bars && chorus.base_scale === base.base_scale;
}

// サビで鳴らす進行（AppState.chorusPattern が使えなければ null = Aメロと同じ進行）
export function chorusProgression(): ChordProgression | null {
  const s = getState();
  return chorusFits(s.chorusPattern, s.chordPattern) ? s.chorusPattern : null;
}

// 周回ごとのセクション（AppState.sections が null なら、または足りない分はジャンルと構成のプリセットの標準）
export function getSections(): Section[] {
  const s = getState();
  const loops = songLoops();
  const base  = defaultSections(s.genre, loops, loopBars(), s.arrangePreset);
  return base.map((section, i) => s.sections?.[i] ?? section);
}

// サビの進行の試聴中か（Playback.preview("chorus")。試聴中だけ、コード進行1周の代わりにサビの進行1周を使う）
let chorusPreview = false;

export function setChorusPreview(on: boolean): void {
  chorusPreview = on;
}

// 曲の小節（0 始まり）のセクション
export function sectionAt(bar: number): Section {
  if (isArrangementBypassed()) return chorusPreview ? "B" : "A";
  return getSections()[Math.floor(bar / loopBars())] ?? "A";
}

// ===== 転調 =====

// 周回ごとの転調の量（半音）。AppState.modulation が 0・サビがない・試聴中は全部 0。
//   last   = 最後のサビ（最後に続くサビの1周目）から曲の終わりまで上げる（ラスサビ転調。元のキーには戻らない）
//   chorus = サビの周回だけ上げる（Aメロでは元のキーに戻る）
export function loopKeyShifts(sections: Section[] = getSections()): number[] {
  const s = getState();
  const none = sections.map(() => 0);
  if (!s.modulation || isArrangementBypassed() || !sections.includes("B")) return none;
  if (s.modulationScope === "chorus") return sections.map(sec => sec === "B" ? s.modulation : 0);
  let start = sections.lastIndexOf("B");
  while (start > 0 && sections[start - 1] === "B") start--;
  return sections.map((_, i) => i >= start ? s.modulation : 0);
}

// ===== エンディング =====

// エンディングの小節（0 始まり。曲の最後の小節）。使わないとき・試聴中は null
export function endingBar(): number | null {
  const s = getState();
  if (!s.endingEnabled || isArrangementBypassed() || s.bars < 2) return null;
  return s.bars - 1;
}

// 主和音（エンディングで鳴らす）。スケールの3度が短3度なら Im、長3度なら I（5度のない全音音階は Iaug）。
// ブルースは短3度のスケールだが、セブンスの I7 の上で鳴らすのがふつうなので、進行の主和音に合わせる
// （I7 なら I7、マイナーブルースの Im7 なら Im）
function tonicChord(base: ChordProgression): Pick<ChordDegree, "degree" | "type"> {
  const [, third, fifth] = scaleTriad(base.base_scale);
  if (third === 4) return { degree: "I", type: fifth === 7 ? "major" : "aug" };
  const tonic = base.progression.find(c => c.degree === "I" || c.degree === "Im");
  return { degree: "I", type: tonic?.type.startsWith("dom") ? "dom7" : "minor" };
}

// ===== 2周目の代理コード =====
// 同じセクションの進行が続けて2周するとき、2周目（4周目…）のコードの一部を、共通音の多いコードに置き換えて展開させる
// （アニソンの作り方の知見：コードの2周目で代理コードを使う。多用すると情報量が多くなりすぎるので1周に SUBSTITUTE_MAX 個まで）。
// メロディは1周目と同じなので、メロディの基本の5音（ペンタトニック）とぶつからない（構成音の半音上にならない）置き換えだけにしている：
//   メジャー：V・V7 → V7(13)（13度を足して華やかに）、IV・IVmaj7 → IIm7（共通音3つ）、I・Imaj7 → VIm7（共通音2つ。周回の最初のコードは除く）
//   マイナー：V・V7 → V7(13)、bVI・bVImaj7 → IVm7（共通音3つ）、Im・Im7 → bIIImaj7（共通音2つ。周回の最初のコードは除く）
// 置き換えた結果、前後のコードと同じディグリーになるものは置き換えない。ループを聴かせるジャンル（SUBSTITUTE_SKIP_GENRES）・
// ほかのスケールでは置き換えない。曲全体の並び（songProgression）だけに当てるので、進行DB・試聴・ChordTips のコード名は1周目のまま
const SUBSTITUTE_MAX = 2;
const SUBSTITUTE_SKIP_GENRES = new Set(["テクノ", "トランス"]);

interface Substitution { from: string; types: string[]; to: Pick<ChordDegree, "degree" | "type">; notFirst?: boolean }

// 優先する順に並べる（SUBSTITUTE_MAX 個に達したら残りは置き換えない）
const SUBSTITUTIONS: Record<string, Substitution[]> = {
  major: [
    { from: "V",  types: ["major", "dom7"],  to: { degree: "V",   type: "dom13" } },
    { from: "IV", types: ["major", "maj7"],  to: { degree: "IIm", type: "min7" } },
    { from: "I",  types: ["major", "maj7"],  to: { degree: "VIm", type: "min7" }, notFirst: true },
  ],
  minor: [
    { from: "V",   types: ["major", "dom7"], to: { degree: "V",    type: "dom13" } },
    { from: "bVI", types: ["major", "maj7"], to: { degree: "IVm",  type: "min7" } },
    { from: "Im",  types: ["minor", "min7"], to: { degree: "bIII", type: "maj7" }, notFirst: true },
  ],
};

// コード進行1周分のコードを置き換える（chords は1周分。bar・duration_bars などはそのまま）
export function substituteLoop(chords: ChordDegree[], scale: string, genre: string): ChordDegree[] {
  const rules = SUBSTITUTIONS[scale];
  if (!rules || SUBSTITUTE_SKIP_GENRES.has(genre)) return chords;
  const out = [...chords];
  let count = 0;
  for (const rule of rules) {
    for (let i = 0; i < out.length && count < SUBSTITUTE_MAX; i++) {
      const c = chords[i];
      if (out[i] !== c || c.degree !== rule.from || !rule.types.includes(c.type)) continue;
      if (rule.notFirst && i === 0) continue;
      const neighbors = [out[i - 1], out[i + 1]].filter(Boolean).map(n => n.degree);
      if (rule.to.degree !== c.degree && neighbors.includes(rule.to.degree)) continue;
      out[i] = { ...c, ...rule.to };
      count++;
    }
  }
  return out;
}

// ===== 曲全体のコード進行 =====

// 曲全体のコードの並び。周回ごとにセクションの進行（Aメロ／サビ）を並べ、
// エンディングを使うなら最後の小節を主和音（全音符1つ）にする。転調している周回のコードには keyShift を付ける
// （各パートは chordKey でずらしたキーで鳴らす）。試聴中はコード進行1周のまま（サビの進行の試聴ならサビの進行1周）
export function songProgression(): ChordProgression | null {
  const s = getState();
  const base = s.chordPattern;
  if (!base) return null;
  if (isArrangementBypassed()) return chorusPreview ? chorusProgression() ?? base : base;

  const chorus   = chorusProgression() ?? base;
  const L        = base.length_bars;
  const sections = getSections();
  const shifts   = loopKeyShifts(sections);
  let chords: ChordDegree[] = [];
  let run = 0;  // 同じセクションが何周続いたか（0 = 1周目）
  sections.forEach((section, i) => {
    run = i > 0 && sections[i - 1] === section ? run + 1 : 0;
    const prog  = section === "B" ? chorus : base;
    // 同じセクションの2周目（4周目…）は代理コードで展開させる
    const loop  = run % 2 === 1 ? substituteLoop(prog.progression, prog.base_scale, s.genre) : prog.progression;
    for (const c of loop) {
      chords.push({ ...c, bar: c.bar + i * L, section, ...(shifts[i] ? { keyShift: shifts[i] } : {}) });
    }
  });

  let length = sections.length * L;
  const end = endingBar();
  if (end !== null) {
    const endBar = end + 1;  // ChordDegree.bar は 1 始まり
    chords = chords
      .filter(c => c.bar < endBar)
      .map(c => c.bar + c.duration_bars > endBar ? { ...c, duration_bars: endBar - c.bar } : c);
    const shift = shifts[Math.floor(end / L)] ?? 0;
    chords.push({
      bar: endBar, ...tonicChord(base), inversion: 0, duration_bars: 1,
      ending: true, section: sections[Math.floor(end / L)] ?? "A", ...(shift ? { keyShift: shift } : {}),
    });
    length = s.bars;
  }

  return { ...base, id: `${base.id}_song`, length_bars: length, progression: chords, section_bars: L };
}

// ===== 曲全体のメロディ =====

interface PlacedNote { midi: number; start: number; units: number }

function toPlaced(notes: MelodyNote[], offset: number, limit: number): PlacedNote[] {
  return notes
    .filter((n): n is MelodyNote & { note: string } => n.note !== null)
    .map(n => ({ midi: noteToMidi(n.note), start: timeToUnits(n.time), units: durationToUnits(n.duration) }))
    .filter(n => n.start < limit)
    .map(n => ({ ...n, start: n.start + offset, units: Math.min(n.units, limit - n.start) }));
}

// 曲全体のメロディ。周回ごとにセクションのメロディ（サビは chorusMelodyNotes。空ならサビは鳴らさない）を並べ、
// エンディングを使うなら最後の小節を主音の全音符にする（直前の音にいちばん近い高さ）。転調している周回は同じだけ上げる。
// 試聴中はコード進行1周のまま
export function songMelody(): MelodyNote[] {
  const s = getState();
  if (!s.chordPattern || isArrangementBypassed()) return s.melodyNotes;

  const BAR       = unitsPerBar();  // 1小節のマスの数（拍子で変わる。Meter.ts）
  const loopUnits = loopBars() * BAR;
  const chorus    = s.chorusMelodyNotes;
  let placed: PlacedNote[] = [];
  const sections = getSections();
  const shifts   = loopKeyShifts(sections);
  sections.forEach((section, i) => {
    // 転調している周回はメロディも同じだけ上げる
    placed.push(...toPlaced(section === "B" ? chorus : s.melodyNotes, i * loopUnits, loopUnits)
      .map(n => ({ ...n, midi: n.midi + shifts[i] })));
  });

  const end = endingBar();
  if (end !== null && placed.length > 0) {
    const endUnit = end * BAR;
    placed = placed
      .filter(n => n.start < endUnit)
      .map(n => ({ ...n, units: Math.min(n.units, endUnit - n.start) }));
    const last  = placed[placed.length - 1]?.midi ?? 72;
    const tonic = ((NOTE_INDEX[s.key] ?? 0) + (shifts[Math.floor(end / loopBars())] ?? 0)) % 12;
    // 直前の音の 6 半音下〜5 半音上の 12 音のうち、主音のもの（ちょうど1つある）
    const midi  = Array.from({ length: 12 }, (_, k) => last - 6 + k).find(m => m % 12 === tonic) ?? last;
    placed.push({ midi, start: endUnit, units: BAR });  // 1小節いっぱいに伸ばす
  }

  return placed.map(n => ({ note: midiToNote(n.midi), duration: unitsToDuration(n.units), time: unitsToTime(n.start) }));
}

// ===== ドラムのフィル =====

// その小節の頭で鳴っているパート（ON のものだけ）
function partsAt(bar: number): string {
  const s = getState();
  return LAYERS.filter(p => s.parts[p] && isArrangedAt(p, bar)).join(",");
}

// フィルを入れる理由（次に何が来るか）。フィルの大きさを決めるのに使う
//   ending = エンディングの直前、chorus = 次がサビ、section = サビが終わって Aメロへ、
//   change = 編成が変わる所、regular = 同じセクションの中の8小節ごと
export type FillKind = "ending" | "chorus" | "section" | "change" | "regular";

// フィルを入れる小節ならその理由。ドラムが鳴っている周回の最後の小節で、次がセクションの変わり目・編成が変わる所・8小節ごと、
// またはエンディングの直前の小節。入れないとき・使わないとき・試聴中は null
export function fillKind(bar: number): FillKind | null {
  const s = getState();
  if (!s.drumFill || isArrangementBypassed() || !s.chordPattern) return null;
  if (!isArrangedAt("drum", bar)) return null;
  const end = endingBar();
  if (end !== null && bar === end - 1) return "ending";
  if (bar >= s.bars - 1) return null;

  const L = loopBars();
  if ((bar + 1) % L !== 0) return null;
  const loop     = Math.floor(bar / L);
  const sections = getSections();
  if (sections[loop] !== sections[loop + 1]) return sections[loop + 1] === "B" ? "chorus" : "section";
  if (partsAt(bar + 1) !== partsAt(loop * L)) return "change";
  const every = Math.max(1, Math.round(8 / L));
  return (loop + 1) % every === 0 ? "regular" : null;
}

// フィルを入れる小節か
export function isFillBar(bar: number): boolean {
  return fillKind(bar) !== null;
}

// ===== メロディの自動生成（Aメロとサビ） =====

// 今のコード進行（Aメロ）とサビの進行でメロディを作る。サビは高めの音域で作る
// サビは Aメロの最後の音から大きく跳ばずに始め、Aメロの最初の音へ大きく跳ばずに戻る
export function generateSongMelodies(): { melodyNotes: MelodyNote[]; chorusMelodyNotes: MelodyNote[] } {
  const s = getState();
  if (!s.chordPattern) return { melodyNotes: [], chorusMelodyNotes: [] };
  const melodyNotes = generateMelody(s.chordPattern, s.key, s.genre, { section: "A" });
  return { melodyNotes, chorusMelodyNotes: chorusMelodyAfter(melodyNotes) };
}

// サビのメロディだけ作り直す（サビの進行を変えたとき。Aメロのメロディはそのまま）
export function generateChorusMelody(): MelodyNote[] {
  return chorusMelodyAfter(getState().melodyNotes);
}

function chorusMelodyAfter(verse: MelodyNote[]): MelodyNote[] {
  const s = getState();
  if (!s.chordPattern) return [];
  const first = verse.find(n => n.note !== null)?.note;
  const last  = [...verse].reverse().find(n => n.note !== null)?.note;
  // サビのあとは Aメロに戻るので、サビの最後の音は Aメロの最初の音からも大きく離さない。
  // 使う音の数を絞るジャンル（テクノ）は、サビも Aメロと同じ音名で作る
  const pitchClasses = [...new Set(verse.filter(n => n.note !== null).map(n => noteToMidi(n.note!) % 12))];
  return generateMelody(chorusProgression() ?? s.chordPattern, s.key, s.genre, {
    section: "B", prevNote: last ? noteToMidi(last) : undefined, nextNote: first ? noteToMidi(first) : undefined,
    pitchClasses,
  });
}
