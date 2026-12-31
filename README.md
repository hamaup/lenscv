# LensCV

**Get real sizes in millimeters from one photo.** Put things on a sheet of A4, take a photo at an angle, call one function. Around it is a small set of image processing functions with results checked against OpenCV: blur, threshold, edges, contours, perspective, color search, differences, template matching.

![Six dark things on a sheet of paper, photographed at an angle, each labeled with its measured size in millimeters](docs/measured.jpg)

**[Try it in your browser](https://hamaup.github.io/lenscv/examples/en.html)**: measure things, straighten a document, keep one color. Each example comes with a complete page to copy.

**[Free tool: measure size from a photo](https://converter.damaha-labo.site/en/length/measure-from-photo/)**: if you only want to measure something, use this page. It runs on LensCV.

*Computer-made sample. True sizes: 60 x 35, 50 (round), 40 x 40, 26 (round), 90 x 12 and 46 x 28 mm.*

- **Small: 49 KB gzipped, no dependencies.** Further fields are [separate entries](#separate-entries-experimental) that load only when used. Runs in browsers, Web Workers and Node. It sends nothing anywhere.
- **Plain JavaScript memory.** Unlike OpenCV.js there are no `Mat` objects to `delete()`, so nothing leaks.
- **Says when it is not sure.** Shadows, curled paper or a wrong paper size come back as warnings.

## Quick start

```sh
npm install lenscv
```

This is an early preview: the API may still change.

```js
import { load } from "lenscv";

const cv = await load();                                              // once
const image = ctx.getImageData(0, 0, canvas.width, canvas.height);    // the whole photo, on a canvas
const result = cv.measureOnSheet(image, { sheet: { width: 297, height: 210 } }); // A4 in mm, either way round

for (const p of result.parts) console.log(p.length, p.breadth, p.outline);   // mm, mm, outline in photo pixels
if (!result.reliable) for (const w of result.warnings) console.warn(w.code, w.message); // show these to the user
```

An image is a plain object `{ width, height, channels?, data }`: `channels` is 1 (gray) or 4 (RGBA), `data` a `Uint8Array` or `Uint8ClampedArray`. Inputs are never modified.

`ctx` is the 2D context of a canvas that the photo was drawn on. For a whole page, from choosing the photo to showing the sizes, copy [examples/code/en/measure.html](examples/code/en/measure.html).

**With an AI assistant,** give it [this guide](skills/measuring-from-photos/SKILL.md): how to measure from a photo, with a script to run and what to check. It is in the format of Agent Skills.

**Without npm or a bundler,** import from a CDN. This works even in an HTML file opened by double-clicking:

```html
<script type="module">
import { load } from "https://cdn.jsdelivr.net/npm/lenscv@0.1.0/dist/index.js";
const cv = await load();
</script>
```

In Node, decode the file first, for example with [sharp](https://sharp.pixelplumbing.com):

```js
import sharp from "sharp";

const { data, info } = await sharp("photo.jpg").rotate().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const image = { width: info.width, height: info.height, data }; // rotate() applies the camera's orientation
```

## Measuring

**For good results:** flat, dark or colored things, a flat white sheet with all four corners in view, a darker table, no hard shadows. Do not crop the photo. Shrink photos over 2000 pixels with `resize` and `method: "area"` first to save time.

**Expect warnings on real photos.** Most tests used computer-made photos. In those, no size was off by more than 2% or 0.3 mm without a warning (1,600 photos). Of 12 photos taken by strangers, 11 gave at least one warning. The other one showed two 59 x 86 mm cards, measured as 59.3 x 86.5 and 59.2 x 86.3. See [docs/measuring.md](docs/measuring.md) for all numbers.

**More exact with a card.** Lay a bank or ID card (85.6 x 54.0 mm, preferably not white) next to the things and pass `ruler: "card"`, with `sheet` in mm. All sizes are then corrected by it, even if the paper is up to 10% larger or smaller than stated. The card is one of the `parts`; `result.ruler` is its index, or null when no card was found and nothing was corrected.

**White things on white paper** are found if they are rectangles or circles of about 2 cm or more. They always carry a warning, and some are missed.

### Warnings

`message` is in English. For other languages, choose your own text by `code`; Japanese texts are in [README.ja.md](README.ja.md).

| Code | Meaning |
|---|---|
| `SHEET_NOT_FOUND` | no sheet with four visible corners |
| `SHEET_SHAPE` | wrong paper size, or a cropped photo. With `ruler: "card"` proportions may be up to about 12% off before this comes |
| `SHEET_NOT_FLAT` | curled paper |
| `TOO_DARK`, `TOO_BRIGHT`, `LIGHT_TOO_UNEVEN` | light |
| `LOW_RESOLUTION` | the sheet is too small in the photo |
| `PARTS_UNCLEAR` | a hard shadow, or something pale |
| `SIZE_UNCERTAIN` | the outline of one part (`part` is its index) is doubtful |
| `PART_AT_EDGE` | something at the edge of the paper was left out |
| `RULER_NOT_FOUND`, `RULER_UNCLEAR` | no card, or one that cannot be trusted |

### What it cannot notice

These make sizes wrong **without** a warning:

- **Paper of the same proportions.** A3, A4, A5 and B5 look alike. A card as `ruler` solves this.
- **Paper edges raised by a few mm.** Sizes come out up to 3% too small.
- **A dark shadow touching the thing.** A fading one adds up to 1 mm, a sharp one can count as part of the thing.
- **Thickness.** Tall things look larger from the side.
- **Things that touch**, or are less than 0.5 mm apart, count as one. A paper-colored band across a thing makes it two.
- **A shiny rim** almost as bright as the paper, or a thing less than 10% darker than the paper that is neither a rectangle nor a circle.
- **A look-alike of the card**, with round corners and within 3% of its size, when `ruler` is set and there is no card.
- **Lens distortion** is not corrected. 1.5% barrel distortion was still fine.

## More examples

### Count bright or dark things

```js
const gray = cv.gaussianBlur(cv.toGray(image));
const dark = cv.threshold(gray, { invert: true });  // dark things on a bright background. Leave out invert for bright things
const things = cv.components(dark).components;      // [{ x, y, width, height, area, centroid }]. A dark surrounding counts as one too, and so does every speck: filter by area
```

### Straighten a photo of a document

```js
import { load, perspectiveTransform } from "lenscv";

const cv = await load();
const sheet = cv.findSheet(photo);                           // the whole page visible, on something darker
if (!sheet) throw new Error("Page not found. Let the user drag the four corners");
const W = 1240, H = Math.round(W / sheet.aspect);            // aspect = estimated real width / height
const matrix = perspectiveTransform(sheet.corners, [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }]);
const page = cv.warpPerspective(photo, { matrix, width: W, height: H });
const clean = cv.adaptiveThreshold(cv.flattenLight(cv.toGray(page)), { size: 41, offset: 26 }); // black on white, shadows gone
```

- `corners` start at the top left **as seen in the photo**, then clockwise. A page lying on its side has `aspect` above 1 and comes out on its side. To turn it, call `sheet.corners.push(sheet.corners.shift())` and use `1 / sheet.aspect`; if it is then upside down, do it three times instead of once.
- For measuring, let the targets run from -0.5 to W - 0.5 and H - 0.5 (pixel centers are at whole numbers), as in [docs/measuring.md](docs/measuring.md). For viewing, the half pixel does not matter.
- Folds and curls stay in the result: only the angle is corrected. [This demo](https://hamaup.github.io/lenscv/demo2/#scan) (in Japanese) does it with draggable corners.

### Find colors, differences and shapes

```js
const red = cv.colorMask(image, { hue: [340, 20] });                       // 255 where red. Hue in degrees, wraps through 0
const changed = cv.threshold(cv.difference(before, after, { tolerance: 1 }), { value: 40 }); // forgives a shift of 1 pixel
const places = cv.findTemplate(image, template);                            // [{ x, y, width, height, score }], best first
const joined = cv.morphology(changed, { operation: "close", size: 15 });     // pieces less than 15 pixels apart become one
const boxes = cv.components(joined).components.filter((c) => c.area > image.width * image.height / 10000); // areas, without specks
```

`difference` compares pixel by pixel, so two photos must first show the same thing at the same place. For two photos of the same sheet taken by hand, use the complete recipe in [docs/features.md](docs/features.md#what-changed-between-two-photos-of-the-same-sheet).

## Functions

TypeScript types are included. On the object from `load()`:

| Function | Input | Options (default) | Returns |
|---|---|---|---|
| `toGray(image)` | RGBA or gray | | gray image |
| `resize(image, o)` | any | `width`, `height`, `method` ("bilinear") or "area" | image. Use "area" to shrink |
| `gaussianBlur(image, o?)` | any | `size` (5, odd), `sigma` (from size) | image |
| `medianBlur(image, o?)` | any | `size` (3) or 5 | image |
| `threshold(image, o?)` | gray | `value` ("otsu" = automatic), `invert` (false) | black-and-white image + `value` used + `level` for `findSubpixelContours` |
| `adaptiveThreshold(image, o?)` | gray | `size` (11, odd), `offset` (2), `invert` | black-and-white image, for uneven light |
| `morphology(image, o)` | any | `operation`: erode, dilate, open, close; `size` (3, odd) or `{width, height}` (both odd) | image. open removes white specks, close fills black gaps |
| `canny(image, o)` | gray | `low`, `high` | edge image. 50 / 150 is a common start |
| `components(image)` | gray | | `{ components, labels }`: non-zero areas, diagonal neighbors connected. Each has `label`, `x`, `y`, `width`, `height`, `area`, `centroid` |
| `findContours(image, o?)` | gray | `mode` ("external") or "all", `simplify` (true) | `[{ points, hole, parent }]`, whole-pixel points |
| `findSubpixelContours(image, o)` | gray | `level` | `[{ points, hole }]`, for measuring |
| `warpPerspective(image, o)` | any | `matrix`, `width`, `height` | image |
| `measureOnSheet(image, o)` | any | `sheet` `{ width, height }`, `minArea` (about 10 mm²), `ruler: "card"` (off) | `{ parts, sheet, warnings, reliable, ruler? }` |
| `findSheet(image, o?)` | any | `aspect` | null, or `corners` (clockwise from the top left in the photo), `aspect` (estimated real width / height), `flatness` and `bow` (how ragged and how curved the edges are, 0 = straight), `cut` (true if a shadow seems to hide part of it) |
| `flattenLight(image, o?)` | gray | `size` (40% of the shorter side) | image with the paper at 200, + `darkest`, `brightest`. Best with only the paper in view; in a whole photo, a stretch of table wider than `size` becomes bright too |
| `colorMask(image, o)` | RGBA | `hue` [0-360], `saturation` [0-1], `value` [0-1]: each `[from, to]`. With `hue`, the others default to [0.25, 1] and [0.2, 1], otherwise to [0, 1] | black-and-white image |
| `difference(a, b, o?)` | any, same size | `tolerance` (0) in pixels | gray image |
| `findTemplate(image, template, o?)` | both gray or both RGBA | `minScore` (0.9), `max` | `[{ x, y, width, height, score }]`, `x`, `y` = top left pixel |
| `matchTemplate(image, template)` | same | | `{ width, height, data }`: the score (-1 to 1) with the template's top left corner at each position. `data` is a Float32Array |

Imported directly: `measureContour(points)` → `{ area, perimeter, centroid, bounds }`, `minAreaRect(points)` → `{ center, length, breadth, angle, corners }`, `approxPolygon(points, { tolerance })`, `orderCorners(points)`, `perspectiveTransform(from, to)`, `transformPoints(points, matrix)`, `toImageData(image)` (browser only, for `putImageData`).

### Separate entries (experimental)

These five are new. They pass our tests, most of which use computer-made pictures, but **have not been checked with real phone photos or videos**, nor in Safari or Firefox. Their functions may still change. Each page says what was tested and what was not.

| Entry | What it adds |
|---|---|
| `lenscv/camera` (12 KB) | Straighten the bending of a lens, calibrate it with a chessboard, find where a flat thing is. See [docs/camera.md](docs/camera.md) |
| `lenscv/features` (19 KB) | Find printed things and plain parts at any turn and size, count them, lay two photos over each other. See [docs/features.md](docs/features.md) |
| `lenscv/motion` (18 KB) | Follow a thing in a video, see what moves in front of a fixed camera, take the shake out. See [docs/motion.md](docs/motion.md) |
| `lenscv/stereo` (24 KB) | Measure things that do not lie on the paper from two or three photos, find where the camera stood, see how far away everything is. See [docs/stereo.md](docs/stereo.md) |
| `lenscv/ai` (8 KB) | Hand photos to machine learning models and use their answers: boxes, exact shapes, following, counting. No model included. See [docs/ai.md](docs/ai.md) |

## Good to know

- `components` and `findContours` look at **non-zero** pixels. For dark parts on a bright background use `threshold(gray, { invert: true })`.
- Round parts (outlines from `findSubpixelContours`): `4 * Math.PI * area / perimeter ** 2` is close to 1 for a circle (0.785 for a square). Diameter: `2 * Math.sqrt(area / Math.PI)`.
- `findContours` returns the centers of border pixels, so a white 10 x 10 square measures 9 x 9 and a 10 x 10 hole 11 x 11 (same as OpenCV). `findSubpixelContours` has no such offset: use it for sizes and for telling circles apart.
- **Uneven light:** `threshold` uses one brightness for the whole image. From about 40% light drop across the image, parts vanish or sizes are off by 10% or more, without an error. Use `measureOnSheet`, or `flattenLight` first.
- `findTemplate`: the center of a result is `x + (width - 1) / 2`, `y + (height - 1) / 2`. An exact copy scores nearly 1. Gray images ignore color completely. With RGBA images the same shape in another color still scored 0.7 to 0.9, so use `minScore: 0.95` when the color matters.
- `findTemplate` needs the same size and direction. Up to about 64 pixels, 3% or 2 degrees off is usually fine; larger or finer templates allow less. Mirrored look-alikes scored up to 0.87 in our tests, so be careful with `minScore` below 0.9.
- Parts of clearly different brightness in one image: the automatic `level` fits the most common one. Pass your own `level` for the others.
- Objects under about 6 pixels wide are too small to measure (errors of 0.5 to 2 pixels).
- Errors thrown on purpose are of the class `LensCVError` with a `code`: `BAD_IMAGE`, `BAD_CHANNELS`, `BAD_OPTION`, `BAD_POINTS`, `SINGULAR_MATRIX`, `OUT_OF_MEMORY`. The message says what to change. Misspelled options are errors, not ignored.
- Calls run to completion on the current thread. For video or large photos, call `load()` inside a Web Worker.
- Needs WebAssembly SIMD, which exists in Chrome 91+, Firefox 89+, Safari 16.4+ and Node 16.4+. Our automatic tests run in Chrome and Node only.
- If you set a Content-Security-Policy, allow `'wasm-unsafe-eval'`.

## What it does not do

Recognize what something is by itself (`lenscv/ai` works with a model you bring), or use the GPU.

## How it was checked

Every basic function is compared with Python OpenCV 4.12.0 on 812 images. Most resulting images are identical, the rest differ by at most 1 of 255 per pixel. Details: [docs/measuring.md](docs/measuring.md).

## Relationship to OpenCV

LensCV is an independent project that learned from OpenCV. Some of its algorithms are derived from OpenCV's code, and its basic functions are checked against OpenCV's results. Thanks to the OpenCV developers.

LensCV is for small, simple use in the browser. If you need more features, use [OpenCV](https://opencv.org).

## License

MIT, see `LICENSE`. Some parts are derived from OpenCV 4.12.0 (Apache License 2.0). `NOTICE` lists them, `THIRD_PARTY_LICENSES` has the full texts.

## Working on it (source repository)

`build.sh` needs clang 18+ with wasm-ld, `tsc` and `esbuild`. `test.sh <folder> <python>` compares with OpenCV and runs the behavior tests in Node, Chrome and a Worker, and the photo tests. The photos, videos and models of some tests are not included; those tests need your own copies. `demo/` (measure) and `demo2/` (straighten a document, spot the differences, count parts, measure tall things) are pages to try on a phone, in Japanese: open [demo](https://hamaup.github.io/lenscv/demo/) and [demo2](https://hamaup.github.io/lenscv/demo2/). `examples/` has the [examples to copy](https://hamaup.github.io/lenscv/examples/en.html). `bench/bench.mjs` measures speed.
