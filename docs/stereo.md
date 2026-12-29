# lenscv/stereo: sizes and distances in space

> **Experimental.** Not checked with real phone photos or videos yet, nor in Safari or Firefox. Functions may still change. See [How it was checked](#how-it-was-checked).

A separate entry of 24 KB (gzip). It works from two or more photos of the same, unmoved scene.

| What you want | Use |
|---|---|
| Length and height of a thing that does not lie flat on the paper | `measureScene`: two or three phone photos with a sheet or card in them |
| How the camera moved between two photos | `relativePose` |
| Where the camera stands, from points you know | `cameraPosition` |
| Places of points seen by several cameras | `triangulate` |
| How far away everything is, for two cameras side by side | `rectify`, `depth`, `pointAt` |

```js
import { measureScene, distance, loadStereo, relativePose, pointAt } from "lenscv/stereo";

// A box next to an A4 sheet, photographed from two or three sides. Corners from findSheet of "lenscv", or marked by hand.
const scene = measureScene({
  photos: [
    { corners: corners1, points: { left: { x: 812, y: 401 }, right: { x: 1033, y: 455 } } },
    { corners: corners2, points: { left: { x: 640, y: 380 }, right: { x: 901, y: 377 } } },
  ],
  width: 1600, height: 1200,                  // size of the photos
  sheet: { width: 210, height: 297 },         // in mm
});
if (!scene.reliable) console.warn(scene.warnings.map((w) => w.message));
const wide = distance(scene.points.left, scene.points.right);  // in mm
const high = scene.points.left.z;                              // height above the sheet, in mm

// Two cameras side by side. `pairs`: the same points in both photos, for example from match of "lenscv/features".
const stereo = await loadStereo();
const second = relativePose({ first: pairs.map((p) => p.from), second: pairs.map((p) => p.to), lens });
const k = 60;                                 // real distance between the cameras in mm
const place = { rotation: second.rotation, position: { x: second.position.x * k, y: second.position.y * k, z: second.position.z * k } };
const pair = stereo.rectify(photo1, photo2, { lens, second: place });
const map = stereo.depth(pair.left, pair.right, { range: 64 });
const point = pointAt(map, pair, 160, 120);   // { x, y, z } in mm, or null where nothing is known
```

## What to know

- **`measureScene`**: nothing may move between the photos. Take them at a slant from sides 20 to 60 degrees apart, with the same zoom. Mark the same point exactly: one pixel of a 1600 pixel wide photo is about half a millimeter at arm's length. A small thing therefore has a larger error in percent. `uncertainty` of each point says how far off it may be.
- The sheet must lie flat and have the size you give. Corners may start anywhere and go either way around.
- **`relativePose`** cannot know the real distance between the cameras, only the direction. Multiply `position` by the real distance. When all points lie on one flat thing, two answers fit: look at `other`.
- **`depth`** needs cameras side by side, not one behind the other, and a scene with some pattern. Plain walls, glass and mirrors give no answer (NaN) or a wrong one.
- `lens` comes from `calibrate` of `lenscv/camera`. `rectify` also straightens the bending of the lens.
- Memory of `depth`: about 3 bytes for each pixel and step of `range`. 1280 x 960 with a range of 128 needs about 480 MB. Shrink large photos first.

## How it was checked

Against Python OpenCV 4.12.0:

- **Two cameras** (192 made scenes with 0.5 pixels of noise and up to half of the pairs wrong): the direction is typically off by 0.25 degrees, OpenCV 1.0 to 1.1. In 48 more scenes with one flat thing, all were reported as such.
- **Camera from known points**: same answer as `solvePnP` (160 cases). **Points from two cameras**: same error as `triangulatePoints`.
- **Real photos**: 13 pairs of a chessboard from OpenCV's samples. The sides of the squares come out within 0.4%, the diagonals within 0.3% (typical error).
- **Depth** on real photo pairs with known answers (shifts more than 2 pixels off, of all answers): motorcycle 3.2% (OpenCV's StereoSGBM 6.2%), aloe 2.3% (3.0%). It answers for 87 to 94% of the pixels, OpenCV for 88 to 94%.
- **`measureScene`** on 100 made scenes each, boxes of 2 to 18 cm beside an A4 sheet, marks 1 pixel off in 1600 x 1200 photos, lens unknown: typical error 1.2% with two photos, 0.7% with three.
- **Speed** on one core of a server: `depth` 640 x 480 with a range of 64 in 0.15 seconds.

Not checked: `measureScene` with real phone photos.
