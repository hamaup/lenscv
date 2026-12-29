// 影の中や反射のある黒いカード。見つけるべき場面で見つからない、または警告なしの間違いがあれば失敗
import * as I from '../dist/index.js'; import fs from 'node:fs';
const cv = await I.load(), dir = process.argv[2], must = /^(plain|phone|half|lifted|gloss30)/; let bad = 0; const sum = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const j = JSON.parse(fs.readFileSync(`${dir}/${f}`)), m = cv.measureOnSheet({ width: j.w, height: j.h, data: new Uint8Array(fs.readFileSync(`${dir}/${f.replace('json', 'raw')}`)) }, { sheet: { width: 210, height: 297 } });
  const ok = m.parts.length === 1 && Math.abs(m.parts[0].length - 85.6) < 1.72 && Math.abs(m.parts[0].breadth - 54) < 1.08, s = sum[j.sc] ??= { 正しい: 0, 警告あり: 0, 警告なしの間違い: 0 };
  if (ok) s.正しい++; if (!m.reliable) s.警告あり++; if (!ok && m.reliable) s.警告なしの間違い++;
  if (!ok && (m.reliable || must.test(j.sc))) { bad++; console.log('×', f, m.parts.map(p => `${p.length.toFixed(1)}x${p.breadth.toFixed(1)}`).join(' '), m.warnings.map(w => w.code).join()); }
}
console.table(sum); console.log('黒いカードの失敗', bad); if (bad) process.exit(1);
