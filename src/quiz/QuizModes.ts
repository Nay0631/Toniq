import { doremiCde, keyPosition, higherLower, earInterval, degreeSemitone, intervalNote, noteInterval } from "./modes/PitchModes";
import { majorMinorEar, chordNotesMode, chordEar, chordFormula, chordProgEar, scaleNotes, scaleFormula, relativeKey } from "./modes/ChordScaleModes";
import { bpmEar, meterEar, subdivisionEar, timingEar, eqEar } from "./modes/RhythmSoundModes";
import { toniqTerms, synthParamQuiz } from "./modes/TermModes";
import type { QuizCategory, QuizMode } from "./QuizCore";

// 音楽クイズの出題モード（初心者向け）。各モードは出題設定（モード内に保持）と問題の作り方を持つ。
// 型・共通データ・ヘルパーは QuizCore.ts、各カテゴリのモードは modes/ にある。モードを足すときは modes/ に作り、ここの QUIZ_CATEGORIES に加える

// 画面（QuizScreen.ts）が使う型・音名
export { NOTES, displayNote } from "./QuizCore";
export type { QuizMode, QuizSetting, Question, QuizAnswer, QuizCategory } from "./QuizCore";

// ===== カテゴリ（やさしい順。カテゴリの中もやさしい順） =====
// 見て答える問題を先、聴いて答える問題を後にし（2択の聴き取りは例外で前でよい）、前の問題の知識を使う問題を後に置く。
// カテゴリは、度数を学ぶ音の高さ → リズム・音響 → 度数を前提にするコード・スケールの順。用語は聴き取りのない別枠として最後に置く

export const QUIZ_CATEGORIES: QuizCategory[] = [
  { key: "pitch", label: "音の高さ",
    modes: [doremiCde, keyPosition, higherLower, degreeSemitone, noteInterval, intervalNote, earInterval] },
  { key: "rhythm_sound", label: "リズム・音響", modes: [bpmEar, meterEar, subdivisionEar, timingEar, eqEar] },
  { key: "chord_scale", label: "コード・スケール",
    modes: [majorMinorEar, chordNotesMode, scaleNotes, relativeKey, chordFormula, scaleFormula, chordEar, chordProgEar] },
  { key: "terms",        label: "用語",         modes: [toniqTerms, synthParamQuiz] },
];

export const QUIZ_MODES: QuizMode[] = QUIZ_CATEGORIES.flatMap(c => c.modes);
