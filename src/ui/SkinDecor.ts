import { getState } from "../engine/AppState";
import * as Playback from "../engine/Playback";

// スキンの飾り（見た目は styles.css）。Theme.ts がスキンを当てるたびに syncSkinDecor() を呼ぶ。
// - 植物（plant）：画面の左右の端につるを置き、曲を再生した時間（この端末で累計。どの画面の再生・試聴・サンプルも数える）だけ伸ばす。
//   葉が茂り、花が咲く。育ち具合は localStorage の toniq.plantGrowth（秒）に残す（曲には保存しない）。PLANT_FULL_SECONDS でいっぱいに育つ。
// つるはすべての画面で見えるよう <body> に置き、パネルの後ろ（z-index: -1）に描く。クリックは素通りさせる。

const PLANT_KEY = "toniq.plantGrowth";
const PLANT_FULL_SECONDS = 20 * 60;  // 再生 20 分でいっぱいに育つ
const PLANT_SAVE_EVERY = 5;          // 再生中はこの秒数ごとに保存する

let layer: HTMLElement | null = null;
let loopId = 0;  // 再生中の requestAnimationFrame
let idleId = 0;  // 止まっている間の setTimeout

function loadGrowth(): number {
  try {
    const v = Number(localStorage.getItem(PLANT_KEY));
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch { return 0; }
}

function saveGrowth(seconds: number): void {
  try { localStorage.setItem(PLANT_KEY, String(Math.round(seconds))); } catch { /* 保存できなくても育ち方は表示する */ }
}

let growth = 0;        // 再生した時間の累計（秒）
let unsaved = 0;       // 保存していない分（秒）
let lastTime = 0;
let shownProgress = -1;

// 決まった形のつる（毎回同じ形になるよう、乱数ではなく決まった数で揺らす）。viewBox は 160×1000、下から上へ伸びる
function vinePath(phase: number): string {
  const pts: string[] = ["M 60 1010"];
  let y = 1010;
  let side = 1;
  for (let i = 0; y > 10; i++) {
    const step = 90 + 30 * Math.sin(i * 1.7 + phase);
    const x = 60 + side * (28 + 14 * Math.sin(i * 2.3 + phase));
    const ny = Math.max(0, y - step);
    pts.push(`C ${60 + side * 50} ${(y - step * 0.25).toFixed(0)}, ${(x + side * 10).toFixed(0)} ${(ny + step * 0.25).toFixed(0)}, ${x.toFixed(0)} ${ny.toFixed(0)}`);
    y = ny;
    side = -side;
  }
  return pts.join(" ");
}

const LEAF = '<path d="M0 0 C 6 -9, 20 -10, 26 0 C 20 10, 6 9, 0 0 Z"/><path class="plant-vein" d="M1 0 L 23 0"/>';
const FLOWER = '<circle cx="0" cy="-7" r="6"/><circle cx="6.7" cy="-2.2" r="6"/><circle cx="4.1" cy="5.7" r="6"/>'
  + '<circle cx="-4.1" cy="5.7" r="6"/><circle cx="-6.7" cy="-2.2" r="6"/><circle class="plant-flower-center" cx="0" cy="0" r="3.6"/>';

// 1本のつる（左右どちらか）。葉と花はあとで placeLeaves が並べる
function buildVine(side: "left" | "right", phase: number): string {
  return `<svg class="plant-vine plant-${side}" viewBox="0 0 160 1000" preserveAspectRatio="xMidYMax meet">`
    + `<path class="plant-stem" d="${vinePath(phase)}"/><g class="plant-leaves"></g></svg>`;
}

// つるの長さが決まってから、葉と花を並べる（data-at = つるの根元からの割合。伸びた所まで来たら開く）。
// 開く動きは .plant-grow の transform で付ける（SVG の要素には scale プロパティが効かないため、揺れの .plant-sway と入れ物を分ける）
function placeLeaves(svg: SVGSVGElement): void {
  const stem = svg.querySelector<SVGPathElement>(".plant-stem")!;
  const group = svg.querySelector(".plant-leaves")!;
  const length = stem.getTotalLength();
  stem.style.strokeDasharray = `${length}`;
  stem.dataset.length = String(length);
  const items: string[] = [];
  let side = 1;
  for (let d = 40; d < length - 10; d += 34) {
    const at = d / length;
    const p = stem.getPointAtLength(d);
    const q = stem.getPointAtLength(Math.min(length, d + 2));
    const angle = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
    const tilt = angle + side * 55;
    items.push(`<g class="plant-leaf" data-at="${at.toFixed(3)}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${tilt.toFixed(0)})"><g class="plant-grow"><g class="plant-sway" style="--d:${(-d / 37).toFixed(2)}s">${LEAF}</g></g></g>`);
    side = -side;
  }
  // 花：つるの途中と先に5つ（あとのほうほど遅く咲く）
  [0.28, 0.46, 0.63, 0.8, 0.97].forEach((at, i) => {
    const p = stem.getPointAtLength(length * at);
    items.push(`<g class="plant-flower plant-flower-${i % 3}" data-at="${(at + 0.03).toFixed(3)}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})"><g class="plant-grow"><g class="plant-bloom">${FLOWER}</g></g></g>`);
  });
  group.innerHTML = items.join("");
}

function buildPlant(): HTMLElement {
  const el = document.createElement("div");
  el.className = "skin-plant";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = buildVine("left", 0.4) + buildVine("right", 2.1);
  return el;
}

// 育ち具合（0〜1）をつる・葉・花に当てる。芽だけは最初から出しておく
function applyGrowth(el: HTMLElement): void {
  const progress = Math.max(0.04, Math.min(1, growth / PLANT_FULL_SECONDS));
  if (Math.abs(progress - shownProgress) < 0.0005) return;
  shownProgress = progress;
  el.querySelectorAll<SVGSVGElement>(".plant-vine").forEach(svg => {
    const stem = svg.querySelector<SVGPathElement>(".plant-stem");
    if (!stem) return;
    if (!stem.dataset.length) placeLeaves(svg);
    const length = Number(stem.dataset.length);
    stem.style.strokeDashoffset = `${length * (1 - progress)}`;
    svg.querySelectorAll<SVGGElement>("[data-at]").forEach(g => {
      g.classList.toggle("is-open", Number(g.dataset.at) <= progress);
    });
  });
}

function tick(now: number): void {
  loopId = 0;
  if (getState().skin !== "plant" || !layer) return;
  const dt = lastTime ? Math.min(0.5, (now - lastTime) / 1000) : 0;
  lastTime = now;
  const playing = Playback.isPlaying();
  if (playing) {
    growth += dt;
    unsaved += dt;
    if (unsaved >= PLANT_SAVE_EVERY) { saveGrowth(growth); unsaved = 0; }
  } else if (unsaved > 0) {
    saveGrowth(growth);  // 止めたら残りを保存する
    unsaved = 0;
  }
  applyGrowth(layer);
  // 止まっている間は育たないので、ときどき見に来るだけでよい（戻ったときに止まっていた間を数えないよう lastTime を消す）
  if (playing) loopId = requestAnimationFrame(tick);
  else idleId = window.setTimeout(() => { idleId = 0; lastTime = 0; loopId = requestAnimationFrame(tick); }, 500);
}

function stopLoop(): void {
  if (loopId) cancelAnimationFrame(loopId);
  if (idleId) clearTimeout(idleId);
  loopId = 0;
  idleId = 0;
}

// スキンに合わせて飾りを作る・消す（Theme.ts がスキンを当てるたびに呼ぶ）
export function syncSkinDecor(): void {
  const on = getState().skin === "plant";
  if (on && layer?.isConnected) return;
  stopLoop();
  if (unsaved > 0) { saveGrowth(growth); unsaved = 0; }
  layer?.remove();
  layer = null;
  if (!on) return;
  growth = loadGrowth();
  shownProgress = -1;
  lastTime = 0;
  layer = buildPlant();
  document.body.appendChild(layer);
  loopId = requestAnimationFrame(tick);
}
