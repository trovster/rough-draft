import { clamp, lerp, smooth } from './maths'
import { STAGES } from './Stages'
import type { Stage } from './Stages'

export const STEP = 2 // metres between the points that a road is stored as
const REACH = 18 // how far the road shapes the land around it (m)
const CELL = 20, FIELD = 10, MARGIN = 320

export interface Near { d: number; s: number; y: number; side: number }

/** Blurs along the road, holding the first and last value beyond the ends. */
function blur(v: Float64Array, sigma: number) {
  const r = Math.ceil(sigma * 2.5), k = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-(((i - r) / sigma) ** 2) / 2)), sum = k.reduce((a, b) => a + b)
  return v.map((_, i) => k.reduce((a, w, j) => a + w * v[clamp(i + j - r, 0, v.length - 1)], 0) / sum)
}

/** The road and the land it crosses. Forward is +z at the start and +x is to the driver's left. */
export class Road {
  readonly length: number
  readonly count: number
  readonly x: Float64Array
  readonly y: Float64Array
  readonly z: Float64Array
  readonly heading: Float64Array
  /** Curvature (1/m), positive to the right. */
  readonly curve: Float64Array
  readonly bounds = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity }
  private cells = new Map<number, number[]>()
  private far: { w: number; h: number; d: Float32Array }

  readonly stage: Stage
  /** Flat this far from the middle (m), then it eases into the land. */
  private shelf: number
  constructor(stage = STAGES[0]) {
    this.stage = stage; this.shelf = stage.wall ? stage.wall + 2.4 : stage.half + 1.3
    this.length = stage.pieces.reduce((a, p) => a + p[0], 0)
    const n = this.count = Math.floor(this.length / STEP) + 1
    let raw = new Float64Array(n), crest = new Float64Array(n), start = 0
    for (const [len, deg, height = 0] of stage.pieces) {
      for (let i = 0; i < n; i++) {
        const s = i * STEP
        if (s >= start && s < start + len) raw[i] = deg * Math.PI / 180 / len
        crest[i] += height * Math.exp(-(((s - start - len / 2) / 7.5) ** 2) / 2)
      }
      start += len
    }
    this.curve = blur(raw, 4)
    this.x = new Float64Array(n); this.z = new Float64Array(n); this.heading = new Float64Array(n)
    for (let i = 1; i < n; i++) {
      const h = this.heading[i] = this.heading[i - 1] - (this.curve[i - 1] + this.curve[i]) / 2 * STEP, mid = (h + this.heading[i - 1]) / 2
      this.x[i] = this.x[i - 1] + Math.sin(mid) * STEP; this.z[i] = this.z[i - 1] + Math.cos(mid) * STEP
    }
    this.y = blur(this.x.map((x, i) => stage.land(x, this.z[i])), 16).map((y, i) => y + crest[i])
    const b = this.bounds
    for (let i = 0; i < n; i++) {
      const key = this.key(this.x[i], this.z[i]), cell = this.cells.get(key)
      if (cell) cell.push(i); else this.cells.set(key, [i])
      b.x0 = Math.min(b.x0, this.x[i] - MARGIN); b.x1 = Math.max(b.x1, this.x[i] + MARGIN)
      b.z0 = Math.min(b.z0, this.z[i] - MARGIN); b.z1 = Math.max(b.z1, this.z[i] + MARGIN)
    }
    // A coarse map of how far away the road is, which lifts the hills on either side into a valley.
    const w = Math.ceil((b.x1 - b.x0) / FIELD) + 1, h = Math.ceil((b.z1 - b.z0) / FIELD) + 1, d = new Float32Array(w * h)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let best = Infinity
      for (let k = 0; k < n; k += 4) best = Math.min(best, (this.x[k] - b.x0 - i * FIELD) ** 2 + (this.z[k] - b.z0 - j * FIELD) ** 2)
      d[j * w + i] = Math.sqrt(best)
    }
    this.far = { w, h, d }
  }

  private key(x: number, z: number) { return Math.floor(x / CELL) * 65536 + Math.floor(z / CELL) }

  /** Roughly how far the road is from anywhere on the map (m). */
  distance(x: number, z: number) {
    const { w, h, d } = this.far, fx = clamp((x - this.bounds.x0) / FIELD, 0, w - 1.001), fz = clamp((z - this.bounds.z0) / FIELD, 0, h - 1.001)
    const i = Math.floor(fx), j = Math.floor(fz), k = j * w + i
    return lerp(lerp(d[k], d[k + 1], fx - i), lerp(d[k + w], d[k + w + 1], fx - i), fz - j)
  }

  /** The nearest bit of road, or null when it is more than 18 m away. `side` is positive to the driver's left. */
  near(x: number, z: number): Near | null {
    let best = Infinity, at = -1, sum = 0, y = 0
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of this.cells.get(this.key(x + i * CELL, z + j * CELL)) ?? []) {
      const d = Math.hypot(this.x[k] - x, this.z[k] - z)
      if (d < best) { best = d; at = k }
      if (d < REACH) { const w = (1 - d / REACH) ** 8; sum += w; y += w * this.y[k] } // averaged, so two legs of a hairpin meet smoothly
    }
    if (best >= REACH) return null
    const fx = Math.sin(this.heading[at]), fz = Math.cos(this.heading[at]), dx = x - this.x[at], dz = z - this.z[at]
    const along = clamp(dx * fx + dz * fz, -STEP, STEP), side = dx * fz - dz * fx
    return { d: Math.hypot(side, dx * fx + dz * fz - along), s: clamp(at * STEP + along, 0, this.length), y: y / sum, side }
  }

  /** The land as it is drawn. Tyres feel a gentler kerb, and sink into a snow bank, or either would trip the car. */
  heightAt(x: number, z: number, felt = false) {
    const rise = Math.max(0, this.distance(x, z) - 16), { half, wall, place, valley } = this.stage, land = this.stage.land(x, z) + Math.min(46, valley * rise ** 1.22)
    const n = this.near(x, z)
    if (!n) return land
    const edge = place === 'city' ? 0.1 * smooth(half, half + (felt ? 1 : 0.2), n.d)
      : place === 'snow' ? 0.95 * smooth(wall! - (felt ? 0.1 : 0.6), wall! + 0.5, n.d) * (1 - smooth(wall! + 1.4, wall! + 4, n.d)) // banks left by the plough
      : -0.22 * Math.exp(-(((n.d - half - 1.5) / 0.8) ** 2)) // a shallow ditch
    return lerp(n.y, land, smooth(this.shelf, REACH - 1, n.d)) + edge
  }
  /** What the tyres feel: the same, with ruts and stones too small to draw. */
  groundAt(x: number, z: number) {
    const rough = this.stage.road.dust ? 1 : 0.35
    return this.heightAt(x, z, true) + rough * (0.011 * Math.sin(x * 2.3 + z * 0.7) * Math.sin(z * 1.9 - x * 0.4) + 0.014 * Math.sin(x * 0.83 + z * 1.21))
  }
  surfaceAt(x: number, z: number) { const n = this.near(x, z); return n && n.d < this.stage.half ? this.stage.road : this.stage.verge }
  /** How far a point is through the barrier, and the way back out. */
  wallAt(x: number, z: number) {
    const { wall } = this.stage, n = wall ? this.near(x, z) : null
    if (!n || n.s <= 0 || n.s >= this.length || Math.abs(n.side) <= wall!) return null
    const { heading } = this.at(n.s), out = Math.sign(n.side)
    return { depth: Math.abs(n.side) - wall!, x: -out * Math.cos(heading), z: out * Math.sin(heading) }
  }

  /** A point on the road, `side` metres to the left of the middle. */
  at(s: number, side = 0) {
    const f = clamp(s / STEP, 0, this.count - 1.001), i = Math.floor(f), t = f - i, heading = lerp(this.heading[i], this.heading[i + 1], t)
    return { x: lerp(this.x[i], this.x[i + 1], t) + Math.cos(heading) * side, y: lerp(this.y[i], this.y[i + 1], t), z: lerp(this.z[i], this.z[i + 1], t) - Math.sin(heading) * side, heading }
  }
}
