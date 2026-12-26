import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, CylinderGeometry, Group, LatheGeometry, Mesh, SphereGeometry, SRGBColorSpace, TubeGeometry, Vector2, Vector3,
} from 'three'
import type { Texture } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CAR } from '../sim/Vehicle'
import { clamp, lerp } from '../sim/maths'
import type { Pace } from '../sim/Notes'
import { COLOUR, inkMaterial, repaint } from './Ink'

/**
 * A small sixties rally car, after ZJ's "Quill - Mini cooper 1275S RALLY" (CC Attribution, linked in the README) but drawn from scratch:
 * round lights, four more across the grille, upright cabin, white roof, wheels at the corners. Metres, nose to +z, wheels on y = 0.
 */
const PAINT = { fill: COLOUR.red, paint: true }, NOSE = 1.49, TAIL = -1.5, AXLE = 1.02, MIDDLE = 0.52, RIM_Y = 1.28

/** A rounded square's edge: how far across it reaches at t, from -1 to 1. A higher n has tighter corners. */
const round = (t: number, n: number) => Math.max(0, 1 - Math.min(1, Math.abs(t)) ** n) ** (1 / n)
/** A smooth line through points sorted by their first number. */
function line(points: [number, number][]) {
  return (t: number) => {
    const i = clamp(points.findIndex(p => p[0] >= t), 1, points.length - 1) || points.length - 1, [a, b] = [points[i - 1], points[i]], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1)
    return lerp(a[1], b[1], k * k * (3 - 2 * k) * 0.35 + k * 0.65)
  }
}

// The lower body: a section across the car at each point along it, closing up at the nose and tail.
const closing = (z: number, n: number) => z > 0.92 ? round((z - 0.92) / (NOSE - 0.92), n) : z < -1.02 ? round((z + 1.02) / (TAIL + 1.02), n) : 1
const beltLine = line([[TAIL, 0.8], [-1.36, 0.87], [-1.15, 0.912], [0.6, 0.915], [1, 0.875], [1.3, 0.8], [NOSE, 0.735]])
const width = (z: number) => 0.7 * closing(z, 3.6)
const top = (z: number) => MIDDLE + (beltLine(z) - MIDDLE) * closing(z, 3.6)
const bottom = (z: number) => MIDDLE - 0.31 * closing(z, 5)
const shoulder = (z: number) => z > 0.5 ? lerp(4, 2.7, clamp((z - 0.5) / 0.4, 0, 1)) : 4
const bodyHalf = (y: number, z: number) => y > MIDDLE ? width(z) * round((y - MIDDLE) / Math.max(1e-6, top(z) - MIDDLE), shoulder(z)) : width(z) * (1 - 0.07 * ((MIDDLE - y) / 0.31) ** 2)
const inBody = (x: number, y: number, z: number) => z < NOSE && z > TAIL && y < top(z) && y > bottom(z) && Math.abs(x) < bodyHalf(y, z)

// The cabin: a rounded box that narrows towards the roof.
const cabin = (y: number) => {
  const front = 0.6 - (y - 0.9) * 0.88, back = -1.33 + (y - 0.9) * 0.6
  return { w: 0.655 - 0.12 * Math.max(0, (y - 0.8) / 0.48) ** 1.15, middle: (front + back) / 2, half: (front - back) / 2 }
}
const inCabin = (x: number, y: number, z: number) => {
  if (y > RIM_Y || y < 0.7) return false
  const c = cabin(y); return Math.abs(x) < c.w * round((z - c.middle) / c.half, 5)
}

/** A surface from a grid of points, `across` + 1 to a row. */
function sheet(points: number[], across: number, uv?: number[]) {
  const g = new BufferGeometry(), rows = points.length / 3 / (across + 1), index: number[] = []
  for (let r = 0; r + 1 < rows; r++) for (let i = 0; i < across; i++) { const a = r * (across + 1) + i, b = a + across + 1; index.push(a, b, a + 1, a + 1, b, b + 1) }
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv ?? new Array(points.length / 3 * 2).fill(0)), 2))
  g.setIndex(index); g.computeVertexNormals()
  // Every sheet should face away from the middle of the car, or it would lie in its own shadow.
  const p = g.attributes.position, n = g.attributes.normal
  let out = 0
  for (let i = 0; i < p.count; i++) out += p.getX(i) * n.getX(i) + (p.getY(i) - 0.6) * n.getY(i) + p.getZ(i) * n.getZ(i)
  if (out < 0) { g.setIndex(index.reverse()); g.computeVertexNormals() }
  return g
}

type Side = 'front' | 'back' | 'left' | 'right' | 'top'
/**
 * A panel laid over a solid, seen from one side: windows, doors, plates, lights. `shape` gives the two coordinates across that view
 * for u and v from -1 to 1. Each point drops onto the solid and then stands off it by `lift`.
 */
function panel(solid: typeof inBody, side: Side, shape: (u: number, v: number) => [number, number], { n = 7, lift = 0.004, fine = 14 } = {}) {
  const points: number[] = [], uv: number[] = [], s = side === 'back' || side === 'right' ? -1 : 1
  for (let j = 0; j <= fine; j++) for (let i = 0; i <= fine; i++) {
    const u = Math.sin((i / fine - 0.5) * Math.PI), v = (j / fine * 2 - 1) * round(u, n), [a, b] = shape(u, v)
    const at = (d: number): [number, number, number] => side === 'top' ? [a, d, b] : side === 'left' || side === 'right' ? [d * s, b, a] : [a, b, d * s]
    let inner = side === 'top' ? 0.6 : 0, outer = 2
    for (let k = 0; k < 22; k++) { const mid = (inner + outer) / 2; if (solid(...at(mid))) inner = mid; else outer = mid }
    points.push(...at(outer + lift)); uv.push(u / 2 + 0.5, v / 2 + 0.5)
  }
  return sheet(points, fine, uv)
}
/** A panel's shape: a rectangle by its middle and half sizes. The view from the back or the left is mirrored, so that lettering reads properly. */
const rect = (side: Side, x: number, y: number, w: number, h: number) => (u: number, v: number): [number, number] => [x + u * w * (side === 'back' || side === 'left' ? -1 : 1), y + v * h * (side === 'top' ? -1 : 1)]

function bodyShell() {
  const ends = [0, 0.15, 0.3, 0.44, 0.56, 0.67, 0.76, 0.84, 0.9, 0.94, 0.965, 0.982, 0.992, 0.997, 0.9993, 1], arch = 0.335
  const zs: [number, number][] = [ // the last number is which side of an arch's edge this section is on
    ...ends.map(t => lerp(0.92, NOSE, t)), ...ends.map(t => lerp(-1.02, TAIL, t)), ...Array.from({ length: 12 }, (_, i) => lerp(-0.9, 0.8, i / 11)),
    ...[-AXLE, AXLE].flatMap(c => Array.from({ length: 21 }, (_, i) => c - Math.cos(i / 20 * Math.PI) * arch * 0.9999)),
  ].map((z): [number, number] => [z, 0]).concat([-AXLE, AXLE].flatMap(c => [[c - arch * 1.0001, 0], [c + arch * 1.0001, 0]] as [number, number][])).sort((a, b) => b[0] - a[0])
  const points: number[] = [], low = 7, high = 16, across = (low + high) * 2 + 3
  for (const [z] of zs) {
    let floor = bottom(z)
    for (const c of [-AXLE, AXLE]) if (Math.abs(z - c) < arch) floor = Math.max(floor, CAR.wheelRadius + Math.sqrt(arch * arch - (z - c) ** 2))
    const waist = Math.max(floor, MIDDLE + (0.63 - MIDDLE) * closing(z, 3.6)), half: [number, number][] = [[0, floor]]
    for (let i = 0; i <= low; i++) { const y = lerp(floor, waist, i / low); half.push([bodyHalf(y, z), y]) }
    const from = Math.asin(clamp((waist - MIDDLE) / Math.max(1e-6, top(z) - MIDDLE), 0, 1) ** (shoulder(z) / 2))
    for (let i = 1; i <= high; i++) { const a = lerp(from, Math.PI / 2, i / high), m = 2 / shoulder(z); half.push([width(z) * Math.max(0, Math.cos(a)) ** m, MIDDLE + (top(z) - MIDDLE) * Math.sin(a) ** m]) }
    for (const [x, y] of half) points.push(x, y, z)
    for (const [x, y] of half.slice().reverse()) points.push(-x, y, z)
  }
  return sheet(points, across)
}
const ring = (y: number, scale = 1, n = 5, count = 72) => Array.from({ length: count + 1 }, (_, i) => {
  const a = i / count * Math.PI * 2, c = cabin(Math.min(y, RIM_Y)), p = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / n)
  return new Vector3(p(Math.cos(a)) * c.w * scale, y, c.middle + p(Math.sin(a)) * c.half * scale)
})
const cabinShell = () => sheet(Array.from({ length: 11 }, (_, i) => ring(lerp(0.7, RIM_Y, i / 10))).flat().flatMap(p => p.toArray()), 72)
const roofShell = () => sheet([1, 0.985, 0.95, 0.88, 0.78, 0.6, 0.4, 0.2, 0].map(r => ring(RIM_Y + 0.075 * round(r, 2.6), r, lerp(3, 5, r))).flat().flatMap(p => p.toArray()), 72)
const tube = (points: Vector3[], r: number, closed = false, sides = 7) => new TubeGeometry(new CatmullRomCurve3(points, closed), points.length * 3, r, sides, closed)
const disc = (r: number, depth: number, x: number, y: number, z: number, sides = 26) => new CylinderGeometry(r, r, depth, sides).rotateX(Math.PI / 2).translate(x, y, z)
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z)

/** Redraws the lettering on every part, once the font has loaded or the number changes. */
const redraw: (() => void)[] = []
function lettering(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), c = canvas.getContext('2d')!, t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8
  const paint = () => { c.setTransform(1, 0, 0, 1, 0, 0); c.textAlign = 'center'; c.textBaseline = 'middle'; draw(c); t.needsUpdate = true }
  paint(); redraw.push(paint); void document.fonts.load("italic 800 80px 'Barlow Condensed'").then(paint)
  return t
}
const write = (c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, colour: string, wide?: number) => { c.font = `italic 800 ${size}px 'Barlow Condensed', sans-serif`; c.fillStyle = colour; c.fillText(text, x, y, wide) }

/** Collects parts and joins those with the same colour into one mesh. Every part keeps its own outline. */
class Kit {
  /** What the bodywork is painted with. */
  readonly paint = inkMaterial({ fill: COLOUR.red, moving: true, id: 40 })
  private parts = new Map<string, { fill?: string; map?: Texture; paint: boolean; list: BufferGeometry[] }>()
  private count = 0
  private panel = 0
  add(g: BufferGeometry, { fill, map, tone = 0, thin = false, paint = false }: { fill?: string; map?: Texture; tone?: number; thin?: boolean; paint?: boolean } = {}) {
    const flat = g.index ? g.toNonIndexed() : g, n = flat.attributes.position.count
    if (thin) this.panel++; else { this.count++; this.panel = 0 } // a thin part belongs to the one before it, so only a light line goes round it
    const ink = new Float32Array(n * 2).map((_, i) => i % 2 ? tone : this.panel)
    flat.setAttribute('ink', new BufferAttribute(ink, 2)); flat.setAttribute('inkEach', new BufferAttribute(new Float32Array(n).fill(this.count), 1))
    for (const k of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv', 'ink', 'inkEach'].includes(k)) flat.deleteAttribute(k)
    const key = `${fill}${map?.uuid}${paint}`, part = this.parts.get(key) ?? { fill, map, paint, list: [] }
    part.list.push(flat); this.parts.set(key, part)
  }
  build() {
    const group = new Group()
    for (const { fill, map, paint, list } of this.parts.values()) {
      const mesh = new Mesh(mergeGeometries(list), paint ? this.paint : inkMaterial({ fill, map, moving: true, id: 40 }))
      mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh)
    }
    return group
  }
}

function wheel(kit: Kit, turn = (g: BufferGeometry) => g.rotateZ(-Math.PI / 2)) {
  const r = CAR.wheelRadius, w = 0.085
  // A lathe turns round y, so y runs across the tyre, with + on the outside.
  const tyre = [[0.165, -w], [r * 0.93, -w], [r * 0.985, -w * 0.8], [r, -w * 0.5], [r, w * 0.5], [r * 0.985, w * 0.8], [r * 0.93, w], [0.18, w], [0.165, w * 0.8]].map(([x, y]) => new Vector2(x, y))
  kit.add(turn(new LatheGeometry(tyre, 36)), { tone: 0.85 })
  for (let i = 0; i < 22; i++) kit.add(turn(new BoxGeometry(0.014, w * 1.7, 0.03).translate(r, 0, 0).rotateY(i / 22 * Math.PI * 2)), { tone: 0.9, thin: true })
  kit.add(turn(new LatheGeometry([[0.168, w * 0.95], [0.15, w * 0.95], [0.14, w * 0.35], [0, w * 0.3]].map(([x, y]) => new Vector2(x, y)), 30)), { tone: 0.5 })
  for (let i = 0; i < 8; i++) kit.add(turn(new BoxGeometry(0.11, 0.022, 0.036).translate(0.092, w * 0.62, 0).rotateY(i / 8 * Math.PI * 2)), { fill: COLOUR.white, thin: i > 0 })
  kit.add(turn(new CylinderGeometry(0.045, 0.05, 0.04, 16).translate(0, w * 0.72, 0)), { fill: COLOUR.white })
  kit.add(turn(new CylinderGeometry(0.02, 0.02, 0.05, 8).translate(0, w * 0.76, 0)), { tone: 0.7, thin: true })
}

/** `number` is always two digits, from 00 to 99. */
export interface Livery { colour: Pace; number: string }
export interface CarModel { root: Group; body: Group; wheels: Group[]; aerial: Mesh; paint(livery: Livery): void }
export function carModel(livery: Livery): CarModel {
  const kit = new Kit(), glass = { tone: 0.42 }, chrome = { fill: COLOUR.white }, side = (f: (s: 1 | -1, side: Side) => void) => { f(1, 'left'); f(-1, 'right') }
  const lay = (solid: typeof inBody, s: Side, shape: ReturnType<typeof rect>, look: Parameters<Kit['add']>[1], options?: Parameters<typeof panel>[3]) => kit.add(panel(solid, s, shape, options), look)
  kit.add(bodyShell(), PAINT)
  lay(inBody, 'top', (u, v) => [u * lerp(0.42, 0.5, v / 2 + 0.5), lerp(1.36, 0.64, v / 2 + 0.5)], { ...PAINT, thin: true }, { n: 9 }) // bonnet
  side((_, s) => lay(inBody, s, rect(s, 0.07, 0.53, 0.44, 0.27), { ...PAINT, thin: true }, { n: 9 })) // doors
  lay(inBody, 'back', rect('back', 0, 0.66, 0.43, 0.17), { ...PAINT, thin: true })
  kit.add(cabinShell(), PAINT); kit.add(roofShell(), { fill: COLOUR.white })
  kit.add(tube(ring(RIM_Y, 1.012).slice(1), 0.013, true), PAINT)
  kit.add(box(1.06, 0.4, 2.7, 0, 0.42, 0), { tone: 1 }) // the dark inside of the wheel arches

  // Windows: a rubber frame, then the glass
  const pane = (s: Side, shape: (u: number, v: number) => [number, number]) => {
    const [cx, cy] = shape(0, 0)
    lay(inCabin, s, (u, v) => { const [x, y] = shape(u, v); return [cx + (x - cx) * 1.07, cy + (y - cy) * 1.13] }, { fill: '#cfccc3' }, { lift: 0.005 })
    lay(inCabin, s, shape, glass, { lift: 0.012 })
  }
  pane('front', (u, v) => [u * lerp(0.53, 0.45, v / 2 + 0.5), 1.085 + v * 0.14]); pane('back', (u, v) => [-u * lerp(0.45, 0.39, v / 2 + 0.5), 1.095 + v * 0.125])
  side((_, s) => {
    const m = s === 'left' ? -1 : 1
    pane(s, (u, v) => { const t = v / 2 + 0.5, a = -0.33, b = lerp(0.37, 0.17, t); return [(a + b) / 2 + u * m * (b - a) / 2, 1.075 + v * 0.14] })
    pane(s, (u, v) => { const t = v / 2 + 0.5, a = lerp(-1.1, -0.99, t), b = -0.43; return [(a + b) / 2 + u * m * (b - a) / 2, 1.075 + v * 0.14] })
  })
  for (const x of [-0.05, 0.36]) kit.add(tube([new Vector3(x, 0.93, 0.6), new Vector3(x - 0.13, 0.985, 0.545), new Vector3(x - 0.27, 1.01, 0.51)], 0.008), { tone: 1 })

  // The face
  lay(inBody, 'front', (u, v) => [u * 0.4, 0.515 + v * 0.125], chrome, { n: 3.4, lift: 0.01 })
  lay(inBody, 'front', (u, v) => [u * 0.37, 0.515 + v * 0.1], { tone: 0.85 }, { n: 3.4, lift: 0.018 })
  for (const y of [0.45, 0.49, 0.53, 0.57]) lay(inBody, 'front', (u, v) => [u * 0.33, y + v * 0.008], { ...chrome, thin: true }, { lift: 0.026 })
  side(s => {
    const lamp = (x: number, y: number, z: number, r: number, glow = 1) => {
      kit.add(disc(r, 0.12, x, y, z), chrome)
      kit.add(new SphereGeometry(r * 0.83, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1).rotateX(Math.PI / 2).translate(x, y, z + 0.06), { fill: COLOUR.lamp, tone: 0.1 * (1 - glow) })
    }
    lamp(s * 0.5, 0.685, 1.345, 0.122)
    for (const x of [0.112, 0.338]) { lamp(s * x, 0.53, 1.58, 0.106); kit.add(box(0.03, 0.12, 0.03, s * x, 0.42, 1.55), { tone: 0.8 }) }
    lay(inBody, 'front', (u, v) => [s * 0.535 + u * 0.045, 0.475 + v * 0.045], { fill: COLOUR.orange }, { n: 2, lift: 0.02 })
    kit.add(disc(0.055, 0.03, s * 0.575, 0.955, 0.84, 16), chrome); kit.add(tube([new Vector3(s * 0.575, 0.94, 0.85), new Vector3(s * 0.55, 0.88, 0.87), new Vector3(s * 0.5, 0.8, 0.88)], 0.01), { tone: 0.6 }) // wing mirrors
  })
  const bumper = (z: number, zc: number, y: number) => {
    const points = Array.from({ length: 17 }, (_, i) => { const a = lerp(-1.08, 1.08, i / 16); return new Vector3(Math.sin(a) * 0.76, y, zc + (z - zc) * Math.cos(a) ** 0.42) })
    for (const h of [-0.022, 0.022]) kit.add(tube(points.map(p => p.clone().setY(y + h)), 0.03), { ...chrome, thin: h > 0 })
    side(s => kit.add(box(0.05, 0.15, 0.06, s * 0.36, y + 0.02, z + Math.sign(z) * 0.02), chrome))
  }
  bumper(1.6, 0.95, 0.33); bumper(-1.6, -0.95, 0.35)
  kit.add(box(0.9, 0.02, 0.34, 0, 0.215, 1.38).rotateX(-0.02), { tone: 0.6 }) // sump guard

  // The back
  side(s => {
    lay(inBody, 'back', (u, v) => [s * 0.545 + u * 0.055, 0.665 + v * 0.1], { fill: COLOUR.red }, { n: 3, lift: 0.02 })
    lay(inBody, 'back', (u, v) => [s * 0.545 + u * 0.042, 0.71 + v * 0.036], { fill: COLOUR.orange }, { n: 3, lift: 0.028 })
    lay(inBody, 'back', (u, v) => [s * 0.545 + u * 0.042, 0.62 + v * 0.036], { fill: COLOUR.white }, { n: 3, lift: 0.028 })
    kit.add(new CylinderGeometry(0.026, 0.026, 0.2, 12).rotateX(Math.PI / 2).translate(s * 0.04, 0.25, -1.55), { tone: 0.35 })
    for (const z of [-AXLE - 0.36, AXLE - 0.37]) kit.add(box(0.19, 0.2, 0.012, s * 0.6, 0.24, z), { tone: 0.95 }) // mud flaps
  })
  kit.add(box(0.14, 0.022, 0.03, 0, 0.79, -1.5), chrome)

  // Black arches, sills and door handles
  side(s => {
    for (const z of [-AXLE, AXLE]) kit.add(tube(Array.from({ length: 15 }, (_, i) => { const a = lerp(-0.12, Math.PI + 0.12, i / 14); return new Vector3(s * lerp(0.7, 0.715, Math.sin(a)), CAR.wheelRadius + Math.sin(a) * 0.35, z + Math.cos(a) * 0.35) }), 0.038), { tone: 0.97 })
    kit.add(box(0.05, 0.06, 1.3, s * 0.655, 0.225, 0), { tone: 0.8 })
    kit.add(box(0.025, 0.022, 0.11, s * 0.703, 0.735, -0.27), chrome)
  })

  // Lettering: the door number, two plates and the rally board on the roof
  const white = COLOUR.white, black = COLOUR.ink
  const door = lettering(256, 256, c => { c.fillStyle = white; c.fillRect(0, 0, 256, 256); write(c, livery.number, 122, 140, 210, black) })
  const plate = lettering(512, 128, c => { c.fillStyle = black; c.fillRect(0, 0, 512, 128); write(c, 'DRAFT 1', 256, 70, 124, white, 460) })
  const board = lettering(512, 220, c => {
    c.fillStyle = white; c.fillRect(0, 0, 512, 220); c.fillStyle = COLOUR[livery.colour]; c.fillRect(12, 12, 488, 196)
    const letters = livery.colour === 'yellow' ? black : white // white is too faint on yellow
    write(c, livery.number, 256, 62, 92, letters); write(c, 'ROUGH DRAFT', 256, 154, 100, letters, 450)
  })
  side((_, s) => lay(inBody, s, rect(s, 0.07, 0.555, 0.2, 0.2), { map: door, tone: -0.7 }, { n: 2, lift: 0.009, fine: 20 }))
  lay(inBody, 'top', rect('top', 0, 1.2, 0.23, 0.058), { map: plate, tone: -0.8 }, { n: 30, lift: 0.012 })
  lay(inBody, 'back', rect('back', 0, 0.545, 0.24, 0.058), { map: plate, tone: -0.8 }, { n: 30, lift: 0.014 })
  const sign = sheet([-1, 1].flatMap(v => [-1, 1].flatMap(u => [u * 0.27, 1.425 + v * 0.105, 0.2 - v * 0.03])), 1, [0, 0, 1, 0, 0, 1, 1, 1])
  kit.add(box(0.57, 0.23, 0.014, 0, 0, 0).rotateX(-0.28).translate(0, 1.425, 0.19), chrome); kit.add(sign.translate(0, 0, 0.012), { map: board, tone: -0.8 })

  // Roof rack with two spares
  const rail = (y: number, r: number) => kit.add(tube(Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2; return new Vector3(0.44 * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.4, y, -0.46 + 0.56 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.4) }), r, true), chrome)
  rail(1.41, 0.013); rail(1.49, 0.011)
  for (const z of [0.02, -0.3, -0.62, -0.94]) kit.add(box(0.88, 0.014, 0.03, 0, 1.405, z), { ...chrome, thin: true })
  side(s => { for (const z of [-0.02, -0.46, -0.9]) kit.add(new CylinderGeometry(0.01, 0.01, 0.2, 6).translate(s * 0.44, 1.39, z), chrome) })
  for (const z of [-0.2, -0.72]) wheel(kit, g => g.scale(0.92, 0.92, 0.92).translate(0, 1.5, z))

  const root = new Group(), body = kit.build(), aerial = new Mesh(new CylinderGeometry(0.004, 0.008, 0.85, 5).translate(0, 0.42, 0), inkMaterial({ tone: 1, moving: true }))
  body.position.set(0, -CAR.height, CAR.front - AXLE)
  aerial.position.set(0.4, 1.3, -1.02); body.add(aerial); root.add(body)
  const wheels = [1, -1, 1, -1].map(s => {
    const spun = new Kit(); wheel(spun)
    const g = new Group(), inner = spun.build(); inner.name = 'spin'
    if (s < 0) inner.scale.x = -1 // the same wheel, facing the other way
    g.add(inner); root.add(g)
    return g
  })
  const paint = (to: Livery) => { livery = to; repaint(kit.paint, COLOUR[to.colour]); for (const draw of redraw) draw() }
  paint(livery)
  return { root, body, wheels, aerial, paint }
}
