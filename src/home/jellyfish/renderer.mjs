import { drawBell, drawEmbeddedRoots } from "./bell.mjs";
import { bellOcclusionContour, visibleAttachmentFor } from "./geometry.mjs";
import { setFont } from "./glyphs.mjs";
import { GlyphAtlas, drawGlyph, glyphModeFor } from "./glyph-atlas.mjs";
import { buildOcclusionSpans, projectedBellPoint, trailOcclusionFor } from "./occlusion.mjs";
import { keepTrailDirection, MAX_VISUAL_TILT } from "./orientation.mjs";
import { clamp } from "./math.mjs";
import { meanDepth } from "./depth.mjs";
import { canvasPixelRatio } from "./render-quality.mjs";
import { drawRibbon, drawTentacle } from "./tissue.mjs";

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

  #drawProjectedItem(jelly, item, opacity, time) {
    const projection = this.attachments.get(item);
    const ctx = this.ctx;
    const occlusion = trailOcclusionFor(jelly, item, projection,
      jelly.tilt + this.extraTilt, this.bellOcclusion);
    ctx.save();
    ctx.translate(projection.x, projection.y);
    keepTrailDirection(ctx, item, this.extraTilt);
    if (item.arm) drawRibbon(this, occlusion, jelly, item, opacity, time);
    else drawTentacle(this, occlusion, jelly, item, opacity);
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
    // Preserve the anatomical root passes; use moving physical depth to
    // order appendages within them, avoiding expensive per-glyph sorting.
    const sorted = jelly.chains.map(item => ({ item, depth: meanDepth(item) }))
      .sort((a, b) => a.depth - b.depth).map(entry => entry.item);
    const back = sorted.filter(item => item.layer < -0.25);
    const middle = sorted.filter(item => item.layer >= -0.25 && item.layer < 0.45);
    const front = sorted.filter(item => item.layer >= 0.45);
    this.embedded = [...back, ...middle];

    // External tissue is culled against one shared projected contour.
    for (const item of back) {
      this.#drawProjectedItem(jelly, item, item.arm ? 0.76 : 0.70, time);
    }

    // A faint continuation of rear/mid anatomy is drawn before the bell so
    // membrane glyphs naturally sit on top of it. This visually connects roots
    // to the subumbrella without changing any physics anchors.
    drawEmbeddedRoots(this, jelly, this.embedded, time);
    drawBell(this, jelly, time);

    // Mid and foreground layers are progressively brighter. Foreground ribbons
    // lay a small dark mask before their ASCII, producing real occlusion of
    // strands behind them without painting any visible non-ASCII surface.
    for (const item of middle) {
      this.#drawProjectedItem(jelly, item, item.arm ? 0.90 : 0.86, time);
    }
    for (const item of front) {
      this.#drawProjectedItem(jelly, item, item.arm ? 1 : 0.98, time);
    }
    ctx.restore();
  }

}
