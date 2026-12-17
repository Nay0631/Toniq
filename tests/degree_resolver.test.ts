import { describe, it, expect } from "vitest";
import {
  resolveChord, voiceProgression, thinChord, VOICING_RANGES, noteToMidi, midiToNote, scaleSemitones, scaleTriad, SCALE_TONES,
} from "../src/data/degree_resolver";
import { scalePreviewChord, scalePreviewNotes } from "../src/engine/ScalePreview";
import { chords, chordById } from "./helpers";

const pcs = (notes: string[]) => notes.map(n => noteToMidi(n) % 12);

describe("resolveChord（ディグリー → 実音）", () => {
  it("キー A のマイナーで Im は A・C・E", () => {
    const c = resolveChord("Im", "minor", 0, "A", "minor", 4);
    expect(c.root).toBe("A");
    expect(c.notes).toEqual(["A4", "C5", "E5"]);
    expect(c.bass_note).toBe("A3");
  });

  it("キー C のメジャーで IV・V・VIm", () => {
    expect(resolveChord("IV", "major", 0, "C", "major", 4).notes).toEqual(["F4", "A4", "C5"]);
    expect(resolveChord("V", "major", 0, "C", "major", 4).notes).toEqual(["G4", "B4", "D5"]);
    expect(resolveChord("VIm", "minor", 0, "C", "major", 4).notes).toEqual(["A4", "C5", "E5"]);
  });

  it("フラットのディグリー（bVI・bII）と7th", () => {
    expect(pcs(resolveChord("bVI", "maj7", 0, "A", "minor", 4).notes)).toEqual([5, 9, 0, 4]);  // F A C E
    expect(pcs(resolveChord("bII", "major", 0, "E", "phrygian", 4).notes)).toEqual([5, 9, 0]);  // F A C
    expect(pcs(resolveChord("V", "dom7", 0, "C", "major", 4).notes)).toEqual([7, 11, 2, 5]);   // G B D F
  });

  it("転回形は下の音をオクターブ上へ回す", () => {
    expect(resolveChord("I", "major", 1, "C", "major", 4).notes).toEqual(["E4", "G4", "C5"]);
    expect(resolveChord("I", "major", 2, "C", "major", 4).notes).toEqual(["G4", "C5", "E5"]);
  });

  it("未定義のキー・スケール・ディグリー・種類は例外", () => {
    expect(() => resolveChord("I", "major", 0, "H", "major", 4)).toThrow(/Unknown key/);
    expect(() => resolveChord("I", "major", 0, "C", "locrian", 4)).toThrow(/Unknown scale/);
    expect(() => resolveChord("bII", "major", 0, "C", "major", 4)).toThrow(/Unknown degree/);
    expect(() => resolveChord("I", "add11", 0, "C", "major", 4)).toThrow(/Unknown chord type/);
  });

  it("コード進行DB の全進行が、12 のキーすべてで実音にできる", () => {
    for (const key of ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]) {
      for (const c of chords) {
        for (const d of c.progression) {
          expect(() => resolveChord(d.degree, d.type, d.inversion, key, c.base_scale, 4), `${c.id} ${d.degree} in ${key}`).not.toThrow();
        }
      }
    }
  });
});

describe("noteToMidi / midiToNote", () => {
  it("往復で同じになる", () => {
    for (let m = 21; m <= 108; m++) expect(noteToMidi(midiToNote(m))).toBe(m);
    expect(noteToMidi("A4")).toBe(69);
    expect(noteToMidi("C4")).toBe(60);
  });
});

describe("scaleSemitones", () => {
  it("メロディの基本の5音と外す2音：メジャー系は 4・7 番目、マイナー系は 2・6 番目を外す", () => {
    const nth = (scale: string, ns: number[]) => ns.map(n => scaleSemitones(scale)[n - 1]).sort((a, b) => a - b);
    for (const scale of ["major", "mixolydian", "lydian"]) {
      expect([...SCALE_TONES[scale].core].sort((a, b) => a - b)).toEqual(nth(scale, [1, 2, 3, 5, 6]));
      expect(Object.keys(SCALE_TONES[scale].accent).map(Number).sort((a, b) => a - b)).toEqual(nth(scale, [4, 7]));
    }
    for (const scale of ["minor", "harmonic_minor", "melodic_minor", "dorian", "phrygian"]) {
      expect([...SCALE_TONES[scale].core].sort((a, b) => a - b)).toEqual(nth(scale, [1, 3, 4, 5, 7]));
      expect(Object.keys(SCALE_TONES[scale].accent).map(Number).sort((a, b) => a - b)).toEqual(nth(scale, [2, 6]));
    }
  });

  it("新しいスケールのコード進行も実音に変換できる", () => {
    expect(resolveChord("V", "dom7", 0, "A", "harmonic_minor").notes).toEqual(["E4", "G#4", "B4", "D5"]);
    expect(resolveChord("IV", "major", 0, "A", "melodic_minor").notes).toEqual(["D4", "F#4", "A4"]);
    expect(resolveChord("bVII", "major", 0, "C", "mixolydian").notes).toEqual(["A#4", "D5", "F5"]);
    // ブルース：セブンス（I7・IV7）と、マイナーブルースの IVm7・bVI7
    expect(resolveChord("I", "dom7", 0, "C", "blues").notes).toEqual(["C4", "E4", "G4", "A#4"]);
    expect(resolveChord("IVm", "min7", 0, "A", "blues").notes).toEqual(["D4", "F4", "A4", "C5"]);
    expect(resolveChord("bVI", "dom7", 0, "A", "blues").notes).toEqual(["F4", "A4", "C5", "D#5"]);
  });

  it("スケールの7音を低い順に返す（未定義はマイナー）", () => {
    expect(scaleSemitones("major")).toEqual([0, 2, 4, 5, 7, 9, 11]);
    // ブルース：マイナーペンタトニック（0・3・5・7・10）＋2度とブルーノート（♭5）
    expect(scaleSemitones("blues")).toEqual([0, 2, 3, 5, 6, 7, 10]);
    expect(scaleSemitones("minor")).toEqual([0, 2, 3, 5, 7, 8, 10]);
    expect(scaleSemitones("harmonic_minor")).toEqual([0, 2, 3, 5, 7, 8, 11]);
    expect(scaleSemitones("melodic_minor")).toEqual([0, 2, 3, 5, 7, 9, 11]);
    expect(scaleSemitones("mixolydian")).toEqual([0, 2, 4, 5, 7, 9, 10]);
    expect(scaleSemitones("unknown")).toEqual(scaleSemitones("minor"));
  });
});

describe("voiceProgression（ボイシング）", () => {
  const movement = (a: number[], b: number[]) => {
    const near = (from: number[], to: number[]) => from.reduce((s, n) => s + Math.min(...to.map(m => Math.abs(n - m))), 0);
    return near(a, b) + near(b, a);
  };

  it("各コードの構成音は変えず、最低音を範囲に収める", () => {
    for (const [name, range] of Object.entries(VOICING_RANGES)) {
      for (const c of chords) {
        const voiced = voiceProgression(c, "A", range);
        expect(voiced).toHaveLength(c.progression.length);
        voiced.forEach((notes, i) => {
          const d = c.progression[i];
          const expected = pcs(resolveChord(d.degree, d.type, 0, "A", c.base_scale, 4).notes).sort();
          expect([...pcs(notes)].sort(), `${c.id} ${name}`).toEqual(expected);
          const low = Math.min(...notes.map(noteToMidi));
          expect(low, `${c.id} ${name} の最低音`).toBeGreaterThanOrEqual(range.low);
          expect(low, `${c.id} ${name} の最低音`).toBeLessThanOrEqual(range.high);
        });
      }
    }
  });

  it("基本形のまま並べるより、コードの間の動きが小さい（ループの継ぎ目も含めた1周で比べる）", () => {
    for (const c of chords) {
      const voiced = voiceProgression(c, "C", VOICING_RANGES.chord).map(v => v.map(noteToMidi));
      // 比べる相手：転回せず、根音を範囲に入れただけの並べ方
      const plain = c.progression.map(d => {
        const notes = resolveChord(d.degree, d.type, 0, "C", c.base_scale, 4).notes.map(noteToMidi);
        const shift = Math.ceil((VOICING_RANGES.chord.low - notes[0]) / 12) * 12;
        return notes.map(n => n + shift);
      });
      // 最後のコード → 最初のコード（ループの継ぎ目）も数える
      const total = (list: number[][]) => list.reduce((s, v, i) => s + movement(list[(i + list.length - 1) % list.length], v), 0);
      expect(total(voiced), c.id).toBeLessThanOrEqual(total(plain));
    }
  });

  it("前のコードと共通の音は同じ高さのまま保つ", () => {
    const c = chordById("chord_003");  // I IV V I
    const voiced = voiceProgression(c, "C", VOICING_RANGES.chord).map(v => v.map(noteToMidi));
    // I → IV は C、V → I は G が共通
    expect(voiced[0].filter(n => voiced[1].includes(n)).map(n => n % 12)).toContain(0);
    expect(voiced[2].filter(n => voiced[3].includes(n)).map(n => n % 12)).toContain(7);
  });

  it("melody を渡すと、最高音がメロディより上に出る転回形を避ける", () => {
    const c = chordById("chord_003");
    const top = (v: string[]) => Math.max(...v.map(noteToMidi));
    const free = voiceProgression(c, "C", VOICING_RANGES.chord);
    // どのコードでも、メロディなしで選んだ最高音のすぐ下でメロディが鳴り続ける
    const melody = c.progression.map((d, i) => ({
      midi: top(free[i]) - 2, start: (d.bar - 1) * 16, end: (d.bar - 1 + d.duration_bars) * 16,
    }));
    const voiced = voiceProgression(c, "C", VOICING_RANGES.chord, { melody });
    const crossed = (list: string[][]) => list.filter((v, i) => top(v) > melody[i].midi).length;
    expect(crossed(free)).toBe(c.progression.length);
    expect(crossed(voiced)).toBeLessThan(crossed(free));
    // 構成音は変わらない
    voiced.forEach((v, i) => expect([...pcs(v)].sort()).toEqual([...pcs(free[i])].sort()));
  });

  // 3/4・3連符の拍子ではメロディの位置が1小節 12 マスになる。マスの数が違っても、同じ小節のメロディを避ける
  it("unitsPerBar：1小節のマスの数が違っても、同じ所のメロディなら同じ転回形になる", () => {
    const top = (v: string[]) => Math.max(...v.map(noteToMidi));
    let moved = 0;
    for (const c of chords.filter(c => c.length_bars === 4)) {
      const free = voiceProgression(c, "C", VOICING_RANGES.chord);
      // 1つのコードの上でだけ、最高音のすぐ下でメロディが鳴る
      c.progression.forEach((d, i) => {
        const melody = (bar: number) => [{ midi: top(free[i]) - 2, start: (d.bar - 1) * bar, end: (d.bar - 1 + d.duration_bars) * bar }];
        const four  = voiceProgression(c, "C", VOICING_RANGES.chord, { melody: melody(16) });
        const three = voiceProgression(c, "C", VOICING_RANGES.chord, { melody: melody(12), unitsPerBar: 12 });
        expect(three, `${c.id} ${i}`).toEqual(four);
        if (JSON.stringify(four) !== JSON.stringify(free)) moved++;
      });
    }
    expect(moved).toBeGreaterThan(0);  // メロディを避けて転回形が変わったことがある
  });

  it("メロディと同じ高さ（ユニゾン）はぶつかりとして扱わない", () => {
    const c = chordById("chord_003");
    const top = (v: string[]) => Math.max(...v.map(noteToMidi));
    const free = voiceProgression(c, "C", VOICING_RANGES.chord);
    const melody = c.progression.map((d, i) => ({
      midi: top(free[i]), start: (d.bar - 1) * 16, end: (d.bar - 1 + d.duration_bars) * 16,
    }));
    expect(voiceProgression(c, "C", VOICING_RANGES.chord, { melody })).toEqual(free);
  });

  it("spread（開離配置）は下から2番目の音を1オクターブ上げる", () => {
    const c = chordById("chord_003");  // I IV V I
    const close  = voiceProgression(c, "C", VOICING_RANGES.pad).map(v => v.map(noteToMidi));
    const spread = voiceProgression(c, "C", VOICING_RANGES.pad, { spread: true }).map(v => v.map(noteToMidi));
    spread.forEach((v, i) => {
      const expected = [...close[i]];
      expected[1] += 12;
      expect(v).toEqual(expected.sort((a, b) => a - b));
    });
  });
});

describe("thinChord（ルート・5度を抜く）", () => {
  // C を根音にした各コード（resolveChord の並び）から、残る音の根音からの半音数
  const left = (type: string, rootless: boolean) => {
    const notes = resolveChord("I", type, 0, "C", "major", 4).notes.map(noteToMidi);
    return thinChord(type, notes, rootless).map(n => n - notes[0]);
  };

  it("テンションのあるコードは5度を抜き、ベースが鳴っていれば4音以上のコードのルートも抜く", () => {
    expect(left("maj9", false)).toEqual([0, 4, 11, 14]);
    expect(left("maj9", true)).toEqual([4, 11, 14]);
    expect(left("min9", true)).toEqual([3, 10, 14]);
    expect(left("add9", false)).toEqual([0, 4, 14]);
    expect(left("add9", true)).toEqual([0, 4, 14]);   // 3音より少なくしない
    expect(left("dom7", false)).toEqual([0, 4, 7, 10]);
    expect(left("dom7", true)).toEqual([4, 7, 10]);   // トライトーン（3度と7度）は残る
  });

  it("三和音・減5度・増5度のコードは変えない", () => {
    for (const type of ["major", "minor", "sus4", "dim", "aug"]) expect(left(type, true), type).toHaveLength(3);
    expect(left("aug7", true)).toEqual([4, 8, 10]);
  });

  it("thin を渡したボイシングは、間引いた音だけで最低音を範囲に収める", () => {
    for (const c of chords) {
      const voiced = voiceProgression(c, "A", VOICING_RANGES.chord, { thin: { rootless: true } });
      voiced.forEach((notes, i) => {
        const d = c.progression[i];
        const full = resolveChord(d.degree, d.type, 0, "A", c.base_scale, 4).notes.map(noteToMidi);
        const expected = pcs(thinChord(d.type, full, true).map(midiToNote)).sort();
        expect([...pcs(notes)].sort(), c.id).toEqual(expected);
        expect(new Set(notes).size, `${c.id} 同じ音を重ねない`).toBe(notes.length);
        expect(Math.min(...notes.map(noteToMidi))).toBeGreaterThanOrEqual(VOICING_RANGES.chord.low);
      });
    }
  });
});

describe("scaleTriad（スケールの主和音）と、スケールの試聴の最後の和音", () => {
  it.each([
    ["major", [0, 4, 7]], ["mixolydian", [0, 4, 7]], ["lydian", [0, 4, 7]], ["major_pentatonic", [0, 4, 7]],
    ["minor", [0, 3, 7]], ["dorian", [0, 3, 7]], ["phrygian", [0, 3, 7]], ["harmonic_minor", [0, 3, 7]], ["melodic_minor", [0, 3, 7]],
    ["blues", [0, 3, 7]], ["whole_tone", [0, 4, 8]], ["minor_pentatonic", [0, 3, 7]],
  ])("%s は %j", (scale, triad) => {
    expect(scaleTriad(scale as string)).toEqual(triad);
  });

  it("どのスケールでも、和音の音はスケールの中の音で、試聴の音の並びに入っている", () => {
    for (const scale of Object.keys(SCALE_TONES)) {
      const tones = scaleSemitones(scale);
      for (const d of scaleTriad(scale)) expect(tones, scale).toContain(d);
      const notes = scalePreviewNotes("C", scale).map(n => n.midi);
      for (const midi of scalePreviewChord("C", scale)) expect(notes, scale).toContain(midi);
    }
  });

  it("ブルースは C–D#–G、ペンタトニックは C–E–G（1・3・5番目の音ではない）", () => {
    const names = (scale: string) => scalePreviewChord("C", scale).map(m => midiToNote(m).slice(0, -1));
    expect(names("blues")).toEqual(["C", "D#", "G"]);
    expect(names("major_pentatonic")).toEqual(["C", "E", "G"]);
    expect(names("minor_pentatonic")).toEqual(["C", "D#", "G"]);
    expect(names("whole_tone")).toEqual(["C", "E", "G#"]);
  });
});
