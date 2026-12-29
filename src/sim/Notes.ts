import { STEP } from './Road'
import type { Road } from './Road'

export type Pace = 'green' | 'yellow' | 'orange' | 'red'
/** `turn` is in radians and positive to the right. `speed` is the fastest it can be taken (m/s). */
export interface Corner { start: number; end: number; turn: number; radius: number; speed: number }

export const PULL = 3.4, TOP = 36
/** Cornering that a good driver holds on this road, and braking (m/s²). */
const cornering = (road: Road) => road.stage.road.grip * 0.72 * 9.81
export const braking = (road: Road) => road.stage.road.grip * 5.26

/** The fastest speed at every point of the road that still leaves room to brake for whatever is ahead. */
export function paceNotes(road: Road) {
  const grip = cornering(road), brake = braking(road), pace = road.curve.map(c => Math.min(TOP, Math.sqrt(grip / Math.max(Math.abs(c), 1e-4))))
  const n = pace.length
  for (let i = (road.closed ? 2 * n : n) - 2; i >= 0; i--) pace[i % n] = Math.min(pace[i % n], Math.sqrt(pace[(i + 1) % n] ** 2 + 2 * brake * STEP)) // twice round a circuit, to brake for its start
  return pace
}

export function findCorners(road: Road): Corner[] {
  const corners: Corner[] = []
  for (let i = 0, from = -1; i <= road.count; i++) {
    const c = i < road.count ? road.curve[i] : 0, bending = Math.abs(c) > 1 / 320
    if (from >= 0 && (!bending || c * road.curve[from] < 0)) {
      const bend = [...road.curve.slice(from, i)], tightest = Math.max(...bend.map(Math.abs))
      const turn = bend.reduce((a, b) => a + b, 0) * STEP
      if (Math.abs(turn) > 0.2) corners.push({ start: from * STEP, end: i * STEP, turn, radius: 1 / tightest, speed: Math.min(TOP, Math.sqrt(cornering(road) / tightest)) })
      from = -1
    }
    if (from < 0 && bending) from = i
  }
  return corners
}

/** What to do about a corner now: green is flat out, yellow lift, orange brake, red brake hard. */
export function call(corner: Corner, distance: number, speed: number): Pace {
  const arrive = Math.min(TOP, Math.sqrt(speed ** 2 + 2 * PULL * Math.max(0, distance))), lose = 1 - corner.speed / Math.max(arrive, 0.1)
  return lose <= 0.02 ? 'green' : lose <= 0.15 ? 'yellow' : lose <= 0.45 ? 'orange' : 'red'
}
