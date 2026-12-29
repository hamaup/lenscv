# lenscv/motion: what moves in a video

> **Experimental.** Not checked with real phone photos or videos yet, nor in Safari or Firefox. Functions may still change. See [How it was checked](#how-it-was-checked).

A separate entry of 18 KB (gzip). Give it the pictures of a video or a camera one after another.

| What you want | Use |
|---|---|
| Follow one thing you point at | `follow`, then `update` |
| See what moves in front of a camera that stands still | `watch`, then `update` |
| Take the shake out of a video | `motionBetween`, then `steady` |
| Know where single points go | `goodPoints`, `trackPoints` |

```js
import { load } from "lenscv";
import { loadMotion, steady } from "lenscv/motion";

const cv = await load(), motion = await loadMotion();

// Follow one thing. The box is where it is in the first picture.
const tracker = motion.follow(pictures[0], { x: 100, y: 80, width: 60, height: 50 });
for (const picture of pictures.slice(1)) {
  const { box, found } = tracker.update(picture);      // found is false while the thing is hidden
}

// Boxes around everything that moves (the camera stands still).
const detector = motion.watch();
for (const picture of pictures) {
  const { mask, ready } = detector.update(picture);    // ready is false for the first ten pictures
  if (ready) boxes = cv.components(mask).components.filter((c) => c.area > 200);
}

// Take the shake out.
const frames = pictures.map((p) => motion.frame(p));   // prepared once, used twice
const moves = frames.slice(1).map((f, i) => motion.motionBetween(frames[i], f));
const { matrices } = steady(moves);
const calm = pictures.map((p, i) => cv.warpPerspective(p, { matrix: matrices[i], width: p.width, height: p.height }));
```

For a live camera use `new LiveSteady()` and call `next(motionBetween(before, now))`: it returns the matrix for the newest picture.

## What to know

- `follow` learns the thing from the first box: draw it close around the thing. It follows moving, growing, shrinking and light changes, but not a thing that turns by a large angle.
- Things with hardly any pattern (a plain dark patch) are lost more easily, most of all when the background changes behind them.
- After a thing was hidden, `follow` looks for it around the last place, in wider and wider steps. It does not search the whole picture. Two things that look the same can be mixed up.
- `watch` needs a camera that stands still. Shadows count as motion. Someone who stands still becomes part of the background after about 40 pictures (`memory` / 5).
- `steady` crops the edges a little, at most by `maxZoom` (1.15).
- Moving things are ignored by `motionBetween` as long as most of the picture stands still.

## How it was checked

Against Python OpenCV 4.12.0, on made videos where the right answer is known:

- **Points:** 5070 of 6680 within half a pixel. OpenCV's `calcOpticalFlowPyrLK` with the same window: 4380. The light changed between the pictures, which LensCV corrects and OpenCV does not.
- **Following:** 60 videos of 120 pictures with changing size, light and background, half of them with the thing hidden for 15 pictures. On 40 videos that were not used for tuning, the box was right (overlap above one half) in 88% of the pictures, and all 300 pictures without the thing were reported as not found. Nearly all misses are in 6 videos with a plain dark thing.
- **What moves:** F score 0.97 (OpenCV's MOG2: 0.87) on 6 videos with noise and changing light. On one real street video the result looks like OpenCV's.
- **Shake:** less than 1% of the added shake is left, 4.5% with `LiveSteady`. Slow camera movement stays.
- **Speed** on one core of a server, 1920 x 1080: 300 points and the camera motion in 18 ms, `watch` 35 ms. `follow` 14 ms at 480 x 360.

Not checked: phones, and real videos with a followed thing.
