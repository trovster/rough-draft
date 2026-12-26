import { STEP } from './Road'
import type { Road } from './Road'
import { paceNotes } from './Notes'
import { clamp } from './maths'
import type { DriveInput, Vehicle } from './Vehicle'

const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
/** Follows the road at the pace the notes allow. It drives behind the title, and proves in the tests that the stage can be driven. */
export class Bot {
  private road: Road
  private pace: Float64Array
  private keenness: number
  constructor(road: Road, keenness = 0.92) { this.road = road; this.pace = paceNotes(road); this.keenness = keenness }
  input(car: Vehicle, s: number): DriveInput {
    const aim = this.road.at(s + 4 + car.speed * 0.36), f = car.forward
    const steer = -turn(Math.atan2(aim.x - car.position.x, aim.z - car.position.z) - Math.atan2(f.x, f.z)) * 3.2
    const want = this.pace[clamp(Math.round((s + car.speed * 0.12) / STEP), 0, this.pace.length - 1)] * this.keenness, over = car.speed - want
    return { steer: clamp(steer, -1, 1), throttle: over < 0 ? clamp(-over, 0.3, 1) : 0, brake: over > 0.8 ? clamp(over / 3, 0.3, 1) : 0, handbrake: 0 }
  }
}
