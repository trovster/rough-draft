import { PerspectiveCamera, Vector3 } from 'three'
import { clamp, lerp, smooth } from '../sim/maths'
import type { Road } from '../sim/Road'
import type { Vehicle } from '../sim/Vehicle'

/** Follows the car, or watches it go by from the side of the road. It never tilts with the car, so all the dive and roll shows. */
export class Cameras {
  readonly camera = new PerspectiveCamera(52, 1, 0.3, 620)
  road!: Road
  private direction = new Vector3(0, 0, 1)
  private jolt = 0
  private spot: { s: number; at: Vector3 } | null = null
  private side = 1

  resize(width: number, height: number) { this.camera.aspect = width / height; this.camera.updateProjectionMatrix() }
  shake(amount: number) { this.jolt = Math.min(1, this.jolt + amount) }

  chase(car: Vehicle, position: Vector3, dt: number, snap = false) {
    const c = this.camera, ease = (rate: number) => snap ? 1 : 1 - Math.exp(-rate * dt), tall = 1 - smooth(0.5, 1.2, c.aspect), pace = Math.min(1, car.speed / 36)
    this.spot = null
    if (c.view?.enabled) c.clearViewOffset()
    // Look mostly where the car is going, partly where it points, so a slide is seen from the side
    const go = car.speed > 4 && car.velocity.dot(car.forward) > 0 ? car.velocity.clone().normalize().lerp(car.forward, 0.55) : car.forward
    go.y *= 0.45; this.direction.lerp(go.normalize(), ease(snap ? 1 : 5.5)).normalize()
    const want = position.clone().addScaledVector(this.direction, -(5.1 + pace * 0.9 + tall * 2.2))
    want.y = position.y + 1.45 + tall * 0.9 - this.direction.y * 3
    const { wall } = this.road.stage, near = wall ? this.road.near(want.x, want.z, position.y) : null, over = near ? Math.abs(near.side) - wall! - 1.6 : 0
    if (over > 0) { const { heading } = this.road.at(near!.s), k = -Math.sign(near!.side) * over; want.x += Math.cos(heading) * k; want.z -= Math.sin(heading) * k } // not inside a house
    want.y = Math.max(want.y, this.road.heightAt(want.x, want.z, position.y) + 0.8)
    if (!snap) c.position.addScaledVector(car.velocity, dt)
    c.position.lerp(want, ease(10))
    // The height follows more slowly, so the car drops away over a crest and squashes down when it lands
    c.position.y = snap ? want.y : lerp(c.position.y, want.y, ease(1))
    this.jolt *= Math.exp(-7 * dt)
    const aim = position.clone().addScaledVector(this.direction, 5 + pace * 3); aim.y += 0.55 + Math.sin(performance.now() * 0.07) * this.jolt * 0.12
    c.lookAt(aim)
    c.fov = lerp(c.fov, 50 + pace * 12 + tall * 14, ease(3)); c.updateProjectionMatrix()
  }

  /** Walks round the car, clear of the controls: they are on the left, or along the bottom of a tall screen. */
  around(position: Vector3, angle: number) {
    const c = this.camera, tall = c.aspect < 1.1, away = 4.8
    this.spot = null
    c.position.set(position.x + Math.sin(angle) * away, position.y + 0.95, position.z + Math.cos(angle) * away); c.lookAt(position.x, position.y + 0.2, position.z)
    c.setViewOffset(c.aspect, 1, tall ? 0 : -c.aspect * 0.17, tall ? 0.2 : 0, c.aspect, 1)
    c.fov = 2 * Math.atan(tall ? 0.42 / c.aspect : Math.max(0.3, 0.61 / c.aspect)) * 57.3; c.updateProjectionMatrix() // the whole car, from any side
  }

  /** A row of cameras beside the road, each low on the far side of the next bit of action. */
  trackside(position: Vector3, s: number) {
    const c = this.camera
    if (!this.spot || s > this.spot.s + 14 || s < this.spot.s - 90) {
      let ahead = 46
      const here = this.road.at(s).heading, { wall, half } = this.road.stage
      while (wall && ahead > 18 && Math.abs(this.road.at(s + ahead).heading - here) > 0.7) ahead -= 4 // houses hide the far side of a bend
      const at = this.road.closed ? s + ahead : clamp(s + ahead, 0, this.road.length - 6), bend = this.road.curve[this.road.index(at)]
      this.side = Math.abs(bend) > 0.004 ? -Math.sign(bend) : -this.side
      const p = this.road.at(at, this.side * (wall ? wall - 0.35 : half + 2.1))
      this.spot = { s: at, at: new Vector3(p.x, this.road.heightAt(p.x, p.z, p.y) + 1.15, p.z) }
    }
    c.position.copy(this.spot.at)
    const d = c.position.distanceTo(position), wide = Math.min(1, c.aspect / 1.5)
    c.lookAt(position.x, position.y + 0.25, position.z)
    if (c.aspect > 1.1) c.setViewOffset(c.aspect, 1, -c.aspect * 0.2, 0, c.aspect, 1); else c.clearViewOffset() // clear of the logo
    c.fov = clamp(2 * Math.atan(3.1 / d) * 57.3 / wide, 13, 74); c.updateProjectionMatrix()
  }
}
