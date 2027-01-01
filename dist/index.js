// Safelight Border v2.9.1
// A border around the photo, drawn inside the frame ("inside – fit"): the photo
// is scaled into the frame and the space around it becomes the border, so the
// photo keeps its size. Two processing stages, so the border shows in Develop,
// on thumbnails, in presets, in copy/paste and in every export:
//   safelight-border.fit    geometry: maps each frame point to the photo, and
//                           hands the photo / frame-line coverage on
//   safelight-border.paint  output-encode: paints the border and the line
// Controls follow the Framing module of darktable / Ansel.

const EXT = "safelight-border";
export const FIT_STAGE = `${EXT}.fit`;
export const PAINT_STAGE = `${EXT}.paint`;
const PANEL_ID = `${EXT}.panel`;

export const MODE_CONSTANT = 0; // equal border; the photo fills the window and is trimmed a little
export const MODE_WHOLE = 1;    // the whole photo shows; extra space goes where the position says

const K = {
  size: `${FIT_STAGE}.bSize`,
  mode: `${FIT_STAGE}.bMode`,
  offX: `${FIT_STAGE}.bOffX`,
  offY: `${FIT_STAGE}.bOffY`,
  line: `${FIT_STAGE}.bLine`,
  lineOff: `${FIT_STAGE}.bLineOff`,
  on: `${PAINT_STAGE}.bOn`,
  color: `${PAINT_STAGE}.bColor`,
  lineColor: `${PAINT_STAGE}.bLineColor`,
};
const ALL_KEYS = Object.values(K);

const DEFAULTS = {
  [K.size]: 0,
  [K.mode]: MODE_CONSTANT,
  [K.offX]: 0.5,
  [K.offY]: 0.5,
  [K.line]: 0,
  [K.lineOff]: 50,
  [K.on]: false,
  [K.color]: [1, 1, 1],
  [K.lineColor]: [0, 0, 0],
};

const POSITIONS = [
  { value: "0.5", label: "Center" },
  { value: "0.333333", label: "1/3" },
  { value: "0.375", label: "3/8" },
  { value: "0.625", label: "5/8" },
  { value: "0.666667", label: "2/3" },
];

// ── Layout maths (mirrors the GLSL below; used by the tests) ───────────────
// Frame coordinates f run 0..1 from the top left. aspect = frame width / height.
// Lengths are in frame-height units.
export function borderLayout({ aspect, size, mode, offX = 0.5, offY = 0.5 }) {
  const Ap = Math.max(aspect, 1e-4);
  const b = Math.min(Math.max(size, 0), 49) * 0.01 * Math.min(Ap, 1);
  const iw = Math.max(Ap - 2 * b, 1e-4);
  const ih = Math.max(1 - 2 * b, 1e-4);
  if (mode === MODE_WHOLE) {
    const k = Math.min(iw / Ap, ih);
    const w = { x: b + (iw - Ap * k) * offX, y: b + (ih - k) * offY, w: Ap * k, h: k };
    return { b, window: w, content: w };
  }
  const k = Math.max(iw / Ap, ih);
  return {
    b,
    window: { x: b, y: b, w: iw, h: ih },
    content: { x: b + (iw - Ap * k) * offX, y: b + (ih - k) * offY, w: Ap * k, h: k },
  };
}

export function mapPoint(layout, aspect, f) {
  const P = { x: f.x * aspect, y: f.y };
  const { window: w, content: c } = layout;
  return {
    q: { x: (P.x - c.x) / c.w, y: (P.y - c.y) / c.h },
    inside: P.x >= w.x && P.x <= w.x + w.w && P.y >= w.y && P.y <= w.y + w.h,
  };
}

export function lineBand(layout, lineSize, lineOffset) {
  const lw = Math.min(Math.max(lineSize, 0), 100) * 0.01 * layout.b;
  const t0 = Math.min(Math.max(lineOffset, 0), 100) * 0.01 * Math.max(layout.b - lw, 0);
  return { from: t0, to: t0 + lw };
}

// ── GLSL ───────────────────────────────────────────────────────────────────
// Geometry phase. srcUv arrives as the crop/transform's source position for
// this pixel, and viewUv is the pixel's place in the whole frame. The frame's
// pixel aspect comes from how srcUv moves across the frame. Border pixels keep
// an in-bounds srcUv (the paint stage covers them), so they still reach it.
export const FIT_GLSL = `
vec2 bF = viewUv;
vec2 bDsx = dFdx(srcUv);
vec2 bDsy = dFdy(srcUv);
float bDfx = dFdx(bF.x);
float bDfy = dFdy(bF.y);
vec2 bJx = abs(bDfx) > 1e-9 ? bDsx / bDfx : vec2(1.0, 0.0);
vec2 bJy = abs(bDfy) > 1e-9 ? bDsy / bDfy : vec2(0.0, 1.0);
float bA = max(uImageAspect, 1e-4);
float bLx = length(vec2(bJx.x * bA, bJx.y));
float bLy = length(vec2(bJy.x * bA, bJy.y));
float bAp = bLy > 1e-9 ? max(bLx / bLy, 1e-4) : 1.0;
vec2 bP = vec2(bF.x * bAp, bF.y);
float bAa = max(abs(bDfx) * bAp, abs(bDfy));
float bB = clamp(bSize, 0.0, 49.0) * 0.01 * min(bAp, 1.0);
vec2 bInner = max(vec2(bAp - 2.0 * bB, 1.0 - 2.0 * bB), vec2(1e-4));
vec2 bOff = clamp(vec2(bOffX, bOffY), 0.0, 1.0);
vec2 bWinO;
vec2 bWinS;
vec2 bConO;
vec2 bConS;
if (bMode > 0.5) {
  float bK = min(bInner.x / bAp, bInner.y);
  bWinS = vec2(bAp * bK, bK);
  bWinO = vec2(bB) + (bInner - bWinS) * bOff;
  bConO = bWinO;
  bConS = bWinS;
} else {
  float bK = max(bInner.x / bAp, bInner.y);
  bWinO = vec2(bB);
  bWinS = bInner;
  bConS = vec2(bAp * bK, bK);
  bConO = vec2(bB) + (bInner - bConS) * bOff;
}
vec2 bQ = (bP - bConO) / bConS;
vec2 bD = max(bWinO - bP, bP - (bWinO + bWinS));
float bDist = max(bD.x, bD.y);
float bPhoto = 1.0 - smoothstep(-0.5 * bAa, 0.5 * bAa, bDist);
float bLw = clamp(bLine, 0.0, 100.0) * 0.01 * bB;
float bT0 = clamp(bLineOff, 0.0, 100.0) * 0.01 * max(bB - bLw, 0.0);
float bLineCov = bLw > 0.0
  ? smoothstep(bT0 - 0.5 * bAa, bT0 + 0.5 * bAa, bDist) - smoothstep(bT0 + bLw - 0.5 * bAa, bT0 + bLw + 0.5 * bAa, bDist)
  : 0.0;
vec2 bQc = clamp(bQ, vec2(0.0005), vec2(0.9995));
vec2 bNew = srcUv + bJx * (bQc.x - bF.x) + bJy * (bQc.y - bF.y);
srcUv = bPhoto < 0.002 ? clamp(bNew, vec2(0.0005), vec2(0.9995)) : bNew;
`;

// Output-encode phase: c is the display-encoded colour, so the border and line
// colours land exactly as picked.
export const PAINT_GLSL = `
vec3 bEdge = mix(bColor, bLineColor, clamp(isv_slborder_line, 0.0, 1.0));
c = mix(bEdge, c, clamp(isv_slborder_photo, 0.0, 1.0));
`;

export const FIT_STAGE_DEF = {
  id: FIT_STAGE,
  name: "Border (fit)",
  phase: "geometry",
  priority: 1,
  glsl: FIT_GLSL,
  uniforms: [
    { key: "bSize", glslType: "float", default: 0, range: { min: 0, max: 49, step: 0.1 }, label: "Border size", display: { unit: "%" } },
    { key: "bMode", glslType: "float", default: MODE_CONSTANT, range: { min: 0, max: 1, step: 1 }, label: "Aspect" },
    { key: "bOffX", glslType: "float", default: 0.5, range: { min: 0, max: 1, step: 0.01 }, label: "Horizontal offset" },
    { key: "bOffY", glslType: "float", default: 0.5, range: { min: 0, max: 1, step: 0.01 }, label: "Vertical offset" },
    { key: "bLine", glslType: "float", default: 0, range: { min: 0, max: 100, step: 0.5 }, label: "Frame line size", display: { unit: "%" } },
    { key: "bLineOff", glslType: "float", default: 50, range: { min: 0, max: 100, step: 0.5 }, label: "Frame line offset", display: { unit: "%" } },
  ],
  produces: [
    { name: "slborder_photo", glslType: "float", producer: "bPhoto" },
    { name: "slborder_line", glslType: "float", producer: "bLineCov" },
  ],
  dormantWhen: { bSize: 0 },
};

export const PAINT_STAGE_DEF = {
  id: PAINT_STAGE,
  name: "Border (paint)",
  phase: "output-encode",
  priority: 900,
  glsl: PAINT_GLSL,
  uniforms: [
    { key: "bOn", glslType: "bool", default: false, label: "Border" },
    { key: "bColor", glslType: "vec3", default: [1, 1, 1], label: "Border colour" },
    { key: "bLineColor", glslType: "vec3", default: [0, 0, 0], label: "Frame line colour" },
  ],
  consumes: ["slborder_photo", "slborder_line"],
  dormantWhen: { bOn: false },
};

// ── Templates ──────────────────────────────────────────────────────────────
// A template is a named set of border settings, kept in this browser profile.
const TEMPLATES_KEY = "safelight-border-v2-templates";
const TEMPLATE_FIELDS = ["size", "mode", "offX", "offY", "line", "lineOff", "color", "lineColor"];

export const STARTER_TEMPLATES = [
  { id: "white-thin", name: "White, thin", size: 3, mode: MODE_CONSTANT, offX: 0.5, offY: 0.5, line: 0, lineOff: 50, color: [1, 1, 1], lineColor: [0, 0, 0] },
  { id: "white-wide", name: "White, wide", size: 8, mode: MODE_CONSTANT, offX: 0.5, offY: 0.5, line: 0, lineOff: 50, color: [1, 1, 1], lineColor: [0, 0, 0] },
  { id: "black-thin", name: "Black, thin", size: 3, mode: MODE_CONSTANT, offX: 0.5, offY: 0.5, line: 0, lineOff: 50, color: [0, 0, 0], lineColor: [1, 1, 1] },
  { id: "white-line", name: "White with black line", size: 8, mode: MODE_CONSTANT, offX: 0.5, offY: 0.5, line: 8, lineOff: 30, color: [1, 1, 1], lineColor: [0, 0, 0] },
  { id: "gallery-whole", name: "Whole photo, white", size: 6, mode: MODE_WHOLE, offX: 0.5, offY: 0.4, line: 0, lineOff: 50, color: [1, 1, 1], lineColor: [0, 0, 0] },
];

export function templateFromBag(bag, name, id) {
  const t = { id: id || String(Date.now()), name };
  for (const f of TEMPLATE_FIELDS) {
    const v = bag && bag[K[f]] !== undefined ? bag[K[f]] : DEFAULTS[K[f]];
    t[f] = Array.isArray(v) ? v.slice(0, 3).map(Number) : Number(v);
  }
  return t;
}

export function templateToPatch(t) {
  const patch = {};
  for (const f of TEMPLATE_FIELDS) {
    const v = t[f] !== undefined ? t[f] : DEFAULTS[K[f]];
    patch[K[f]] = Array.isArray(v) ? v.slice(0, 3).map(Number) : Number(v);
  }
  patch[K.on] = Number(patch[K.size]) > 0;
  return patch;
}

// Words after `border set`: size=3 mode=whole color=#ffffff
const BORDER_SET_KEYS = {
  size: "size", mode: "mode", line: "line", lineoff: "lineOff",
  color: "color", colour: "color", linecolor: "lineColor", linecolour: "lineColor",
  x: "offX", y: "offY", offx: "offX", offy: "offY",
};

export function parseBorderSettings(words) {
  const fields = {};
  for (const w of words) {
    const eq = String(w).indexOf("=");
    if (eq <= 0) return { error: `"${w}" is not a setting. Use size=3.` };
    const rawKey = w.slice(0, eq);
    const field = BORDER_SET_KEYS[rawKey.toLowerCase()];
    if (!field) return { error: `Unknown setting "${rawKey}". Use size, mode, line, lineoff, color, linecolor, x, y.` };
    const val = w.slice(eq + 1);
    if (field === "mode") {
      const m = val.toLowerCase();
      if (m === "whole" || m === "1") fields.mode = MODE_WHOLE;
      else if (m === "constant" || m === "0") fields.mode = MODE_CONSTANT;
      else return { error: `mode is constant or whole, not "${val}".` };
    } else if (field === "color" || field === "lineColor") {
      if (!/^#?[0-9a-f]{6}$/i.test(val)) return { error: `${rawKey} is a colour like #ffffff.` };
      fields[field] = hexToRgb(val);
    } else {
      const n = Number(val);
      if (!Number.isFinite(n)) return { error: `${rawKey} needs a number.` };
      fields[field] = n;
    }
  }
  return { fields };
}

export function borderPatchFromSettings(fields) {
  const t = {};
  for (const f of TEMPLATE_FIELDS) {
    const base = DEFAULTS[K[f]];
    t[f] = fields[f] !== undefined ? fields[f] : (Array.isArray(base) ? base.slice() : base);
  }
  return templateToPatch(t);
}

export function templateMatches(t, bag) {
  const cur = templateFromBag(bag, "", "");
  return TEMPLATE_FIELDS.every((f) => {
    const a = cur[f], b = t[f] !== undefined ? t[f] : DEFAULTS[K[f]];
    if (Array.isArray(a)) return a.every((x, i) => Math.abs(x - Number(b[i])) < 0.002);
    return Math.abs(a - Number(b)) < 0.0005;
  });
}

export function loadTemplates() {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY);
    if (raw) {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) return list.filter((t) => t && t.id && t.name);
    }
  } catch (e) {}
  return STARTER_TEMPLATES.map((t) => ({ ...t }));
}

export function saveTemplates(list) {
  try { localStorage.setItem(TEMPLATES_KEY, JSON.stringify(list)); } catch (e) {}
}

// The default template is marked with a star and is what "Add border" applies.
const DEFAULT_TEMPLATE_KEY = "safelight-border-v2-default-template";

export function defaultTemplate(list, id) {
  return (Array.isArray(list) ? list : []).find((t) => t && t.id === id);
}

export function loadDefaultId() {
  try { return localStorage.getItem(DEFAULT_TEMPLATE_KEY) || ""; } catch (e) { return ""; }
}

// Built-in templates can be deleted (Reset templates brings them back) but not renamed.
export function isBuiltInTemplate(t) {
  return !!t && STARTER_TEMPLATES.some((x) => x.id === t.id);
}

export function renameTemplate(list, id, name) {
  const n = String(name || "").trim();
  if (!n) return list;
  return list.map((t) => (t.id === id && !isBuiltInTemplate(t) ? { ...t, name: n } : t));
}

// Back to the built-in templates: your own are removed and the default mark is cleared.
export function resetTemplates() {
  const list = STARTER_TEMPLATES.map((t) => ({ ...t, color: [...t.color], lineColor: [...t.lineColor] }));
  saveTemplates(list);
  saveDefaultId("");
  return list;
}

export function saveDefaultId(id) {
  try {
    if (id) localStorage.setItem(DEFAULT_TEMPLATE_KEY, id);
    else localStorage.removeItem(DEFAULT_TEMPLATE_KEY);
  } catch (e) {}
}

// Library: a border step appended to a photo's stored edit, the way core's
// Paste settings does it. Cut at the cursor, seed "Original" for a photo never
// edited, then add one step with the border keys merged over the bag.
export function appendBorderStep(editState, photoId, patch, label, fresh, now = Date.now()) {
  const stack0 = editState && Array.isArray(editState.stack) ? editState.stack : [];
  const ci = editState ? editState.currentIndex : -1;
  const cursor = Number.isInteger(ci) && ci >= 0 && ci < stack0.length ? ci : stack0.length - 1;
  const stack = stack0.slice(0, cursor + 1);
  if (stack.length === 0) stack.push({ timestamp: now, label: "Original", params: fresh(), paramBag: {} });
  const top = stack[stack.length - 1];
  stack.push({ timestamp: now, label, params: top.params, paramBag: { ...(top.paramBag || {}), ...patch } });
  return { photoId, stack, currentIndex: stack.length - 1 };
}

// The extension bag of the step a stored edit stands on, or {} for none.
export function bagAtCursor(editState) {
  const stack = editState && Array.isArray(editState.stack) ? editState.stack : [];
  if (stack.length === 0) return {};
  const ci = editState.currentIndex;
  const i = Number.isInteger(ci) && ci >= 0 && ci < stack.length ? ci : stack.length - 1;
  return (stack[i] && stack[i].paramBag) || {};
}

// False when the bag has no border; otherwise the matching template's name
// (or null when the settings match none).
export function borderInfo(bag, templates) {
  const size = bag ? Number(bag[K.size]) : 0;
  if (!(size > 0)) return false;
  const t = (templates || []).find((x) => templateMatches(x, bag));
  return { name: t ? t.name : null };
}

export const BORDER_OFF_PATCH = { [K.size]: 0, [K.on]: false };

// ── Colour helpers ─────────────────────────────────────────────────────────
export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex(rgb) {
  const v = Array.isArray(rgb) ? rgb : [1, 1, 1];
  return "#" + v.slice(0, 3)
    .map((x) => Math.round(Math.min(Math.max(Number(x) || 0, 0), 1) * 255).toString(16).padStart(2, "0"))
    .join("");
}

// ColourField talks HSL; the border bag keeps RGB 0..1.
export function rgbToHsl(rgb) {
  const v = Array.isArray(rgb) ? rgb : [1, 1, 1];
  const r = Math.min(Math.max(Number(v[0]) || 0, 0), 1);
  const g = Math.min(Math.max(Number(v[1]) || 0, 0), 1);
  const b = Math.min(Math.max(Number(v[2]) || 0, 0), 1);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { hue: 0, saturation: 0, lightness: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return { hue: h * 360, saturation: s * 100, lightness: l * 100 };
}

export function hslToRgb(hue, saturation, lightness) {
  const h = (((Number(hue) || 0) % 360) + 360) % 360 / 360;
  const s = Math.min(Math.max((Number(saturation) || 0) / 100, 0), 1);
  const l = Math.min(Math.max((Number(lightness) || 0) / 100, 0), 1);
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)];
}

export function isBorderOffPatch(patch) {
  return !!(patch && patch[K.on] === false && !(Number(patch[K.size]) > 0));
}

// ── Extension ──────────────────────────────────────────────────────────────
export function activate(api) {
  const React = api.react;
  const { useState, useEffect } = React;
  const h = React.createElement;
  const ui = api.ui || {};
  const comps = api.components || {};
  const dev = api.develop || {};
  const useDevelopStore = api.stores?.useDevelopStore;
  const useUIStore = api.stores?.useUIStore;
  const useCatalogStore = api.stores?.useCatalogStore;
  const catalogApi = api.catalog || {};
  const EN_ONE = {
    "Done: {count} photos": "Done: {count} photo",
    "Remove the border from the {count} selected photos that have one": "Remove the border from the {count} selected photo that has one",
    "Apply to {count} photos": "Apply to {count} photo",
    "{count} of {total} selected photos have a border ({names})": "{count} of {total} selected has a border ({names})",
    "None of the {count} selected photos has a border": "The selected photo has no border",
  };
  function fillText(message, vars) {
    const text = vars && vars.count === 1 && EN_ONE[message] ? EN_ONE[message] : message;
    return String(text || "").replace(/\{([A-Za-z0-9_]+)\}/g, (all, key) => (
      vars && vars[key] != null ? String(vars[key]) : all
    ));
  }
  function i18nApi() {
    try { return api.i18n || null; } catch { return null; }
  }
  function withEnglish(translate) {
    return (message, vars) => {
      const out = translate ? translate(message, vars) : null;
      if (out == null || (EN_ONE[message] && out === String(message).replace(/\{([A-Za-z0-9_]+)\}/g, (all, key) => (
        vars && vars[key] != null ? String(vars[key]) : all)))) return fillText(message, vars);
      return out;
    };
  }
  const i18nHost = i18nApi();
  const tr = withEnglish(i18nHost && typeof i18nHost.t === "function" ? i18nHost.t : null);
  const wrapped = new WeakMap();
  function useTr() {
    if (!i18nHost || typeof i18nHost.useT !== "function") return tr;
    const host = i18nHost.useT();
    if (!wrapped.has(host)) wrapped.set(host, withEnglish(host));
    return wrapped.get(host);
  }
  function shownTemplateName(trFn, template) {
    if (!template) return "";
    return isBuiltInTemplate(template) ? trFn(template.name) : template.name;
  }
  // Which photos carry a border, for the panel header and the Library panel.
  // Filled lazily from each photo's stored edit and kept fresh by its edit time.
  const createStore = api.stores?.create;
  const useBorderMap = typeof createStore === "function" ? createStore(() => ({ map: {} })) : null;
  const setBorder = (id, info) => {
    if (!useBorderMap || !id) return;
    const prev = useBorderMap.getState().map[id];
    if (JSON.stringify(prev) === JSON.stringify(info)) return;
    useBorderMap.setState((st) => ({ map: { ...st.map, [id]: info } }));
  };
  async function refreshBorder(id) {
    if (typeof catalogApi.getEditState !== "function") return;
    try {
      setBorder(id, borderInfo(bagAtCursor(await catalogApi.getEditState(id)), loadTemplates()));
    } catch (e) {}
  }
  // The photo open in Develop follows its live bag.
  useDevelopStore?.subscribe?.((st, prev) => {
    if (!st || !st.photoId) return;
    if (prev && st.paramBag === prev.paramBag && st.photoId === prev.photoId) return;
    setBorder(st.photoId, borderInfo(st.paramBag, loadTemplates()));
  });

  // Process version for a photo that was never edited (core's current one).
  const FRESH_PROCESS_VERSION = 2;

  api.registerProcessingStage(FIT_STAGE_DEF);
  api.registerProcessingStage(PAINT_STAGE_DEF);

  const store = () => useDevelopStore?.getState?.();
  const readBag = (bag, key) => (bag && bag[key] !== undefined ? bag[key] : DEFAULTS[key]);

  function write(patch) {
    const s = store();
    if (!s) return;
    const next = { ...patch };
    if (K.size in next) next[K.on] = Number(next[K.size]) > 0;
    if (typeof s.setDynParams === "function") s.setDynParams(next);
    else for (const [k, v] of Object.entries(next)) s.setDynParam(k, v);
  }
  function commit(label) {
    store()?.commitEdit?.(label);
  }

  function useBag() {
    return useDevelopStore ? useDevelopStore((s) => s.paramBag) : {};
  }

  function SliderRow({ label, keyName, min, max, step, def, suffix }) {
    const tr = useTr();
    const bag = useBag();
    const value = Number(readBag(bag, keyName));
    if (comps.Slider) {
      return h(comps.Slider, {
        label: tr(label), value, min, max, step, defaultValue: def,
        onChange: (v) => write({ [keyName]: v }),
        onCommit: () => commit(label),
      });
    }
    return h("label", { style: { display: "block", fontSize: 12 } },
      `${tr(label)}: ${value}${suffix || ""}`,
      h("input", {
        type: "range", min, max, step, value, style: { width: "100%" },
        onChange: (e) => write({ [keyName]: Number(e.target.value) }),
        onMouseUp: () => commit(label),
      }));
  }

  function SelectRow({ label, value, options, onChange }) {
    const tr = useTr();
    const shown = options.map((o) => ({ ...o, label: tr(o.label) }));
    const row = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 26 };
    const control = ui.Select
      ? h(ui.Select, { value, onChange, options: shown, ariaLabel: tr(label) })
      : h("select", { value, onChange: (e) => onChange(e.target.value) },
          shown.map((o) => h("option", { key: o.value, value: o.value }, o.label)));
    return h("div", { style: row },
      h("span", { style: { fontSize: 12, flex: "0 0 auto" } }, tr(label)),
      h("div", { style: { flex: "0 1 60%" } }, control));
  }

  function PositionRow({ label, keyName }) {
    const bag = useBag();
    const v = Number(readBag(bag, keyName));
    const match = POSITIONS.find((p) => Math.abs(Number(p.value) - v) < 0.002);
    const options = match ? POSITIONS : [...POSITIONS, { value: "custom", label: "Custom" }];
    return h(SelectRow, {
      label, value: match ? match.value : "custom", options,
      onChange: (val) => {
        if (val === "custom") return;
        write({ [keyName]: Number(val) });
        commit(label);
      },
    });
  }

  function ColorRow({ label, keyName }) {
    const tr = useTr();
    const bag = useBag();
    const rgb = readBag(bag, keyName);
    const ColourField = ui.ColourField;
    if (ColourField) {
      const hsl = rgbToHsl(rgb);
      return h(ColourField, {
        label: tr(label),
        hue: hsl.hue,
        saturation: hsl.saturation,
        lightness: hsl.lightness,
        pick: { paramBag: { [K.on]: false } },
        onChange: (c) => write({
          [keyName]: hslToRgb(c.hue, c.saturation, c.lightness),
        }),
        onCommit: () => commit(label),
      });
    }

    const hex = rgbToHex(rgb);
    const [picking, setPicking] = useState(false);
    useEffect(() => () => { if (picking) dev.setPickDrag?.(null); }, [picking]);

    const pick = () => {
      if (typeof dev.setPickDrag !== "function") return;
      if (picking) { dev.setPickDrag(null); setPicking(false); return; }
      setPicking(true);
      dev.setPickDrag({
        onDown: (sample) => {
          write({ [keyName]: [sample[0], sample[1], sample[2]] });
          commit(label);
          dev.setPickDrag(null);
          setPicking(false);
        },
      });
    };

    const row = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, minHeight: 28 };
    const swatch = {
      width: 44, height: 22, padding: 0, border: "1px solid var(--color-border)",
      borderRadius: 4, background: "none", cursor: "pointer",
    };
    const btn = {
      width: 26, height: 22, display: "inline-flex", alignItems: "center", justifyContent: "center",
      border: "1px solid var(--color-border)", borderRadius: 4, cursor: "pointer",
      background: picking ? "var(--color-accent)" : "transparent",
      color: picking ? "var(--color-on-accent, #fff)" : "inherit",
    };
    return h("div", { style: row },
      h("span", { style: { fontSize: 12 } }, tr(label)),
      h("div", { style: { display: "flex", gap: 6, alignItems: "center" } },
        h("input", {
          type: "color", value: hex, style: swatch, "aria-label": tr(label),
          onChange: (e) => write({ [keyName]: hexToRgb(e.target.value) }),
          onBlur: () => commit(label),
        }),
        typeof dev.setPickDrag === "function"
          ? h("button", { type: "button", style: btn, title: tr("Pick a colour from the photo"), onClick: pick },
              comps.PickerIcon ? h(comps.PickerIcon, { size: 12 }) : "⌖")
          : null));
  }

  function TemplateRow() {
    const tr = useTr();
    const bag = useBag();
    const [list, setList] = useState(loadTemplates);
    const [defId, setDefId] = useState(loadDefaultId);
    const [naming, setNaming] = useState(false);
    const [confirmReset, setConfirmReset] = useState(false);
    const [renaming, setRenaming] = useState(false);
    const [name, setName] = useState("");
    const current = list.find((t) => templateMatches(t, bag));
    const def = defaultTemplate(list, defId);
    const borderOff = !(Number(readBag(bag, K.size)) > 0);

    const apply = (t) => {
      if (!t) return;
      write(templateToPatch(t));
      commit(`Border template: ${t.name}`);
    };
    const update = (next) => { setList(next); saveTemplates(next); };
    const setDefault = (id) => { setDefId(id); saveDefaultId(id); };
    const saveNew = () => {
      const n = name.trim();
      if (!n) return;
      if (renaming && current) update(renameTemplate(list, current.id, n));
      else update([...list, templateFromBag(store()?.paramBag, n)]);
      setNaming(false);
      setRenaming(false);
      setName("");
    };
    const cancelName = () => { setNaming(false); setRenaming(false); };
    const remove = () => {
      if (!current) return;
      if (current.id === defId) setDefault("");
      update(list.filter((t) => t.id !== current.id));
    };

    const small = {
      fontSize: 11, padding: "3px 8px", borderRadius: 4, cursor: "pointer",
      border: "1px solid var(--color-border)", background: "transparent", color: "inherit",
    };
    const chip = (active) => ({
      fontSize: 11, lineHeight: "16px", padding: "2px 10px", borderRadius: 999, cursor: "pointer",
      whiteSpace: "nowrap",
      border: `1px solid ${active ? "var(--color-accent)" : "var(--color-border)"}`,
      background: active ? "var(--color-accent)" : "transparent",
      color: active ? "var(--color-on-accent, #fff)" : "inherit",
    });

    const chips = h("div", { style: { display: "flex", flexWrap: "wrap", gap: 6 } },
      list.map((t) => {
        const active = !!current && current.id === t.id;
        const isDef = t.id === defId;
        const shown = shownTemplateName(tr, t);
        return h("button", {
          key: t.id, type: "button", style: chip(active), onClick: () => apply(t),
          title: isDef ? tr("{name} (default)", { name: shown }) : shown, "aria-pressed": active,
        }, isDef ? `★ ${shown}` : shown);
      }),
      current ? null : h("span", { style: { ...chip(true), cursor: "default", opacity: 0.6 } }, tr("Custom")));

    const actions = naming
      ? h("div", { style: { display: "flex", gap: 6 } },
          h("input", {
            autoFocus: true, value: name, placeholder: renaming ? tr("New name") : tr("Template name"),
            onChange: (e) => setName(e.target.value),
            onKeyDown: (e) => { if (e.key === "Enter") saveNew(); if (e.key === "Escape") cancelName(); },
            style: { flex: 1, fontSize: 12, padding: "3px 6px", borderRadius: 4,
                     border: "1px solid var(--color-border)", background: "var(--color-surface-0)", color: "inherit" },
          }),
          h("button", { type: "button", style: small, onClick: saveNew }, renaming ? tr("Rename") : tr("Save")),
          h("button", { type: "button", style: small, onClick: cancelName }, tr("Cancel")))
      : h("div", { style: { display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end" } },
          borderOff && def
            ? h("button", { type: "button", style: { ...small, borderColor: "var(--color-accent)" },
                onClick: () => apply(def), title: tr("Apply \"{name}\"", { name: shownTemplateName(tr, def) }) },
                tr("Add border (★ {name})", { name: shownTemplateName(tr, def) }))
            : null,
          current
            ? h("button", {
                type: "button", style: small,
                onClick: () => setDefault(current.id === defId ? "" : current.id),
                title: current.id === defId ? tr("Remove the default mark") : tr("Use \"{name}\" as default", { name: shownTemplateName(tr, current) }),
              }, current.id === defId ? tr("★ Default") : tr("☆ Set as default"))
            : null,
          current && !isBuiltInTemplate(current)
            ? h("button", {
                type: "button", style: small, title: tr("Rename \"{name}\"", { name: current.name }),
                onClick: () => { setName(current.name); setRenaming(true); setNaming(true); },
              }, tr("Rename"))
            : null,
          h("button", { type: "button", style: small, onClick: () => { setName(""); setRenaming(false); setNaming(true); } }, tr("Save as template")),
          current
            ? h("button", { type: "button", style: small, onClick: remove, title: tr("Delete \"{name}\"", { name: shownTemplateName(tr, current) }) }, tr("Delete"))
            : null);

    const doReset = () => {
      setList(resetTemplates());
      setDefId("");
      setConfirmReset(false);
    };
    const linkBtn = {
      fontSize: 11, padding: 0, border: "none", background: "none", cursor: "pointer",
      color: "var(--color-text-muted)", textDecoration: "underline",
    };
    const header = h("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between" } },
      h("span", { style: { fontSize: 12 } }, tr("Templates")),
      confirmReset ? null : h("button", {
        type: "button", style: linkBtn, onClick: () => setConfirmReset(true),
        title: tr("Back to the built-in templates"),
      }, tr("Reset templates")));
    const confirmRow = confirmReset
      ? h("div", { style: { display: "flex", flexDirection: "column", gap: 6, padding: 6, borderRadius: 4,
                            border: "1px solid var(--color-border)" } },
          h("span", { style: { fontSize: 11 } },
            tr("Back to the built-in templates? Your own templates and the default mark are removed. Borders on photos stay as they are.")),
          h("div", { style: { display: "flex", gap: 6, justifyContent: "flex-end" } },
            h("button", { type: "button", style: small, onClick: () => setConfirmReset(false) }, tr("Cancel")),
            h("button", { type: "button", style: { ...small, borderColor: "var(--color-accent)" }, onClick: doReset }, tr("Reset"))))
      : null;

    return h("div", { style: { display: "flex", flexDirection: "column", gap: 6, marginBottom: 4 } },
      header,
      confirmRow,
      chips,
      actions);
  }

  // Library: the panel works on the selected photos, never on the photo that
  // happens to be open in Develop.
  async function applyToSelection(ids, patch, label, onProgress) {
    const photos = new Map((useCatalogStore?.getState?.().photos || []).map((p) => [p.id, p]));
    const norm = api.develop?.normalizeParams;
    const templates = loadTemplates();
    const removing = isBorderOffPatch(patch);
    let done = 0;
    let skipped = 0;
    const failed = [];
    for (const id of ids) {
      // A photo that isn't in the loaded list (another folder, a hidden stack
      // member) still gets its border; only the as-shot white balance of a
      // never-edited photo falls back to daylight.
      const photo = photos.get(id);
      const asShot = photo?.exif?.colorTemperature ?? 6500;
      const fresh = () => {
        const base = { temperature: asShot, processVersion: FRESH_PROCESS_VERSION };
        return typeof norm === "function" ? norm(base) : base;
      };
      try {
        const existing = await catalogApi.getEditState(id);
        // No border = no action. Do not write an empty "Remove border" step.
        if (removing && !borderInfo(bagAtCursor(existing), templates)) {
          skipped++;
          onProgress?.(done + failed.length + skipped);
          continue;
        }
        await catalogApi.putEditState(appendBorderStep(existing, id, patch, label, fresh));
        catalogApi.requestThumbnail?.(id);
        setBorder(id, borderInfo(patch[K.size] > 0 ? patch : {}, templates));
        done++;
      } catch (e) {
        console.warn(`[safelight-border] could not write photo ${id}:`, e);
        failed.push(id);
      }
      onProgress?.(done + failed.length + skipped);
    }
    return { done, failed: failed.length, skipped };
  }

  function findTemplate(name) {
    const list = loadTemplates();
    const q = String(name || "").trim().toLowerCase();
    if (!q) return defaultTemplate(list, loadDefaultId()) || null;
    return list.find((t) => String(t.name).toLowerCase() === q)
      || list.find((t) => String(t.id).toLowerCase() === q)
      || null;
  }

  function photoLabel(photo) {
    return photo?.filename || photo?.name || photo?.id || "photo";
  }

  async function exportAfter(ctx, photos) {
    const exp = api.export;
    if (!exp || typeof exp.exportPhotos !== "function" || typeof exp.getDefaultSettings !== "function") {
      ctx.print("This Safelight can't export from the terminal.");
      return;
    }
    let settings = exp.getDefaultSettings();
    let destDir;
    if (photos.length > 1) {
      if (!api.project || typeof api.project.pickDirectory !== "function") {
        ctx.print("This Safelight can't choose a folder from the terminal.");
        return;
      }
      destDir = await api.project.pickDirectory("safelight-export");
      if (!destDir) {
        ctx.print("Export cancelled.");
        return;
      }
      settings = { ...settings, delivery: "folder", bundle: false };
    }
    const line = typeof ctx.progress === "function" ? ctx.progress("Exporting") : null;
    try {
      const result = await exp.exportPhotos(photos, settings, (p) => {
        const done = p?.done ?? 0;
        const total = p?.total || photos.length;
        line?.update?.(`Exporting ${done} / ${total}${p?.filename ? `: ${p.filename}` : ""}`, total ? done / total : undefined);
      }, destDir, { signal: ctx.signal });
      line?.done?.();
      const n = result?.exported ?? 0;
      const failed = result?.failed?.length ?? 0;
      const where = destDir && destDir.name ? ` in ${destDir.name}` : "";
      ctx.print(failed ? `Exported ${n}${where}. ${failed} could not be written.` : `Exported ${n} file${n === 1 ? "" : "s"}${where}.`);
      if (result?.withoutStages) ctx.print(`${result.withoutStages} file${result.withoutStages === 1 ? "" : "s"} went out without some stages.`);
      if (result?.missing?.length) ctx.print(`Skipped, original file missing: ${result.missing.join(", ")}.`);
      if (result?.withoutEffectsAtSize?.length) ctx.print(`Left out at this export size: ${result.withoutEffectsAtSize.join(", ")}.`);
      if (result?.withoutEffectsTooMany?.length) ctx.print(`Left out because too many effects were on at once: ${result.withoutEffectsTooMany.join(", ")}.`);
      if (result?.stopped) ctx.print(String(result.stopped));
    } catch (e) {
      line?.done?.();
      ctx.print(e && e.message ? e.message : "Export failed.");
    }
  }

  async function borderCommand(ctx) {
    const raw = Array.isArray(ctx.words) ? ctx.words.slice() : [];
    const doExport = raw.length > 0 && String(raw[raw.length - 1]).toLowerCase() === "export";
    const words = doExport ? raw.slice(0, -1) : raw;
    const verb = String(words[0] || (doExport ? "export" : "status")).toLowerCase();
    const rest = words.slice(1);
    if (verb === "templates") {
      const list = loadTemplates();
      const def = loadDefaultId();
      if (!list.length) { ctx.print("No templates."); return; }
      for (const t of list) ctx.print(`${t.id === def ? "★ " : ""}${t.name}`);
      return;
    }
    const photos = Array.isArray(ctx.photos) ? ctx.photos.filter((p) => p && p.id) : [];
    const needsPhoto = verb === "status" || verb === "off" || verb === "remove" || verb === "apply" || verb === "set" || verb === "export";
    if (needsPhoto && !photos.length) {
      ctx.print("No photo. Open one in Develop, or select photos in the Library.");
      return;
    }
    if (needsPhoto && (typeof catalogApi.getEditState !== "function" || typeof catalogApi.putEditState !== "function")) {
      ctx.print("This Safelight can't write a border from the terminal.");
      return;
    }
    if (verb === "status") {
      const templates = loadTemplates();
      for (const photo of photos) {
        if (ctx.signal?.aborted) return;
        const bag = bagAtCursor(await catalogApi.getEditState(photo.id));
        const info = borderInfo(bag, templates);
        ctx.print(info ? `${photoLabel(photo)}: ${info.name || "custom"}` : `${photoLabel(photo)}: off`);
      }
      return;
    }
    const report = (done, failed, what, skipped = 0) => {
      const parts = [`${what} ${done} photo${done === 1 ? "" : "s"}.`];
      if (skipped) parts.push(`${skipped} already had no border.`);
      if (failed) parts.push(`${failed} could not be changed.`);
      ctx.print(parts.join(" "));
    };
    if (verb === "export") {
      await exportAfter(ctx, photos);
      return;
    }
    if (verb === "off" || verb === "remove") {
      const { done, failed, skipped } = await applyToSelection(photos.map((p) => p.id), BORDER_OFF_PATCH, "Remove border");
      report(done, failed, "Removed the border on", skipped);
      if (doExport && done > 0 && !failed) await exportAfter(ctx, photos);
      return;
    }
    if (verb === "apply") {
      const t = findTemplate(rest.join(" "));
      if (!t) {
        ctx.print(rest.length
          ? `No template named "${rest.join(" ")}". Try: border templates`
          : "No default template. Name one: border apply \"White, thin\"");
        return;
      }
      const { done, failed } = await applyToSelection(photos.map((p) => p.id), templateToPatch(t), `Border template: ${t.name}`);
      report(done, failed, `Applied "${t.name}" to`);
      if (doExport && done > 0 && !failed) await exportAfter(ctx, photos);
      return;
    }
    if (verb === "set") {
      const parsed = parseBorderSettings(rest);
      if (parsed.error) { ctx.print(parsed.error); return; }
      if (parsed.fields.size === undefined) {
        ctx.print("border set needs size= (0 to 49). Example: border set size=3 color=#ffffff");
        return;
      }
      const patch = borderPatchFromSettings(parsed.fields);
      const { done, failed, skipped } = await applyToSelection(photos.map((p) => p.id), patch, "Border");
      report(done, failed, parsed.fields.size > 0 ? "Set the border on" : "Removed the border on", skipped);
      if (doExport && done > 0 && !failed) await exportAfter(ctx, photos);
      return;
    }
    ctx.print("Try: border apply \"White, thin\" export, border set size=3 export, border export, border off.");
  }

  if (api.commands && typeof api.commands.register === "function") {
    api.commands.register({
      name: "border",
      summary: "Apply, remove or inspect the border on the open photo or the Library selection",
      usage: [
        "border status",
        "border templates",
        "border apply [name]",
        "border off",
        "border set size=<0-49> [mode=constant|whole] [color=#rrggbb] [linecolor=#rrggbb] [line=<0-100>] [x=<0-1>] [y=<0-1>]",
        "border apply [name] export",
        "border export",
      ],
      examples: [
        "border status",
        "border apply \"White, thin\" export",
        "border set size=3 color=#ffffff export",
        "border off",
      ],
      subcommands: [
        { name: "status", summary: "Say which border each photo has" },
        { name: "templates", summary: "List saved templates" },
        { name: "apply", summary: "Apply a template, or the default when no name is given" },
        { name: "off", summary: "Remove the border" },
        { name: "set", summary: "Set the border from size= and other settings" },
        { name: "export", summary: "Export the photos. One photo asks for a filename. Several photos ask for a folder and every file is written there" },
      ],
      run: borderCommand,
    });
  }

  function LibraryPanel() {
    const tr = useTr();
    const selected = useCatalogStore ? useCatalogStore((s) => s.selectedIds) : null;
    const ids = selected ? Array.from(selected) : [];
    const n = ids.length;
    const [list] = useState(loadTemplates);
    const defId = loadDefaultId();
    const [pickId, setPickId] = useState(() => (defaultTemplate(list, defId) || list[0] || {}).id);
    const [busy, setBusy] = useState(false);
    const [status, setStatus] = useState("");
    const canWrite = typeof catalogApi.getEditState === "function" && typeof catalogApi.putEditState === "function";
    const pick = list.find((t) => t.id === pickId);
    const map = useBorderMap ? useBorderMap((st) => st.map) : {};
    const key = ids.join("|");
    useEffect(() => { for (const id of ids) if (map[id] === undefined) void refreshBorder(id); }, [key]);
    const withBorder = ids.filter((id) => map[id]);
    const names = Array.from(new Set(withBorder.map((id) => {
      const raw = map[id].name || "Custom";
      const found = list.find((t) => t.name === raw);
      return found ? shownTemplateName(tr, found) : (raw === "Custom" ? tr("Custom") : raw);
    })));

    const run = async (targetIds, patch, label, verb) => {
      const total = targetIds.length;
      if (!total || busy) return;
      setBusy(true);
      setStatus(tr("{verb} {done} / {total}…", { verb: tr(verb), done: 0, total }));
      try {
        const { done, failed, skipped } = await applyToSelection(
          targetIds, patch, label, (d) => setStatus(tr("{verb} {done} / {total}…", { verb: tr(verb), done: d, total })),
        );
        const bits = [tr("Done: {count} photos", { count: done })];
        if (skipped) bits.push(tr("{count} already had no border", { count: skipped }));
        if (failed) bits.push(tr("{count} could not be changed (see the console)", { count: failed }));
        else if (!skipped) bits.push(tr("Export as usual"));
        setStatus(`${bits.join("; ")}.`);
      } catch (e) {
        console.warn("[safelight-border] library apply failed:", e);
        setStatus(tr("Something went wrong; see the console."));
      } finally {
        setBusy(false);
      }
    };

    const chip = (active) => ({
      fontSize: 11, lineHeight: "16px", padding: "2px 10px", borderRadius: 999, cursor: "pointer",
      whiteSpace: "nowrap",
      border: `1px solid ${active ? "var(--color-accent)" : "var(--color-border)"}`,
      background: active ? "var(--color-accent)" : "transparent",
      color: active ? "var(--color-on-accent, #fff)" : "inherit",
    });
    const btn = (primary, disabled) => ({
      fontSize: 11, padding: "4px 10px", borderRadius: 4, cursor: disabled ? "default" : "pointer",
      border: `1px solid ${primary ? "var(--color-accent)" : "var(--color-border)"}`,
      background: primary && !disabled ? "var(--color-accent)" : "transparent",
      color: primary && !disabled ? "var(--color-on-accent, #fff)" : "inherit",
      opacity: disabled ? 0.5 : 1,
    });
    const hint = { fontSize: 11, color: "var(--color-text-muted)", lineHeight: 1.4 };
    const wrap = { display: "flex", flexDirection: "column", gap: 8, padding: "6px 10px 10px" };

    if (!canWrite) {
      return h("div", { style: wrap },
        h("div", { style: hint }, tr("This Safelight version can't write borders from the Library. Open a photo in Develop to add one.")));
    }
    const off = !n || busy || !pick;
    const removeOff = !withBorder.length || busy;
    return h("div", { style: wrap },
      h("span", { style: { fontSize: 12 } }, tr("Templates")),
      h("div", { style: { display: "flex", flexWrap: "wrap", gap: 6 } },
        list.map((t) => {
          const shown = shownTemplateName(tr, t);
          return h("button", {
            key: t.id, type: "button", style: chip(t.id === pickId), onClick: () => setPickId(t.id),
            "aria-pressed": t.id === pickId,
          }, t.id === defId ? `★ ${shown}` : shown);
        })),
      h("div", { style: { display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end" } },
        h("button", {
          type: "button", style: btn(false, removeOff), disabled: removeOff,
          title: withBorder.length
            ? tr("Remove the border from the {count} selected photos that have one", { count: withBorder.length })
            : tr("No border = no action"),
          onClick: () => run(withBorder, BORDER_OFF_PATCH, "Remove border", "Removing"),
        }, withBorder.length ? tr("Remove border ({count})", { count: withBorder.length }) : tr("Remove border")),
        h("button", {
          type: "button", style: btn(true, off), disabled: off,
          onClick: () => run(ids, templateToPatch(pick), `Border template: ${pick.name}`, "Adding"),
        }, n ? tr("Apply to {count} photos", { count: n }) : tr("Select photos"))),
      status ? h("div", { style: { fontSize: 11 } }, status) : null,
      n ? h("div", { style: { fontSize: 11 } },
            withBorder.length
              ? tr("{count} of {total} selected photos have a border ({names})", { count: withBorder.length, total: n, names: names.join(", ") })
              : tr("None of the {count} selected photos has a border", { count: n }))
        : null,
      h("div", { style: hint },
        tr("Select photos in the grid, pick a template and click Apply. Each photo gets the border as an undoable step, and it goes along with every export."),
        " ",
        tr("Remove border only touches photos that already have one. Fine-tune a single photo in Develop.")));
  }

  const useModuleId = (() => {
    if (api.navigation && typeof api.navigation.useCurrent === "function") {
      return () => api.navigation.useCurrent() || "develop";
    }
    if (useUIStore) return () => useUIStore((s) => s.activeModule) || "develop";
    return () => "develop";
  })();

  function BorderPanel() {
    const module = useModuleId();
    if (module === "library") return h(LibraryPanel, null);
    return h(DevelopPanel, null);
  }

  function DevelopPanel() {
    const tr = useTr();
    const bag = useBag();
    const mode = Number(readBag(bag, K.mode)) > 0.5 ? MODE_WHOLE : MODE_CONSTANT;
    const wrap = { display: "flex", flexDirection: "column", gap: 6, padding: "6px 10px 10px" };
    const hint = { fontSize: 11, color: "var(--color-text-muted)", lineHeight: 1.4 };
    return h("div", { style: wrap },
      h(TemplateRow, null),
      h(SliderRow, { label: "Border size", keyName: K.size, min: 0, max: 49, step: 0.1, def: 0, suffix: "%" }),
      h(SelectRow, {
        label: "Aspect",
        value: String(mode),
        options: [
          { value: String(MODE_CONSTANT), label: "Constant border" },
          { value: String(MODE_WHOLE), label: "Whole photo" },
        ],
        onChange: (val) => { write({ [K.mode]: Number(val) }); commit("Border aspect"); },
      }),
      h(PositionRow, { label: "Horizontal position", keyName: K.offX }),
      h(SliderRow, { label: "Horizontal offset", keyName: K.offX, min: 0, max: 1, step: 0.01, def: 0.5 }),
      h(PositionRow, { label: "Vertical position", keyName: K.offY }),
      h(SliderRow, { label: "Vertical offset", keyName: K.offY, min: 0, max: 1, step: 0.01, def: 0.5 }),
      h(SliderRow, { label: "Frame line size", keyName: K.line, min: 0, max: 100, step: 0.5, def: 0, suffix: "%" }),
      h(SliderRow, { label: "Frame line offset", keyName: K.lineOff, min: 0, max: 100, step: 0.5, def: 50, suffix: "%" }),
      h(ColorRow, { label: "Border colour", keyName: K.color }),
      h(ColorRow, { label: "Frame line colour", keyName: K.lineColor }),
      h("div", { style: hint },
        tr("The border is drawn inside the frame: the photo is scaled down and keeps its size."),
        " ",
        tr("The frame follows your crop, so pick 1:1 or 3:2 in Crop for that shape.")));
  }

  function resetAll() {
    const s = store();
    if (!s) return;
    const patch = { ...DEFAULTS };
    if (typeof s.setDynParams === "function") s.setDynParams(patch);
    else for (const [k, v] of Object.entries(patch)) s.setDynParam(k, v);
    s.commitEdit?.("Reset Border");
  }

  // Safelight 3.2.11+ draws the panel effect dot from ownsBag / dormantWhen (#371).
  api.registerPanel({
    id: PANEL_ID,
    title: "Border",
    component: BorderPanel,
    order: 80,
    modules: ["develop", "library"],
    defaultDock: { module: "develop", direction: "right", order: 80 },
    onReset: resetAll,
    ownsBag: ALL_KEYS,
  });

  console.log("[safelight-border] v2.9.1 loaded");
}
