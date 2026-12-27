import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CatmullRomCurve3, CylinderGeometry, Group, LatheGeometry, Mesh, SphereGeometry, SRGBColorSpace, TubeGeometry, Vector2, Vector3,
} from 'three'
import type { Material, Texture } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CAR } from '../sim/Vehicle'
import { clamp, lerp } from '../sim/maths'
import type { Pace } from '../sim/Notes'
import { COLOUR, inkMaterial, repaint } from './Ink'

/**
 * Builds a rally car out of simple shapes: `Cars.ts` says what is different about each one. They all sit on the same wheels, with the same
 * wheelbase, track and tyres, so they share the physics in `Vehicle.ts` and drive exactly alike. Metres, nose to +z, wheels on y = 0.
 */
export interface Car {
  name: string
  nose: number; tail: number
  /** Where the front and back start to close in, and how square they are. */
  closes: [front: number, back: number]; square: number
  /** Half the width, and the height at which the body is that wide. */
  half: number; middle: number
  /** The height of the bonnet, waist and boot along the car, and how square their edges are. */
  belt(z: number): number; shoulder(z: number): number
  /** The cabin at a height: half its width, and where its front and back are. It ends at `rim`, with the roof's `crown` on top. */
  cabin(y: number): { w: number; front: number; back: number }; cabinSquare: number; rim: number; crown: number
  /** Half widths at the bottom and top, then those heights. */
  screen: Quad; rear: Quad
  /** Side windows, from the front: where each starts and ends along the bottom, then along the top. */
  windows: Quad[]; windowY: [number, number]
  /** Half widths at the front and back, then where those are. */
  bonnet: Quad
  /** Middle (z, y) and half sizes. The first door has the number on it. */
  doors: Quad[]; handle: [y: number, z: number]
  boot: [y: number, w: number, h: number]
  roof: 'white' | 'paint'; spokes: number; aerial: [number, number, number]
  /** Everything else: lights, bumpers, wings. */
  dress(bench: Bench): void
}
type Quad = [number, number, number, number]
export const PAINT = { fill: COLOUR.red, paint: true }, AXLE = 1.02
/** What shines at night. */
export const LAMP = { fill: COLOUR.lamp, glow: 1 }, RED = { fill: COLOUR.red, glow: 1 }, AMBER = { fill: COLOUR.orange, glow: 1 }

/** A rounded square's edge: how far across it reaches at t, from -1 to 1. A higher n has tighter corners. */
const round = (t: number, n: number) => Math.max(0, 1 - Math.min(1, Math.abs(t)) ** n) ** (1 / n)
/** A smooth line through points sorted by their first number. */
export function line(points: [number, number][]) {
  return (t: number) => {
    const i = clamp(points.findIndex(p => p[0] >= t), 1, points.length - 1) || points.length - 1, [a, b] = [points[i - 1], points[i]], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1)
    return lerp(a[1], b[1], k * k * (3 - 2 * k) * 0.35 + k * 0.65)
  }
}

/** A surface from a grid of points, `across` + 1 to a row. */
export function sheet(points: number[], across: number, uv?: number[]) {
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

export type Side = 'front' | 'back' | 'left' | 'right' | 'top'
type Solid = (x: number, y: number, z: number) => boolean
type Face = (u: number, v: number) => [number, number]
/**
 * A panel laid over a solid, seen from one side: windows, doors, plates, lights. `shape` gives the two coordinates across that view
 * for u and v from -1 to 1. Each point drops onto the solid, from outside towards `from`, and then stands off it by `lift`.
 */
function panel(solid: Solid, side: Side, shape: Face, { n = 7, lift = 0.004, fine = 14, from = 0 } = {}) {
  const points: number[] = [], uv: number[] = [], s = side === 'back' || side === 'right' ? -1 : 1
  for (let j = 0; j <= fine; j++) for (let i = 0; i <= fine; i++) {
    const u = Math.sin((i / fine - 0.5) * Math.PI), v = (j / fine * 2 - 1) * round(u, n), [a, b] = shape(u, v)
    const at = (d: number): [number, number, number] => side === 'top' ? [a, d, b] : side === 'left' || side === 'right' ? [d * s, b, a] : [a, b, d * s]
    let inner = from, outer = 2
    for (let k = 0; k < 22; k++) { const mid = (inner + outer) / 2; if (solid(...at(mid))) inner = mid; else outer = mid }
    points.push(...at(outer + lift)); uv.push(u / 2 + 0.5, v / 2 + 0.5)
  }
  return sheet(points, fine, uv)
}
/** A panel's shape: a rectangle by its middle and half sizes. The view from the back or the left is mirrored, so that lettering reads properly. */
export const rect = (side: Side, x: number, y: number, w: number, h: number) => (u: number, v: number): [number, number] => [x + u * w * (side === 'back' || side === 'left' ? -1 : 1), y + v * h * (side === 'top' ? -1 : 1)]

/** The solid parts of a car, to lay panels on, and their surfaces. */
function shell({ nose, tail, closes: [front, back], square, half, middle, belt, shoulder, cabin, cabinSquare, rim, crown }: Car) {
  // The lower body: a section across the car at each point along it, closing up at the nose and tail.
  const closing = (z: number, n: number) => z > front ? round((z - front) / (nose - front), n) : z < back ? round((z - back) / (tail - back), n) : 1
  const width = (z: number) => half * closing(z, square)
  const top = (z: number) => middle + (belt(z) - middle) * closing(z, square)
  const bottom = (z: number) => middle - 0.31 * closing(z, 5)
  const bodyHalf = (y: number, z: number) => y > middle ? width(z) * round((y - middle) / Math.max(1e-6, top(z) - middle), shoulder(z)) : width(z) * (1 - 0.07 * ((middle - y) / 0.31) ** 2)
  const inBody: Solid = (x, y, z) => z < nose && z > tail && y < top(z) && y > bottom(z) && Math.abs(x) < bodyHalf(y, z)
  // The cabin: a rounded box that narrows towards the roof.
  const inCabin: Solid = (x, y, z) => {
    if (y > rim || y < 0.7) return false
    const c = cabin(y); return Math.abs(x) < c.w * round((z - (c.front + c.back) / 2) / ((c.front - c.back) / 2), cabinSquare)
  }

  const body = () => {
    const ends = [0, 0.15, 0.3, 0.44, 0.56, 0.67, 0.76, 0.84, 0.9, 0.94, 0.965, 0.982, 0.992, 0.997, 0.9993, 1], arch = 0.335
    const zs: [number, number][] = [ // the last number is which side of an arch's edge this section is on
      ...ends.map(t => lerp(front, nose, t)), ...ends.map(t => lerp(back, tail, t)), ...Array.from({ length: 12 }, (_, i) => lerp(-0.9, 0.8, i / 11)),
      ...[-AXLE, AXLE].flatMap(c => Array.from({ length: 21 }, (_, i) => c - Math.cos(i / 20 * Math.PI) * arch * 0.9999)),
    ].map((z): [number, number] => [z, 0]).concat([-AXLE, AXLE].flatMap(c => [[c - arch * 1.0001, 0], [c + arch * 1.0001, 0]] as [number, number][])).sort((a, b) => b[0] - a[0])
    const points: number[] = [], low = 7, high = 16, across = (low + high) * 2 + 3
    for (const [z] of zs) {
      let floor = bottom(z)
      for (const c of [-AXLE, AXLE]) if (Math.abs(z - c) < arch) floor = Math.max(floor, CAR.wheelRadius + Math.sqrt(arch * arch - (z - c) ** 2))
      const waist = Math.max(floor, middle + (Math.min(0.63, belt(z) - 0.04) - middle) * closing(z, square)), edge: [number, number][] = [[0, floor]]
      for (let i = 0; i <= low; i++) { const y = lerp(floor, waist, i / low); edge.push([bodyHalf(y, z), y]) }
      const from = Math.asin(clamp((waist - middle) / Math.max(1e-6, top(z) - middle), 0, 1) ** (shoulder(z) / 2))
      for (let i = 1; i <= high; i++) { const a = lerp(from, Math.PI / 2, i / high), m = 2 / shoulder(z); edge.push([width(z) * Math.max(0, Math.cos(a)) ** m, middle + (top(z) - middle) * Math.sin(a) ** m]) }
      for (const [x, y] of edge) points.push(x, y, z)
      for (const [x, y] of edge.slice().reverse()) points.push(-x, y, z)
    }
    return sheet(points, across)
  }
  const ring = (y: number, scale = 1, n = cabinSquare, count = 72) => Array.from({ length: count + 1 }, (_, i) => {
    const a = i / count * Math.PI * 2, c = cabin(Math.min(y, rim)), p = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / n)
    return new Vector3(p(Math.cos(a)) * c.w * scale, y, (c.front + c.back) / 2 + p(Math.sin(a)) * (c.front - c.back) / 2 * scale)
  })
  const sides = () => sheet(Array.from({ length: 11 }, (_, i) => ring(lerp(0.7, rim, i / 10))).flat().flatMap(p => p.toArray()), 72)
  const roof = () => sheet([1, 0.985, 0.95, 0.88, 0.78, 0.6, 0.4, 0.2, 0].map(r => ring(rim + crown * round(r, 2.6), r, lerp(3, cabinSquare, r))).flat().flatMap(p => p.toArray()), 72)
  return { inBody, inCabin, body, sides, roof, ring, top, bodyHalf }
}
export const tube = (points: Vector3[], r: number, closed = false, sides = 7) => new TubeGeometry(new CatmullRomCurve3(points, closed), points.length * 3, r, sides, closed)
export const disc = (r: number, depth: number, x: number, y: number, z: number, sides = 26) => new CylinderGeometry(r, r, depth, sides).rotateX(Math.PI / 2).translate(x, y, z)
export const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z)

/** A picture with lettering on it. `paint` draws it again: once the font has loaded, or when the number changes. */
function lettering(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), c = canvas.getContext('2d')!, t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8
  const paint = () => { c.setTransform(1, 0, 0, 1, 0, 0); c.textAlign = 'center'; c.textBaseline = 'middle'; draw(c); t.needsUpdate = true }
  paint(); void document.fonts.load("italic 800 80px 'Barlow Condensed'").then(paint)
  return { t, paint }
}
const write = (c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, colour: string, wide?: number) => { c.font = `italic 800 ${size}px 'Barlow Condensed', sans-serif`; c.fillStyle = colour; c.fillText(text, x, y, wide) }

/** Collects parts and joins those with the same colour into one mesh. Every part keeps its own outline. */
class Kit {
  /** What the bodywork is painted with. */
  readonly paint = inkMaterial({ fill: COLOUR.red, moving: true, id: 40, glow: 0.15 }) // enough to tell its colour at night
  private parts = new Map<string, { fill?: string; map?: Texture; paint: boolean; glow: number; list: BufferGeometry[] }>()
  private count = 0
  private panel = 0
  add(g: BufferGeometry, { fill, map, tone = 0, thin = false, paint = false, glow = 0 }: { fill?: string; map?: Texture; tone?: number; thin?: boolean; paint?: boolean; glow?: number } = {}) {
    const flat = g.index ? g.toNonIndexed() : g, n = flat.attributes.position.count
    if (thin) this.panel++; else { this.count++; this.panel = 0 } // a thin part belongs to the one before it, or to the body if it is painted, so only a light line goes round it
    const ink = new Float32Array(n * 2).map((_, i) => i % 2 ? tone : this.panel)
    flat.setAttribute('ink', new BufferAttribute(ink, 2)); flat.setAttribute('inkEach', new BufferAttribute(new Float32Array(n).fill(thin && paint ? 1 : this.count), 1))
    for (const k of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv', 'ink', 'inkEach'].includes(k)) flat.deleteAttribute(k)
    const key = `${fill}${map?.uuid}${paint}${glow}`, part = this.parts.get(key) ?? { fill, map, paint, glow, list: [] }
    part.list.push(flat); this.parts.set(key, part)
  }
  build() {
    const group = new Group()
    for (const { fill, map, paint, glow, list } of this.parts.values()) {
      const mesh = new Mesh(mergeGeometries(list), paint ? this.paint : inkMaterial({ fill, map, moving: true, id: 40, glow }))
      mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh)
    }
    return group
  }
}

function wheel(kit: Kit, spokes: number, turn = (g: BufferGeometry) => g.rotateZ(-Math.PI / 2)) {
  const r = CAR.wheelRadius, w = 0.085
  // A lathe turns round y, so y runs across the tyre, with + on the outside.
  const tyre = [[0.165, -w], [r * 0.93, -w], [r * 0.985, -w * 0.8], [r, -w * 0.5], [r, w * 0.5], [r * 0.985, w * 0.8], [r * 0.93, w], [0.18, w], [0.165, w * 0.8]].map(([x, y]) => new Vector2(x, y))
  kit.add(turn(new LatheGeometry(tyre, 36)), { tone: 0.85 })
  for (let i = 0; i < 22; i++) kit.add(turn(new BoxGeometry(0.014, w * 1.7, 0.03).translate(r, 0, 0).rotateY(i / 22 * Math.PI * 2)), { tone: 0.9, thin: true })
  kit.add(turn(new LatheGeometry([[0.168, w * 0.95], [0.15, w * 0.95], [0.14, w * 0.35], [0, w * 0.3]].map(([x, y]) => new Vector2(x, y)), 30)), { tone: 0.5 })
  for (let i = 0; i < spokes; i++) kit.add(turn(new BoxGeometry(0.11, 0.022, 0.288 / spokes).translate(0.092, w * 0.62, 0).rotateY(i / spokes * Math.PI * 2)), { fill: COLOUR.white, thin: i > 0 })
  kit.add(turn(new CylinderGeometry(0.045, 0.05, 0.04, 16).translate(0, w * 0.72, 0)), { fill: COLOUR.white })
  kit.add(turn(new CylinderGeometry(0.02, 0.02, 0.05, 8).translate(0, w * 0.76, 0)), { tone: 0.7, thin: true })
}

export type Model = 'mini' | 'impreza' | 'quattro' | 'celica' | 'peugeot' | 'delta'
/** `number` is always two digits, from 00 to 99. */
export interface Livery { model: Model; colour: Pace; number: string }
/** `nose` is where the headlights' beam starts, ahead of the root. */
export interface CarModel { nose: number; root: Group; body: Group; wheels: Group[]; aerial: Mesh; paint(livery: Livery): void; dispose(): void }

/** What a car is dressed with. */
export type Bench = ReturnType<typeof bench>
function bench(car: Car, livery: () => Livery) {
  const kit = new Kit(), solids = shell(car), { inBody, inCabin } = solids, at = car.cabin(car.rim), redraw: (() => void)[] = [], textures: Texture[] = []
  const middle = (at.front + at.back) / 2, chrome = { fill: COLOUR.white }, white = COLOUR.white, black = COLOUR.ink
  const side = (f: (s: 1 | -1, side: Side) => void) => { f(1, 'left'); f(-1, 'right') }
  const lay = (solid: Solid, s: Side, shape: Face, look: Parameters<Kit['add']>[1], options?: Parameters<typeof panel>[3]) =>
    kit.add(panel(solid, s, shape, { from: s === 'top' ? car.middle : solid !== inCabin ? 0 : s === 'front' ? middle : s === 'back' ? -middle : 0, ...options }), look)
  const letters = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => { const { t, paint } = lettering(w, h, draw); redraw.push(paint); textures.push(t); return t }
  const lamp = (x: number, y: number, z: number, r: number) => {
    kit.add(disc(r, 0.12, x, y, z), chrome)
    kit.add(new SphereGeometry(r * 0.83, 22, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1).rotateX(Math.PI / 2).translate(x, y, z + 0.06), LAMP)
  }
  const plates = letters(512, 128, c => { c.fillStyle = black; c.fillRect(0, 0, 512, 128); write(c, 'DRAFT 1', 256, 70, 124, white, 460) })
  const plate = (s: Side, y: number, w = 0.24, lift = 0.014) => lay(inBody, s, rect(s, 0, y, w, w * 0.24), { map: plates, tone: -0.8, glow: s === 'back' ? 1 : 0 }, { n: 30, lift })
  /** The rally board on the roof. */
  const board = () => letters(512, 220, c => {
    const { colour, number } = livery(), ink = colour === 'yellow' ? black : white // white is too faint on yellow
    c.fillStyle = white; c.fillRect(0, 0, 512, 220); c.fillStyle = COLOUR[colour]; c.fillRect(12, 12, 488, 196)
    write(c, number, 256, 62, 92, ink); write(c, 'ROUGH DRAFT', 256, 154, 100, ink, 450)
  })
  /** Across the top of the windscreen, `h` high. */
  const strip = (h: number) => {
    const [, , , top] = car.screen, map = letters(1024, 96, c => { c.fillStyle = black; c.fillRect(0, 0, 1024, 96); write(c, 'ROUGH DRAFT', 512, 53, 82, white) })
    lay(inCabin, 'front', (u, v) => { const y = top - 0.004 - h / 2 + v * h / 2; return [u * lerp(car.screen[0], car.screen[1], (y - car.screen[2]) / (top - car.screen[2])), y] }, { map, tone: -0.8 }, { n: 40, lift: 0.03 })
  }
  return { ...solids, car, kit, side, lay, lamp, letters, plates, plate, board, strip, chrome, redraw, textures, wheel: (turn: (g: BufferGeometry) => BufferGeometry) => wheel(kit, car.spokes, turn) }
}

export function buildCar(car: Car, livery: Livery): CarModel {
  const b = bench(car, () => livery), { kit, side, lay, inBody, inCabin, chrome } = b, glass = { tone: 0.42 }
  kit.add(b.body(), PAINT)
  { const [w0, w1, z0, z1] = car.bonnet; lay(inBody, 'top', (u, v) => [u * lerp(w0, w1, v / 2 + 0.5), lerp(z0, z1, v / 2 + 0.5)], { ...PAINT, thin: true }, { n: 9 }) }
  side((_, s) => { for (const [z, y, w, h] of car.doors) lay(inBody, s, rect(s, z, y, w, h), { ...PAINT, thin: true }, { n: 9 }) })
  lay(inBody, 'back', rect('back', 0, ...car.boot), { ...PAINT, thin: true })
  kit.add(b.sides(), PAINT); kit.add(b.roof(), car.roof === 'white' ? chrome : PAINT)
  kit.add(tube(b.ring(car.rim, 1.012).slice(1), 0.013, true), PAINT)
  kit.add(box(1.06, 0.4, 2.7, 0, 0.42, 0), { tone: 1 }) // the dark inside of the wheel arches

  // Windows: a rubber frame, then the glass
  const pane = (s: Side, shape: Face) => {
    const [cx, cy] = shape(0, 0)
    lay(inCabin, s, (u, v) => { const [x, y] = shape(u, v); return [cx + (x - cx) * 1.07, cy + (y - cy) * 1.13] }, { fill: '#cfccc3' }, { lift: 0.005 })
    lay(inCabin, s, shape, glass, { lift: 0.012 })
  }
  const facing = ([low, high, y0, y1]: Quad, m: number): Face => (u, v) => [m * u * lerp(low, high, v / 2 + 0.5), lerp(y0, y1, v / 2 + 0.5)]
  pane('front', facing(car.screen, 1)); pane('back', facing(car.rear, -1))
  side((_, s) => {
    const m = s === 'left' ? -1 : 1
    for (const [z0, z1, z2, z3] of car.windows) pane(s, (u, v) => { const t = v / 2 + 0.5, a = lerp(z1, z3, t), b = lerp(z0, z2, t); return [(a + b) / 2 + u * m * (b - a) / 2, lerp(...car.windowY, t)] })
  })
  const wiper = (up: number, out: number) => { const y = car.screen[2] + up; return [y, car.cabin(y).front + out] as const }
  for (const x of [-0.05, 0.36]) kit.add(tube([new Vector3(x, ...wiper(-0.015, 0.026)), new Vector3(x - 0.13, ...wiper(0.04, 0.02)), new Vector3(x - 0.27, ...wiper(0.065, 0.007))], 0.008), { tone: 1 })

  car.dress(b)
  const door = b.letters(256, 256, c => { c.fillStyle = COLOUR.white; c.fillRect(0, 0, 256, 256); write(c, livery.number, 122, 140, 210, COLOUR.ink) })

  side((s, face) => {
    for (const z of [-AXLE - 0.36, AXLE - 0.37]) kit.add(box(0.19, 0.2, 0.012, s * 0.6, 0.24, z), { tone: 0.95 }) // mud flaps
    kit.add(box(0.05, 0.06, 1.3, s * (car.half - 0.045), 0.225, 0), { tone: 0.8 })
    kit.add(box(0.025, 0.022, 0.11, s * (car.half + 0.003), ...car.handle), chrome)
    const [z, y] = car.doors[0]
    lay(inBody, face, rect(face, z, y + 0.025, 0.2, 0.2), { map: door, tone: -0.7 }, { n: 2, lift: 0.009, fine: 20 })
  })

  const root = new Group(), body = kit.build(), aerial = new Mesh(new CylinderGeometry(0.004, 0.008, 0.85, 5).translate(0, 0.42, 0), inkMaterial({ tone: 1, moving: true }))
  body.position.set(0, -CAR.height, CAR.front - AXLE)
  aerial.position.set(...car.aerial); body.add(aerial); root.add(body)
  const wheels = [1, -1, 1, -1].map(s => {
    const spun = new Kit(); wheel(spun, car.spokes)
    const g = new Group(), inner = spun.build(); inner.name = 'spin'
    if (s < 0) inner.scale.x = -1 // the same wheel, facing the other way
    g.add(inner); root.add(g)
    return g
  })
  const paint = (to: Livery) => { livery = to; repaint(kit.paint, COLOUR[to.colour]); for (const draw of b.redraw) draw() }
  const dispose = () => {
    root.traverse(o => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as Material).dispose() } })
    for (const t of b.textures) t.dispose()
    root.removeFromParent()
  }
  paint(livery)
  return { nose: car.nose + 0.01, root, body, wheels, aerial, paint, dispose }
}
