// Small solvers shared by the entries.
export type V2 = [number, number];
/** Solve A x = b for a symmetric positive matrix (n x n, row by row). Changes A and b. false when it cannot be solved. */
export function solve(A: Float64Array, b: Float64Array, n: number): boolean {
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i * n + j]!; for (let k = 0; k < j; k++) s -= A[i * n + k]! * A[j * n + k]!;
    if (i === j) { if (!(s > 1e-300)) return false; A[i * n + i] = Math.sqrt(s); } else A[i * n + j] = s / A[j * n + j]!;
  }
  for (let i = 0; i < n; i++) { let s = b[i]!; for (let k = 0; k < i; k++) s -= A[i * n + k]! * b[k]!; b[i] = s / A[i * n + i]!; }
  for (let i = n - 1; i >= 0; i--) { let s = b[i]!; for (let k = i + 1; k < n; k++) s -= A[k * n + i]! * b[k]!; b[i] = s / A[i * n + i]!; }
  return true;
}

/** Best 3x3 perspective matrix from many points. */
export function homography(from: readonly V2[], to: readonly V2[]): number[] | null {
  const norm = (p: readonly V2[]) => { const n = p.length; let x = 0, y = 0, s = 0; for (const q of p) { x += q[0] / n; y += q[1] / n; } for (const q of p) s += Math.hypot(q[0] - x, q[1] - y) / n; return [x, y, s ? Math.SQRT2 / s : 0] as const; };
  const f = norm(from), t = norm(to); if (!f[2] || !t[2]) return null;
  const N = new Float64Array(64), b = new Float64Array(8);
  from.forEach((p, i) => {
    const x = (p[0] - f[0]) * f[2], y = (p[1] - f[1]) * f[2], u = (to[i]![0] - t[0]) * t[2], v = (to[i]![1] - t[1]) * t[2];
    for (const [r, w] of [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -v * x, -v * y], v]] as const) for (let j = 0; j < 8; j++) { b[j]! += r[j]! * w; for (let k = 0; k < 8; k++) N[j * 8 + k]! += r[j]! * r[k]!; }
  });
  let trace = 0; for (let j = 0; j < 8; j++) trace += N[j * 9]!;
  for (let j = 0; j < 8; j++) N[j * 9]! += trace * 1e-15;
  if (!solve(N, b, 8)) return null;
  for (let j = 0; j < 8; j++) if (N[j * 9]! < Math.sqrt(trace) * 1e-6) return null; // on one line
  const h = [...b, 1], a = [0, 1, 2].map(j => (h[j]! / t[2]) + t[0] * h[6 + j]!), c = [0, 1, 2].map(j => h[3 + j]! / t[2] + t[1] * h[6 + j]!), d = h.slice(6);
  return [a, c, d].flatMap(r => [r[0]! * f[2], r[1]! * f[2], r[2]! - r[0]! * f[2] * f[0] - r[1]! * f[2] * f[1]]);
}


/** Turn, size and shift [a, b, tx, ty] (x' = a x - b y + tx, y' = b x + a y + ty) that most pairs agree with, and which pairs those are. */
export function similarity(A: readonly V2[], B: readonly V2[], tol: number): { m: [number, number, number, number]; used: number[] } | null {
  const n = A.length; if (n < 2) return null; let seed = 9, best: number[] = [];
  const rnd = () => { seed = Math.imul(seed, 1103515245) + 12345 & 0x7fffffff; return seed / 0x7fffffff; };
  const good = (m: readonly number[], t: number) => { const r: number[] = []; for (let i = 0; i < n; i++) { const [x, y] = A[i]!; if (Math.hypot(m[0]! * x - m[1]! * y + m[2]! - B[i]![0], m[1]! * x + m[0]! * y + m[3]! - B[i]![1]) <= t) r.push(i); } return r; };
  const fit = (s: readonly number[]): [number, number, number, number] | null => { let x = 0, y = 0, u = 0, v = 0; const k = 1 / s.length; for (const i of s) { x += A[i]![0] * k; y += A[i]![1] * k; u += B[i]![0] * k; v += B[i]![1] * k; } let p = 0, q = 0, z = 0; for (const i of s) { const a = A[i]![0] - x, b = A[i]![1] - y, c = B[i]![0] - u, d = B[i]![1] - v; p += a * c + b * d; q += a * d - b * c; z += a * a + b * b; } if (!(z > 1e-9)) return null; const a = p / z, b = q / z; return [a, b, u - a * x + b * y, v - b * x - a * y]; };
  let m: [number, number, number, number] | null = null;
  for (let it = 0; it < 300 && best.length < 0.95 * n; it++) { const i = Math.floor(rnd() * n) % n, j = Math.floor(rnd() * n) % n; if (i === j) continue; const f = fit([i, j]); if (!f) continue; const g = good(f, tol); if (g.length > best.length) { best = g; m = f; } }
  for (let it = 0; it < 5 && best.length >= 2; it++) { const f = fit(best); if (!f) break; m = f; best = good(f, tol); }
  return m && best.length >= 2 ? { m, used: best } : null;
}
