import { BoxGeometry, BufferAttribute, CircleGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Mesh, PlaneGeometry, SphereGeometry, Vector3 } from 'three'
import type { BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { random } from '../sim/maths'
import { SHORE } from '../sim/Stages'
import type { Stage } from '../sim/Stages'
import { COLOUR, inkMaterial, mark } from './Ink'
import { flat } from './Scenery'
import type { Place, Scenery } from './Scenery'

// Strong colours belong to the corner signs, so everything here is a pale wash.
const WALL = '#fff', GLASS = COLOUR.glass, TILE = '#e3b9a0', SLATE = '#bcc7d0', COPPER = '#bfd3c6', SHUTTER = '#b9c9bd', SEA = '#cfe0ea', CANVAS = '#a9c4dc'
export const TIMBER = '#dccbb0'
const PLASTER = ['#fdfbf4', '#f6ead4', '#f4e0d6', '#ede8da', '#f6efd6', '#e6eae8']
export const GROUND: Record<Stage['place'], string | undefined> = { forest: undefined, city: '#f1ece0', snow: '#e6eef4', moor: '#e8e6cd', showground: '#e6ebd2', stadium: '#ebe8dc', wood: '#f0e4ca', desert: '#f3e2c2' }

/** One part of something built from several. The panel number separates it from its neighbours with a thin line. */
function part(g: BufferGeometry, colour: string, panel = 0, tone = 0) {
  const f = flat(mark(g, panel, tone)), c = new Color(colour), n = f.attributes.position.count
  return f.setAttribute('color', new BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3))
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour = WALL, panel = 0, tone = 0) => part(new BoxGeometry(w, h, d).translate(x, y, z), colour, panel, tone)
/** A flat rectangle facing out from a building: `turn` 0 faces the front (+z). */
const pane = (w: number, h: number, x: number, y: number, z: number, turn: number, colour: string, panel: number, tone = 0) => part(new PlaneGeometry(w, h).rotateY(turn).translate(x, y, z), colour, panel, tone)
/** A roof with four sloping sides, flat on top if `top` is more than 0. */
const hip = (w: number, d: number, h: number, top: number, x: number, y: number, z: number, colour: string) => part(new CylinderGeometry(top / Math.SQRT2, 1 / Math.SQRT2, h, 4, 1).rotateY(Math.PI / 4).scale(w, 1, d).translate(x, y + h / 2, z), colour, 1, 0.12)

const CLOTHES = ['#fdfbf4', '#efcfc6', '#cfdce8', '#efe3ae', '#d6e4cc', '#e2d3e4', '#c9c6bd'], AUTUMN = ['#f4e6c3', '#f1dac6', '#edcdbf', '#efe9cc', '#e2e6cb', '#f6eedb']

interface House { w: number; d: number; floors: number; roof: 'tiles' | 'slate' | 'flat'; balconies?: boolean; awning?: boolean }
/** A town house. Its front is at z = 0, facing +z, and its walls carry on down for building on a slope. */
function house({ w, d, floors, roof, balconies, awning }: House) {
  const h = 4 + floors * 3.1, bays = Math.round(w / 2.7), parts = [box(w, h + 9, d, 0, (h - 9) / 2, -d / 2)]
  let window = 0
  const windows = (width: number, x: (u: number) => number, z: (u: number) => number, turn: number, shutters: boolean) => {
    const n = Math.max(2, Math.round(width / (shutters ? 2.7 : 3.6)))
    for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n * width - width / 2, y = 5.6 + f * 3.1
      parts.push(pane(0.95, 1.75, x(u), y, z(u), turn, GLASS, 3 * ++window, 0.4)) // each its own panel, to be lit or not at night
      if (shutters) for (const s of [-0.75, 0.75]) parts.push(pane(0.5, 1.75, x(u + s), y, z(u + s), turn, SHUTTER, 5))
    }
  }
  windows(w, u => u, () => 0.03, 0, true); windows(w, u => u, () => -d - 0.03, Math.PI, false)
  windows(d, () => w / 2 + 0.03, u => u - d / 2, Math.PI / 2, false); windows(d, () => -w / 2 - 0.03, u => u - d / 2, -Math.PI / 2, false)
  parts.push(box(w + 0.3, 0.25, d + 0.3, 0, 4, -d / 2, WALL, 1), box(w + 0.9, 0.4, d + 0.9, 0, h, -d / 2, WALL, 1))
  if (roof === 'tiles') parts.push(hip(w + 0.9, d + 0.9, 2.4, 0, 0, h + 0.2, -d / 2, TILE), box(0.8, 2, 0.8, w * 0.3, h + 1.6, -d * 0.6, WALL, 2))
  if (roof === 'slate') {
    parts.push(hip(w + 0.2, d + 0.2, 2.8, 0.78, 0, h + 0.2, -d / 2, SLATE))
    for (let i = 0; i < bays; i += 2) parts.push(box(1.2, 1.7, 1.4, (i + 0.5) / bays * w - w / 2, h + 1.2, -0.9, WALL, 2), pane(0.8, 1.2, (i + 0.5) / bays * w - w / 2, h + 1.2, -0.18, 0, GLASS, 3, 0.4))
  }
  if (roof === 'flat') parts.push(box(w * 0.4, 2, d * 0.4, 0, h + 1, -d / 2, WALL, 2))
  if (balconies) for (let f = 0; f < floors; f++) parts.push(box(w * 0.9, 0.16, 1.1, 0, 4.5 + f * 3.1, 0.55, WALL, 1), pane(w * 0.9, 0.85, 0, 5 + f * 3.1, 1.1, 0, WALL, 4, 0.34))
  for (let i = 0; i < bays; i++) { // shops
    const x = (i + 0.5) / bays * w - w / 2
    parts.push(pane(w / bays - 0.7, 2.7, x, 1.35, 0.03, 0, GLASS, 3, i % 3 === 1 ? 0.7 : 0.45))
    if (awning) parts.push(part(new PlaneGeometry(w / bays - 0.3, 1.5).rotateX(-0.95).translate(x, 3.1, 0.65), i % 2 ? WALL : CANVAS, 6 + i % 2))
  }
  return mergeGeometries(parts)
}

/** The casino: a long front with two domed towers, a clock between them, and arches along the bottom. */
function casino() {
  const parts = [box(26, 22, 18, 0, 3, -9), box(17, 18, 15, -21, 1, -9.5), box(17, 18, 15, 21, 1, -9.5), box(54, 1.2, 2.4, 0, 0.1, 0.8, WALL, 1), box(50, 0.8, 2, 0, -0.1, 2.4, WALL, 2)]
  for (const [w, x, y, z, d] of [[27, 0, 14, -9, 19], [18, -21, 10, -9.5, 16], [18, 21, 10, -9.5, 16], [27, 0, 7, -9, 18.7]]) parts.push(box(w, 0.6, d, x, y, z, WALL, 1))
  parts.push(hip(26, 18, 4.5, 0.55, 0, 14.3, -9, COPPER), hip(17, 15, 3, 0.7, -21, 10.3, -9.5, COPPER), hip(17, 15, 3, 0.7, 21, 10.3, -9.5, COPPER))
  for (const x of [-10.4, 10.4]) {
    parts.push(box(5, 30, 5, x, 6, 0.2), box(5.8, 0.6, 5.8, x, 14, 0.2, WALL, 1), box(5.8, 0.6, 5.8, x, 21, 0.2, WALL, 1), pane(1.7, 3.6, x, 17.4, 2.75, 0, GLASS, 3, 0.7), pane(1.7, 3.6, x - 2.55 * Math.sign(x), 17.4, 0.2, -Math.sign(x) * Math.PI / 2, GLASS, 3, 0.7))
    parts.push(part(new SphereGeometry(2.7, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.25, 1).translate(x, 21.3, 0.2), COPPER, 4, 0.12), part(new ConeGeometry(0.35, 3.4, 6).translate(x, 26, 0.2), COPPER, 5))
  }
  parts.push(box(7, 5, 1.6, 0, 16, 0, WALL, 2), part(new CircleGeometry(1.6, 24).translate(0, 16.2, 0.85), WALL, 6), box(0.16, 1.2, 0.05, 0, 16.7, 0.9, WALL, 7, 1), box(0.9, 0.16, 0.05, 0.4, 16.2, 0.9, WALL, 7, 1))
  for (let x = -27; x <= 27; x += 4.15) {
    if (Math.abs(Math.abs(x) - 10.4) < 3) continue
    const z = Math.abs(x) > 13 ? -1.97 : 0.03
    for (const [y, tall] of [[2.6, 3.4], [9, 2.6]]) if (y < 5 || Math.abs(x) < 13) parts.push(pane(2.2, tall, x, y, z, 0, GLASS, 3, 0.55), part(new CircleGeometry(1.1, 12, 0, Math.PI).translate(x, y + tall / 2, z), GLASS, 3, 0.55))
  }
  return mergeGeometries(parts)
}

/** Fronds that rise, then droop, on a leaning trunk. */
function palm() {
  const parts = [part(new CylinderGeometry(0.13, 0.22, 6.6, 7).translate(0, 3.1, 0), WALL, 0, 0.45)]
  for (let i = 0; i < 11; i++) {
    const g = new PlaneGeometry(0.75, 3.4, 2, 5).translate(0, 1.7, 0), p = g.attributes.position, up = i % 2 ? 0.5 : 1.05
    for (let k = 0; k < p.count; k++) { const t = p.getY(k) / 3.4, x = p.getX(k) * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.14)); p.setXYZ(k, x, 6.4 + up * t * 2.2 - t * t * 2.9 - Math.abs(x) * 0.55, t * 3) }
    parts.push(part(g.rotateY(i / 11 * Math.PI * 2), WALL, 1 + i % 3, 0.36))
  }
  const g = mergeGeometries(parts); g.computeVertexNormals(); return g
}
/** A hull with a pointed bow (+z), then cabins, or a mast. */
function boat(length: number, wide: number, mast: boolean) {
  const g = new BoxGeometry(wide, 1.7, length, 2, 1, 6), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const t = Math.max(0, p.getZ(i) / length * 2), low = p.getY(i) < 0; p.setXYZ(i, p.getX(i) * (1 - t ** 2.2) * (low ? 0.75 : 1), p.getY(i) + (low ? 0 : t * 0.6), p.getZ(i) * (low ? 0.92 : 1)) }
  const parts = [part(g.translate(0, 0.6, 0), WALL)]
  if (mast) parts.push(box(wide * 0.6, 0.6, length * 0.4, 0, 1.6, 0, WALL, 1), part(new CylinderGeometry(0.06, 0.08, length * 1.25, 6).translate(0, length * 0.62, length * 0.08), WALL, 2, 0.6), part(new CylinderGeometry(0.14, 0.14, length * 0.42, 6).rotateX(Math.PI / 2).translate(0, 2.7, -length * 0.14), CANVAS, 3))
  else for (let i = 0; i < 3; i++) parts.push(box(wide * (0.8 - i * 0.14), 1.1, length * (0.55 - i * 0.15), 0, 2 + i * 1.1, -length * (0.08 + i * 0.03), WALL, 1 + i), box(wide * (0.82 - i * 0.14), 0.45, length * (0.48 - i * 0.14), 0, 2.1 + i * 1.1, -length * (0.07 + i * 0.03), GLASS, 5, 0.75))
  const m = mergeGeometries(parts); m.computeVertexNormals(); return m
}

const LOOKS: House[] = [
  { w: 11, d: 11, floors: 4, roof: 'tiles', awning: true }, { w: 15, d: 12, floors: 5, roof: 'slate', balconies: true }, { w: 9, d: 10, floors: 3, roof: 'tiles' },
  { w: 18, d: 13, floors: 6, roof: 'flat', balconies: true, awning: true }, { w: 13, d: 11, floors: 5, roof: 'tiles', balconies: true }, { w: 20, d: 14, floors: 9, roof: 'flat', balconies: true },
]

/** Keeps track of what has been built on, in 2 m squares. */
function plots(scenery: Scenery) {
  const used = new Set<string>(), { road } = scenery, { half, wall } = road.stage, clear = (wall ?? half + 1.5) + 2.2
  const cells = (x: number, z: number, turn: number, w: number, d: number) => {
    const out: [number, number][] = [], c = Math.cos(turn), s = Math.sin(turn), nx = Math.ceil(w / 1.5), nz = Math.ceil(d / 1.5)
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { const a = (i / nx - 0.5) * w, b = -j / nz * d; out.push([x + a * c + b * s, z - a * s + b * c]) }
    return out
  }
  const key = (x: number, z: number) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`
  return {
    free: (x: number, z: number) => !used.has(key(x, z)),
    /** Claims the ground for a building whose front is at x, z, if the road and the neighbours leave room. */
    claim(x: number, z: number, turn: number, w: number, d: number) {
      const all = cells(x, z, turn, w, d)
      if (all.some(([a, b]) => (road.near(a, b)?.d ?? 99) < clear)) return false
      if (cells(x, z, turn, w - 2.4, d - 2.4).some(([a, b]) => used.has(key(a, b)))) return false
      for (const [a, b] of all) used.add(key(a, b))
      return true
    },
  }
}

/** A white barrier along both sides of the road. */
function barriers(scenery: Scenery) {
  const { road } = scenery, wall = road.stage.wall!, rail = inkMaterial({ fill: COLOUR.white })
  for (const out of [-1, 1]) scenery.ribbon([[0, 0.12], [0.1, 0.32], [0, 0.5], [0.1, 0.7], [0, 0.9]].map(([a, up]) => [out * (wall + a), up]), 0, road.length, rail)
}
/** A dashed line down the middle, and black and white kerbs on the inside of each bend. */
function streetPaint(scenery: Scenery) {
  const { road, corners } = scenery, half = road.stage.half, white = inkMaterial({ fill: COLOUR.white, line: 0.3, id: 3 }), black = inkMaterial({ tone: 1, line: 0.3, id: 3 }), kerbs: number[][][] = [[], []]
  for (const c of corners) for (let s = c.start, i = 0; s < c.end; s += 1.6, i++) { const inside = -Math.sign(c.turn); kerbs[i % 2].push([s, s + 1.6, inside * (half - 0.35), inside * (half + 0.02)]) }
  scenery.paint(kerbs[0], black); scenery.paint(kerbs[1], white)
  scenery.paint(Array.from({ length: Math.floor(road.length / 9) }, (_, i) => [i * 9 + 2, i * 9 + 5, 0.07, -0.07]), white)
}

const TUNNEL = [1118, 1222], CASINO = 606
function monteCarlo(scenery: Scenery) {
  const { road, corners } = scenery, wall = road.stage.wall!, r = random(12), land = plots(scenery), painted = inkMaterial({ painted: true, id: 0 }), end = road.length
  const ground = (x: number, z: number) => road.heightAt(x, z)
  const facing = (s: number, side: number) => road.at(s).heading - Math.sign(side) * Math.PI / 2 // looking at the road from that side

  // The sea, and the jetties
  const sea = new Mesh(new PlaneGeometry(1500, 3600).rotateX(-Math.PI / 2).translate(-750 + SHORE + 5, 0, -100), inkMaterial({ fill: SEA })); sea.receiveShadow = true; scenery.root.add(sea)
  const boats: Place[] = [], planks = inkMaterial({ fill: TIMBER }), jetties: Place[] = [], ripples: Place[] = []
  for (let z = -500; z < 260; z += 62) {
    jetties.push({ x: SHORE - 24, y: 0.75, z, size: 1, turn: 0 })
    for (const out of [-1, 1]) for (let x = SHORE - 11; x > SHORE - 46; x -= 5.6) if (r() < 0.86) boats.push({ x, y: 0, z: z + out * 7.4, size: 0.8 + r() * 0.35, turn: (out < 0 ? Math.PI : 0) + (r() - 0.5) * 0.1, shape: r() < 0.45 ? 0 : 1 })
  }
  for (let i = 0; i < 9; i++) boats.push({ x: SHORE - 75 - r() * 130, y: 0, z: -480 + i * 85, size: 2 + r(), turn: r() * 6, shape: 0 })
  for (let i = 0; i < 700; i++) ripples.push({ x: SHORE - 6 - r() ** 1.6 * 200, y: 0.06, z: -560 + r() * 860, size: 0.6 + r(), turn: Math.PI / 2 + (r() - 0.5) * 0.5 })
  scenery.instances(new BoxGeometry(42, 0.35, 2.4), planks, jetties); scenery.scatter([boat(11, 3.4, false), boat(9, 2.8, true)], painted, boats)
  scenery.scatter([flat(mark(new PlaneGeometry(1.8, 0.07).rotateX(-Math.PI / 2), 0, 0.9))], inkMaterial({ line: 0, id: 0 }), ripples, false)

  barriers(scenery); streetPaint(scenery)

  // The casino, then houses along the road, then the town up the hill, looking at the sea
  const houses: Place[] = []
  const front = road.at(CASINO, -(wall + 13)), square = facing(CASINO, -1), shut = (s: number) => s > TUNNEL[0] - 4 && s < TUNNEL[1] + 4
  if (land.claim(front.x, front.z, square, 58, 20)) { const m = new Mesh(casino(), painted); m.position.set(front.x, ground(front.x, front.z), front.z); m.rotation.y = square; m.castShadow = m.receiveShadow = true; scenery.root.add(m) }
  const build = (x: number, z: number, turn: number, shape: number) => {
    const { w, d } = LOOKS[shape], y = ground(x, z)
    // Nothing stands between the harbour and the road
    if (y < 1.6 || Math.sin(turn) > 0.5 && x < 70 || !land.claim(x, z, turn, w, d)) return false
    houses.push({ x, y, z, size: 1, turn, shape, tint: PLASTER[Math.floor(r() * PLASTER.length)] }); return true
  }
  const forecourt = (x: number, z: number) => Math.hypot(x - front.x, z - front.z) < 30
  for (const out of [-1, 1]) for (let s = 4; s < end - 4;) {
    const shape = Math.floor(r() * 5), p = road.at(s + LOOKS[shape].w / 2, out * (wall + 2.6 + r() * 0.8))
    s += !forecourt(p.x, p.z) && build(p.x, p.z, facing(s + LOOKS[shape].w / 2, out), shape) ? LOOKS[shape].w + (r() < 0.2 ? 5 : 0.5) : 2
  }
  for (let i = 0; i < 6000 && houses.length < 420; i++) {
    const x = 45 + r() * 285, z = -640 + r() * 1000, far = road.distance(x, z)
    if (far > 22 && far < 190 && r() > far / 230 && !forecourt(x, z)) build(x, z, -Math.PI / 2 + Math.round(r() * 2 - 1) * 0.12, Math.floor(r() * 6))
  }
  scenery.scatter(LOOKS.map(house), painted, houses)
  scenery.trees(5000, (x, z) => x > 20 && land.free(x, z) && !forecourt(x, z))

  // Palms by the water and in front of the casino, and lamps
  const palms: Place[] = [], lamps: Place[] = [], put = (list: Place[], s: number, side: number, size: number) => { const p = road.at(s, side); list.push({ x: p.x, y: ground(p.x, p.z), z: p.z, size, turn: facing(s, side) }) }
  for (let s = 6; s < end; s += 9) for (const out of [-1, 1]) { const p = road.at(s, out * (wall + 2.6)); if (!shut(s) && p.x < 2 && p.x > SHORE + 1.5) put(palms, s + r() * 2, out * (wall + 2.6), 0.85 + r() * 0.35) }
  for (let d = -26; d <= 26; d += 7.4) put(palms, CASINO + d, -(wall + 4.5), 1)
  for (let s = 14, out = 1; s < end; s += 24, out = -out) if (!shut(s) && !corners.some(c => Math.abs(c.start + 4 - s) < 6)) put(lamps, s, out * (wall + 0.7), 1)
  for (const l of lamps) scenery.light(l.x + Math.sin(l.turn) * 1.2, l.y + 5.1, l.z + Math.cos(l.turn) * 1.2, 13)
  scenery.light(front.x + Math.sin(square) * 14, ground(front.x, front.z) + 9, front.z + Math.cos(square) * 14, 34)
  scenery.scatter([palm()], painted, palms)
  const lamp = mergeGeometries([part(new CylinderGeometry(0.05, 0.09, 5.4, 6).translate(0, 2.7, 0), WALL, 0, 0.8), box(0.09, 0.09, 1.3, 0, 5.4, 0.6, WALL, 1, 0.8), part(new CylinderGeometry(0.24, 0.13, 0.42, 6).translate(0, 5.15, 1.2), COLOUR.lamp, 2)])
  scenery.scatter([lamp], painted, lamps)

  // The tunnel under the cliff, open to the sea between its columns
  const [from, to] = TUNNEL, seaward = Math.sign(road.at(from, 1).x - road.at(from).x) * -1, stone = inkMaterial({ fill: COLOUR.white })
  scenery.ribbon([[-wall - 0.4, -0.5], [-wall - 0.4, 5.3], [wall + 1, 5.3], [wall + 1, 6.4], [-wall - 1.2, 6.4], [-wall - 1.2, -0.5]].map(([a, up]) => [a * seaward, up]), from, to, stone)
  const columns: Place[] = []; for (let s = from + 0.5; s <= to; s += (to - from - 1) / 17) { const p = road.at(s, seaward * (wall + 0.6)); columns.push({ x: p.x, y: p.y + 2.65, z: p.z, size: 1, turn: p.heading }) }
  scenery.instances(new BoxGeometry(0.7, 5.3, 1), stone, columns)
  const strips: Place[] = []; for (let s = from + 6; s < to; s += 15) { const p = road.at(s); strips.push({ x: p.x, y: p.y + 5.2, z: p.z, size: 1, turn: p.heading }); scenery.light(p.x, p.y + 4.6, p.z, 11) }
  scenery.instances(new BoxGeometry(0.3, 0.12, 2.4), inkMaterial({ fill: COLOUR.lamp, glow: 1 }), strips, false)
}

/** A chalet with a wide roof, which keeps `snow` on it if there is any. */
function chalet(roof: string, walls: string) {
  const parts = [box(9, 3, 8, 0, 0.6, 0, WALL), box(9, 2.4, 8, 0, 3.3, 0, walls, 1), box(9.6, 0.2, 9.4, 0, 2.1, 0.4, walls, 2)]
  const gable = new CylinderGeometry(5.2, 5.2, 8, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI).scale(1, 0.42, 1)
  gable.computeBoundingBox(); parts.push(part(gable.translate(0, 4.5 - gable.boundingBox!.min.y, 0), walls, 1))
  for (const s of [-1, 1]) parts.push(part(new BoxGeometry(6.3, 0.45, 10).rotateZ(-s * 0.56).translate(s * 2.55, 5.95, 0), roof, 3), pane(1.1, 1.2, s * 2.4, 3.4, 4.03, 0, GLASS, 4, 0.6), pane(1.1, 1.2, s * 2.4, 3.4, -4.03, Math.PI, GLASS, 4, 0.6))
  parts.push(pane(1.1, 2, 0, 1, 4.03, 0, TIMBER, 5, 0.5), box(0.8, 2, 0.8, 2.4, 6.6, -2, WALL, 6))
  return mergeGeometries(parts)
}
/** Scatters `count` of something between two distances from the road, facing it if `face` is set. */
function around(scenery: Scenery, seed: number, count: number, near: number, far: number, size: [number, number], face = false) {
  const { road } = scenery, r = random(seed), out: Place[] = []
  for (let i = 0; i < count; i++) {
    const s = 20 + r() * (road.length - 40), side = (r() < 0.5 ? -1 : 1) * (near + r() ** 1.5 * (far - near)), p = road.at(s, side)
    if (road.distance(p.x, p.z) < near - 4 || (road.near(p.x, p.z)?.d ?? 99) < near) continue // another bit of road is closer
    out.push({ x: p.x, y: road.heightAt(p.x, p.z), z: p.z, size: size[0] + r() * (size[1] - size[0]), turn: face ? p.heading - Math.sign(side) * Math.PI / 2 + (r() - 0.5) * 0.5 : r() * 6 })
  }
  return out
}

function whiteSpace(scenery: Scenery) {
  const { road, corners } = scenery, wall = road.stage.wall!, chalets = around(scenery, 3, 46, 17, 60, [0.9, 1.25], true), poles: Place[] = []
  scenery.scatter([chalet(COLOUR.white, TIMBER)], inkMaterial({ painted: true, id: 0 }), chalets)
  scenery.trees(15000, (x, z) => !chalets.some(c => Math.hypot(c.x - x, c.z - z) < 11))
  // Poles that show where the road is under the snow
  for (let s = 6; s < road.length; s += 14) for (const side of [-1, 1]) { const p = road.at(s, side * (wall + 0.25)); if (!corners.some(c => Math.abs(c.start + 4 - s) < 5)) poles.push({ x: p.x, y: road.heightAt(p.x, p.z), z: p.z, size: 1, turn: 0 }) }
  scenery.scatter([mergeGeometries([0, 1, 2, 3].map(i => part(new CylinderGeometry(0.04, 0.04, 0.45, 6).translate(0, 0.1 + i * 0.45, 0), WALL, i, i % 2 ? 1 : 0)))], inkMaterial({ painted: true, id: 0 }), poles)
}

function sheep() {
  const parts = [part(new IcosahedronGeometry(0.5, 1).scale(0.78, 0.72, 1.15).translate(0, 0.72, 0), WALL), part(new IcosahedronGeometry(0.17, 1).scale(0.8, 1, 1.3).translate(0, 0.92, 0.66), WALL, 1, 0.9)]
  for (const x of [-0.2, 0.2]) for (const z of [-0.32, 0.32]) parts.push(part(new CylinderGeometry(0.045, 0.04, 0.45, 5).translate(x, 0.2, z), WALL, 2, 0.9))
  return mergeGeometries(parts)
}
const tuft = () => mergeGeometries([-0.5, -0.15, 0.2, 0.55].map((a, i) => part(new ConeGeometry(0.05, 0.6, 3, 1, true).translate(0, 0.28, 0).rotateZ(a).rotateY(i * 1.4), WALL, i, 0.7)))
const tinted = (places: Place[], tints: string[]) => places.map((p, i) => ({ ...p, tint: tints[i * 7 % tints.length] }))

function vanishingPoint(scenery: Scenery) {
  const { road, corners } = scenery, half = road.stage.half, end = road.length, white = inkMaterial({ fill: COLOUR.white, line: 0.3, id: 3 }), painted = inkMaterial({ painted: true, id: 0 })
  scenery.paint([...Array.from({ length: Math.floor(end / 9) }, (_, i) => [i * 9 + 2, i * 9 + 5, 0.06, -0.06]), [0, end, half - 0.2, half - 0.3], [0, end, 0.3 - half, 0.2 - half]], white)
  // Telegraph poles on the left, with a sagging wire on each arm
  const poles: Place[] = [], tops: Vector3[][] = [], wire: BufferGeometry[] = []
  for (let s = 20; s < end; s += 46) {
    const p = road.at(s, half + 6), y = road.heightAt(p.x, p.z)
    if (corners.some(c => c.turn > 0 && Math.abs(c.start + 4 - s) < 6)) continue
    poles.push({ x: p.x, y, z: p.z, size: 1, turn: p.heading }); scenery.addPost(p.x, p.z, 0.16, true)
    tops.push([-0.8, 0.8].map(a => new Vector3(p.x + Math.cos(p.heading) * a, y + 7, p.z - Math.sin(p.heading) * a)))
  }
  for (let i = 1; i < tops.length; i++) for (const k of [0, 1]) for (let j = 0; j < 8; j++) {
    const at = (t: number) => tops[i - 1][k].clone().lerp(tops[i][k], t).setY(tops[i - 1][k].y * (1 - t) + tops[i][k].y * t - 4 * t * (1 - t) * 1.1), a = at(j / 8), b = at((j + 1) / 8)
    wire.push(flat(new CylinderGeometry(0.018, 0.018, a.distanceTo(b), 3, 1, true).rotateX(Math.PI / 2).lookAt(b.clone().sub(a)).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)))
  }
  scenery.root.add(new Mesh(mergeGeometries(wire), inkMaterial({ tone: 1, line: 0 })))
  scenery.scatter([mergeGeometries([part(new CylinderGeometry(0.1, 0.15, 7.6, 7).translate(0, 3.6, 0), WALL, 0, 0.5), box(2, 0.14, 0.14, 0, 6.9, 0, WALL, 1, 0.5)])], painted, poles)

  const cottages = around(scenery, 8, 16, 18, 70, [0.9, 1.1], true), rocks = around(scenery, 5, 420, half + 5, 90, [0.3, 1.3]), flock = around(scenery, 21, 150, half + 6, 45, [0.9, 1.15])
  for (const p of rocks) scenery.addPost(p.x, p.z, p.size * 0.8, true)
  scenery.scatter([chalet(SLATE, WALL)], painted, cottages)
  scenery.scatter([flat(new IcosahedronGeometry(1, 1).scale(1, 0.6, 0.85))], inkMaterial({ fill: COLOUR.white, id: 0 }), rocks)
  scenery.scatter([sheep()], painted, flock)
  scenery.scatter([tuft()], painted, around(scenery, 2, 5200, half + 1.1, 46, [0.5, 1.2]), false)
  scenery.trees(900)
}

/** Someone watching, perhaps with both arms in the air. */
function person(cheering: boolean) {
  const parts = [box(0.3, 0.85, 0.2, 0, 0.42, 0, WALL, 1, 0.6), part(new CylinderGeometry(0.17, 0.2, 0.66, 7).translate(0, 1.15, 0), WALL), part(new SphereGeometry(0.14, 6, 4).translate(0, 1.64, 0), COLOUR.white, 2)]
  for (const s of [-1, 1]) parts.push(part(new CylinderGeometry(0.05, 0.05, 0.62, 3, 1, true).translate(0, cheering ? 0.31 : -0.31, 0).rotateZ(cheering ? -s * 0.35 : s * 0.12).translate(s * 0.2, 1.42, 0), WALL, 3))
  return mergeGeometries(parts)
}
/** Seven rows of seats, facing +z, most of them taken, and a roof if there is one. */
function grandstand(seed: number, roof: boolean) {
  const r = random(seed), w = 22, parts: BufferGeometry[] = []
  for (let i = 0; i < 7; i++) {
    parts.push(box(w, 1 + i * 0.55, 0.95, 0, 0.1 + i * 0.275, -i * 0.95 - 0.5, WALL, i % 2, 0.08))
    for (let x = -w / 2 + 0.8; x < w / 2 - 0.5; x += 0.95) if (r() < 0.78) {
      const y = 0.6 + i * 0.55, z = -i * 0.95 - 0.5, at = x + (r() - 0.5) * 0.3
      parts.push(part(new CylinderGeometry(0.2, 0.24, 0.75, 6).translate(at, y + 0.36, z), CLOTHES[Math.floor(r() * CLOTHES.length)], 3 + i % 2), part(new IcosahedronGeometry(0.15, 0).translate(at, y + 0.92, z), COLOUR.white, 5))
    }
  }
  parts.push(box(w + 0.4, 6.4, 0.3, 0, 2.6, -7, CANVAS, 6))
  if (roof) { parts.push(part(new BoxGeometry(w + 1.2, 0.3, 8.4).rotateX(-0.1).translate(0, 7.3, -3.2), WALL, 7)); for (const x of [-w / 2, 0, w / 2]) parts.push(box(0.22, 7, 0.22, x, 3.6, -6.4, WALL, 8, 0.6)) }
  return mergeGeometries(parts)
}
/** A marquee, with its sides in stripes. */
function marquee() {
  const parts = [hip(9, 7, 2.2, 0, 0, 2.6, 0, WALL), part(new CylinderGeometry(0.05, 0.05, 1, 5).translate(0, 5.1, 0), WALL, 2, 0.8)]
  for (let i = 0; i < 8; i++) for (const [x, z, turn, wide] of [[(i - 3.5) * 1.1, 3.4, 0, 1.1], [(i - 3.5) * 1.1, -3.4, Math.PI, 1.1], [4.4, (i - 3.5) * 0.85, Math.PI / 2, 0.85], [-4.4, (i - 3.5) * 0.85, -Math.PI / 2, 0.85]]) parts.push(pane(wide, 3, x, 1.2, z, turn, i % 2 ? CANVAS : WALL, 3 + i % 2))
  return mergeGeometries(parts)
}
const flag = () => {
  const g = new PlaneGeometry(1.9, 1.1, 5, 1).translate(1, 5.6, 0), p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 3) * 0.16)
  return mergeGeometries([part(new CylinderGeometry(0.04, 0.06, 6.3, 6).translate(0, 3.1, 0), COLOUR.white, 0, 0.6), part(g, WALL, 1)])
}
/** Lamps on a mast, facing +z. */
const floodlight = () => mergeGeometries([part(new CylinderGeometry(0.16, 0.34, 17, 7).translate(0, 8, 0), WALL, 0, 0.35), box(4.4, 2.7, 0.3, 0, 17, 0, WALL, 1, 0.3), ...[-1.4, 0, 1.4].flatMap(x => [16.4, 17.6].map(y => part(new CylinderGeometry(0.5, 0.42, 0.35, 10).rotateX(Math.PI / 2).translate(x, y, 0.3), COLOUR.lamp, 2)))])

/** Round a special stage: barriers, grandstands on the outside, people all along it, and tents in the middle. */
function arena(scenery: Scenery, town: boolean) {
  const { road, corners } = scenery, wall = road.stage.wall!, r = random(31), land = plots(scenery), painted = inkMaterial({ painted: true, id: 0 }), stands: Place[] = [], people: Place[] = [], flags: Place[] = [], tents: Place[] = [], lights: Place[] = []
  const at = (s: number, side: number, size = 1): Place => { const p = road.at(s, side); return { x: p.x, y: road.heightAt(p.x, p.z), z: p.z, size, turn: p.heading - Math.sign(side) * Math.PI / 2 } }
  const outside = (s: number, out: number) => { const p = road.at(s, out * 60); return road.distance(p.x, p.z) > 52 }, near = (s: number, room: number) => corners.some(c => Math.abs(c.start + 4 - s) < room)
  barriers(scenery)
  for (const out of [-1, 1]) for (let s = 6; s < road.length; s += 4) { // near the ground, and not in front of a sign
    const p = at(s + 11, out * (wall + 5.2))
    if (outside(s + 11, out) && !road.raised(s) && !road.raised(s + 22) && !near(s + 11, 13) && land.claim(p.x, p.z, p.turn, 23, 8)) { stands.push({ ...p, y: Math.min(p.y, at(s, out * (wall + 5.2)).y, at(s + 22, out * (wall + 5.2)).y), shape: Math.floor(r() * 3) }); s += 26 }
  }
  for (const s of road.closed ? [40, 300, 420, 500, 700, 850] : []) for (const out of [-1, 1]) if (outside(s, out)) { const p = at(s, out * (wall + 17)); if (land.claim(p.x, p.z, p.turn, 3, 3)) { lights.push(p); scenery.light(p.x + Math.sin(p.turn) * 19, p.y + 10, p.z + Math.cos(p.turn) * 19, 34) } }
  for (let i = 0; i < 1500; i++) {
    const s = r() * road.length, side = (r() < 0.5 ? -1 : 1) * (wall + 1.5 + r() ** 2 * 3), p = at(s, side)
    if (road.raised(s) || near(s, 3) || !land.free(p.x, p.z) || (road.near(p.x, p.z)?.d ?? 0) < wall + 1.4 || Math.sin(s * 0.09 + Math.sign(side)) + r() < 0.2) continue // in groups
    people.push({ ...p, size: 0.92 + r() * 0.2, turn: p.turn + (r() - 0.5) * 0.7, shape: r() < 0.35 ? 1 : 0 })
  }
  for (let s = -36; s <= 60; s += 8) for (const out of [-1, 1]) if (!road.raised(s) && !near((s + road.length) % road.length, 4)) flags.push({ ...at(s, out * (wall + 1)), turn: 0.6 })
  for (let i = 0; i < 400 && tents.length < (town ? 9 : 16); i++) {
    const s = r() * road.length, out = r() < 0.5 ? -1 : 1, p = at(s, out * (wall + 13 + r() * 16)), turn = r() * 6
    if (!outside(s, out) && land.claim(p.x, p.z, turn, 11, 9)) tents.push({ ...p, x: p.x - Math.sin(turn) * 4.5, z: p.z - Math.cos(turn) * 4.5, turn, size: 0.8 + r() * 0.3 })
  }
  scenery.scatter([1, 2, 3].map(i => grandstand(i, town || i === 2)), painted, stands); scenery.scatter([floodlight()], painted, lights)
  for (const s of stands) scenery.light(s.x + Math.sin(s.turn) * 2, s.y + 6, s.z + Math.cos(s.turn) * 2, 15)
  scenery.scatter([person(false), person(true)], painted, tinted(people, CLOTHES)); scenery.scatter([flag()], painted, tinted(flags, ['#d8e2ee', '#f3e6b4', '#f0d2ca', '#d9e7cf']))
  scenery.scatter([marquee()], painted, tents)
  if (!town) { scenery.pebbles(); scenery.trees(9000, (x, z) => land.free(x, z) && road.distance(x, z) > 26); return }
  streetPaint(scenery)
  const houses: Place[] = [], { x0, x1, z0, z1 } = road.bounds, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  for (let i = 0; i < 5000 && houses.length < 260; i++) { // the town all round, looking in
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), far = road.distance(x, z), shape = Math.floor(r() * 6), turn = Math.round(Math.atan2(cx - x, cz - z) * 8 / Math.PI) * Math.PI / 8, y = road.heightAt(x, z)
    if (far > 48 && far < 230 && r() > far / 300 && land.claim(x, z, turn, LOOKS[shape].w, LOOKS[shape].d)) houses.push({ x, y, z, size: 1, turn, shape, tint: PLASTER[Math.floor(r() * PLASTER.length)] })
  }
  scenery.scatter(LOOKS.map(house), painted, houses); scenery.trees(3000, (x, z) => land.free(x, z) && road.distance(x, z) > 24)
}

/** A broad tree in full leaf, one metre high: a few ragged clumps on a trunk that forks. */
function broadleaf(seed: number) {
  const r = random(seed), parts = [part(new CylinderGeometry(0.018, 0.036, 0.5, 7).translate(0, 0.22, 0), COLOUR.white, 9, 0.6)]
  for (const s of [-1, 1]) parts.push(part(new CylinderGeometry(0.008, 0.016, 0.3, 3, 1, true).translate(0, 0.15, 0).rotateZ(s * 0.6).rotateY(seed).translate(0, 0.38, 0), COLOUR.white, 9, 0.6))
  for (let i = 0; i < 5; i++) {
    const g = new SphereGeometry(0.18 + r() * 0.08, 7, 4), p = g.attributes.position, a = i * 1.7 + seed, out = i ? 0.17 + r() * 0.06 : 0, y = i ? 0.52 + r() * 0.26 : 0.8
    for (let k = 0; k < p.count; k++) { const j = 0.86 + 0.28 * Math.abs(Math.sin(p.getX(k) * 41 + p.getY(k) * 57 + p.getZ(k) * 33 + seed)); p.setXYZ(k, p.getX(k) * j, p.getY(k) * j * 0.85, p.getZ(k) * j) }
    parts.push(part(g.translate(Math.cos(a) * out, y, Math.sin(a) * out), WALL, i, i % 3 ? 0.06 : 0.2))
  }
  const g = mergeGeometries(parts); g.computeVertexNormals(); return g
}
function looseLeaf(scenery: Scenery) {
  const { road } = scenery, half = road.stage.half, painted = inkMaterial({ painted: true, id: 0 }), r = random(17), leaves: Place[] = [], cottages = around(scenery, 14, 12, 20, 70, [0.9, 1.1], true)
  scenery.scatter([chalet(TILE, WALL)], painted, cottages)
  scenery.trees(11000, (x, z) => !cottages.some(c => Math.hypot(c.x - x, c.z - z) < 11), [broadleaf(1), broadleaf(4), broadleaf(7)], painted, AUTUMN)
  // Fallen leaves, thickest at the edges, where they hide the ditch
  for (let i = 0; i < 16000; i++) { const s = r() * road.length, side = (r() < 0.5 ? -1 : 1) * (half + (r() + r() + r() - 1.35) * 5), p = road.at(s, side); leaves.push({ x: p.x, y: road.heightAt(p.x, p.z) + 0.03, z: p.z, size: 0.7 + r() * 0.8, turn: r() * 6, tilt: (r() - 0.5) * 0.7 }) }
  scenery.scatter([part(new CircleGeometry(0.11, 5).rotateX(-Math.PI / 2).scale(1, 1, 0.65), WALL)], painted, tinted(leaves, ['#ecd29a', '#e4b896', '#d9a08a', '#e3d6a0', '#d4b48e']), false)
  const logs = around(scenery, 6, 60, half + 4.5, 26, [0.8, 1.2]); for (const p of logs) scenery.addPost(p.x, p.z, 0.8, true)
  const log = (x: number, y: number, i: number) => part(new CylinderGeometry(0.3, 0.3, 3, 9).rotateX(Math.PI / 2).translate(x, y, 0), TIMBER, i, 0.15)
  scenery.scatter([mergeGeometries([log(-0.62, 0.25, 0), log(0, 0.25, 1), log(0.62, 0.25, 2), log(-0.31, 0.78, 3), log(0.31, 0.78, 4)])], painted, logs)
}

/** Layers of rock with a flat top, one metre high and about as wide. */
function mesa(seed: number) {
  const r = random(seed), parts: BufferGeometry[] = []
  for (let i = 0; i < 4; i++) {
    const wide = 0.62 - i * 0.1 - r() * 0.03, g = new CylinderGeometry(wide * (i % 2 ? 0.95 : 0.82), wide, 0.3, 13, 1), p = g.attributes.position
    for (let k = 0; k < p.count; k++) { const a = Math.atan2(p.getZ(k), p.getX(k)), j = 1 + 0.13 * Math.sin(a * 3 + seed) + 0.09 * Math.sin(a * 7 + seed * 2); p.setX(k, p.getX(k) * j); p.setZ(k, p.getZ(k) * j) }
    parts.push(part(g.translate(0, i * 0.25 + 0.05, 0), WALL, i, i % 2 ? 0.05 : 0.22))
  }
  return mergeGeometries(parts)
}
function cactus() {
  const post = (h: number, wide: number, x: number, y: number, i: number) => mergeGeometries([part(new CylinderGeometry(wide, wide, h, 9).translate(x, y + h / 2, 0), WALL, i, 0.18), part(new SphereGeometry(wide, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y + h, 0), WALL, i, 0.18)])
  const arm = (x: number, y: number) => part(new CylinderGeometry(0.13, 0.13, Math.abs(x), 8).rotateZ(Math.PI / 2).translate(x / 2, y, 0), WALL, 3, 0.18)
  return mergeGeometries([post(3.3, 0.23, 0, -0.1, 0), arm(0.75, 1.3), post(1.1, 0.15, 0.75, 1.2, 1), arm(-0.65, 1.8), post(0.8, 0.14, -0.65, 1.7, 2)])
}
function dryPoint(scenery: Scenery) {
  const { road } = scenery, half = road.stage.half, painted = inkMaterial({ painted: true, id: 0 }), r = random(23), STONE = ['#ecc3a2', '#f0d0ae', '#e6b698', '#f2dcc0'], mesas: Place[] = [], { x0, x1, z0, z1 } = road.bounds
  for (let i = 0; i < 1500 && mesas.length < 60; i++) {
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), far = road.distance(x, z), size = 22 + r() * 40
    if (far > 24 + size * 0.75 && far < 280 && !mesas.some(m => Math.hypot(m.x - x, m.z - z) < (m.size + size) * 0.6)) mesas.push({ x, y: road.heightAt(x, z) - 3, z, size, turn: r() * 6, shape: Math.floor(r() * 3) })
  }
  scenery.scatter([mesa(2), mesa(5), mesa(9)], painted, tinted(mesas, STONE))
  const cacti = around(scenery, 9, 260, half + 4, 80, [0.7, 1.3]), rocks = around(scenery, 5, 520, half + 4.6, 95, [0.3, 1.7])
  for (const p of cacti) scenery.addPost(p.x, p.z, 0.3 * p.size, true)
  for (const p of rocks) scenery.addPost(p.x, p.z, p.size * 0.8, true)
  scenery.scatter([cactus()], painted, tinted(cacti, ['#cfdcc0', '#c6d6b8', '#d8e0c6']))
  scenery.scatter([part(new IcosahedronGeometry(1, 1).scale(1, 0.7, 0.85), WALL)], painted, tinted(rocks, STONE))
  scenery.scatter([tuft()], painted, tinted(around(scenery, 2, 2600, half + 1.1, 60, [0.6, 1.5]), ['#e6d9a8', '#dccf9e', '#d9d8b0']), false)
  scenery.pebbles()
}

/** Everything that belongs to one kind of place. */
export function dress(scenery: Scenery) {
  ({ forest: () => { scenery.trees(); scenery.pebbles() }, city: monteCarlo, snow: whiteSpace, moor: vanishingPoint, showground: s => arena(s, false), stadium: s => arena(s, true), wood: looseLeaf, desert: dryPoint } as Record<Stage['place'], (scenery: Scenery) => void>)[scenery.road.stage.place](scenery)
}
