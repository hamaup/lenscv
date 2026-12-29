# lenscv/features: find things again

> **Experimental.** Not checked with real phone photos or videos yet, nor in Safari or Firefox. Functions may still change. See [How it was checked](#how-it-was-checked).

A separate entry of 19 KB (gzip). Finds things whatever their turn and size, counts them, and lays one photo over another.

| What you look for | Use |
|---|---|
| A thing with a printed pattern: label, logo, package, page | `findObjects` with a picture of it |
| Plain parts: nuts, bolts, brackets, cookies | `groupOutlines` counts each kind without any reference, `matchOutlines` looks for one kind |
| Two photos of the same flat scene | `align`, then `difference` |

```js
import { load, measureContour } from "lenscv";
import { loadFeatures, groupOutlines } from "lenscv/features";

const cv = await load(), f = await loadFeatures();

// Every place where the label is, also turned, smaller, or several times.
const labels = f.findObjects(photo, label);              // [{ corners, center, angle, scale, score, matches }]

// Count mixed parts lying apart on an even background: dark parts are holes in the bright area.
const gray = cv.gaussianBlur(cv.toGray(parts));
const outlines = cv.findSubpixelContours(gray, { level: cv.threshold(gray).level })
  .filter((c) => c.hole && measureContour(c.points).area > 200).map((c) => c.points);
const kinds = groupOutlines(outlines).map((g) => g.count);  // for example [12, 7, 3]

// Lay a new photo over an old one, then compare.
const fit = f.align(after, before);
const same = fit && cv.warpPerspective(after, { matrix: fit.matrix, width: before.width, height: before.height });
```

### What changed between two photos of the same sheet

`align` alone is not enough: what lies behind the sheet moves differently, and a rest of a few pixels lights up along letters. The whole recipe:

```js
import { load, perspectiveTransform, transformPoints } from "lenscv";
import { loadFeatures } from "lenscv/features";

const cv = await load(), f = await loadFeatures();
const sheet = cv.findSheet(before), other = cv.findSheet(after);
if (!sheet || !other) throw new Error("The whole sheet must be visible in both photos, on something darker");
if (sheet.aspect > 1 !== other.aspect > 1) other.corners.push(other.corners.shift()); // one photo shows it lying on its side
const H = 1400, W = Math.round(H * sheet.aspect), to = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];

// 1. View both sheets from straight above, then lay one exactly over the other.
const a = cv.warpPerspective(before, { matrix: perspectiveTransform(sheet.corners, to), width: W, height: H });
let b = cv.warpPerspective(after, { matrix: perspectiveTransform(other.corners, to), width: W, height: H });
const fit = f.align(b, a);                                 // null when there is too little print
if (fit) b = cv.warpPerspective(b, { matrix: fit.matrix, width: W, height: H });

// 2. `tolerance` and "open" remove what is left along letters, "close" joins the pieces of one change. The edge is left out.
const mask = cv.threshold(cv.difference(a, b, { tolerance: 2 }), { value: 60 });
for (let i = 0; i < mask.data.length; i++) { const x = i % W, y = (i - x) / W; if (Math.min(x, y, W - 1 - x, H - 1 - y) < 15) mask.data[i] = 0; }
const clean = cv.morphology(cv.morphology(mask, { operation: "open", size: 5 }), { operation: "close", size: 15 });

// 3. Boxes in pixels of the photo `before`.
const back = perspectiveTransform(to, sheet.corners);
const changes = cv.components(clean).components.map((c) => {
  const p = transformPoints([[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => ({ x: c.x + i * c.width, y: c.y + j * c.height })), back);
  const x = Math.min(...p.map((q) => q.x)), y = Math.min(...p.map((q) => q.y));
  return { x, y, width: Math.max(...p.map((q) => q.x)) - x, height: Math.max(...p.map((q) => q.y)) - y };
});
```

Changes smaller than about 5 pixels of the straightened sheet (0.4% of its height), pale changes and changes at the edge are not found. If the light differs a lot between the photos, compare `cv.flattenLight(cv.toGray(a))` and the same of `b`; colors are then ignored.

| Function | What it does |
|---|---|
| `f.findObjects(image, reference, {max?, minScore?})` | All places of a printed, flat thing. `score` is the share of the reference that is really seen |
| `f.align(image, reference)` | The matrix that lays `image` over `reference`, or null |
| `matchOutlines(outlines, reference, {maxDifference?, scale?, mirrored?})` | The outlines with the same shape, with turn, scale and difference. Defaults: `maxDifference` 0.015, `mirrored` **false** (a mirrored shape is another kind), any `scale` |
| `groupOutlines(outlines, {maxDifference?, sizeTolerance?, sameSize?, mirrored?})` | Kinds and their counts, largest first. Defaults: `maxDifference` 0.015, `mirrored` **true** (parts may lie on either side), `sameSize` true with `sizeTolerance` 0.1 |
| `f.detect(image)`, `f.match(a, b)`, `fitPerspective(matches)` | The single steps, for your own uses |

## What to know

- The reference of `findObjects` should show only the thing, straight on, filling the picture. The more pattern, the better: check `f.detect(reference).count`. Below about 150, small or tilted copies are missed.
- Things that share most of their design (the same label in two flavors) can be mixed up. Raise `minScore`.
- `matchOutlines` and `groupOutlines` work without `loadFeatures()`. They compare the outer outline only: holes inside a part are not seen, so a washer and a disc of the same size count as one kind.
- Outlines need parts that do not touch, seen from above. Parts that touch come out as one shape of another kind.
- Shapes that differ by less than 1.5% of their size count as the same: raise or lower `maxDifference`. A hexagon nut and a disc of the same size differ by 2%.
- It finds shapes and pictures you show it. It does not know what "a bottle" is: for that, use a machine learning model.

## How it was checked

Drawn scenes with real photographs and labels as patterns, any turn, sizes 0.4 to 2, tilts to 40 degrees, noise, blur and uneven light. One thing per photo: 93 of 96 found, corners typically 1 pixel off; OpenCV 4.12.0 (SIFT, ratio test, RANSAC) found 88 of the same photos. Several copies per photo: 253 of 270 found, none invented and none counted twice; 42 of 48 photos had exactly the right count, and 5 of the 6 others used a picture with very little pattern. Nothing found in 120 searches for things that were not there. Mixed plain parts (4 to 6 kinds, up to 26 pieces): the right count of every kind in 48 of 48 photos.
Not checked: real photographs of shelves or parts.
