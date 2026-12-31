---
name: measuring-from-photos
description: Get real sizes in millimeters of flat things from one photo with a sheet of paper in it, or straighten a photographed page. Use when someone asks how big something in a photo is, wants parts measured from a picture, or wants a photo of a document turned into a scan.
---
# Measuring from photos with LensCV

Never estimate a size by eye. A sheet of paper in the photo is the ruler, and LensCV does the measuring.

## Steps

1. **Check the photo.** It must show the whole sheet (all four corners) on something darker, not cropped. Without a sheet there is no scale: ask for a new photo with the thing on white A4.
2. **Settle the paper size.** Ask if you do not know it. A3, A4, A5 and B5 have the same shape, so a wrong choice gives wrong sizes without any warning.
3. **Run the script below.** If a bank or ID card also lies on the sheet, add `card`: it corrects paper that is not exactly the stated size.
4. **Look at the picture it writes.** Each number sits on one outline. An outline that includes a shadow, or runs through the thing, means that size is wrong, even without a warning. With `doubtful`, first decide whether it is a thing at all: the edge of a shadow is often listed as one. Leave those out. On paper that is not flat, every real thing is `doubtful` too: keep them, and call their sizes approximate.
5. **Report** the sizes with one decimal, and every warning in the user's own language. When `reliable` is false, say that the sizes are approximate and how to take a better photo.

## Script

In an empty folder: `npm install lenscv sharp`, save this as `measure.mjs`, then run `node measure.mjs photo.jpg 297 210 outlines.jpg` (paper size in mm; add `card` at the end if there is one). It reads JPEG, PNG and WebP. Convert HEIC to JPEG first.

```js
import sharp from "sharp";
import { load } from "lenscv";

const [, , file, width, height, picture, card] = process.argv;
const { data, info } = await sharp(file).rotate().resize(2000, 2000, { fit: "inside", withoutEnlargement: true }) // rotate() applies the camera's orientation
  .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const cv = await load();
const result = cv.measureOnSheet({ width: info.width, height: info.height, data }, { sheet: { width: +width, height: +height }, ...(card === "card" && { ruler: "card" }) });

const doubtful = new Set(result.warnings.map((w) => w.part)); // `part` counts from 0, the numbers below from 1
result.parts.forEach((p, i) => console.log(`${i + 1}: ${p.length.toFixed(1)} x ${p.breadth.toFixed(1)} mm${doubtful.has(i) ? "  doubtful" : ""}${result.ruler === i ? "  (the card)" : ""}`));
console.log("reliable:", result.reliable);
for (const w of result.warnings) if (w.part == null) console.log(`${w.code}: ${w.message}`);

const size = Math.max(info.width, info.height) / 40;
const marks = result.parts.map((p, i) => {
  const x = p.corners.reduce((s, c) => s + c.x, 0) / 4, y = p.corners.reduce((s, c) => s + c.y, 0) / 4;
  return `<polygon points="${p.outline.map((o) => `${o.x},${o.y}`).join(" ")}" fill="none" stroke="yellow" stroke-width="${size / 6}"/>
    <circle cx="${x}" cy="${y}" r="${size * 0.8}" fill="yellow"/><text x="${x}" y="${y + size * 0.35}" font-family="sans-serif" font-size="${size}" text-anchor="middle">${i + 1}</text>`;
});
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${info.width}" height="${info.height}">${marks.join("")}</svg>`;
await sharp(data, { raw: info }).composite([{ input: Buffer.from(svg) }]).flatten().jpeg().toFile(picture);
```

## What it cannot see

- **Thickness.** A thing more than a few mm tall comes out too large. Say so for jars, boxes and bottles.
- **Dark shadows** touching the thing count as part of it. Ask for softer light, or light from both sides.
- **White things on white paper** are found only when they are rectangles or circles of about 2 cm or more, and always carry a warning.

| Warning | Tell the user |
|---|---|
| `SHEET_NOT_FOUND` | Show all four corners, on a darker table |
| `SHEET_SHAPE` | The paper size is probably not the one stated, or the photo is cropped |
| `SHEET_NOT_FLAT` | Flatten the paper |
| `LIGHT_TOO_UNEVEN`, `PARTS_UNCLEAR`, `SIZE_UNCERTAIN` | A shadow may be in the way. Move the lamp, or your own shadow |
| `LOW_RESOLUTION` | Go closer |

## Straightening a page, and everything else

Use `findSheet`, `perspectiveTransform` and `warpPerspective` as shown under "Straighten a photo of a document" in the [README](https://github.com/hamaup/lenscv/blob/main/README.md). Look at the result: a page photographed sideways comes out sideways. The README also lists all other functions and warnings.
