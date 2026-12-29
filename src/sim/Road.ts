import { clamp, lerp, mod, smooth } from './maths'
import { STAGES } from './Stages'
import type { Stage } from './Stages'

export const STEP = 2 // metres between the points that a road is stored as
export const CREST_WIDTH = 7.5
const REACH = 18 // how far the road shapes the land around it (m)
const CELL = 20, FIELD = 10, MARGIN = 320
/** At a crossing the road climbs this much, and dips this much when it comes back underneath, over this distance (m). */
const UP = 3.3, DOWN = 2.3, RAMP = 38, LEVEL = (UP + DOWN) / 2

export interface Near { d: number; s: number; y: number; side: number }

/** Blurs along the road, holding the first and last value beyond the ends, or carrying on round a circuit. */
function blur(v: Float64Array, sigma: number, closed: boolean) {
  const r = Math.ceil(sigma * 2.5), k = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-(((i - r) / sigma) ** 2) / 2)), sum = k.reduce((a, b) => a + b)
  return v.map((_, i) => k.reduce((a, w, j) => a + w * v[closed ? mod(i + j - r, v.length) : clamp(i + j - r, 0, v.length - 1)], 0) / sum)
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
  readonly crests: { at: number; height: number }[] = []
  readonly bounds = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity }
  private cells = new Map<number, number[]>()
  private far: { w: number; h: number; d: Float32Array }

  readonly stage: Stage
  /** A circuit: its end is its beginning, and any distance along it wraps round. */
  readonly closed: boolean
  /** Where a circuit crosses itself: on the bridge, then under it, and half the length of the gap that the bridge crosses (m). */
  readonly bridge: { over: number; under: number; span: number } | null = null
  /** 1 on the bridge and its ramps, which aren't part of the land, -1 in the dip under it. */
  private level: Int8Array
  /** Flat this far from the middle (m), then it eases into the land. */
  private shelf: number
  constructor(stage = STAGES[0]) {
    this.stage = stage; this.closed = !!stage.laps; this.shelf = stage.wall ? stage.wall + 2.4 : stage.half + 1.3
    this.length = stage.pieces.reduce((a, p) => a + p[0], 0)
    const { closed } = this, n = this.count = Math.floor(this.length / STEP) + +!closed
    let raw = new Float64Array(n), crest = new Float64Array(n), start = 0
    for (const [len, deg, height = 0] of stage.pieces) {
      const at = start + len / 2
      if (height) this.crests.push({ at, height })
      for (let i = 0; i < n; i++) {
        const s = i * STEP
        if (s >= start && s < start + len) raw[i] = deg * Math.PI / 180 / len
        crest[i] += height * Math.exp(-(((s - at) / CREST_WIDTH) ** 2) / 2)
      }
      start += len
    }
    this.curve = blur(raw, 4, closed)
    this.x = new Float64Array(n); this.z = new Float64Array(n); this.heading = new Float64Array(n)
    for (let i = 1; i < n; i++) {
      const h = this.heading[i] = this.heading[i - 1] - (this.curve[i - 1] + this.curve[i]) / 2 * STEP, mid = (h + this.heading[i - 1]) / 2
      this.x[i] = this.x[i - 1] + Math.sin(mid) * STEP; this.z[i] = this.z[i - 1] + Math.cos(mid) * STEP
    }
    if (closed) { // the pieces nearly meet: spread what is missing over the whole lap
      const h = this.heading[n - 1], x = this.x[n - 1] + Math.sin(h) * STEP, z = this.z[n - 1] + Math.cos(h) * STEP
      for (let i = 0; i < n; i++) { this.x[i] -= x * i / n; this.z[i] -= z * i / n }
      this.bridge = this.crossing()
    }
    this.level = new Int8Array(n)
    this.y = blur(this.x.map((x, i) => stage.land(x, this.z[i])), 16, closed).map((y, i) => {
      if (!this.bridge) return y + crest[i]
      const { over, under, span } = this.bridge, up = this.gap(i * STEP, over), down = this.gap(i * STEP, under)
      this.level[i] = up < RAMP - 4 ? 1 : down < RAMP - 4 ? -1 : 0
      return y + crest[i] + UP * (1 - smooth(span, RAMP, up)) - DOWN * (1 - smooth(span, RAMP, down))
    })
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

  /** The one place where it comes back across itself. */
  private crossing() {
    let best = Infinity, over = 0, under = 0
    for (let i = 0; i < this.count; i++) for (let j = i + 40; j < Math.min(this.count, this.count + i - 40); j++) {
      const d = Math.hypot(this.x[i] - this.x[j], this.z[i] - this.z[j])
      if (d < best) { best = d; over = i; under = j }
    }
    const angle = this.heading[over] - this.heading[under], room = (this.stage.wall ?? this.stage.half) + 0.7
    return { over: over * STEP, under: under * STEP, span: Math.ceil(room * (1 + Math.abs(Math.cos(angle))) / Math.abs(Math.sin(angle))) }
  }
  /** How far apart two places are along the road, the short way round a circuit (m). */
  gap(a: number, b: number) { return this.closed ? Math.abs(mod(a - b + this.length / 2, this.length) - this.length / 2) : Math.abs(a - b) }
  /** The stored point nearest to a distance along the road. */
  index(s: number) { const i = Math.round(s / STEP); return this.closed ? mod(i, this.count) : clamp(i, 0, this.count - 1) }
  /** Whether this part of the road is a ramp or a bridge, standing on the land and not cut into it. */
  raised(s: number) { return this.level[this.index(s)] > 0 }

  private key(x: number, z: number) { return Math.floor(x / CELL) * 65536 + Math.floor(z / CELL) }

  /** Roughly how far the road is from anywhere on the map (m). */
  distance(x: number, z: number) {
    const { w, h, d } = this.far, fx = clamp((x - this.bounds.x0) / FIELD, 0, w - 1.001), fz = clamp((z - this.bounds.z0) / FIELD, 0, h - 1.001)
    const i = Math.floor(fx), j = Math.floor(fz), k = j * w + i
    return lerp(lerp(d[k], d[k + 1], fx - i), lerp(d[k + w], d[k + w + 1], fx - i), fz - j)
  }

  /**
   * The nearest bit of road, or null when it is more than 18 m away. `side` is positive to the driver's left.
   * Where there is a bridge, the height `y` of whatever is asking picks the road on it or the one under it. Without `y`, either will do.
   */
  near(x: number, z: number, y?: number): Near | null {
    let best = Infinity, at = -1, sum = 0, height = 0
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of this.cells.get(this.key(x + i * CELL, z + j * CELL)) ?? []) {
      if (y !== undefined && (this.level[k] > 0 && y < this.y[k] - LEVEL || this.level[k] < 0 && y > this.y[k] + LEVEL)) continue
      const d = Math.hypot(this.x[k] - x, this.z[k] - z)
      if (d < best) { best = d; at = k }
      if (d < REACH) { const w = (1 - d / REACH) ** 8; sum += w; height += w * this.y[k] } // averaged, so two legs of a hairpin meet smoothly
    }
    if (best >= REACH) return null
    const fx = Math.sin(this.heading[at]), fz = Math.cos(this.heading[at]), dx = x - this.x[at], dz = z - this.z[at]
    const along = clamp(dx * fx + dz * fz, -STEP, STEP), side = dx * fz - dz * fx
    return { d: Math.hypot(side, dx * fx + dz * fz - along), s: this.closed ? mod(at * STEP + along, this.length) : clamp(at * STEP + along, 0, this.length), y: height / sum, side }
  }

  /**
   * The land as it is drawn, or the bridge for something at height `y` up there with it.
   * Tyres feel a gentler kerb, and sink into a snow bank, or either would trip the car.
   */
  heightAt(x: number, z: number, y = -Infinity, felt = false) {
    const rise = Math.max(0, this.distance(x, z) - 16), { half, wall, place, valley } = this.stage, land = this.stage.land(x, z) + Math.min(46, valley * rise ** 1.22)
    const n = this.near(x, z, y)
    if (!n) return land
    const edge = place === 'city' ? 0.1 * smooth(half, half + (felt ? 1 : 0.2), n.d)
      : place === 'snow' ? 0.95 * smooth(wall! - (felt ? 0.1 : 0.6), wall! + 0.5, n.d) * (1 - smooth(wall! + 1.4, wall! + 4, n.d)) // banks left by the plough
      : wall ? 0 : -0.22 * Math.exp(-(((n.d - half - 1.5) / 0.8) ** 2)) // a shallow ditch
    return lerp(n.y, land, smooth(this.shelf, REACH - 1, n.d)) + edge
  }
  /** What the tyres feel: the same, with ruts and stones too small to draw. */
  groundAt(x: number, z: number, y?: number) {
    const rough = this.stage.road.dust ? 1 : 0.35
    return this.heightAt(x, z, y, true) + rough * (0.011 * Math.sin(x * 2.3 + z * 0.7) * Math.sin(z * 1.9 - x * 0.4) + 0.014 * Math.sin(x * 0.83 + z * 1.21))
  }
  surfaceAt(x: number, z: number, y?: number) { const n = this.near(x, z, y); return n && n.d < this.stage.half ? this.stage.road : this.stage.verge }
  /** How far a point is through the barrier, and the way back out. */
  wallAt(x: number, z: number, y?: number) {
    const { wall } = this.stage, n = wall ? this.near(x, z, y) : null
    if (!n || !this.closed && (n.s <= 0 || n.s >= this.length) || Math.abs(n.side) <= wall!) return null
    const { heading } = this.at(n.s), out = Math.sign(n.side)
    return { depth: Math.abs(n.side) - wall!, x: -out * Math.cos(heading), z: out * Math.sin(heading) }
  }

  /** A point on the road, `side` metres to the left of the middle. */
  at(s: number, side = 0) {
    const n = this.count, f = this.closed ? mod(s / STEP, n) : clamp(s / STEP, 0, n - 1.001), i = Math.floor(f), j = (i + 1) % n, t = f - i, heading = lerp(this.heading[i], this.heading[j], t)
    return { x: lerp(this.x[i], this.x[j], t) + Math.cos(heading) * side, y: lerp(this.y[i], this.y[j], t), z: lerp(this.z[i], this.z[j], t) - Math.sin(heading) * side, heading }
  }
}
