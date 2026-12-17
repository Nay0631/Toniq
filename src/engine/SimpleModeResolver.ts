import easyTable from "../data/easy_mode_table.json";
import chordDB   from "../data/chord_progressions.json";
import drumDB    from "../data/drum_patterns.json";
import { ChordProgression, DrumPattern } from "../data/types";
import tempoPresets from "../data/tempo_presets.json";
import genreScales from "../data/genre_scales.json";

interface SimpleModeResult {
  bpm:          number;
  chordPattern: ChordProgression;
  drumPattern:  DrumPattern;
  genre:        string;
  mood:         string;
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

// 重みを付けて1つ選ぶ
function pickWeighted<T>(arr: T[], weight: (item: T) => number): T {
  const total = arr.reduce((sum, item) => sum + weight(item), 0);
  let r = Math.random() * total;
  for (const item of arr) {
    r -= weight(item);
    if (r < 0) return item;
  }
  return arr[arr.length - 1];
}

// ジャンルに合うスケール（genre_scales.json）。ないジャンルはどのスケールでもよい
export function scalesForGenre(genre: string): string[] | null {
  return (genreScales as Record<string, string[]>)[genre] ?? null;
}

// コード進行の候補を、ジャンルに合うスケールのものに絞る（原則。1つも残らなければ絞らない）
export function preferGenreScales<T extends { base_scale: string }>(list: T[], genre: string): T[] {
  const scales = scalesForGenre(genre);
  if (!scales) return list;
  const fit = list.filter(c => scales.includes(c.base_scale));
  return fit.length > 0 ? fit : list;
}

// シンプルモードの生成で、表（easy_mode_table.json）の候補をタグが合うだけの進行より何倍選ばれやすくするか
const TABLE_WEIGHT = 2;

export function resolveSimpleMode(
  genre: string,
  mood:  string
): SimpleModeResult {
  const table = easyTable as Record<string, Record<string, {
    bpm:       number;
    chord_ids: string[];
    drum_ids:  string[];
  }>>;

  // ジャンル・雰囲気が見つからない場合はデフォルト値を使用
  const genreTable = table[genre] ?? table["ローファイ"];
  const entry      = genreTable[mood] ?? genreTable["落ち着いた"];

  const chords = chordDB as unknown as ChordProgression[];
  const drums  = drumDB  as unknown as DrumPattern[];

  // コード進行は、シンプルモード表の候補に加え、DB でジャンル・雰囲気のタグが合う進行からも選ぶ（同じ進行ばかり出ないように）。
  // 表の候補は選ばれやすくする（TABLE_WEIGHT 倍）。ジャンルに合うスケールの進行だけにする（genre_scales.json）
  const chordPool = preferGenreScales(matchedPatterns(chords, entry.chord_ids, genre, mood), genre);
  const chordPattern = chordPool.length > 0
    ? pickWeighted(chordPool, c => entry.chord_ids.includes(c.id) ? TABLE_WEIGHT : 1)
    : chords.find(c => c.id === pickRandom(entry.chord_ids)) ?? chords[0];

  // ドラムは表の候補から選ぶ
  const drumId      = pickRandom(entry.drum_ids);
  const drumPattern = drums.find(d => d.id === drumId) ?? drums[0];

  return {
    bpm: entry.bpm,
    chordPattern,
    drumPattern,
    genre,
    mood,
  };
}

// ジャンル・雰囲気に合う候補：シンプルモード表の候補＋DBで同じジャンル・雰囲気のタグを持つもの
function matchedPatterns<T extends { id: string; genre: string[]; mood: string[] }>(
  db: T[], tableIds: string[], genre: string, mood: string
): T[] {
  return db.filter(p =>
    tableIds.includes(p.id) || (p.genre.includes(genre) && p.mood.includes(mood)));
}

// 再抽選の候補：合う候補のうち現在のもの以外
function rerollCandidates<T extends { id: string; genre: string[]; mood: string[] }>(
  db: T[], tableIds: string[], genre: string, mood: string, currentId: string | undefined
): T[] {
  const matched = matchedPatterns(db, tableIds, genre, mood);
  const others = matched.filter(p => p.id !== currentId);
  return others.length > 0 ? others : matched;
}

function lookupEntry(genre: string, mood: string) {
  const table = easyTable as Record<string, Record<string, { chord_ids: string[]; drum_ids: string[] }>>;
  const genreTable = table[genre] ?? table["ローファイ"];
  return genreTable[mood] ?? genreTable["落ち着いた"];
}

// 現在とは別のコード進行を選ぶ
export function rerollChord(genre: string, mood: string, currentId?: string): ChordProgression {
  const chords = chordDB as unknown as ChordProgression[];
  const candidates = rerollCandidates(chords, lookupEntry(genre, mood).chord_ids, genre, mood, currentId);
  return pickRandom(preferGenreScales(candidates, genre));
}

// 現在とは別のドラムパターンを選ぶ
export function rerollDrum(genre: string, mood: string, currentId?: string): DrumPattern {
  const drums = drumDB as unknown as DrumPattern[];
  const candidates = rerollCandidates(drums, lookupEntry(genre, mood).drum_ids, genre, mood, currentId);
  return pickRandom(candidates);
}

// 雰囲気でテンポをずらす倍率（ジャンルの「ゆっくり／普通／速い」に掛ける）。
// 以前はジャンルだけで決まり、「激しい」も「落ち着いた」も同じ速さになっていた
export const MOOD_TEMPO_FACTOR: Record<string, number> = {
  "明るい":     1.0,
  "暗い":       0.95,
  "切ない":     0.9,
  "落ち着いた": 0.88,
  "激しい":     1.12,
};

export function resolveTempoPreset(
  genre: string,
  preset: "ゆっくり" | "普通" | "速い",
  mood?: string
): number {
  const presets = tempoPresets as Record<string, Record<string, number>>;
  const base   = presets[genre]?.[preset] ?? 128;
  const factor = mood ? MOOD_TEMPO_FACTOR[mood] ?? 1 : 1;
  return Math.max(40, Math.min(220, Math.round(base * factor)));
}
// ===== サビ（セクション B）の進行 =====

// ジャンル・雰囲気の合い方（ジャンルが合う = 2、雰囲気が合う = 1）
function matchScore(c: ChordProgression, genre: string, mood: string): number {
  return (c.genre.includes(genre) ? 2 : 0) + (c.mood.includes(mood) ? 1 : 0);
}

// サビに使える進行：Aメロの進行と同じ長さ・スケールの別の進行（ジャンル・雰囲気が合うものを先に並べる）
export function chorusCandidates(base: ChordProgression, genre: string, mood: string): ChordProgression[] {
  const chords = chordDB as unknown as ChordProgression[];
  return chords
    .filter(c => c.id !== base.id && c.length_bars === base.length_bars && c.base_scale === base.base_scale)
    .sort((a, b) => matchScore(b, genre, mood) - matchScore(a, genre, mood));
}

// サビの進行を自動で選ぶ（いちばん合う候補の中からランダム。currentId 以外を優先。なければ null = Aメロと同じ進行）
export function pickChorus(base: ChordProgression, genre: string, mood: string, currentId?: string): ChordProgression | null {
  const candidates = chorusCandidates(base, genre, mood);
  if (candidates.length === 0) return null;
  const others = candidates.filter(c => c.id !== currentId);
  const pool   = others.length > 0 ? others : candidates;
  const best   = Math.max(...pool.map(c => matchScore(c, genre, mood)));
  return pickRandom(pool.filter(c => matchScore(c, genre, mood) === best));
}
