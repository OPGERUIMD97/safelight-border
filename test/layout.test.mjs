import assert from "node:assert/strict";
import { borderLayout, mapPoint, lineBand, MODE_CONSTANT, MODE_WHOLE, hexToRgb, rgbToHex,
         rgbToHsl, hslToRgb, isBorderOffPatch, BORDER_OFF_PATCH,
         FIT_STAGE_DEF, PAINT_STAGE_DEF, parseBorderSettings, borderPatchFromSettings } from "../dist/index.js";

const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} != ${b}`);

// Constant border, 3:2 landscape, 10% of the short edge: equal border all round.
{
  const Ap = 1.5, L = borderLayout({ aspect: Ap, size: 10, mode: MODE_CONSTANT });
  near(L.b, 0.1);
  near(L.window.x, 0.1); near(L.window.y, 0.1);
  near(Ap - (L.window.x + L.window.w), 0.1); near(1 - (L.window.y + L.window.h), 0.1);
  // Content covers the window and keeps the photo's aspect.
  near(L.content.w / L.content.h, Ap);
  assert.ok(L.content.w >= L.window.w - 1e-12 && L.content.h >= L.window.h - 1e-12);
  // Centre maps to centre.
  const m = mapPoint(L, Ap, { x: 0.5, y: 0.5 });
  near(m.q.x, 0.5); near(m.q.y, 0.5); assert.equal(m.inside, true);
  // Corner is border.
  assert.equal(mapPoint(L, Ap, { x: 0.01, y: 0.01 }).inside, false);
}

// Whole photo: everything visible, border at least the size, aspect kept.
{
  const Ap = 1.5, L = borderLayout({ aspect: Ap, size: 10, mode: MODE_WHOLE });
  near(L.window.w / L.window.h, Ap);
  assert.ok(L.window.x >= 0.1 - 1e-12 && L.window.y >= 0.1 - 1e-12);
  // Window corners map to the photo's corners.
  const tl = mapPoint(L, Ap, { x: L.window.x / Ap, y: L.window.y });
  near(tl.q.x, 0); near(tl.q.y, 0);
  const br = mapPoint(L, Ap, { x: (L.window.x + L.window.w) / Ap, y: L.window.y + L.window.h });
  near(br.q.x, 1); near(br.q.y, 1);
}

// Position moves the extra space (whole photo, portrait frame).
{
  const Ap = 2 / 3;
  const top = borderLayout({ aspect: Ap, size: 5, mode: MODE_WHOLE, offY: 0 });
  const bottom = borderLayout({ aspect: Ap, size: 5, mode: MODE_WHOLE, offY: 1 });
  assert.ok(top.window.y < bottom.window.y);
}

// Size 0 is the identity.
{
  for (const mode of [MODE_CONSTANT, MODE_WHOLE]) {
    const Ap = 1.5, L = borderLayout({ aspect: Ap, size: 0, mode });
    for (const f of [{ x: 0.2, y: 0.7 }, { x: 0.9, y: 0.1 }]) {
      const m = mapPoint(L, Ap, f); near(m.q.x, f.x); near(m.q.y, f.y);
    }
  }
}

// Frame line band sits inside the border.
{
  const L = borderLayout({ aspect: 1.5, size: 10, mode: MODE_CONSTANT });
  const band = lineBand(L, 20, 50);
  near(band.to - band.from, 0.02);
  assert.ok(band.from >= 0 && band.to <= L.b + 1e-12);
  const atPhoto = lineBand(L, 20, 0), atEdge = lineBand(L, 20, 100);
  near(atPhoto.from, 0); near(atEdge.to, L.b);
}

// Colours round-trip.
assert.deepEqual(hexToRgb("#ffffff"), [1, 1, 1]);
assert.equal(rgbToHex([1, 0, 0]), "#ff0000");
assert.equal(rgbToHex(hexToRgb("#c15f3c")), "#c15f3c");
{
  const white = rgbToHsl([1, 1, 1]);
  assert.equal(white.saturation, 0);
  assert.ok(Math.abs(white.lightness - 100) < 0.01);
  const red = hslToRgb(0, 100, 50);
  assert.ok(Math.abs(red[0] - 1) < 0.01);
  assert.ok(Math.abs(red[1]) < 0.01);
  assert.ok(Math.abs(red[2]) < 0.01);
  assert.equal(isBorderOffPatch(BORDER_OFF_PATCH), true);
  assert.equal(isBorderOffPatch({ "safelight-border.fit.bSize": 3, "safelight-border.paint.bOn": true }), false);
}

// Stages stay out of the program at their defaults.
assert.deepEqual(FIT_STAGE_DEF.dormantWhen, { bSize: 0 });
assert.deepEqual(PAINT_STAGE_DEF.dormantWhen, { bOn: false });
for (const u of FIT_STAGE_DEF.uniforms) assert.ok(FIT_STAGE_DEF.glsl.includes(u.key), u.key);
for (const u of PAINT_STAGE_DEF.uniforms.filter((u) => u.key !== "bOn")) assert.ok(PAINT_STAGE_DEF.glsl.includes(u.key), u.key);

console.log("all layout tests passed");

// Templates: bag → template → patch round-trips and matches.
import { templateFromBag, templateToPatch, templateMatches, STARTER_TEMPLATES } from "../dist/index.js";
{
  const bag = { "safelight-border.fit.bSize": 7, "safelight-border.fit.bLine": 10, "safelight-border.paint.bColor": [0.2, 0.3, 0.4] };
  const t = templateFromBag(bag, "Mine", "x");
  assert.equal(t.size, 7); assert.deepEqual(t.color, [0.2, 0.3, 0.4]); assert.equal(t.offX, 0.5);
  const patch = templateToPatch(t);
  assert.equal(patch["safelight-border.paint.bOn"], true);
  assert.ok(templateMatches(t, patch));
  assert.ok(!templateMatches(STARTER_TEMPLATES[0], patch));
  for (const s of STARTER_TEMPLATES) assert.ok(templateMatches(s, templateToPatch(s)), s.name);
}
console.log("template tests passed");

// Default template lookup.
import { defaultTemplate } from "../dist/index.js";
{
  assert.equal(defaultTemplate(STARTER_TEMPLATES, STARTER_TEMPLATES[1].id), STARTER_TEMPLATES[1]);
  assert.equal(defaultTemplate(STARTER_TEMPLATES, "gone"), undefined);
  assert.equal(defaultTemplate(null, "x"), undefined);
}
console.log("default template tests passed");

// Library: a border step goes on top of the stored edit, cut at the cursor.
import { appendBorderStep } from "../dist/index.js";
{
  const fresh = () => ({ temperature: 5000, processVersion: 2 });
  const patch = templateToPatch(STARTER_TEMPLATES[0]);
  const a = appendBorderStep(null, "p1", patch, "Border template: White, thin", fresh, 1);
  assert.deepEqual(a.stack.map((s) => s.label), ["Original", "Border template: White, thin"]);
  assert.equal(a.currentIndex, 1);
  assert.equal(a.stack[1].paramBag["safelight-border.fit.bSize"], 3);
  const es = { photoId: "p2", currentIndex: 1, stack: [
    { label: "Original", params: { exposure: 0 }, paramBag: {} },
    { label: "Exposure", params: { exposure: 1 }, paramBag: { "other.x": 5 } },
    { label: "Undone", params: { exposure: 2 }, paramBag: {} },
  ] };
  const b = appendBorderStep(es, "p2", patch, "B", fresh, 1);
  assert.deepEqual(b.stack.map((s) => s.label), ["Original", "Exposure", "B"]);
  assert.equal(b.stack[2].params.exposure, 1);
  assert.equal(b.stack[2].paramBag["other.x"], 5);
  const c = appendBorderStep(b, "p2", BORDER_OFF_PATCH, "Remove border", fresh, 1);
  assert.equal(c.stack[3].paramBag["safelight-border.fit.bSize"], 0);
  assert.equal(c.stack[3].paramBag["safelight-border.paint.bOn"], false);
}
console.log("library step tests passed");

// Reset brings back the built-in templates and clears the default.
import { resetTemplates, loadDefaultId, saveDefaultId, saveTemplates, loadTemplates } from "../dist/index.js";
{
  const mem = {}; globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
  saveTemplates([{ id: "mine", name: "Mine", size: 4 }]); saveDefaultId("mine");
  const list = resetTemplates();
  assert.deepEqual(list.map((t) => t.id), STARTER_TEMPLATES.map((t) => t.id));
  assert.deepEqual(loadTemplates().map((t) => t.id), STARTER_TEMPLATES.map((t) => t.id));
  assert.equal(loadDefaultId(), "");
  list[0].color[0] = 0.5; assert.equal(STARTER_TEMPLATES[0].color[0], 1);
}
console.log("reset tests passed");

// Rename: own templates only.
import { renameTemplate, isBuiltInTemplate } from "../dist/index.js";
{
  const list = [...STARTER_TEMPLATES, { id: "mine", name: "Mine" }];
  const out = renameTemplate(list, "mine", "  Gallery  ");
  assert.equal(out.find((t) => t.id === "mine").name, "Gallery");
  const b = renameTemplate(list, STARTER_TEMPLATES[0].id, "X");
  assert.equal(b[0].name, STARTER_TEMPLATES[0].name);
  assert.equal(renameTemplate(list, "mine", "  "), list);
  assert.ok(isBuiltInTemplate(STARTER_TEMPLATES[2])); assert.ok(!isBuiltInTemplate({ id: "mine" }));
}
console.log("rename tests passed");

// Terminal settings: size= and colour words become the same patch as a template.
{
  const bad = parseBorderSettings(["size"]);
  assert.equal(typeof bad.error, "string");
  const mode = parseBorderSettings(["mode=nope"]);
  assert.match(mode.error, /constant or whole/);
  const parsed = parseBorderSettings(["size=3", "mode=whole", "color=#ff0000", "line=10"]);
  assert.equal(parsed.fields.size, 3);
  assert.equal(parsed.fields.mode, MODE_WHOLE);
  const patch = borderPatchFromSettings(parsed.fields);
  assert.equal(patch["safelight-border.fit.bSize"], 3);
  assert.equal(patch["safelight-border.fit.bMode"], MODE_WHOLE);
  assert.equal(patch["safelight-border.fit.bLine"], 10);
  assert.equal(patch["safelight-border.paint.bOn"], true);
  assert.deepEqual(patch["safelight-border.paint.bColor"].map((x) => Math.round(x)), [1, 0, 0]);
  const off = borderPatchFromSettings(parseBorderSettings(["size=0"]).fields);
  assert.equal(off["safelight-border.paint.bOn"], false);
}
console.log("terminal setting tests passed");
