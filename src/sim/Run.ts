import type { Road } from './Road'
import { Vehicle } from './Vehicle'
import type { DriveInput, Ground } from './Vehicle'

export const START = 8, LINE = START + 4, PENALTY = 5
/** How far there is to drive. A circuit finishes on the line where it started. */
export const finish = (road: Road) => road.stage.laps ? LINE + road.stage.laps * road.length : road.length - road.stage.runoff
const IDLE: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, STOP: DriveInput = { ...IDLE, brake: 1 }

/** One go at a stage: the countdown, the clock, how far along it is, and getting back on the road. */
export class Run {
  readonly car = new Vehicle()
  readonly road: Road
  state: 'countdown' | 'driving' | 'finished' = 'countdown'
  /** Seconds to the start, then on the clock, with penalties. */
  countdown = 3
  time = 0
  resets = 0
  /** How far along the stage it is (m). On a circuit this carries on counting every lap. */
  s = START
  private world: Ground
  private lost = 0
  constructor(road: Road, world: Ground, countdown = 3) { this.road = road; this.world = world; this.countdown = countdown; this.place(START) }

  get toGo() { return Math.max(0, finish(this.road) - this.s) }
  get progress() { return 1 - this.toGo / (finish(this.road) - START) }

  /** From 1. */
  get lap() { return Math.min(this.road.stage.laps ?? 1, Math.max(0, Math.floor((this.s - LINE) / this.road.length)) + 1) }

  private place(s: number) { const p = this.road.at(s); this.s = s; this.lost = 0; this.car.reset(p.x, this.road.heightAt(p.x, p.z, p.y), p.z, p.heading) }
  /** Back on the road where it left, facing the right way, for five seconds. */
  recover() {
    if (this.state !== 'driving') return
    this.place(this.s); this.time += PENALTY; this.resets++
  }
  step(dt: number, input: DriveInput) {
    if (this.state === 'countdown' && (this.countdown -= dt) <= 0) this.state = 'driving'
    const car = this.car
    car.step(dt, this.state === 'countdown' ? { ...IDLE, handbrake: 1 } : this.state === 'finished' ? car.speed > 0.8 ? STOP : { ...IDLE, handbrake: 1 } : input, this.world)
    if (this.state !== 'driving') return
    this.time += dt
    const { road } = this, near = road.near(car.position.x, car.position.z, car.position.y), s = near && near.s + (road.closed ? Math.round((this.s - near.s) / road.length) * road.length : 0)
    const here = s !== null && Math.abs(s - this.s) < 40 // the other leg of a hairpin doesn't count
    if (here) this.s = s
    if (this.s >= finish(road)) { this.state = 'finished'; return }
    this.lost = !here || car.up.y < 0.35 || (input.throttle > 0 && car.speed < 0.6) ? this.lost + dt : 0
    if (this.lost > 3) this.recover()
  }
}
/** Miles, then metres for the last 1000. */
export const distance = (m: number, digits = 2) => m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1609.344).toFixed(digits)} mi`
export const clock = (t: number) => `${Math.floor(t / 60)}:${(Math.floor(t * 100) / 100 % 60).toFixed(2).padStart(5, '0')}`
