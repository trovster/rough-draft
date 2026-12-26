import { smooth } from './maths'

/** `dust` is how much the wheels throw up just by rolling. */
export interface Surface { name: string; grip: number; drag: number; dust: number }
const GRAVEL: Surface = { name: 'Gravel', grip: 0.95, drag: 1.4, dust: 1 }, VERGE: Surface = { name: 'Verge', grip: 0.66, drag: 5, dust: 1 }
const TARMAC: Surface = { name: 'Tarmac', grip: 1, /* any more, and full lock rolls the car */ drag: 0.8, dust: 0 }, PAVEMENT: Surface = { name: 'Pavement', grip: 0.92, drag: 1.2, dust: 0 }
const SNOW: Surface = { name: 'Snow', grip: 0.64, drag: 1.8, dust: 1.2 }, DEEP: Surface = { name: 'Deep snow', grip: 0.5, drag: 7, dust: 2 }

export interface Stage {
  /** Best times are kept under this number. */
  id: number
  name: string
  place: 'forest' | 'city' | 'snow' | 'moor'
  road: Surface
  verge: Surface
  /** Half the width of the road (m). */
  half: number
  /** How far from the middle a barrier or snow bank runs along both sides (m). Without one, you can leave the road. */
  wall?: number
  /** Room to stop after the finish (m). */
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
    id: 4, name: 'Vanishing Point', place: 'moor', road: TARMAC, verge: VERGE, half: 3.5, runoff: 80, valley: 0.02,
    land: (x, z) => 0.8 * hills(x, z) + 7 * Math.sin(z * 0.006 + 1),
    pieces: [
      [140, 0, 1.2], [110, 30], [130, 0, 1.9], [120, -44], [90, 0, 1.6], [70, 48], [150, 0, 2.1], [90, -38], [80, 34], [130, 0, 1.3], [54, -88],
      [130, 0, 1.6], [120, 36], [130, 0, 1.3], [60, 82], [110, 0, 1.5], [130, -40], [160, 0, 2.2], [80, 30], [120, 0],
    ],
  },
]
