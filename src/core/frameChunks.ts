/** تکه‌تکه‌کردن فریم‌های بزرگ برای لینک نزدیک (هر بایت‌پیلود Nearby حداکثر ۳۲KB است). */
export const PIECE_CHARS = 10_000;
const MAX_PIECES = 200; // ~2MB

export function splitFrame(frame: string, id: string): string[] {
  const n = Math.max(1, Math.ceil(frame.length / PIECE_CHARS));
  return Array.from({ length: n }, (_, i) =>
    JSON.stringify({ p: id, i, n, d: frame.slice(i * PIECE_CHARS, (i + 1) * PIECE_CHARS) })
  );
}

export class FrameAssembler {
  private pend = new Map<string, { n: number; parts: string[]; got: number; ts: number }>();

  /** یک تکه می‌گیرد؛ وقتی فریم کامل شد آن را برمی‌گرداند. */
  push(piece: string): string | null {
    let m: { p?: unknown; i?: unknown; n?: unknown; d?: unknown };
    try { m = JSON.parse(piece); } catch { return null; }
    if (!m || typeof m.p !== 'string' || m.p.length > 40 || typeof m.d !== 'string') return null;
    const i = m.i, n = m.n;
    if (typeof i !== 'number' || typeof n !== 'number') return null;
    if (!Number.isInteger(i) || !Number.isInteger(n) || n < 1 || n > MAX_PIECES || i < 0 || i >= n) return null;

    const now = Date.now();
    for (const [k, v] of this.pend) if (now - v.ts > 120_000) this.pend.delete(k);
    if (n === 1) return m.d;

    let a = this.pend.get(m.p);
    if (!a) {
      if (this.pend.size >= 20) return null;
      a = { n, parts: new Array<string>(n), got: 0, ts: now };
      this.pend.set(m.p, a);
    }
    if (a.n !== n) return null;
    if (a.parts[i] === undefined) { a.parts[i] = m.d; a.got++; }
    if (a.got === a.n) { this.pend.delete(m.p); return a.parts.join(''); }
    return null;
  }
}
