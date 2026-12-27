import { BoxGeometry, CylinderGeometry, Vector3 } from 'three'
import { CAR } from '../sim/Vehicle'
import { clamp, lerp } from '../sim/maths'
import { AMBER, AXLE, box, buildCar, disc, LAMP, line, PAINT, RED, rect, sheet, tube } from './CarModel'
import type { Bench, Car, Livery, Model } from './CarModel'
import { COLOUR } from './Ink'

/** A cabin with straight sides: half widths, fronts and backs, each at the bottom and then at the top. */
const cabin = (low: number, high: number, w: [number, number], front: [number, number], back: [number, number]) => (y: number) => {
  const t = (y - low) / (high - low); return { w: lerp(...w, Math.max(0, t) ** 1.15), front: lerp(...front, t), back: lerp(...back, t) }
}
const DARK = { tone: 1 }

/** A block of a headlight, tail light or grille on the nose or tail, with a dark edge. `lean` raises its outer end. */
function block({ lay, inBody }: Bench, face: 'front' | 'back', x: number, y: number, w: number, h: number, look: Parameters<Bench['lay']>[3], { n = 9, lean = 0, edge = 0.012 } = {}) {
  const at = (grow: number) => (u: number, v: number): [number, number] => [x + u * (w + grow), y + v * (h + grow) + u * lean * Math.sign(x)]
  if (edge) lay(inBody, face, at(edge), DARK, { n, lift: 0.012 })
  lay(inBody, face, at(0), look, { n, lift: edge ? 0.02 : 0.03 }) // without an edge, it is part of a bigger one
}
/**
 * A light that wraps round a corner of the car, from `x[0]` out to `x[1]`: its top curves down towards the outside, losing `drop` of its height.
 * `slant` moves the top of the inner end outwards. Call the result to fill part of it: how far out, then how far up, all from 0 to 1.
 */
function corner({ lay, inBody }: Bench, face: 'front' | 'back', s: number, { x, y, h, drop, slant = 0 }: { x: [number, number]; y: number; h: number; drop: number; slant?: number }) {
  const fill = (look: Parameters<Bench['lay']>[3], from: number, to: number, low: number, high: number, grow = 0) => lay(inBody, face, (u, v) => {
    const o = lerp(from, to, (u * s + 1) / 2), k = Math.max(0, (o - 0.35) / 0.65), up = lerp(low, Math.min(high, 1 - drop * (1 - Math.sqrt(1 - k * k))), (v + 1) / 2)
    return [s * (lerp(x[0], x[1], o) + slant * (1 - o) * up) + u * grow, y + h * up + v * grow]
  }, look, { n: 12, fine: 20, lift: grow ? 0.012 : 0.02 })
  fill(DARK, 0, 1, 0, 1, 0.012)
  return fill
}
/** Pale bars across a grille. */
const bars = ({ lay, inBody, chrome }: Bench, w: number, ys: number[], h = 0.006) => { for (const y of ys) lay(inBody, 'front', (u, v) => [u * w, y + v * h], { ...chrome, thin: true }, { lift: 0.026 }) }
/** An air scoop: a box leaning with the bonnet or the roof, with a dark mouth. */
function scoop({ kit, top, car }: Bench, z: number, w: number, h: number, l: number) {
  const roof = z < car.cabin(car.rim).front, lean = roof ? 0 : Math.atan2(top(z - 0.1) - top(z + 0.1), 0.2), y = roof ? car.rim + car.crown - 0.012 : top(z) - 0.005
  kit.add(new BoxGeometry(w, h, l).rotateX(lean).translate(0, y + h / 2, z), PAINT)
  kit.add(new BoxGeometry(w * 0.86, h * 0.6, 0.012).translate(0, 0, l / 2).rotateX(lean).translate(0, y + h / 2, z), DARK)
}
/** A wing across the back, held up by its end plates or by legs. */
function wing({ kit, side }: Bench, { y, z, half, chord, tilt = 0.16, plate, legs, look = PAINT }: { y: number; z: number; half: number; chord: number; tilt?: number; plate?: [h: number, down: number]; legs?: [x: number, y: number, z: number]; look?: Parameters<Bench['kit']['add']>[1] }) {
  kit.add(new BoxGeometry(half * 2, 0.024, chord).rotateX(tilt).translate(0, y, z), look)
  side(s => {
    if (plate) kit.add(new BoxGeometry(0.024, plate[0], chord * 1.1).rotateX(tilt).translate(s * half, y - plate[1], z), look)
    if (legs) kit.add(tube([new Vector3(s * legs[0], legs[1], legs[2]), new Vector3(s * legs[0], (legs[1] + y) / 2, (legs[2] + z) / 2), new Vector3(s * legs[0], y, z)], 0.014), DARK)
  })
}
/** Mirrors on the doors, just behind the bottom of the windscreen. */
const mirrors = ({ kit, side, car }: Bench, look: Parameters<Bench['kit']['add']>[1] = PAINT) => side(s => {
  const y = car.windowY[0] + 0.02, x = s * (car.cabin(y).w + 0.05), z = car.windows[0][0] - 0.07
  kit.add(box(0.13, 0.065, 0.06, x, y, z), look); kit.add(box(0.09, 0.045, 0.008, x + s * 0.012, y, z - 0.033), { tone: 0.4 })
})
const exhaust = ({ kit }: Bench, x: number, z: number) => kit.add(new CylinderGeometry(0.034, 0.034, 0.2, 14).rotateX(Math.PI / 2).translate(x, 0.25, z), { tone: 0.35 })
/** The extra lamps for driving in the dark, in mirrored pairs, with a bar behind to carry them. */
function extras({ side, lamp, kit }: Bench, pairs: [x: number, y: number, z: number, r: number][]) {
  side(s => { for (const [x, y, z, r] of pairs) { lamp(s * x, y, z, r); kit.add(box(0.03, r, 0.05, s * x, y - r * 0.9, z - 0.05), { tone: 0.8 }) } })
}

/** Box arches: flat across the top, with the corners cut off, standing out from the body by `out`. */
function boxArches({ kit, side, car, top, bodyHalf }: Bench, out: number, wide = 0.45, high = 0.43, corner = 0.1) {
  const edge = (a: number) => { const c = Math.abs(Math.cos(a)), q = Math.max(1e-6, Math.sin(a)); return Math.min(wide / c, high / q, (wide + high - corner) / (c + q)) }
  // From the wheel outwards: the lip, the flat face, and back into the body. Rows are doubled where the surface folds, to keep the fold sharp.
  const rows: [(a: number) => number, number][] = [[() => 0.325, -0.02], [() => 0.335, out], [() => 0.335, out], [edge, out], [edge, out], [a => edge(a) + 0.02, -1]]
  side(s => { for (const z of [-AXLE, AXLE]) kit.add(sheet(rows.flatMap(([r, x]) => Array.from({ length: 73 }, (_, i) => {
    const a = lerp(-0.13, Math.PI + 0.13, i / 72), at = z + Math.cos(a) * r(a), y = CAR.wheelRadius + Math.sin(a) * r(a)
    return [s * (x === -1 ? bodyHalf(Math.min(y, top(at) - 0.02), at) - 0.006 : car.half + x), y, at]
  }).flat()), 72), PAINT) })
}

export const CARS: Record<Model, Car> = {
  /** After ZJ's "Quill - Mini cooper 1275S RALLY" (CC Attribution, linked in the README): round lights, four more across the grille, wheels at the corners. */
  mini: {
    name: 'Mini Cooper S',
    nose: 1.49, tail: -1.5, closes: [0.92, -1.02], square: 3.6, half: 0.7, middle: 0.52,
    belt: line([[-1.5, 0.8], [-1.36, 0.87], [-1.15, 0.912], [0.6, 0.915], [1, 0.875], [1.3, 0.8], [1.49, 0.735]]),
    shoulder: z => z > 0.5 ? lerp(4, 2.7, clamp((z - 0.5) / 0.4, 0, 1)) : 4,
    cabin: y => ({ w: 0.655 - 0.12 * Math.max(0, (y - 0.8) / 0.48) ** 1.15, front: 0.6 - (y - 0.9) * 0.88, back: -1.33 + (y - 0.9) * 0.6 }), cabinSquare: 5, rim: 1.28, crown: 0.075,
    screen: [0.53, 0.45, 0.945, 1.225], rear: [0.45, 0.39, 0.97, 1.22], windows: [[0.37, -0.33, 0.17, -0.33], [-0.43, -1.1, -0.43, -0.99]], windowY: [0.935, 1.215],
    bonnet: [0.42, 0.5, 1.36, 0.64], doors: [[0.07, 0.53, 0.44, 0.27]], handle: [0.735, -0.27], boot: [0.66, 0.43, 0.17], roof: 'white', spokes: 8, aerial: [0.4, 1.3, -1.02],
    dress(b) {
      const { kit, side, lay, inBody, lamp, chrome } = b
      lay(inBody, 'front', (u, v) => [u * 0.4, 0.515 + v * 0.125], chrome, { n: 3.4, lift: 0.01 })
      lay(inBody, 'front', (u, v) => [u * 0.37, 0.515 + v * 0.1], { tone: 0.85 }, { n: 3.4, lift: 0.018 })
      for (const y of [0.45, 0.49, 0.53, 0.57]) lay(inBody, 'front', (u, v) => [u * 0.33, y + v * 0.008], { ...chrome, thin: true }, { lift: 0.026 })
      side(s => {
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

      side(s => {
        lay(inBody, 'back', (u, v) => [s * 0.545 + u * 0.055, 0.665 + v * 0.1], RED, { n: 3, lift: 0.02 })
        lay(inBody, 'back', (u, v) => [s * 0.545 + u * 0.042, 0.71 + v * 0.036], AMBER, { n: 3, lift: 0.028 })
        lay(inBody, 'back', (u, v) => [s * 0.545 + u * 0.042, 0.62 + v * 0.036], { fill: COLOUR.white }, { n: 3, lift: 0.028 })
        kit.add(new CylinderGeometry(0.026, 0.026, 0.2, 12).rotateX(Math.PI / 2).translate(s * 0.04, 0.25, -1.55), { tone: 0.35 })
        // Black arches
        for (const z of [-AXLE, AXLE]) kit.add(tube(Array.from({ length: 15 }, (_, i) => { const a = lerp(-0.12, Math.PI + 0.12, i / 14); return new Vector3(s * lerp(0.7, 0.715, Math.sin(a)), CAR.wheelRadius + Math.sin(a) * 0.35, z + Math.cos(a) * 0.35) }), 0.038), { tone: 0.97 })
      })
      kit.add(box(0.14, 0.022, 0.03, 0, 0.79, -1.5), chrome)
      b.plate('back', 0.545); lay(inBody, 'top', rect('top', 0, 1.2, 0.23, 0.058), { map: b.plates, tone: -0.8 }, { n: 30, lift: 0.012 })
      const sign = sheet([-1, 1].flatMap(v => [-1, 1].flatMap(u => [u * 0.27, 1.425 + v * 0.105, 0.2 - v * 0.03])), 1, [0, 0, 1, 0, 0, 1, 1, 1])
      kit.add(box(0.57, 0.23, 0.014, 0, 0, 0).rotateX(-0.28).translate(0, 1.425, 0.19), chrome); kit.add(sign.translate(0, 0, 0.012), { map: b.board(), tone: -0.8 })

      // Roof rack with two spares
      const rail = (y: number, r: number) => kit.add(tube(Array.from({ length: 24 }, (_, i) => { const a = i / 24 * Math.PI * 2; return new Vector3(0.44 * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.4, y, -0.46 + 0.56 * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.4) }), r, true), chrome)
      rail(1.41, 0.013); rail(1.49, 0.011)
      for (const z of [0.02, -0.3, -0.62, -0.94]) kit.add(box(0.88, 0.014, 0.03, 0, 1.405, z), { ...chrome, thin: true })
      side(s => { for (const z of [-0.02, -0.46, -0.9]) kit.add(new CylinderGeometry(0.01, 0.01, 0.2, 6).translate(s * 0.44, 1.39, z), chrome) })
      for (const z of [-0.2, -0.72]) b.wheel(g => g.scale(0.92, 0.92, 0.92).translate(0, 1.5, z))
    },
  },

  /** The saloon of the late nineties: scoops, a wing on the boot, wide headlights beside the grille, and round covers over the lamps in the bumper. */
  impreza: {
    name: 'Subaru Impreza WRC',
    nose: 1.72, tail: -1.68, closes: [1.12, -1.2], square: 3.2, half: 0.7, middle: 0.53,
    belt: line([[-1.68, 0.8], [-1.45, 0.845], [-1, 0.85], [0.5, 0.81], [1.02, 0.775], [1.4, 0.735], [1.72, 0.7]]), shoulder: z => z > 0.5 ? 5 : 4,
    cabin: cabin(0.8, 1.1, [0.635, 0.5], [0.58, 0], [-1.24, -0.62]), cabinSquare: 5, rim: 1.1, crown: 0.055,
    screen: [0.52, 0.42, 0.85, 1.075], rear: [0.47, 0.38, 0.88, 1.07], windows: [[0.36, -0.2, 0.0, -0.2], [-0.27, -0.98, -0.27, -0.66]], windowY: [0.86, 1.065],
    bonnet: [0.3, 0.53, 1.5, 0.64], doors: [[0.11, 0.54, 0.34, 0.27], [-0.44, 0.7, 0.18, 0.11]], handle: [0.76, -0.14], boot: [0.7, 0.5, 0.13], roof: 'paint', spokes: 12, aerial: [0.25, 1.13, -0.5],
    dress(b) {
      const { side, kit, car, lay, inBody } = b, mouth = (y: number, h: number, high: number, low: number) => lay(inBody, 'front', (u, v) => [u * lerp(low, high, (v + 1) / 2), y + v * h], DARK, { n: 14, lift: 0.012 })
      mouth(0.632, 0.042, 0.255, 0.215); mouth(0.44, 0.088, 0.3, 0.25)
      side(s => {
        const head = corner(b, 'front', s, { x: [0.275, 0.655], y: 0.588, h: 0.092, drop: 0.45, slant: 0.03 }), tail = corner(b, 'back', s, { x: [0.29, 0.66], y: 0.625, h: 0.13, drop: 0.9 })
        head(LAMP, 0, 0.66, 0, 1); head(b.chrome, 0.7, 1, 0, 1)
        tail(RED, 0, 1, 0.4, 1); tail(AMBER, 0.27, 1, 0, 0.36); tail(b.chrome, 0, 0.23, 0, 0.36)
        block(b, 'front', s * 0.575, 0.523, 0.075, 0.018, AMBER, { n: 5, edge: 0.008 }); block(b, 'front', s * 0.585, 0.452, 0.06, 0.036, DARK, { n: 3, edge: 0 })
        block(b, 'front', s * 0.405, 0.44, 0.074, 0.074, PAINT, { n: 2, edge: 0.008 })
        kit.add(box(0.025, 0.022, 0.1, s * (car.half + 0.003), 0.76, -0.55), b.chrome)
      })
      scoop(b, 0.86, 0.36, 0.06, 0.22); scoop(b, -0.1, 0.26, 0.05, 0.2)
      wing(b, { y: 0.955, z: -1.5, half: 0.53, chord: 0.19, plate: [0.2, 0.085] })
      mirrors(b); b.strip(0.055); b.plate('back', 0.5); b.plate('front', 0.485, 0.13, 0.034); exhaust(b, -0.42, car.tail - 0.02)
      kit.add(box(1.16, 0.018, 0.16, 0, 0.225, 1.56), DARK) // splitter
    },
  },

  /** The square coupé of the early eighties: box arches, air intakes ahead of the back ones, two lamps in the grille and four on the bumper. */
  quattro: {
    name: 'Audi Quattro',
    nose: 1.7, tail: -1.66, closes: [1.45, -1.4], square: 5.5, half: 0.69, middle: 0.53,
    belt: line([[-1.66, 0.82], [-1.35, 0.86], [-0.9, 0.865], [0.5, 0.825], [1.02, 0.79], [1.45, 0.75], [1.7, 0.74]]), shoulder: () => 7,
    cabin: cabin(0.8, 1.12, [0.635, 0.515], [0.6, 0.04], [-1.42, -0.72]), cabinSquare: 8, rim: 1.12, crown: 0.035,
    screen: [0.5, 0.41, 0.87, 1.095], rear: [0.5, 0.42, 0.9, 1.09], windows: [[0.3, -0.36, -0.04, -0.36], [-0.43, -0.98, -0.43, -0.7]], windowY: [0.88, 1.085],
    bonnet: [0.56, 0.57, 1.62, 0.66], doors: [[0.03, 0.55, 0.41, 0.28]], handle: [0.76, -0.33], boot: [0.71, 0.56, 0.12], roof: 'paint', spokes: 5, aerial: [0.25, 1.14, -0.6],
    dress(b) {
      const { side, kit, car, lay, inBody } = b
      boxArches(b, 0.06)
      block(b, 'front', 0, 0.655, 0.62, 0.062, DARK, { n: 20 }); bars(b, 0.3, [0.625, 0.655, 0.685], 0.004)
      block(b, 'front', 0, 0.385, 0.5, 0.04, DARK, { n: 20 }); bars(b, 0.48, [0.385], 0.005)
      side((s, face) => {
        const vent = (z: number, y: number, w: number, h: number) => (u: number, v: number): [number, number] => [z + u * w + (y + v * h - 0.5) * 0.18, y + v * h]
        lay(inBody, face, vent(-0.495, 0.52, 0.052, 0.19), DARK, { n: 20, lift: 0.01 })
        for (const y of [0.425, 0.52, 0.615]) lay(inBody, face, vent(-0.495, y, 0.044, 0.009), b.chrome, { lift: 0.02 }) // louvres
        block(b, 'front', s * 0.485, 0.655, 0.115, 0.045, LAMP, { n: 20, edge: 0 }); block(b, 'front', s * 0.575, 0.54, 0.06, 0.025, AMBER, { n: 20 })
        block(b, 'back', s * 0.47, 0.68, 0.17, 0.055, RED, { n: 20 }); block(b, 'back', s * 0.57, 0.68, 0.05, 0.05, AMBER, { n: 20, edge: 0 })
      })
      block(b, 'back', 0, 0.68, 0.26, 0.05, DARK, { n: 20 })
      extras(b, [[0.25, 0.665, 1.76, 0.095], [0.165, 0.465, 1.79, 0.095], [0.385, 0.465, 1.76, 0.095]])
      kit.add(box(1.06, 0.03, 0.04, 0, 0.39, 1.7), { tone: 0.8 })
      wing(b, { y: 0.99, z: -1.52, half: 0.55, chord: 0.24, tilt: 0.24, plate: [0.23, 0.1] })
      mirrors(b, DARK); b.strip(0.055); b.plate('back', 0.5); exhaust(b, 0.42, car.tail - 0.02)
    },
  },

  /** The smooth coupé of the mid nineties: a round nose with an oval headlight in each wing, and a smaller round light beside it, painted over. */
  celica: {
    name: 'Toyota Celica',
    nose: 1.74, tail: -1.68, closes: [1, -1.1], square: 2.7, half: 0.7, middle: 0.52,
    belt: line([[-1.68, 0.83], [-1.4, 0.88], [-0.9, 0.88], [0.5, 0.82], [1.02, 0.765], [1.4, 0.715], [1.74, 0.665]]), shoulder: z => z > 0.5 ? 3.4 : 3.2,
    cabin: cabin(0.78, 1.09, [0.63, 0.47], [0.7, 0], [-1.5, -0.62]), cabinSquare: 3.6, rim: 1.09, crown: 0.075,
    screen: [0.51, 0.39, 0.855, 1.07], rear: [0.43, 0.35, 0.9, 1.06], windows: [[0.4, -0.38, 0.0, -0.38], [-0.45, -1.08, -0.45, -0.66]], windowY: [0.87, 1.055],
    bonnet: [0.3, 0.52, 1.5, 0.72], doors: [[-0.02, 0.54, 0.43, 0.27]], handle: [0.75, -0.33], boot: [0.7, 0.44, 0.13], roof: 'paint', spokes: 14, aerial: [0.25, 1.13, -0.5],
    dress(b) {
      const { side, car, lay, inBody } = b
      block(b, 'front', 0, 0.39, 0.4, 0.06, DARK, { n: 4 }); block(b, 'front', 0, 0.495, 0.27, 0.01, DARK, { n: 4 }); block(b, 'front', 0, 0.565, 0.17, 0.036, DARK, { n: 4 })
      side(s => {
        block(b, 'front', s * 0.5, 0.475, 0.085, 0.022, AMBER, { n: 4 })
        block(b, 'front', s * 0.5, 0.605, 0.12, 0.078, LAMP, { n: 2 }); block(b, 'front', s * 0.275, 0.6, 0.066, 0.066, PAINT, { n: 2, edge: 0.008 })
        block(b, 'back', s * 0.42, 0.7, 0.19, 0.055, RED, { n: 5 }); block(b, 'back', s * 0.54, 0.7, 0.06, 0.03, AMBER, { n: 5, edge: 0 })
      })
      lay(inBody, 'top', (u, v) => [u * 0.17, 0.98 + v * 0.055], DARK, { n: 5, lift: 0.01 }); scoop(b, -0.12, 0.26, 0.045, 0.2)
      wing(b, { y: 0.88, z: -1.46, half: 0.44, chord: 0.09, plate: [0.07, 0.03] })
      mirrors(b); b.strip(0.055); b.plate('back', 0.5); b.plate('front', 0.39, 0.15, 0.034); exhaust(b, -0.42, car.tail - 0.02)
    },
  },

  /** The mid-engined hatchback of the mid eighties: short and wide, breathing through its flanks, with a black wing off the roof. */
  peugeot: {
    name: 'Peugeot 205 T16',
    nose: 1.6, tail: -1.5, closes: [1.2, -1.28], square: 4.2, half: 0.69, middle: 0.53,
    belt: line([[-1.5, 0.83], [-1.3, 0.88], [-0.9, 0.89], [0.5, 0.845], [1.02, 0.79], [1.35, 0.735], [1.6, 0.71]]), shoulder: () => 5,
    cabin: cabin(0.8, 1.17, [0.64, 0.52], [0.74, 0.14], [-1.46, -1.02]), cabinSquare: 6, rim: 1.17, crown: 0.04,
    screen: [0.55, 0.46, 0.885, 1.145], rear: [0.5, 0.42, 0.93, 1.14], windows: [[0.47, -0.32, 0.14, -0.32], [-0.41, -1.16, -0.41, -0.98]], windowY: [0.9, 1.135],
    bonnet: [0.5, 0.56, 1.46, 0.78], doors: [[0.06, 0.55, 0.41, 0.29]], handle: [0.79, -0.26], boot: [0.72, 0.5, 0.13], roof: 'paint', spokes: 10, aerial: [0.2, 1.19, -0.3],
    dress(b) {
      const { side, kit, car, lay, inBody } = b
      block(b, 'front', 0, 0.64, 0.25, 0.042, DARK); bars(b, 0.25, [0.612, 0.64, 0.668], 0.006)
      block(b, 'front', 0, 0.42, 0.33, 0.06, DARK); bars(b, 0.31, [0.4, 0.44], 0.004)
      side((s, face) => {
        block(b, 'front', s * 0.42, 0.64, 0.145, 0.052, LAMP, { lean: 0.006 }); block(b, 'front', s * 0.605, 0.64, 0.028, 0.048, AMBER)
        block(b, 'front', s * 0.5, 0.42, 0.05, 0.035, DARK)
        lay(inBody, face, rect(face, -0.52, 0.66, 0.085, 0.075), DARK, { n: 9, lift: 0.01 }) // the engine's air
        kit.add(new BoxGeometry(0.2, 0.014, 0.2).rotateZ(s * -0.25).rotateX(0.3).translate(s * 0.68, 0.36, 1.52), PAINT)
        block(b, 'back', s * 0.5, 0.69, 0.11, 0.055, RED); block(b, 'back', s * 0.56, 0.69, 0.04, 0.03, AMBER, { edge: 0 })
      })
      block(b, 'back', 0, 0.69, 0.33, 0.045, DARK)
      wing(b, { y: 1.26, z: -1.2, half: 0.53, chord: 0.42, tilt: 0.2, legs: [0.36, 1, -1.32], look: { tone: 0.97 } })
      mirrors(b, DARK); b.strip(0.055); b.plate('back', 0.5); b.plate('front', 0.42, 0.17, 0.034); exhaust(b, 0.2, car.tail - 0.02)
    },
  },

  /** The angular five-door hatchback of the late eighties: four round lights and a spoiler on the roof. */
  delta: {
    name: 'Lancia Delta HF',
    nose: 1.62, tail: -1.5, closes: [1.38, -1.3], square: 5.5, half: 0.69, middle: 0.53,
    belt: line([[-1.5, 0.85], [-1.2, 0.89], [0.5, 0.855], [1.02, 0.81], [1.4, 0.765], [1.62, 0.755]]), shoulder: () => 7,
    cabin: cabin(0.8, 1.19, [0.645, 0.535], [0.68, 0.14], [-1.45, -1]), cabinSquare: 8, rim: 1.19, crown: 0.03,
    screen: [0.575, 0.485, 0.9, 1.165], rear: [0.52, 0.44, 0.94, 1.16], windows: [[0.42, -0.2, 0.14, -0.2], [-0.27, -0.84, -0.27, -0.84], [-0.9, -1.22, -0.9, -1.04]], windowY: [0.91, 1.155],
    bonnet: [0.57, 0.58, 1.54, 0.74], doors: [[0.13, 0.55, 0.36, 0.29], [-0.47, 0.71, 0.21, 0.13]], handle: [0.8, -0.14], boot: [0.72, 0.56, 0.14], roof: 'paint', spokes: 10, aerial: [0.2, 1.2, -0.2],
    dress(b) {
      const { side, kit, car, lay, inBody, chrome } = b
      block(b, 'front', 0, 0.655, 0.63, 0.068, DARK, { n: 20 }); lay(inBody, 'front', (u, v) => [u * 0.235, 0.655 + v * 0.058], chrome, { n: 20, lift: 0.024 }); lay(inBody, 'front', (u, v) => [u * 0.222, 0.655 + v * 0.045], DARK, { n: 20, lift: 0.03 })
      block(b, 'front', 0, 0.475, 0.32, 0.036, DARK, { n: 20 }); block(b, 'front', 0, 0.36, 0.5, 0.035, DARK, { n: 20 }); bars(b, 0.48, [0.35, 0.37], 0.004)
      side((s, face) => {
        for (const x of [0.315, 0.455]) { lay(inBody, 'front', (u, v) => [s * x + u * 0.062, 0.655 + v * 0.062], chrome, { n: 2, lift: 0.026 }); lay(inBody, 'front', (u, v) => [s * x + u * 0.05, 0.655 + v * 0.05], LAMP, { n: 2, lift: 0.034 }) }
        block(b, 'front', s * 0.5, 0.475, 0.1, 0.03, AMBER, { n: 20 })
        lay(inBody, 'top', (u, v) => [s * 0.27 + u * 0.1, 1.05 + v * 0.04], DARK, { lift: 0.01 }) // vents in the bonnet
        kit.add(box(0.025, 0.022, 0.1, s * (car.half + 0.003), 0.8, -0.6), DARK)
        lay(inBody, face, (u, v) => [u * 0.62, 0.42 + v * 0.008], { ...PAINT, thin: true }) // the rubbing strip
        block(b, 'back', s * 0.5, 0.69, 0.11, 0.075, RED, { n: 20 }); block(b, 'back', s * 0.5, 0.73, 0.1, 0.022, AMBER, { n: 20, edge: 0 })
      })
      wing(b, { y: 1.27, z: -1.06, half: 0.5, chord: 0.2, tilt: 0.5, plate: [0.09, 0.03] })
      mirrors(b, DARK); b.strip(0.055); b.plate('back', 0.5); b.plate('front', 0.475, 0.15, 0.034); exhaust(b, -0.4, car.tail - 0.02)
    },
  },
}
export const carModel = (livery: Livery) => buildCar(CARS[livery.model], livery)
