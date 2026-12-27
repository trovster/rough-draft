export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** What is left after dividing, never negative. */
export const mod = (v: number, n: number) => (v % n + n) % n
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
/** Repeatable random numbers from 0 to 1. */
export const random = (seed: number) => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
