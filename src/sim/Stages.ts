import { smooth } from './maths'

/** `dust` is how much the wheels throw up just by rolling. */
export interface Surface { name: string; grip: number; drag: number; dust: number }
const GRAVEL: Surface = { name: 'Gravel', grip: 0.95, drag: 1.4, dust: 1 }, VERGE: Surface = { name: 'Verge', grip: 0.66, drag: 5, dust: 1 }
const TARMAC: Surface = { name: 'Tarmac', grip: 1, /* any more, and full lock rolls the car */ drag: 0.8, dust: 0 }, PAVEMENT: Surface = { name: 'Pavement', grip: 0.92, drag: 1.2, dust: 0 }
const MUD: Surface = { name: 'Mud', grip: 0.8, drag: 2, dust: 0.5 }, LEAVES: Surface = { name: 'Leaves', grip: 0.56, drag: 5.5, dust: 0.8 }
const SAND: Surface = { name: 'Sand', grip: 0.84, drag: 2, dust: 1.6 }, DUNE: Surface = { name: 'Soft sand', grip: 0.6, drag: 7, dust: 2.2 }
const SNOW: Surface = { name: 'Snow', grip: 0.64, drag: 1.8, dust: 1.2 }, DEEP: Surface = { name: 'Deep snow', grip: 0.5, drag: 7, dust: 2 }

export interface Stage {
  /** Best times are kept under this number. */
  id: number
  name: string
  place: 'forest' | 'city' | 'snow' | 'moor' | 'showground' | 'stadium' | 'wood' | 'desert'
  /** A special stage: this many laps of a figure of eight, which crosses itself on a bridge. Its pieces have to end where they began. */
  laps?: number
  road: Surface
  verge: Surface
  /** Half the width of the road (m). */
  half: number
  /** How far from the middle a barrier or snow bank runs along both sides (m). Without one, you can leave the road. */
  wall?: number
  /** Room to stop after the finish (m). A circuit has its first straight. */
  runoff: number
  /** The land before the road is cut into it (m), and how steeply it climbs away on both sides of the road. */
  land(x: number, z: number): number
  valley: number
  /** Metres long, degrees turned (+ is right), and the height of a crest in the middle (m). */
  pieces: readonly (readonly [number, number, number?])[]
}

const hills = (x: number, z: number) =>
  6 * Math.sin(x * 0.0093 + 1.2) * Math.cos(z * 0.0081 - 0.4) + 3.2 * Math.sin(x * 0.021 + z * 0.016) + 1.1 * Math.sin(x * 0.047 - z * 0.055 + 2)
/** The sea is at height 0, on the right at the start of Monte Carlo. The town climbs up on the left, with mountains behind. */
export const SHORE = -13
/** Entrance and exit along the Monte Carlo road (m). */
export const TUNNEL = [1118, 1222] as const

/** A level field, `side` metres to the left of the start, with hills all round it. */
const bowl = (side: number) => (x: number, z: number) => 0.18 * hills(x, z) + 34 * smooth(190, 440, Math.hypot(x - side, z - 100))

/** In the order they are shown, four to a row. Each row ends with a special stage. */
export const STAGES: readonly Stage[] = [
  {
    id: 1, name: 'First Sketch', place: 'forest', road: GRAVEL, verge: VERGE, half: 3.1, runoff: 24, land: hills, valley: 0.055,
    pieces: [
      [80, 0], [70, 22], [70, 0, 1.5], [75, -48], [65, 0, 1.2], [44, 72], [90, 0, 1.7], [52, -62], [62, 0], [42, -158],
      [80, 0, 1.4], [60, 40], [40, 0], [48, 84], [95, 0, 1.8], [70, -30], [60, 26], [70, 0, 1.4], [38, 95], [60, 0], [46, -80],
      [100, 0, 1.9], [80, 34], [50, 0], [40, 150], [90, 0, 1.6], [64, -44], [60, 0],
    ],
  },
  {
    id: 2, name: 'Monte Carlo', place: 'city', road: TARMAC, verge: PAVEMENT, half: 4, wall: 5.6, runoff: 60, valley: 0,
    land: (x, z) => 2.2 - 6 * smooth(SHORE + 3, SHORE - 7, x) + 32 * smooth(16, 320, x) + 80 * smooth(260, 700, x) + 1.2 * smooth(20, 80, x) * Math.sin(z * 0.03 + x * 0.02),
    pieces: [
      [130, 0], [26, -34], [14, 0], [26, 34], [70, 0], [34, -92], [110, 0, 1.2], [40, -88], [50, 0], [28, 46], [30, -46], [130, 0, 1.3],
      [30, -90], [34, 0], [48, 176], [46, 0], [48, -176], [90, 0, 0.6], [22, -22], [22, 22], [34, 0], [32, 90], [150, 0], [24, 30], [26, -30], [80, 0], [28, -26], [30, 26], [100, 0],
    ],
  },
  {
    id: 3, name: 'White Space', place: 'snow', road: SNOW, verge: DEEP, half: 3.5, wall: 5, runoff: 60, valley: 0.05,
    land: (x, z) => 46 * Math.exp(-(((z - 340) / 225) ** 2)) + 0.35 * hills(x, z),
    pieces: [
      [100, 0, 0.8], [50, 40], [40, 0], [44, 48], [110, 0], [54, -172], [110, 0, 1], [50, 34], [60, -38], [54, 174], [130, 0, 1], [44, -96], [80, 0, 0.9],
      [60, 38], [50, -44], [120, 0, 1.4], [44, 92], [80, 0], [54, -172], [110, 0, 1], [60, 60], [80, 0, 0.9], [50, -40], [90, 0],
    ],
  },
  {
    id: 5, name: 'Cross Hatch', place: 'showground', laps: 2, road: GRAVEL, verge: VERGE, half: 3.7, wall: 5.2, runoff: 0, valley: 0, land: bowl(-50),
    pieces: [
      [112, 0], [26, 45], [112, 0, 0.4], [26, -70], [84, 0], [48, -165], [10, 0], [18, 45], [26, 0], [42, -80],
      [112, 0], [26, 60], [116, 0], [12, -30], [32, 0], [44, 150], [44, 0], [32, 45],
    ],
  },
  {
    id: 4, name: 'Vanishing Point', place: 'moor', road: TARMAC, verge: VERGE, half: 3.5, runoff: 80, valley: 0.02,
    land: (x, z) => 0.8 * hills(x, z) + 7 * Math.sin(z * 0.006 + 1),
    pieces: [
      [140, 0, 1.2], [110, 30], [130, 0, 1.9], [120, -44], [90, 0, 1.6], [70, 48], [150, 0, 2.1], [90, -38], [80, 34], [130, 0, 1.3], [54, -88],
      [130, 0, 1.6], [120, 36], [130, 0, 1.3], [60, 82], [110, 0, 1.5], [130, -40], [160, 0, 2.2], [80, 30], [120, 0],
    ],
  },
  {
    id: 6, name: 'Loose Leaf', place: 'wood', road: MUD, verge: LEAVES, half: 3.2, runoff: 40, valley: 0.07,
    land: (x, z) => 0.8 * hills(x, z) + 4 * Math.sin(z * 0.011) * Math.cos(x * 0.007),
    pieces: [
      [90, 0], [50, -38], [44, 0, 1.2], [46, 64], [36, 0], [52, -96], [70, 0, 1.5], [40, 44], [40, -40], [60, 0], [44, 142], [60, 0, 1.3], [50, -52], [34, 0], [40, -70],
      [90, 0, 1.6], [56, 50], [30, 0], [44, -148], [70, 0, 1.3], [40, 46], [50, 0], [44, 90], [80, 0, 1.6], [44, -40], [44, 42], [60, 0], [40, -76], [100, 0],
    ],
  },
  {
    id: 7, name: 'Dry Point', place: 'desert', road: SAND, verge: DUNE, half: 3.7, runoff: 70, valley: 0.13,
    land: (x, z) => 0.55 * hills(x, z) + 4 * Math.sin(z * 0.013 + 0.6) + 3 * Math.sin(x * 0.017),
    pieces: [
      [120, 0, 1.3], [90, 52], [70, 0, 1.7], [100, -84], [110, 0, 2], [50, 74], [60, 0], [46, -150], [110, 0, 1.8], [80, 46], [40, 0], [70, -60],
      [120, 0, 2.1], [48, 104], [70, 0, 1.4], [90, -50], [60, 0], [44, 146], [120, 0, 1.9], [90, -64], [130, 0],
    ],
  },
  {
    id: 8, name: 'Final Draft', place: 'stadium', laps: 2, road: TARMAC, verge: PAVEMENT, half: 4, wall: 5.4, runoff: 0, valley: 0, land: bowl(50),
    pieces: [
      [130, 0], [36, -45], [112, 0, 0.4], [58, 75], [32, 0], [48, 105], [40, 0], [62, 90],
      [112, 0], [44, -95], [24, 0], [22, 50], [108, 0], [46, -120], [10, 0], [42, -60],
    ],
  },
]
