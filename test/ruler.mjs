// カードを物差しにした測定。警告なしで 2% かつ 0.3mm を超える間違いが1つでもあれば失敗。使い方: ruler.mjs 写真のフォルダ
import * as I from '../dist/index.js'; import fs from 'node:fs';
const cv = await I.load(), dir = process.argv[2], sum = {}, bad = [], quant = (a, f) => a.length ? +[...a].sort((x, y) => x - y)[Math.floor((a.length - 1) * f)].toFixed(2) : null;
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const j = JSON.parse(fs.readFileSync(`${dir}/${f}`)), im = { width: j.w, height: j.h, data: new Uint8Array(fs.readFileSync(`${dir}/${f.replace('json', 'raw')}`)) }, sheet = { width: 210, height: 297 };
  const run = o => { const m = cv.measureOnSheet(im, o), e = []; for (const it of j.items.filter(i => i.name === 'obj')) { let b = null; for (const p of m.parts) { const l = Math.abs(p.length - it.l), w = Math.abs(p.breadth - it.b), r = Math.max(l / it.l, w / it.b) * 100; if (r < 30 && (!b || r < b[0])) b = [r, Math.max(l / it.l > .02 ? l : 0, w / it.b > .02 ? w : 0)]; } if (b) e.push(b); } return { m, e }; };
  const a = run({ sheet }), b = run({ sheet, ruler: 'card' }), s = sum[j.sc] ??= { 枚: 0, カードあり: 0, 警告なし: 0, なし: [], カード: [], 間違い: 0 };
  s.枚++; if (b.m.ruler != null) s.カードあり++; s.なし.push(...a.e.map(x => x[0])); s.カード.push(...b.e.map(x => x[0]));
  if (b.m.reliable) { s.警告なし++; for (const [r, mm] of b.e) if (r > 2 && mm > .3) { s.間違い++; bad.push(`${f} ${r.toFixed(2)}% ${mm.toFixed(2)}mm`); } }
}
console.table(Object.fromEntries(Object.entries(sum).map(([k, s]) => [k, { ...s, なし: undefined, カード: undefined, 'なし 中央%': quant(s.なし, .5), 'カード 中央%': quant(s.カード, .5), 'カード 95%': quant(s.カード, .95) }])));
console.log('カードの物差し: 警告なしの間違い', bad.length); for (const b of bad) console.log(' ×', b); if (bad.length) process.exit(1);
