import { Quaternion, Vector3 } from 'three'
import { clamp, lerp } from './maths'
import type { Surface } from './Stages'

/**
 * A small front-wheel-drive rally car: a rigid body on four sprung wheels, free to move and turn in every direction.
 * World axes: +y up. The car's own axes: +z forward, +x to the driver's left. `position` is the centre of mass.
 *
 * Squat, dive, roll and jumps aren't animated. The tyres push at the ground, about half a metre below the centre of mass, and
 * the soft springs have to hold the body against that. The leaning body then loads the outside tyres, which changes the grip.
 */
export const CAR = {
  mass: 700, inertia: new Vector3(720, 820, 250), // about the car's own x (pitch), y (yaw) and z (roll)
  gravity: 9.81, height: 0.55, // the centre of mass above the ground, at rest
  wheelRadius: 0.28, halfTrack: 0.61, front: 0.82, rear: -1.22, // the engine is over the front wheels, so the mass is too
  mountY: 0.12, spring: 8000, bump: 850, rebound: 1500, antiRoll: 3400,
  travel: 0.36, // from fully drooped to the bump stop
  maxForce: 6400, power: 92000, brakeForce: 9000, brakeBias: 0.64, engineBraking: 900,
  gears: [13, 21.5, 31, 43], // top speed in each (m/s)
  shiftTime: 0.2, idle: 900, redline: 7000,
  steer: 0.62, drag: 0.46, rolling: 0.019,
  stiffness: 9.5, falloff: 1.4, // tyre curve: how soon it grips, and how much it lets go once sliding
  yawDamping: 420,
}
const staticLoad = (z: number) => CAR.mass * CAR.gravity / 2 * (1 - Math.abs(z) / (CAR.front - CAR.rear))
/** Spring length with the wheel hanging free. */
const droop = (z: number) => CAR.height + CAR.mountY - CAR.wheelRadius + staticLoad(z) / CAR.spring

export interface DriveInput { steer: number; throttle: number; brake: number; handbrake: number }
/** Something round to hit. Trees are solid. Boards and bales go over, and `dx`, `dz` say which way. */
export interface Post { x: number; z: number; r: number; solid: boolean; down: boolean; dx: number; dz: number }
export interface Ground {
  /** `y` is the height of whatever is asking: under a bridge or on it. */
  groundAt(x: number, z: number, y: number): number
  surfaceAt(x: number, z: number, y: number): Surface
  postsNear(x: number, z: number): Post[]
  /** How far a point is through a barrier, if it is, and the direction back out. */
  wallAt?(x: number, z: number, y: number): { depth: number; x: number; z: number } | null
}
export interface Wheel {
  mount: Vector3; front: boolean; side: number; droop: number; length: number; load: number; grounded: boolean
  point: Vector3; normal: Vector3; surface: Surface | null
  /** How fast the tyre slides over the ground (m/s). */
  slip: number
  /** Turning speed (rad/s), and how far it has turned. */
  spin: number; angle: number
}

const UP = new Vector3(0, 1, 0), FORWARD = new Vector3(0, 0, 1), LEFT = new Vector3(1, 0, 0)
/** Corners of the bodywork, which hold it off the ground when it bottoms out or rolls over. */
const CORNERS = [[-0.34, 0.6, 1.3], [0.35, 0.68, 1.4], [0.78, 0.5, 0.75]].flatMap(([y, x, z]) => [-x, x].flatMap(a => [-z, z].map(b => new Vector3(a, y, b))))
const HALF_WIDTH = 0.72, HALF_LENGTH = 1.55

export class Vehicle {
  position = new Vector3()
  rotation = new Quaternion()
  velocity = new Vector3()
  angularVelocity = new Vector3()
  previousPosition = new Vector3()
  previousRotation = new Quaternion()
  wheels: Wheel[] = [CAR.front, CAR.rear].flatMap(z => [1, -1].map(side => ({
    mount: new Vector3(side * CAR.halfTrack, CAR.mountY, z), front: z > 0, side, droop: droop(z), length: droop(z), load: 0, grounded: false,
    point: new Vector3(), normal: UP.clone(), surface: null, slip: 0, spin: 0, angle: 0,
  })))
  grounded = 0
  /** Seconds since a wheel last touched the ground. */
  airtime = 0
  /** Front wheel angle (rad), positive to the right. */
  steerAngle = 0
  gear = 0
  rpm = CAR.idle
  reversing = false
  braking = false
  /** What happened in the last step (m/s): how hard it landed, and what it hit. */
  events: { landing: number; hit: number; felled: Post[] } = { landing: 0, hit: 0, felled: [] }
  private shifting = 0
  private stopped = 0
  private force = new Vector3()
  private torque = new Vector3()

  get forward() { return FORWARD.clone().applyQuaternion(this.rotation) }
  get left() { return LEFT.clone().applyQuaternion(this.rotation) }
  get up() { return UP.clone().applyQuaternion(this.rotation) }
  get speed() { return Math.hypot(this.velocity.x, this.velocity.z) }
  /** Nose up is positive, and so is leaning to the driver's left (rad). Both are against the horizon, so slopes count. */
  get pitch() { return Math.asin(clamp(this.forward.y, -1, 1)) }
  get roll() { return -Math.asin(clamp(this.left.y, -1, 1)) }
  /** The angle between where the car points and where it is going (rad), positive when it slides to its left. */
  get drift() { return this.speed < 3 ? 0 : Math.atan2(this.velocity.dot(this.left), this.velocity.dot(this.forward)) }

  reset(x: number, y: number, z: number, heading: number) {
    this.position.set(x, y + CAR.height, z); this.rotation.setFromAxisAngle(UP, heading)
    this.velocity.setScalar(0); this.angularVelocity.setScalar(0)
    this.previousPosition.copy(this.position); this.previousRotation.copy(this.rotation)
    this.gear = this.shifting = this.stopped = this.airtime = this.steerAngle = 0; this.reversing = false
    for (const w of this.wheels) { w.length = w.droop - staticLoad(w.mount.z) / CAR.spring; w.spin = w.slip = 0 }
  }

  private apply(force: Vector3, offset: Vector3) { this.force.add(force); this.torque.add(offset.clone().cross(force)) }
  private velocityAt(offset: Vector3) { return this.angularVelocity.clone().cross(offset).add(this.velocity) }
  private spinFrom(torque: Vector3) {
    return torque.clone().applyQuaternion(this.rotation.clone().invert()).divide(CAR.inertia).applyQuaternion(this.rotation)
  }

  /** The push at the front wheels (N). Changing gear cuts it for a moment, so the car nods. */
  private engine(dt: number, throttle: number, forwardSpeed: number) {
    const v = Math.abs(forwardSpeed), top = CAR.gears[this.gear]
    if (this.shifting > 0) this.shifting -= dt
    else if (v > top * 0.97 && this.gear < 3) { this.gear++; this.shifting = CAR.shiftTime }
    else if (this.gear && v < CAR.gears[this.gear - 1] * 0.72) { this.gear--; this.shifting = CAR.shiftTime / 2 }
    const revs = clamp(v / CAR.gears[this.gear], 0, 1.05), want = lerp(CAR.idle, CAR.redline, Math.max(revs, throttle * (this.grounded ? 0.3 : 0.95)))
    this.rpm += (want - this.rpm) * Math.min(1, dt * 14)
    if (this.shifting > 0) return 0
    if (this.reversing) return -CAR.maxForce * 0.6 * clamp(1 - v / 7, 0, 1)
    const pull = Math.min(CAR.maxForce, CAR.power / Math.max(top * 0.82, 1)) * (revs > 1 ? 0 : 0.78 + 0.9 * revs * (1.25 - revs))
    return throttle * pull - (1 - throttle) * CAR.engineBraking * revs * Math.sign(forwardSpeed)
  }

  step(dt: number, input: DriveInput, world: Ground) {
    this.previousPosition.copy(this.position); this.previousRotation.copy(this.rotation)
    this.events = { landing: 0, hit: 0, felled: [] }
    this.force.set(0, -CAR.mass * CAR.gravity, 0); this.torque.setScalar(0)
    const forward = this.forward, left = this.left, up = this.up, forwardSpeed = this.velocity.dot(forward)

    // Holding the brake at a standstill selects reverse.
    this.stopped = input.brake && !input.throttle && forwardSpeed < 0.6 ? this.stopped + dt : 0
    this.reversing = this.stopped > 0.25
    this.braking = input.brake > 0 && !this.reversing
    // Less lock at speed. The driver also lets the wheels follow a slide, as anyone would.
    const want = input.steer * CAR.steer / (1 + Math.abs(forwardSpeed) * 0.05) - (forwardSpeed > 4 ? clamp(this.drift, -0.5, 0.5) * 0.55 : 0)
    this.steerAngle += clamp(clamp(want, -CAR.steer, CAR.steer) - this.steerAngle, -4 * dt, 4 * dt)

    // 1. Where each wheel meets the ground, and how far that squashes its spring.
    const before = this.grounded
    this.grounded = 0
    for (const w of this.wheels) {
      const offset = w.mount.clone().applyQuaternion(this.rotation), hub = this.position.clone().add(offset).addScaledVector(up, -w.droop)
      const h = world.groundAt(hub.x, hub.z, hub.y), e = 0.3
      w.normal.set(h - world.groundAt(hub.x + e, hub.z, hub.y), e, h - world.groundAt(hub.x, hub.z + e, hub.y)).normalize()
      const gap = (hub.y - h) * w.normal.y - CAR.wheelRadius, lean = up.dot(w.normal), was = w.length
      w.grounded = lean > 0.25 && gap < 0 && gap > -1.2
      w.surface = w.grounded ? world.surfaceAt(hub.x, hub.z, hub.y) : null
      w.length = w.grounded ? Math.max(w.droop - CAR.travel - 0.06, w.droop + gap / lean) : Math.min(w.droop, w.length + 2.2 * dt)
      w.point.copy(this.position).add(offset).addScaledVector(up, -w.length).addScaledVector(w.normal, -CAR.wheelRadius)
      w.load = 0
      if (!w.grounded) continue
      this.grounded++
      const closing = (was - w.length) / dt, past = Math.max(0, w.droop - CAR.travel - w.length + 0.05)
      const rate = clamp(before ? closing : -this.velocityAt(offset).dot(w.normal), -4, 6)
      w.load = CAR.spring * (w.droop - w.length) + rate * (rate > 0 ? CAR.bump : CAR.rebound) + past * past * 1.6e6
      if (!before) this.events.landing = Math.max(this.events.landing, rate)
    }
    this.airtime = this.grounded ? 0 : this.airtime + dt
    for (const i of [0, 2]) { // anti-roll bars tie each pair of wheels together
      const [a, b] = [this.wheels[i], this.wheels[i + 1]], twist = CAR.antiRoll * ((a.droop - a.length) - (b.droop - b.length))
      a.load += twist; b.load -= twist
    }

    // 2. What each tyre can do with that load.
    const drive = this.engine(dt, this.reversing ? 0 : input.throttle, forwardSpeed)
    for (const w of this.wheels) {
      w.slip = 0
      if (!w.grounded || w.load <= 0) { w.load = 0; this.turnWheel(w, dt, w.front ? forwardSpeed + input.throttle * 9 : forwardSpeed, w.front ? input.brake : input.handbrake); continue }
      const turn = w.front ? -this.steerAngle : 0, offset = w.point.clone().sub(this.position)
      const along = forward.clone().applyAxisAngle(up, turn).projectOnPlane(w.normal).normalize(), across = w.normal.clone().cross(along)
      const v = this.velocityAt(offset), vx = v.dot(along), vy = v.dot(across), sliding = Math.hypot(vx, vy)
      const limit = w.load * w.surface!.grip * clamp(1.08 - 0.08 * w.load / staticLoad(w.mount.z), 0.75, 1.05), still = CAR.mass / 4 / dt
      let fx: number, fy: number, rolling = vx
      if (!w.front && input.handbrake) { // locked: it just drags, whichever way the car is going
        const f = Math.min(limit * 0.72, sliding * still * 0.5) / Math.max(sliding, 1e-4)
        fx = -vx * f; fy = -vy * f; rolling = 0; w.slip = sliding
      } else {
        const bias = w.front ? CAR.brakeBias : 1 - CAR.brakeBias
        const brake = this.braking ? Math.min(input.brake * CAR.brakeForce * bias / 2, Math.abs(vx) * still * 0.8) : 0
        const asked = (w.front ? drive / 2 : 0) - Math.sign(vx) * brake, most = limit * (brake ? 0.88 : 0.9) // always keep some grip to steer with
        fx = clamp(asked, -most, most)
        if (Math.abs(asked) > most) { rolling = brake ? vx * 0.55 : vx + Math.sign(asked) * Math.min(7, (Math.abs(asked) - most) / 220); w.slip = Math.abs(rolling - vx) }
        const angle = Math.atan2(vy, Math.abs(vx) + 0.6), curve = Math.sin(CAR.falloff * Math.atan(CAR.stiffness * angle))
        fy = -curve * Math.sqrt(limit * limit - fx * fx)
        fy = clamp(fy, -Math.abs(vy) * still * 0.6, Math.abs(vy) * still * 0.6)
        w.slip = Math.max(w.slip, Math.abs(angle) > 0.16 ? Math.abs(vy) : 0)
      }
      fx -= clamp(vx * 2, -1, 1) * w.load * CAR.rolling * w.surface!.drag
      this.apply(w.normal.clone().multiplyScalar(w.load).addScaledVector(along, fx).addScaledVector(across, fy), offset)
      this.turnWheel(w, dt, rolling, 0)
    }
    this.force.addScaledVector(this.velocity, -CAR.drag * this.velocity.length())
    if (this.grounded) this.torque.addScaledVector(up, -this.angularVelocity.dot(up) * CAR.yawDamping)
    else this.torque.addScaledVector(left, (input.brake - input.throttle * 0.6) * 260) // spinning wheels tip it: brake for nose down, power for nose up

    // 3. Bodywork on the ground.
    for (const corner of CORNERS) {
      const offset = corner.clone().applyQuaternion(this.rotation), p = this.position.clone().add(offset), depth = world.groundAt(p.x, p.z, p.y) - p.y
      if (depth <= 0) continue
      const v = this.velocityAt(offset), push = clamp(depth * 70000 - v.y * 2600, 0, 30000), slide = Math.hypot(v.x, v.z)
      const rub = Math.min(push * 0.45, slide * CAR.mass / 8 / dt) / Math.max(slide, 1e-4)
      this.apply(new Vector3(-v.x * rub, push, -v.z * rub), offset)
    }

    this.velocity.addScaledVector(this.force, dt / CAR.mass)
    this.angularVelocity.addScaledVector(this.spinFrom(this.torque), dt).multiplyScalar(Math.exp(-(this.grounded ? 0.4 : 0.25) * dt))
    const w = this.angularVelocity, spin = new Quaternion(w.x, w.y, w.z, 0).multiply(this.rotation), r = this.rotation
    r.set(r.x + spin.x * dt / 2, r.y + spin.y * dt / 2, r.z + spin.z * dt / 2, r.w + spin.w * dt / 2).normalize()
    this.position.addScaledVector(this.velocity, dt)
    this.collide(world)
  }

  private turnWheel(w: Wheel, dt: number, speed: number, brake: number) {
    const target = brake ? 0 : speed / CAR.wheelRadius
    w.spin += (target - w.spin) * Math.min(1, dt * (w.grounded ? 40 : 6)); w.angle += w.spin * dt
  }

  /** Trees and signs are upright cylinders against the car's box, seen from above. Barriers stop its four corners, and scrape. */
  private collide(world: Ground) {
    const f = this.forward, l = this.left
    f.y = l.y = 0
    if (f.lengthSq() < 0.05 || l.lengthSq() < 0.05) return
    f.normalize(); l.normalize()
    for (const c of world.postsNear(this.position.x, this.position.z)) {
      if (c.down) continue
      const dx = c.x - this.position.x, dz = c.z - this.position.z, across = dx * l.x + dz * l.z, along = dx * f.x + dz * f.z
      const cx = clamp(across, -HALF_WIDTH, HALF_WIDTH), cz = clamp(along, -HALF_LENGTH, HALF_LENGTH), gap = Math.hypot(across - cx, along - cz)
      if (gap >= c.r) continue
      if (!c.solid && this.speed > 2) {
        c.down = true; c.dx = this.velocity.x / this.speed; c.dz = this.velocity.z / this.speed
        this.events.felled.push(c); this.events.hit = Math.max(this.events.hit, this.speed * 0.4)
        this.velocity.multiplyScalar(0.9); this.angularVelocity.y += clamp(-cx * 0.8, -0.5, 0.5)
        continue
      }
      // Push back out along the line between them, and take away the speed at which they were closing.
      const n = gap > 1e-4 ? l.clone().multiplyScalar(cx - across).addScaledVector(f, cz - along).divideScalar(gap) : new Vector3(-dx, 0, -dz).normalize()
      this.bounce(l.clone().multiplyScalar(cx).addScaledVector(f, cz), n, c.r - gap, 0)
    }
    if (world.wallAt) for (const a of [-HALF_WIDTH, HALF_WIDTH]) for (const b of [-HALF_LENGTH, HALF_LENGTH]) {
      const offset = l.clone().multiplyScalar(a).addScaledVector(f, b), hit = world.wallAt(this.position.x + offset.x, this.position.z + offset.z, this.position.y)
      if (hit) this.bounce(offset, new Vector3(hit.x, 0, hit.z), hit.depth, 0.25)
    }
  }
  /** Moves the car `depth` out along `n`, and pushes at `offset` from its middle until that point stops closing in. */
  private bounce(offset: Vector3, n: Vector3, depth: number, friction: number) {
    this.position.addScaledVector(n, depth)
    const v = this.velocityAt(offset), vn = v.dot(n)
    if (vn >= 0) return
    const push = (way: Vector3, change: number, most = Infinity) => {
      const arm = offset.clone().cross(way), j = Math.min(most, change / (1 / CAR.mass + this.spinFrom(arm).cross(offset).dot(way)))
      this.velocity.addScaledVector(way, j / CAR.mass); this.angularVelocity.add(this.spinFrom(arm.multiplyScalar(j)))
      return j
    }
    const j = push(n, -1.25 * vn), along = v.addScaledVector(n, -vn).setY(0), speed = along.length()
    if (friction && speed > 0.1) push(along.divideScalar(-speed), speed, j * friction)
    this.events.hit = Math.max(this.events.hit, -vn)
  }
}
