import { getState, setState, Theme, ThemeMode, Skin } from "../engine/AppState";
import { syncSkinDecor } from "./SkinDecor";

// 画面の配色（ライト／ダーク／OS に合わせる）と、アプリ全体のスキン（デフォルト／フラット／ポップ／ゴールド／植物／オパール）の切り替え。
// どちらも曲データとは別に localStorage に保存する（配色が未保存か "system" なら OS の設定に合わせる）。
// 起動直後のちらつきを防ぐため、index.html の <head> でも同じキーを読んで先に data-theme / data-skin を付けている。
const STORAGE_KEY = "toniq.theme";
const SKIN_KEY    = "toniq.skin";

const darkQuery = window.matchMedia?.("(prefers-color-scheme: dark)");

function systemTheme(): Theme {
  return darkQuery?.matches ? "dark" : "light";
}

function resolveTheme(mode: ThemeMode): Theme {
  return mode === "system" ? systemTheme() : mode;
}

function loadThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* 保存領域が使えないときは OS の設定に合わせる */ }
  return "system";
}

// 旧名で保存されたスキン（plugin → flat）も読めるようにする。削除したスキン（studio / daw など）はデフォルトになる
const SKIN_ALIASES: Record<string, Skin> = {
  default: "default", flat: "flat", pop: "pop", gold: "gold", plant: "plant", opal: "opal",
  plugin:  "flat",
};

function loadSkin(): Skin {
  try {
    const saved = localStorage.getItem(SKIN_KEY);
    if (saved && SKIN_ALIASES[saved]) return SKIN_ALIASES[saved];
  } catch { /* 保存領域が使えないときはデフォルトのスキン */ }
  return "default";
}

const listeners = new Set<() => void>();

// 配色・スキンが変わったときに呼ぶ（設定画面の表示をそろえる）
export function onAppearanceChange(fn: () => void): void {
  listeners.add(fn);
}

// AppState.theme を <html data-theme> に反映する（配色は設定画面で選ぶ）
function applyTheme(): void {
  document.documentElement.dataset.theme = getState().theme;
  listeners.forEach(fn => fn());
}

// AppState.skin を <html data-skin> に反映する（スキンは設定画面で選ぶ）
function applySkin(): void {
  document.documentElement.dataset.skin = getState().skin;
  syncSkinDecor();
  listeners.forEach(fn => fn());
}

export function setThemeMode(themeMode: ThemeMode): void {
  setState({ themeMode, theme: resolveTheme(themeMode) });
  try { localStorage.setItem(STORAGE_KEY, themeMode); } catch { /* 保存できなくても表示は切り替える */ }
  applyTheme();
}

export function setSkin(skin: Skin): void {
  setState({ skin });
  try { localStorage.setItem(SKIN_KEY, skin); } catch { /* 保存できなくても表示は切り替える */ }
  applySkin();
}

export function initTheme(): void {
  const themeMode = loadThemeMode();
  setState({ themeMode, theme: resolveTheme(themeMode), skin: loadSkin() });
  applyTheme();
  applySkin();

  // 「OS に合わせる」のときは、OS の配色が変わったら追従する
  darkQuery?.addEventListener?.("change", () => {
    if (getState().themeMode !== "system") return;
    setState({ theme: systemTheme() });
    applyTheme();
  });
}
