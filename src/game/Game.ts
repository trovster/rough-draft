import { DirectionalLight, PCFShadowMap, Scene, Vector3, Vector4, WebGLRenderer } from 'three'
import { Bot } from '../sim/Bot'
import { clamp, smooth } from '../sim/maths'
import { Road } from '../sim/Road'
import { Run } from '../sim/Run'
import { STAGES } from '../sim/Stages'
import type { DriveInput } from '../sim/Vehicle'
import { Cameras } from './Cameras'
import type { Livery } from './CarModel'
import { carModel } from './Cars'
import { Ink } from './Ink'
import { Input } from './Input'
import { Dust, Marks, Scenery } from './Scenery'
import { Sound } from './Sound'
import { loadCar, loadCommentary, loadMuted, loadNight, loadStage, saveCar, saveCommentary, saveMuted, saveNight, saveStage } from './Storage'
import { UI } from './UI'

const DT = 1 / 120, SUN = new Vector3(-0.62, 0.8, 0.42).normalize()

export class Game {
  readonly scene = new Scene()
  readonly roads = STAGES.map(stage => new Road(stage))
  road!: Road
  scenery!: Scenery
  readonly cameras = new Cameras()
  car = carModel(loadCar())
  private model = loadCar().model
  readonly ui: UI
  readonly ink: Ink
  run!: Run
  /** On the title the bot drives, watched from the roadside. */
  playing = false
  paused = false
  night = loadNight()
  /** How far round the parked car the camera is, while its colour and number are chosen. */
  private parked: number | null = null
  /** Whether the camera walks round it by itself. */
  private spin = true
  private bot!: Bot
  private marks = new Marks()
  private dust = new Dust()
  private input = new Input()
  private sound = new Sound(loadMuted(), loadCommentary())
  private count = 0
  private sun = new DirectionalLight('#fff', 3)
  private renderer: WebGLRenderer
  private canvas: HTMLCanvasElement
  private last = 0
  private spare = 0
  private driver: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }
  private clock = 0
  private snap = true
  private whip = { x: 0, z: 0, vx: 0, vz: 0, was: new Vector3() }
  private quality = 1
  private slow = 0

  constructor(root: HTMLElement) {
    this.canvas = root.querySelector('canvas')!
    this.renderer = new WebGLRenderer({ canvas: this.canvas, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap
    this.ink = new Ink(this.renderer)
    const still = matchMedia('(prefers-reduced-motion: reduce)'), calm = () => { this.ink.boil = still.matches ? 0 : 1; this.spin = !still.matches }
    calm(); still.addEventListener('change', calm)
    const { sun } = this, box = sun.shadow.camera
    sun.castShadow = true; sun.shadow.mapSize.setScalar(2048); sun.shadow.normalBias = 0.05
    Object.assign(box, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 160 })
    this.scene.add(sun, sun.target, this.car.root, this.marks.mesh, this.dust.mesh)
    this.load(Math.max(0, STAGES.findIndex(s => s.id === loadStage())))
    this.ui = new UI(root, this.input, this.roads, {
      start: () => this.start(), title: () => this.title(), pause: () => this.pause(), stages: () => { this.title(); this.ui.stages(this.roads.indexOf(this.road)) },
      pick: i => { this.load(i); this.start() },
      garage: () => { this.fresh(Infinity); this.parked = 0; this.ui.garage(loadCar()); this.ui.spinning(this.spin) },
      spin: () => { this.spin = !this.spin; this.ui.spinning(this.spin) }, turn: by => { if (this.parked !== null) this.parked += by },
      paint: livery => { this.paint(livery); saveCar(livery) }, mute: () => this.mute(), commentary: () => this.commentary(),
      time: night => { this.night = night; saveNight(night); this.ui.time(night) },
    })
    this.ui.muted(this.sound.muted); this.ui.commentary(this.sound.commentary); this.ui.time(this.night)
    this.input.onPress = c => {
      if (c === 'pause') { if (this.playing) this.pause(); else if (this.parked !== null) this.title(); else this.ui.title() }
      if (c === 'mute') this.mute()
      if (c === 'commentary') this.commentary()
      if (c === 'horn' && this.playing && !this.paused) this.sound.horn()
      if (c === 'reset' && this.playing && !this.paused) { this.run.recover(); this.snap = true }
    }
    new ResizeObserver(() => this.resize()).observe(this.canvas)
    addEventListener('visibilitychange', () => { if (document.hidden && this.playing && !this.paused) this.pause() })
    this.resize()
    this.renderer.setAnimationLoop(t => this.frame(t / 1000))
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    if (!w || !h) return
    // Lines need some resolution to look like ink, but every pixel is drawn several times over, so there is a limit.
    this.ink.resize(w, h, Math.min(Math.max(devicePixelRatio, 1.5), 2, Math.sqrt(4.2e6 / (w * h))) * this.quality)
    this.cameras.resize(w, h)
  }

  /** Swaps in the road and scenery of another stage. */
  load(index: number) {
    const road = this.roads[index]
    if (road !== this.road) {
      this.scenery?.dispose(); this.road = this.cameras.road = road; this.scenery = new Scenery(road); this.bot = new Bot(road); this.scene.add(this.scenery.root)
      this.ink.shadow = { forest: 0.942, wood: 0.8, moor: 0.8, showground: 0.8, desert: 0.7, city: 0.6, stadium: 0.62, snow: 0.62 }[road.stage.place] // lighter among houses, which shade whole streets, and on snow
      saveStage(road.stage.id)
    }
    this.fresh(0)
  }
  private fresh(countdown: number) {
    this.run = new Run(this.road, this.scenery, countdown); this.scenery.restore(); this.marks.clear(); this.input.clear(); this.snap = true; this.paused = false; this.parked = null; this.count = 0
  }
  /** Paints the car, or swaps it if another model was chosen. */
  private paint(livery: Livery) {
    if (livery.model === this.model) return this.car.paint(livery)
    this.car.dispose(); this.car = carModel(livery); this.model = livery.model; this.scene.add(this.car.root)
  }
  private mute() { const muted = !this.sound.muted; this.sound.mute(muted); this.ui.muted(muted); saveMuted(muted) }
  private commentary() { const on = !this.sound.commentary; this.sound.setCommentary(on); this.ui.commentary(on); saveCommentary(on) }
  start() { this.fresh(3); this.playing = true; this.ui.play(); this.sound.ignition(this.road, this.scenery.corners) }
  title() { this.fresh(0); this.playing = false; this.ui.title() }
  pause() {
    if (this.run.state === 'finished') return
    this.paused = !this.paused; this.input.clear(); this.ui.pause(this.paused)
  }

  /** One step of the world. The tests of the picture call it directly, too. */
  step(input: DriveInput) {
    const { run } = this, { car } = run, was = run.state, resets = run.resets
    run.step(DT, input)
    if (run.resets !== resets) this.snap = true
    if (this.playing) {
      const count = Math.max(0, Math.ceil(run.countdown))
      if (count !== this.count) { this.count = count; this.sound.beep(!count) }
      if (car.events.landing > 1.6) this.sound.land(car.events.landing)
      if (car.events.hit > 1) this.sound.hit(car.events.hit)
    }
    if (car.events.landing > 1.6) { this.cameras.shake(car.events.landing * 0.09); for (const w of car.wheels) for (let i = 0; i < 3; i++) this.dust.puff(w.point, car.velocity.x * 0.3, 1.1, car.velocity.z * 0.3, 0.2 + car.events.landing * 0.035) }
    if (car.events.hit > 1) this.cameras.shake(car.events.hit * 0.06)
    if (car.events.felled.length) this.scenery.fell(car.events.felled)
    car.wheels.forEach((w, i) => {
      this.marks.add(i, w.grounded && w.slip > 1.6, w.point, w.normal)
      const dust = w.surface?.dust ?? 0, kick = w.grounded ? (w.front ? 0 : Math.max(0, car.speed - 5) * 0.5 * dust) + (dust ? Math.min(12, w.slip) * 2.4 : clamp(w.slip - 3, 0, 8) * 1.6) : 0
      if (Math.random() < kick * DT) this.dust.puff(w.point, car.velocity.x * 0.22, 0.5 + car.speed * 0.03, car.velocity.z * 0.22, 0.13 + Math.min(0.24, car.speed * 0.005 + w.slip * 0.018))
    })
    if (was !== 'finished' && run.state === 'finished') { if (this.playing) this.ui.finish(run); else this.fresh(0) }
  }

  private frame(now: number) {
    const real = now - this.last, dt = Math.min(0.1, real || 0)
    this.last = now
    if (!this.paused) {
      this.clock += dt; this.spare += dt
      while (this.spare >= DT) { this.step(this.playing ? this.driver = this.input.read(DT) : this.bot.input(this.run.car, this.run.s)); this.spare -= DT }
      this.dust.update(dt, this.cameras.camera.position)
      if (this.parked !== null && this.spin && !this.ui.held) this.parked += dt * 0.3
    }
    this.sound.active(this.playing && !this.paused); if (this.playing) this.sound.update(this.run, this.driver.throttle)
    this.draw(this.paused ? 0 : dt)
    // Fewer pixels, if this device can't keep up
    this.slow = !this.paused && real > 0.024 && real < 0.2 ? this.slow + 1 : Math.max(0, this.slow - 0.5)
    if (this.slow > 45 && this.quality > 0.75) { this.quality *= 0.85; this.slow = 0; this.resize() }
  }

  /** Puts everything where it is now, and draws it. */
  draw(dt: number, camera?: () => void) {
    const { run, sun } = this, { car } = run, t = this.spare / DT, position = car.previousPosition.clone().lerp(car.position, t), { root, wheels, aerial } = this.car
    root.position.copy(position); root.quaternion.copy(car.previousRotation).slerp(car.rotation, t)
    car.wheels.forEach((w, i) => {
      const g = wheels[i]
      g.position.set(w.mount.x, w.mount.y - w.length, w.mount.z); g.rotation.y = w.front ? -car.steerAngle : 0; g.children[0].rotation.x = w.angle
    })
    this.whipAerial(dt); aerial.rotation.set(this.whip.x - 0.12, 0, this.whip.z)
    const next = this.scenery.update(run.s, car.speed, dt)
    if (camera) camera()
    else if (this.playing) this.cameras.chase(car, position, dt, this.snap)
    else if (this.parked !== null) this.cameras.around(position, this.road.at(run.s).heading + 0.7 + this.parked)
    else this.cameras.trackside(position, run.s)
    this.snap = false
    // The shadow map moves in whole texels, or the edges of shadows would shimmer
    const step = 76 / 2048 * 8, ahead = this.playing ? car.forward.multiplyScalar(14).add(position) : position, night = this.night && this.parked === null // the car is painted by day
    sun.target.position.set(Math.round(ahead.x / step) * step, Math.round(ahead.y / step) * step, Math.round(ahead.z / step) * step)
    sun.position.copy(sun.target.position).addScaledVector(night ? this.headlights(position) : SUN, 80)
    if (night !== this.ink.night) { this.ink.night = night; this.car.body.traverse(o => { o.castShadow = !night }) }
    this.ink.render(this.scene, this.cameras.camera, this.clock)
    if (this.playing) this.ui.update(run, next)
  }

  /** Lights the road ahead, and whatever lamps are near. Returns where the shading comes from: behind the car, so shadows fall away from it. */
  private headlights(position: Vector3) {
    const { root } = this.car, way = new Vector3(0, -0.035, 1).applyQuaternion(root.quaternion), at = way.clone().multiplyScalar(18).add(position), far = (l: Vector4) => Math.hypot(l.x - at.x, l.y - at.y, l.z - at.z) - l.w
    const lamps = this.scenery.lamps.map(l => ({ l, d: far(l) })).sort((a, b) => a.d - b.d).slice(0, 8).map(({ l, d }) => new Vector4(l.x, l.y, l.z, l.w * (1 - smooth(65, 90, d)))) // the furthest one fades in
    this.ink.light(this.cameras.camera, new Vector3(0, 0.1, this.car.nose).applyQuaternion(root.quaternion).add(position), way, lamps)
    return new Vector3(-way.x, 0.85, -way.z).normalize()
  }

  /** The aerial is a springy wire: it leans back under power, forward under braking, and wags after a bump. */
  private whipAerial(dt: number) {
    const w = this.whip, { car } = this.run
    if (!dt) return
    const push = car.velocity.clone().sub(w.was).divideScalar(dt); w.was.copy(car.velocity)
    if (push.length() > 90) return
    for (let i = 0; i < 4; i++) {
      const h = dt / 4
      w.vx += (-w.x * 260 - w.vx * 5 - push.dot(car.forward) * 6 - push.y * 1.5) * h; w.vz += (-w.z * 260 - w.vz * 5 + push.dot(car.left) * 6) * h
      w.x += w.vx * h; w.z += w.vz * h
    }
    w.x = clamp(w.x, -0.6, 0.6); w.z = clamp(w.z, -0.6, 0.6)
  }
}
