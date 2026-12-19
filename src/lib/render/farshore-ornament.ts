// Farshore's running ornament: a twisted two-strand rope, the kind wrapped
// round Kael's forearms and coiled on every deck. It takes the place the
// Greek key used to hold on lintels, friezes and hangings. Canvas only.

export type RopeColours = { light: string; mid: string; dark: string };

export const BRASS_ROPE: RopeColours = { light: "#ffe7a3", mid: "#d9a548", dark: "#6e4513" };

/**
 * Paint a horizontal rope `h` tall from (x, y), `w` long. Each strand is a
 * slanted lay with its own highlight, so the twist reads as relief. With
 * `tile`, the lay is spaced to repeat exactly across `w` (a wrapping texture).
 */
export function paintRope(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, colours: RopeColours = BRASS_ROPE, tile = false) {
  const lays = Math.max(1, Math.round(w / (h * 0.62)));
  const step = tile ? w / lays : h * 0.62;
  const yc = y + h / 2;
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  // The rope's shadowed core, seen between the strands.
  c.fillStyle = colours.dark;
  c.fillRect(x, y + h * 0.1, w, h * 0.8);
  for (let px = x - step * 2; px < x + w + step * 2; px += step) {
    c.save();
    c.translate(px, yc);
    c.rotate(-1.0);
    const g = c.createLinearGradient(0, -h * 0.27, 0, h * 0.27);
    g.addColorStop(0, colours.dark);
    g.addColorStop(0.32, colours.light);
    g.addColorStop(0.62, colours.mid);
    g.addColorStop(1, colours.dark);
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 0, h * 0.64, h * 0.27, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }
  // Fine fibres along each lay.
  c.strokeStyle = "rgba(40,22,6,0.28)";
  c.lineWidth = Math.max(0.6, h * 0.025);
  for (let px = x - step * 2; px < x + w + step * 2; px += step) {
    for (const f of [-0.12, 0.1]) {
      c.beginPath();
      c.moveTo(px + h * f - h * 0.28, yc + h * 0.42);
      c.lineTo(px + h * f + h * 0.28, yc - h * 0.42);
      c.stroke();
    }
  }
  c.restore();
}

/** A compass rose of eight points (the long four on the cardinals) about (x, y), `r` to the long tips. */
export function paintCompassRose(c: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, ring = true) {
  c.save();
  c.translate(x, y);
  c.fillStyle = colour;
  c.strokeStyle = colour;
  for (let i = 0; i < 8; i++) {
    const long = i % 2 === 0;
    const tip = long ? r : r * 0.62, half = long ? r * 0.17 : r * 0.13;
    c.save();
    c.rotate((i * Math.PI) / 4);
    c.beginPath();
    c.moveTo(0, -tip);
    c.lineTo(half, 0);
    c.lineTo(-half, 0);
    c.closePath();
    c.fill();
    c.restore();
  }
  if (ring) {
    c.lineWidth = Math.max(1, r * 0.07);
    c.beginPath();
    c.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    c.stroke();
  }
  c.beginPath();
  c.arc(0, 0, r * 0.12, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/**
 * A shard of the Wayglass in its brass setting, hung from a bail: the relic
 * the Lotus trial scatters (once a laurel wreath). Centred on (x, y), `r` to
 * the ring.
 */
export function paintWayglassCharm(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.save();
  const glass = c.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.08, x, y, r);
  glass.addColorStop(0, "#a6ecdc");
  glass.addColorStop(0.5, "#2b8b88");
  glass.addColorStop(1, "#0a343b");
  c.fillStyle = glass;
  c.beginPath();
  c.arc(x, y, r * 0.86, 0, Math.PI * 2);
  c.fill();
  paintCompassRose(c, x, y, r * 0.7, "#ffe7a3", false);
  c.strokeStyle = "#d9a548";
  c.lineWidth = r * 0.17;
  c.beginPath();
  c.arc(x, y, r * 0.86, 0, Math.PI * 2);
  c.stroke();
  c.lineWidth = r * 0.12;
  c.beginPath();
  c.arc(x, y - r * 1.06, r * 0.17, Math.PI * 0.85, Math.PI * 2.15);
  c.stroke();
  c.fillStyle = "rgba(255,255,255,0.55)";
  c.beginPath();
  c.ellipse(x - r * 0.36, y - r * 0.4, r * 0.2, r * 0.09, -0.6, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

const boats = new WeakMap<object, HTMLCanvasElement>();

/**
 * The Hushbloom Garden's rowboat with Kael's Wayglass rose on its sail, in
 * place of the letter its 2026-11 painting carried: the letter is covered
 * with cloth of the sail's own colour and the rose painted over it. Cached
 * per image.
 */
export function farshoreRowboat(img: HTMLImageElement): HTMLCanvasElement {
  const done = boats.get(img);
  if (done) return done;
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  // Where the letter sat on the sail, as fractions of the sprite (measured on the 147 x 164 cut).
  const x = img.width * 0.49, y = img.height * 0.3, rx = img.width * 0.155, ry = img.height * 0.135;
  // The cloth round it: the mean of the light pixels in a ring just outside.
  const data = g.getImageData(0, 0, img.width, img.height).data;
  let r = 0, gr = 0, b = 0, n = 0;
  for (let py = Math.max(0, Math.floor(y - ry * 1.5)); py < Math.min(img.height, y + ry * 1.5); py++) {
    for (let px = Math.max(0, Math.floor(x - rx * 1.5)); px < Math.min(img.width, x + rx * 1.5); px++) {
      const d = ((px - x) / rx) ** 2 + ((py - y) / ry) ** 2;
      const i = (py * img.width + px) * 4;
      if (d < 1.15 || d > 2.2 || data[i + 3] < 200 || data[i] + data[i + 1] + data[i + 2] < 480) continue;
      r += data[i];
      gr += data[i + 1];
      b += data[i + 2];
      n++;
    }
  }
  const cloth = n ? `rgb(${Math.round(r / n)},${Math.round(gr / n)},${Math.round(b / n)})` : "#eadbb9";
  g.save();
  g.filter = "blur(1.2px)";
  g.fillStyle = cloth;
  g.beginPath();
  g.ellipse(x, y, rx, ry, -0.1, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.save();
  g.translate(x, y);
  g.rotate(-0.1);
  g.scale(0.86, 1);
  paintCompassRose(g, 0, 0, ry * 0.95, "#26355f", true);
  g.restore();
  boats.set(img, canvas);
  return canvas;
}
