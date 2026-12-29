// 型検査: 間違った使い方が見つかること。@ts-expect-error の行がエラーにならなければ失敗する
import { load, approxPolygon } from "../dist/index.js";
const cv = await load(); const im = { width: 1, height: 1, data: new Uint8Array(4) };
cv.gaussianBlur(im, { size: 5 }); const n: number = cv.threshold(cv.toGray(im)).value; approxPolygon(cv.findContours(cv.toGray(im))[0]!.points, { tolerance: n });
// @ts-expect-error 数値だけは渡せない
cv.gaussianBlur(im, 5);
// @ts-expect-error 設定が必要
cv.canny(im);
// @ts-expect-error 操作名の間違い
cv.morphology(im, { operation: "grow" });
// @ts-expect-error 大きさは3か5
cv.medianBlur(im, { size: 7 });
// @ts-expect-error 知らない設定
cv.findContours(im, { method: "simple" });
const m = cv.measureOnSheet(im, { sheet: { width: 297, height: 210 } }); const l: number | undefined = m.parts[0]?.length; const ok: boolean = m.reliable; void l; void ok; const ru: number | null | undefined = cv.measureOnSheet(im, { sheet: { width: 297, height: 210 }, ruler: "card" }).ruler; void ru;
if (m.warnings[0]?.code === "SHEET_SHAPE") cv.findTemplate(im, im, { minScore: 0.9 });
// @ts-expect-error 無い警告の名前
if (m.warnings[0]?.code === "SHADOW") cv.difference(im, im, { tolerance: 1 });
// @ts-expect-error 紙の大きさが必要
cv.measureOnSheet(im, {});
// @ts-expect-error 範囲は2つの数
cv.colorMask(im, { hue: 20 });
