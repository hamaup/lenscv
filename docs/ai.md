# lenscv/ai: use the answers of machine learning models

> **Experimental.** Not checked with real phone photos or videos yet, nor in Safari or Firefox. Functions may still change. See [How it was checked](#how-it-was-checked).

A separate entry of 8 KB (gzip). LensCV has no model of its own. Run any model with [ONNX Runtime Web](https://onnxruntime.ai/docs/tutorials/web/), transformers.js, MediaPipe or TensorFlow.js. This part makes the photo ready for the model, reads the answer, and works with it: follow, count, measure.

```js
import { load, measureContour } from "lenscv";
import { toTensor, readDetections, maskOf, fromResults, ObjectTracker, LineCounter, Zone } from "lenscv/ai";

// 1. Your own ONNX model, for example yolo11n-seg. `labels`: its names, in order.
const prepared = toTensor(photo, { width: 640, height: 640 });
const input = new ort.Tensor("float32", prepared.data, prepared.dims);
const output = await session.run({ [session.inputNames[0]]: input });
const things = readDetections(output, { prepared, labels });   // [{ x, y, width, height, label, score }] in pixels of the photo

// 2. Exact shape and area of the first thing (models that cut things out).
const cv = await load();
const outline = cv.findSubpixelContours(maskOf(things[0]), { level: 127.5 })
  .sort((a, b) => measureContour(b.points).area - measureContour(a.points).area)[0];
const area = measureContour(outline.points).area;

// 3. Count people that cross a line in a video.
const tracker = new ObjectTracker();
const door = new LineCounter({ from: { x: 0, y: 300 }, to: { x: 640, y: 300 } });
const room = new Zone({ area: [{ x: 0, y: 300 }, { x: 640, y: 300 }, { x: 640, y: 480 }, { x: 0, y: 480 }] });
for (const found of answers) {                                 // one answer of transformers.js, MediaPipe or coco-ssd per picture
  const people = tracker.update(fromResults(found));           // every thing has an `id` that stays the same
  door.update(people);                                         // door.forward, door.backward
  const { inside } = room.update(people);                      // [{ id, pictures }]
}
```

| Function | What it does |
|---|---|
| `toTensor(image, options)` | Resizes with or without borders, orders colors, scales values |
| `readDetections(output, {prepared, labels?, format?, minScore?, overlap?, points?})` | Boxes in pixels of the photo, without doubles. Finds out the kind of model from the shapes |
| `maskOf(detection)`, `toMask(tensor, {prepared})` | Exact shapes, background removal and other picture-like answers, in the size of the photo |
| `fromResults(results)` | The same boxes from transformers.js, MediaPipe and coco-ssd |
| `removeOverlaps(detections)` | Keeps the surest of boxes that lie over each other |
| `ObjectTracker`, `LineCounter`, `Zone` | Numbers for things in a video, crossings, who is where and for how long |

## What to know

- Kinds of models read: YOLO v8, v9, 11 (`"yolo"`), v5 and v7 (`"yolo-objectness"`), YOLOX (`"yolox"`), v10 and others that give final boxes (`"boxes"`), DETR and RT-DETR. When the kind is not clear you get an error that says what to pass, not wrong boxes.
- `toTensor` must do what the model was trained with. YOLOX wants `{ place: "corner", order: "bgr", scale: 1 }`, many others `mean` and `std`.
- For body points pass `points: 17` (or the number of your model).
- The tracker needs about 10 or more pictures per second. Give it weak detections too (`minScore: 0.1` in `readDetections`): they help while a thing is half hidden. It looks only at boxes, not at faces or clothes, so two people who meet behind a wall can swap numbers.
- `LineCounter` takes the feet (bottom of the box). `margin` keeps things that tremble on the line from being counted twice.
- Check the license of the model you use. Some, such as the YOLO models of Ultralytics, have conditions for closed products.

## How it was checked

- With six real models (YOLOX, YOLOv10, YOLO11, YOLO11-seg, YOLOv8-pose, YOLOS) on four photos: the same 96 boxes as reading them with Python OpenCV (`NMSBoxes`), less than 0.001 pixels apart. Cut-out shapes agree by more than 99.7%.
- `toTensor` and `cv2.resize`: less than 0.001 of 255 apart.
- `fromResults`: with real output of transformers.js; for MediaPipe and coco-ssd with the shapes in their type definitions.
- Tracker, on 48 made videos of 6 to 30 people who pass behind each other, with missed and false detections, not used for tuning: 42 changed numbers, ByteTrack (`supervision` 0.26.1) 65. IDF1 0.931 and 0.926.
- 100 things per picture take 1 ms on one core of a server.

Not checked: RT-DETR, YOLO v5 and v7 with real models, and real videos.
