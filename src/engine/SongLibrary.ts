import { getState, setState, defaultState, SONG_FIELDS, SongFields } from "./AppState";
import { applyAllVolumes } from "./VolumeManager";
import { resolveSimpleMode, resolveTempoPreset, pickChorus } from "./SimpleModeResolver";
import { editsFromLegacy } from "./LoopArranger";
import type { Arrangement } from "./AppState";
import { resetHistory } from "./History";
import { presetIdFromSaved } from "./Grow";
import { volumeFromLegacy } from "./VolumeCurve";
import { validateImportedSong } from "./SongValidate";
import { CUSTOM_DRUM_ID } from "../data/types";

export { SONG_FIELDS };
export type { SongFields };

// ミュージックリスト：保存した曲を localStorage に置く
const STORAGE_KEY = "toniq.songs";

export interface SavedSong extends SongFields {
  id:        string;
  name:      string;
  favorite?: boolean;
  createdAt: number;  // ミリ秒
  updatedAt: number;
}

// 読み込んだ一覧（保存してある文字列が前と同じなら、解析し直さずに使う。画面を描くたびに曲を探すため）
let parsed: { raw: string; songs: SavedSong[] } | null = null;

// 保存した曲の一覧（新しく保存・更新したものが先頭）。曲そのものは使い回すので、中身を書き換えない
function readSongs(): readonly SavedSong[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? "";
    if (parsed?.raw === raw) return parsed.songs;
    const list: unknown = raw ? JSON.parse(raw) : [];
    const songs = Array.isArray(list) ? (list as SavedSong[]).sort((a, b) => b.updatedAt - a.updatedAt) : [];
    parsed = { raw, songs };
    return songs;
  } catch (e) {
    console.error("ミュージックリストの読み込みに失敗:", e);
    return [];
  }
}

export function listSongs(): SavedSong[] {
  return [...readSongs()];
}

// ミュージックリストに書き込めなかった（localStorage の容量オーバーなど）。画面側で知らせる
export class SongStorageError extends Error {
  readonly quota:    boolean;  // 容量オーバーか
  readonly original: unknown;  // localStorage が投げた元の例外
  constructor(quota: boolean, cause: unknown) {
    super(quota
      ? "ミュージックリストの保存容量がいっぱいです"
      : "ミュージックリストに書き込めませんでした");
    this.name     = "SongStorageError";
    this.quota    = quota;
    this.original = cause;
  }
}

// 容量オーバーの例外か（ブラウザによって名前・番号が違う）
function isQuotaError(e: unknown): boolean {
  if (!(e instanceof Error) && !(typeof DOMException !== "undefined" && e instanceof DOMException)) return false;
  const err = e as DOMException;
  return err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED" || err.code === 22 || err.code === 1014;
}

// 書き込めなければ SongStorageError を投げる（書き込み前の一覧はそのまま残る）
function writeSongs(songs: SavedSong[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(songs));
  } catch (e) {
    console.error("ミュージックリストの保存に失敗:", e);
    throw new SongStorageError(isQuotaError(e), e);
  }
}

export function findSong(id: string | null): SavedSong | undefined {
  return id === null ? undefined : readSongs().find(song => song.id === id);
}

// 今の曲の内容（ネストしたオブジェクトも複製して、保存後の編集と切り離す）
function snapshot(): SongFields {
  const s = getState();
  const fields = {} as Record<string, unknown>;
  SONG_FIELDS.forEach(f => { fields[f] = s[f]; });
  return structuredClone(fields) as SongFields;
}

function defaultName(songs: SavedSong[]): string {
  const s = getState();
  const base = `${s.genre}・${s.mood}`;
  let n = 1;
  while (songs.some(song => song.name === `${base} #${n}`)) n++;
  return `${base} #${n}`;
}

// 今の曲を保存する。リストから開いた曲（AppState.songId）なら上書き、そうでなければ新しく追加する。
// 書き込めなければ SongStorageError を投げる（songId は変えない）
export function saveCurrentSong(): SavedSong {
  const songs = listSongs();
  const now   = Date.now();
  const index = songs.findIndex(song => song.id === getState().songId);

  let saved: SavedSong;
  if (index >= 0) {
    saved = { ...songs[index], ...snapshot(), updatedAt: now };
    songs[index] = saved;
  } else {
    saved = {
      ...snapshot(),
      id:        `song_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name:      defaultName(songs),
      createdAt: now,
      updatedAt: now,
    };
    songs.unshift(saved);
  }
  writeSongs(songs);
  setState({ songId: saved.id });
  markSongClean();
  console.log("ミュージックリストに保存:", saved.name);
  return saved;
}

export function renameSong(id: string, name: string): void {
  const trimmed = name.trim();
  if (!trimmed) return;
  writeSongs(listSongs().map(song => song.id === id ? { ...song, name: trimmed } : song));
}

export function toggleFavorite(id: string): void {
  writeSongs(listSongs().map(song => song.id === id ? { ...song, favorite: !song.favorite } : song));
}

export function deleteSong(id: string): void {
  writeSongs(listSongs().filter(song => song.id !== id));
  if (getState().songId === id) {
    setState({ songId: null });
    cleanSnapshot = null;  // リストから消したので、今の曲はどこにも保存されていない
  }
}

// ===== 保存していない変更 =====

// 最後に保存・読み込み・新規作成したときの曲の内容（比べるための JSON。AppState の値のコピーではない）。
// null = 基準がない（今の曲はどこにも保存されていない）
let cleanSnapshot: string | null = null;

// オブジェクトのキーを並べ替えた JSON（同じ内容ならキーの順が違っても同じ文字列にする）
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, (v as Record<string, unknown>)[k]]))
      : v);
}

// 比べる内容（モードは除く。シンプルモードからカスタムモードへ移っただけでは変更にしない）
function comparable(fields: SongFields): string {
  const { mode: _mode, ...rest } = fields;
  return stableJson(rest);
}

// 今の曲の内容（保存するときと同じ項目）
export function currentSongFields(): SongFields {
  return snapshot();
}

// 今の曲の内容を「保存済み」の基準にする（保存・読み込み・新規作成・起動のとき）
export function markSongClean(): void {
  cleanSnapshot = comparable(snapshot());
}

// ピアノロールで自分で作った内容（手入力のメロディ・オリジナルのドラム）があるか
export function hasHandmadeContent(fields: SongFields = snapshot()): boolean {
  const melody = fields.melodyMethod === "manual"
    && (fields.melodyNotes.length > 0 || fields.chorusMelodyNotes.length > 0);
  return melody || fields.drumPattern?.id === CUSTOM_DRUM_ID;
}

// 保存していない変更があるか（曲を読み込む・新規作成する・ウィンドウを閉じる前の確認に使う）。
// fields は比べる曲の内容（サンプルの試聴などで一時的に差し替えているときは元の内容を渡す）。
// シンプルモードの生成前は、選んだ雰囲気・ジャンルなどは失っても困らないので、ピアノロールで作った内容だけを守る
export function hasUnsavedChanges(fields: SongFields = snapshot()): boolean {
  const s = getState();
  if (s.mode === "simple" && !s.generated && !hasHandmadeContent(fields)) return false;
  return cleanSnapshot === null || comparable(fields) !== cleanSnapshot;
}

// 以前の Tone.js のコードの音色 → 同じ音の grow のプリセットの ID
const LEGACY_CHORD_PRESETS: Record<string, string> = {
  soft: "soft_pad", epiano: "epiano", strings: "strings", organ: "organ", square: "square", supersaw: "supersaw",
};

// 以前の Tone.js のメロディの音色 → 近い grow のプリセット（null = ジャンルの標準。MELODY_STANDARD）。
// auto（ジャンルに合わせる）と旧 grow（Tone.js 版の Toniq シンセ。"toniq"）はジャンルの標準にする。
// アシッドの grow のプリセットはベースのカテゴリでメロディには選べないので、ジャンルの標準にする
const LEGACY_MELODY_PRESETS: Record<string, string | null> = {
  auto: null, toniq: null, acid: null,
  soft: "soft_pad", lead: "lead", square: "chip_lead", pluck: "pluck", supersaw: "supersaw", epiano: "epiano", bell: "bell",
};

// 保存した grow の音作り（ベースなど）。足りないパートは初期値で補い、番号のプリセットは ID に読み替える
function growSoundsFromSaved(saved: unknown): SongFields["growSounds"] {
  const sounds = structuredClone(defaultState.growSounds);
  if (typeof saved !== "object" || saved === null) return sounds;
  (Object.keys(sounds) as (keyof typeof sounds)[]).forEach(part => {
    const s = (saved as Record<string, { preset?: unknown; params?: Record<string, number> | null }>)[part];
    if (!s) return;
    sounds[part] = { preset: presetIdFromSaved(s.preset, null), params: s.params ?? null };
  });
  return sounds;
}

// 保存した曲の内容を取り出す。あとから増えた項目（FX の種類・シグネチャーなど）は、古い曲では初期値で補う
function songFields(song: Partial<SongFields>): SongFields {
  const fields = {} as Record<string, unknown>;
  SONG_FIELDS.forEach(f => { fields[f] = song[f] ?? defaultState[f]; });
  const loaded = structuredClone(fields) as SongFields;
  // 以前の形式のアレンジ（編集したときだけブロックの並びを保存していた。null = ジャンルの標準）
  const legacy = (song as { arrangement?: Partial<Arrangement> | null }).arrangement;
  const legacyArrangement = !song.arrangeEdits && legacy ? legacy : null;
  // 定位（pans）のない曲は、フェーダーのカーブを変える前（値に比例。100 で 0dB）に保存した曲。
  // 同じ大きさで鳴るよう、保存した音量を今のカーブ（75 で 0dB）の値に読み替える（定位は pans と同時に入れた）
  const savedVolumes = (song.volumes ?? {}) as Record<string, number>;
  const volumes = song.pans
    ? savedVolumes
    : Object.fromEntries(Object.entries(savedVolumes).map(([part, v]) => [part, volumeFromLegacy(v)]));
  // メロディを以前の Tone.js の音色で鳴らしていた曲（そのときの growPreset / growParams は鳴っていなかったので使わない）
  const legacyMelody = (loaded.melodyInstrument as string) in LEGACY_MELODY_PRESETS;
  return {
    ...loaded,
    parts:       { ...defaultState.parts,   ...loaded.parts },
    volumes:     { ...defaultState.volumes, ...volumes },
    pans:        { ...defaultState.pans,    ...song.pans },
    // grow のプリセットは以前は番号で保存していた（今は ID）。番号なら ID に読み替える。
    // メロディの音色は grow だけ。以前の Tone.js の音色を選んでいた曲は、近い grow のプリセットで鳴らす
    melodyInstrument: "grow",
    growPreset:      legacyMelody
                     ? LEGACY_MELODY_PRESETS[loaded.melodyInstrument as string]
                     : presetIdFromSaved(loaded.growPreset, defaultState.growPreset),
    growParams:      legacyMelody ? null : loaded.growParams,
    // コードの音色は grow だけ。以前の Tone.js の音色を選んでいた曲は、同じ音の grow のプリセットで鳴らす
    chordInstrument: "grow",
    growChordPreset: LEGACY_CHORD_PRESETS[loaded.chordInstrument as string]
                     ?? presetIdFromSaved(loaded.growChordPreset, defaultState.growChordPreset),
    growSounds:      growSoundsFromSaved(loaded.growSounds),
    // 旧 grow（Tone.js 版の Toniq シンセ）の音作りの値 toniqSynth は読み捨てる（SONG_FIELDS にないので取り出さない）
    // 以前はアレンジをブロックの並び（arrangement）で保存していた。ジャンルの標準と比べて「変えた所」に読み替える
    // サビのメロディ（chorusMelodyNotes）の項目がない頃の曲は、サビでも Aメロのメロディが鳴っていた。同じに鳴るよう写す
    // （今はサビのメロディが空ならサビでは鳴らさない）
    chorusMelodyNotes: song.chorusMelodyNotes === undefined ? structuredClone(loaded.melodyNotes) : loaded.chorusMelodyNotes,
    arrangeEdits: legacyArrangement && loaded.chordPattern
      ? editsFromLegacy(legacyArrangement, loaded.genre, loaded.chordPattern.length_bars, loaded.bars, loaded.sections)
      : loaded.arrangeEdits,
  };
}

// 保存した曲を今の曲として読み込む（再生中なら呼び出し側で止めておく）
export function loadSong(id: string): boolean {
  const song = findSong(id);
  if (!song) return false;

  setState({
    ...songFields(song),
    songId:    song.id,
    generated: true,  // シンプルモードで開いたときは生成結果の画面を出す
    startBar:  0,
    loopRange: null,
  });
  applyAllVolumes();
  resetHistory();  // 別の曲の編集は元に戻せないようにする
  markSongClean();
  return true;
}

// ===== 曲ファイル（.toniq.json）の読み込み =====
// 以前の Toniq で書き出した曲ファイル（JSON）をミュージックリストに追加する。
// 曲ファイルへの書き出し（「曲ファイルに書き出す」「すべて書き出す」）は廃止した（読み込みは古いファイルのために残す）。
// 形式は { format: "toniq-song", version, exportedAt, songs: SavedSong[] }。version は書き出したときの形式で、
// 2：grow のプリセットを番号ではなく ID で保存する（1 の番号は読み込み時に ID へ読み替える）
// 3：アレンジを構成のプリセット（arrangePreset）と変えた所（arrangeEdits）で保存する
//    （2 までのブロックの並び arrangement は、読み込み時に songFields が変えた所に読み替える）
// 4：定位（pans）を足し、音量（volumes）をフェーダーの新しいカーブ（75 で 0dB）の値で保存する
//    （3 までの pans のない曲は、読み込み時に songFields が音量を読み替える）

const FILE_FORMAT  = "toniq-song";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// 曲として最低限の形になっているか（コード進行とドラムがないと鳴らせない）
function isSongLike(v: unknown): v is Partial<SavedSong> {
  if (!isObject(v)) return false;
  const chord = v.chordPattern, drum = v.drumPattern;
  return isObject(chord) && Array.isArray(chord.progression) && typeof chord.length_bars === "number"
      && isObject(drum)  && isObject(drum.tracks) && typeof drum.steps === "number"
      && typeof v.genre === "string" && typeof v.key === "string"
      && typeof v.bpm === "number" && Number.isFinite(v.bpm)
      && typeof v.bars === "number" && Number.isFinite(v.bars)
      && (v.melodyNotes === undefined || Array.isArray(v.melodyNotes));
}

export interface ImportResult {
  added:   number;
  skipped: number;  // 形が正しくなく読み込めなかった曲の数
}

// ファイルの中身（JSON の文字列）から曲をミュージックリストに追加する。
// 同じ曲を2回読み込んでも上書きはせず、別の曲として追加する
export function importSongFile(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("ファイルの形式が正しくありません（JSON として読めません）");
  }
  // Toniq の曲ファイル。念のため曲1つだけの JSON も受け付ける
  const items: unknown[] = isObject(data) && data.format === FILE_FORMAT && Array.isArray(data.songs)
    ? data.songs
    : isSongLike(data) ? [data] : [];
  if (items.length === 0) throw new Error("Toniq の曲ファイルではありません");

  const songs = listSongs();
  const now   = Date.now();
  let added = 0;
  items.forEach((item, i) => {
    if (!isSongLike(item)) return;
    // 鳴らすときに例外になる値（知らないキー・ディグリー、形の違うメロディなど）がないか確かめる。鳴らせない曲は飛ばす
    let fields: SongFields | null;
    try {
      fields = validateImportedSong(songFields(item));
    } catch (e) {
      console.warn("曲ファイルの曲を読み込めませんでした:", e);
      fields = null;
    }
    if (!fields) return;
    songs.unshift({
      ...fields,
      mode:      fields.mode === "simple" ? "simple" : "custom",
      bpm:       Math.max(20, Math.min(240, Math.round(fields.bpm))),
      bars:      Math.max(1, Math.min(256, Math.round(fields.bars))),
      id:        `song_${now.toString(36)}${i.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name:      typeof item.name === "string" && item.name.trim() ? item.name.trim().slice(0, 100) : defaultName(songs),
      favorite:  item.favorite === true,
      createdAt: typeof item.createdAt === "number" ? item.createdAt : now,
      updatedAt: now,  // 読み込んだ曲が一覧の先頭に来るようにする
    });
    added++;
  });
  if (added > 0) writeSongs(songs);
  return { added, skipped: items.length - added };
}

// 曲の内容を初期状態に戻して、未保存の新しい曲にする（モードはそのまま。再生中なら呼び出し側で止めておく）
export function newSong(): void {
  const fields = {} as Record<string, unknown>;
  SONG_FIELDS.forEach(f => { fields[f] = defaultState[f]; });
  setState({
    ...structuredClone(fields) as SongFields,
    mode:      getState().mode,
    songId:    null,
    generated: false,  // シンプルモードは設定画面に戻る
    startBar:  0,
    loopRange: null,
  });

  // カスタムモードはパターンがないと編集できないので、起動時と同じく初期のジャンル・雰囲気で決めておく
  const s = getState();
  const result = resolveSimpleMode(s.genre, s.mood);
  setState({
    bpm:          resolveTempoPreset(s.genre, s.tempoPreset as "ゆっくり" | "普通" | "速い", s.mood),
    chordPattern: result.chordPattern,
    chorusPattern: pickChorus(result.chordPattern, s.genre, s.mood),
    drumPattern:  result.drumPattern,
  });
  // メロディは空のまま（自動生成ボタンを押したときに初めて作る）
  applyAllVolumes();
  resetHistory();
  markSongClean();
}
