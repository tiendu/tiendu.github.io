import { drawBell, drawEmbeddedRoots } from "./bell.mjs";
import { bellOcclusionContour, visibleAttachmentFor } from "./geometry.mjs";
import { setFont } from "./glyphs.mjs";
import { GlyphAtlas, drawGlyph, glyphModeFor } from "./glyph-atlas.mjs";
import { buildOcclusionSpans, projectedBellPoint, trailOcclusionFor } from "./occlusion.mjs";
import { keepTrailDirection, MAX_VISUAL_TILT } from "./orientation.mjs";
import { clamp } from "./math.mjs";
import { surfaceRuns } from "./frill-render.mjs";
import { canvasPixelRatio } from "./render-quality.mjs";
import { drawRibbonStructure, drawTentacle } from "./tissue.mjs";

export class AsciiRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
    this.width = 1;
    this.height = 1;
    this.dpr = 1;
    this.cellW = 3.2;
    this.cellH = 5.5;
    this.fontSize = 5.4;
    this.compact = false;
    this.shadowScale = 1;
    const doc = canvas.ownerDocument;
    this.glyphMode = glyphModeFor();
    this.atlas = this.glyphMode === "atlas" && this.ctx?.drawImage && doc?.createElement
      ? new GlyphAtlas(() => doc.createElement("canvas")) : null;
    this.fonts = doc?.fonts;
    this.onFontLoad = () => this.atlas?.clear();
    if (this.atlas) this.fonts?.addEventListener?.("loadingdone", this.onFontLoad);
  }

  resize(width, height, ratio = canvasPixelRatio(width, height)) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.dpr = ratio;
    this.atlas?.reset(ratio);
    const compact = this.width < 620 || this.height < 500;
    this.compact = compact;
    this.shadowScale = this.glyphMode === "shadow" ? (compact ? 0.45 : 1) : 0;
    this.cellW = 3.18;
    this.cellH = 5.48;
    this.fontSize = this.cellH * 0.98;
    this.canvas.width = Math.max(1, Math.floor(this.width * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * this.dpr));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.ctx.textAlign = "center";
    this.ctx.textBaseline = "middle";
    setFont(this.ctx, this.fontSize);
  }

  dispose() {
    this.fonts?.removeEventListener?.("loadingdone", this.onFontLoad);
    this.atlas?.clear();
  }

  #background(jelly) {
    const ctx = this.ctx;
    ctx.fillStyle = "#000204";
    ctx.fillRect(0, 0, this.width, this.height);

    // Keep fluorescence around the animal but make the halo small enough that
    // the eye sees light, not the boundary of a giant violet ellipse.
    const glow = ctx.createRadialGradient(
      jelly.x,
      jelly.y + jelly.bellHeight() * 0.28,
      0,
      jelly.x,
      jelly.y + jelly.bellHeight() * 0.58,
      Math.max(jelly.baseSize * 1.72, 210),
    );
    glow.addColorStop(0, "rgba(151,91,255,0.090)");
    glow.addColorStop(0.42, "rgba(134,56,164,0.045)");
    glow.addColorStop(0.76, "rgba(51,78,150,0.018)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  #drawSnow(snow) {
    const ctx = this.ctx;
    setFont(ctx, Math.max(5.2, this.fontSize * 0.92));
    ctx.save();
    ctx.shadowBlur = 0;
    for (const p of snow.items) {
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.depth > 0.72 ? "#a8a9c2" : "#626a7d";
      drawGlyph(this, p.glyph, p.x, p.y, false);
    }
    ctx.restore();
  }

  #drawProjectedRun(jelly, run, time) {
    const { parent, item, branch, start, end, panels } = run;
    const projection = this.attachments.get(parent);
    const ctx = this.ctx;
    const occlusion = this.trailMasks.get(parent);
    const opacity = branch ? 0.82 : 0.95;
    ctx.save();
    ctx.translate(projection.x, projection.y);
    keepTrailDirection(ctx, parent, this.extraTilt);
    if (parent.arm) drawRibbonStructure(this, occlusion, jelly, item, opacity, time,
      branch ? 0.8 : 1, branch, start, end, panels);
    else drawTentacle(this, occlusion, jelly, item, opacity, start, end);
    ctx.restore();
  }

  render({ time, jelly, snow, orientation }) {
    const ctx = this.ctx;
    if (!jelly) return;
    // Native glyph colors carry the fluorescence without per-glyph shadow work.
    this.shadowScale = this.glyphMode === "shadow" ? (this.compact ? 0.45 : 1) : 0;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    setFont(this.ctx, this.fontSize);
    const visualTilt = clamp(orientation?.tilt ?? jelly.tilt, -MAX_VISUAL_TILT, MAX_VISUAL_TILT);
    this.extraTilt = visualTilt - jelly.tilt;
    this.#background(jelly);
    this.#drawSnow(snow);
    // Bell, skirt and embedded roots share the visible attitude. External
    // appendages keep their fluid direction via root-relative compensation.
    ctx.translate(jelly.x, jelly.y);
    ctx.rotate(visualTilt);
    ctx.rotate(-jelly.tilt);
    ctx.translate(-jelly.x, -jelly.y);
    this.attachments = new Map(jelly.chains.map(item =>
      [item, visibleAttachmentFor(jelly, item, time)]));
    this.bellOcclusion = buildOcclusionSpans(bellOcclusionContour(jelly, time).map(point =>
      projectedBellPoint(jelly, point, visualTilt)));
    // Anatomical roots still belong inside the bell. External tissue shares
    // a single depth ordering, independent of its original root layer.
    this.embedded = jelly.chains.filter(item => item.layer < 0.45);
    drawEmbeddedRoots(this, jelly, this.embedded, time);
    drawBell(this, jelly, time);
    this.trailMasks = new Map(jelly.chains.map(item => [item,
      trailOcclusionFor(jelly, item, this.attachments.get(item), visualTilt, this.bellOcclusion)]));
    for (const run of surfaceRuns(jelly)) this.#drawProjectedRun(jelly, run, time);
    ctx.restore();
  }

}
