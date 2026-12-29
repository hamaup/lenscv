# lenscv/camera: lenses

> **Experimental.** Not checked with real phone photos or videos yet, nor in Safari or Firefox. Functions may still change. See [How it was checked](#how-it-was-checked).

A separate entry of 12 KB (gzip). It straightens the bending of a lens, works out that bending from photos of a chessboard, and tells where a flat thing is.

**Do you need it?** Phone cameras usually straighten the picture themselves, so with their normal lens the gain is small. It matters for webcams, wide lenses, action cameras and machine cameras. On test pictures, bending like that of a webcam gave errors of 0.9% in `measureOnSheet`, and 0.14% after straightening.

```js
import { load } from "lenscv";
import { loadCamera, calibrate } from "lenscv/camera";

const cv = await load(), cam = await loadCamera();

// 1. Once per camera: photos of a printed chessboard, tilted 20 to 45 degrees in different directions, also near the edges.
const boards = photos.map((photo) => cam.findBoard(photo)).filter((b) => b);  // null = no board seen
const { lens, reliable, warnings } = calibrate(boards, { width: photos[0].width, height: photos[0].height });
if (!reliable) console.warn(warnings.map((w) => w.message));
const saved = JSON.stringify(lens);                                            // plain numbers: keep them

// 2. For every new photo from that camera.
const straight = cam.undistort(photo, JSON.parse(saved), { fit: "all" });
const result = cv.measureOnSheet(straight, { sheet: { width: 297, height: 210 } });
```

| Function | What it does |
|---|---|
| `cam.findBoard(image, {columns?, rows?})` | Finds a chessboard and its inner corners. Counts them itself unless you give the numbers |
| `calibrate(boards, {width, height, square?, terms?})` | The lens, the error in pixels, where each board was, and warnings |
| `cam.undistort(image, lens, {fit?, outside?})` | The straightened picture. `fit: "all"` keeps everything, `"same"` keeps the scale in the middle. `outside`: `"black"` or `"edge"` for areas the photo does not show |
| `undistortPoints`, `distortPoints` | The same for single points |
| `scaleLens(lens, {width, height})` | The lens for a shrunk or enlarged version of the same photo |
| `estimatePose({object, image, lens})` | Turn, place and tilt of a flat thing from 4 or more known points on it |

Warnings of `calibrate`: `TOO_FEW_VIEWS`, `VIEWS_ALIKE` (all boards seen from the same side), `EDGES_NOT_COVERED`, `ODD_VIEW` (one photo disagrees; `view` says which), `HIGH_ERROR`.

The numbers in `lens` mean the same as in OpenCV (`fx, fy, cx, cy`, and `k1, k2, p1, p2, k3`), so you can use a calibration made there.

## What it does not do

- Fisheye lenses of about 150 degrees and more need another formula.
- Zoom and focus change the lens. Calibrate with the setting you use.
- A board that is bent or only partly visible gives a smaller board or none.

## How it was checked

Against Python OpenCV 4.12.0. Straightened pictures: identical on 12 million values (40 pictures, random lenses). Calibration from the same corners: the same error to 13 digits. Pose: the same to 9 digits. Finding boards: 60 drawn photos with noise, blur, uneven light and tilts to 50 degrees, all 60 found, typical corner error 0.05 pixels (OpenCV 0.07); nothing found in 14 photos without a board. The 13 real chessboard photos that come with OpenCV: all found, focal length within 0.1%.
Not checked: boards photographed with phones, boards partly covered by a hand.
