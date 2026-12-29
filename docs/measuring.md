# Measuring: details

## Measuring step by step

`measureOnSheet` does all this and more. Use the steps for your own variations, in even light: dark parts on A4, the whole sheet visible.

```js
import { load, measureContour, approxPolygon, orderCorners, perspectiveTransform, minAreaRect } from "lenscv";

const cv = await load();
const PX = 5, W = 297 * PX, H = 210 * PX;                    // 5 pixels per mm
const gray = cv.gaussianBlur(cv.toGray(image));

// 1. The paper is the largest bright outline. Reduce it to 4 corners.
const [paper] = cv.findSubpixelContours(gray, { level: cv.threshold(gray).level }) // halfway between dark and bright
  .map((c) => ({ ...c, ...measureContour(c.points) })).sort((a, b) => b.area - a.area);
const found = approxPolygon(paper.points, { tolerance: paper.perimeter * 0.02 });
if (found.length !== 4) throw new Error("The whole paper is not visible");
const corners = orderCorners(found), side = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
if (side(corners[0], corners[1]) < side(corners[1], corners[2])) corners.push(corners.shift()); // photo taken upright

// 2. View it from straight above. Pixel centers are at whole numbers, so the image edge is at -0.5.
const matrix = perspectiveTransform(corners,
  [{ x: -0.5, y: -0.5 }, { x: W - 0.5, y: -0.5 }, { x: W - 0.5, y: H - 0.5 }, { x: -0.5, y: H - 0.5 }]);
const top = cv.warpPerspective(gray, { matrix, width: W, height: H });

// 3. Dark parts are holes in the bright paper. Measure each one.
const sizes = cv.findSubpixelContours(top, { level: cv.threshold(top).level })
  .filter((c) => c.hole && measureContour(c.points).area > 20 * PX * PX) // ignore specks under 20 mm²
  .map((c) => minAreaRect(c.points))
  .map((r) => ({ length: r.length / PX, breadth: r.breadth / PX, angle: r.angle })); // mm, mm, degrees
```

If the light is uneven, insert `const flat = cv.flattenLight(top)` before step 3 and use it instead of `top`.

## Accuracy

### Basic functions

Compared with Python OpenCV 4.12.0 on 812 images: 8 photos and 500 random images of 1 to 40 pixels per side for the basic functions, 304 more images for area shrinking, differences, colors and templates. Gray, blur, median, thresholds, morphology, Canny, components, contours with their parents, and polygons: identical. Resize and perspective: every pixel within 1 of 255. Sub-pixel outlines: equal to scikit-image within rounding. Area shrinking within 1, difference identical, color ranges equal to OpenCV's floating-point HSV, template scores within 0.001 (for templates of 3 x 2 pixels compared with a direct 64-bit calculation, because OpenCV itself is off by up to 0.04 there). OpenCV 5 changed its perspective interpolation, so that function differs slightly from version 5.

### measureOnSheet

Synthetic photos with random camera angle, light drop of 0 to 70%, shadows, noise and blur. In 1,600 of them, no size was off by more than 2% or 0.3 mm (whichever is larger) without a warning. With a light drop of up to 50% and no shadow, 99% were measured correctly without a warning; the rest carried a warning. Shadows and stronger drops give warnings much more often. The hard scenes in `test/hard.py` and `test/hard2.py` (shadows beside parts, pale parts, wrong paper size and so on) also gave no unwarned error, apart from the cases listed in the README under "What it cannot notice". We also tried 12 photos that strangers took with phones or webcams (0.1 to 3 megapixels). In the only one with standard-size things, two 59 x 86 mm trading cards measured 59.3 x 86.5 and 59.2 x 86.3 without a warning. Every other photo gave at least one warning. Two phone photos of a black 85.6 x 54.0 mm card measured 84.4 x 53.1 (1.6% small) and 80.3 x 51.8 (6% small), both with a warning. In the second, the paper was probably not A4: its shape did not match. A white card on white paper measured 85.6 x 54.0, with the warning that white things always carry. Safari and Firefox have not been tested systematically yet.

White things on white paper: in 32 computer-made scenes that were not used during development, 47 of 56 things were within 2% or 0.6 mm, 4 were further off and 5 were missed. In 24 photos with only paper, wrinkles or shadows, nothing was measured by mistake.
