import test, { after } from 'node:test'
import assert from 'node:assert'
import { modules } from './harness.mjs'
const { server, result: [{ Road }, { Vehicle, CAR }, { Bot }, { Run, finish, LINE, PENALTY }, { STAGES }] } = await modules(['sim/Road', 'sim/Vehicle', 'sim/Bot', 'sim/Run', 'sim/Stages'])
after(() => server.close())
const DT = 1 / 120, DEG = 180 / Math.PI, road = new Road()
const gravel = { name: 'gravel', grip: 0.95, drag: 1.4 }, flat = { groundAt: () => 0, surfaceAt: () => gravel, postsNear: () => [] }
const world = road => ({ groundAt: (x, z, y) => road.groundAt(x, z, y), surfaceAt: (x, z, y) => road.surfaceAt(x, z, y), postsNear: () => [], wallAt: (x, z, y) => road.wallAt(x, z, y) }), where = (road, car) => road.near(car.position.x, car.position.z, car.position.y), stage = world(road)
const input = (o = {}) => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, ...o })
/** A settled car, then `seconds` of driving. `watch` sees it after every step. */
function drive(speed, seconds, controls, world = flat, watch = () => {}) {
  const car = new Vehicle(); car.reset(0, world.groundAt(0, 0), 0, 0)
  for (let i = 0; i < 240; i++) car.step(DT, input(), world)
  car.velocity.z = speed
  for (let t = 0; t < seconds; t += DT) { car.step(DT, typeof controls === 'function' ? controls(t, car) : input(controls), world); watch(car, t) }
  return car
}

test('at rest it sits level and still', () => {
  const car = drive(0, 2)
  assert(Math.abs(car.position.y - CAR.height) < 0.01 && Math.abs(car.pitch) < 0.003 && Math.abs(car.roll) < 0.003 && car.velocity.length() < 0.01)
})
test('it squats under power and dives under braking', () => {
  let nose = 0; drive(0, 2, { throttle: 1 }, flat, c => { nose = Math.max(nose, c.pitch * DEG) })
  assert(nose > 2.2 && nose < 7, `nose up ${nose.toFixed(1)}°`)
  nose = 0; const car = drive(25, 1.5, { brake: 1 }, flat, c => { nose = Math.min(nose, c.pitch * DEG) })
  assert(nose < -4 && nose > -10, `nose down ${nose.toFixed(1)}°`); assert(car.speed < 16)
})
test('it leans out of corners, and turns the way it is steered', () => {
  for (const steer of [1, -1]) {
    let lean = 0; const car = drive(16, 1.5, { steer, throttle: 0.5 }, flat, c => { lean = c.roll * DEG })
    assert(lean * steer > 4 && lean * steer < 14, `lean ${lean.toFixed(1)}°`) // to the outside: right-hand corners lean it left
    assert(Math.sign(car.position.x) === -steer && car.up.y > 0.95)
  }
})
test('a sharp crest puts it in the air, with its wheels hanging, and it lands on them', () => {
  const crest = { ...flat, groundAt: (x, z) => 1.8 * Math.exp(-(((z - 60) / 7.5) ** 2) / 2) }
  let air = 0, hang = 0, landing = 0
  const car = drive(28, 5, { throttle: 0.6 }, crest, c => { air = Math.max(air, c.airtime); if (c.airtime > 0.3) hang = Math.max(hang, c.wheels[0].length); landing = Math.max(landing, c.events.landing) })
  assert(air > 0.45 && air < 1.6, `${air.toFixed(2)} s`); assert(hang > CAR.height + CAR.mountY - CAR.wheelRadius + 0.15); assert(landing > 1)
  assert(car.up.y > 0.98 && car.grounded === 4)
})
test('the handbrake swings the back round, and it can be caught again', () => {
  const car = drive(15, 0.8, t => input({ steer: 1, handbrake: +(t > 0.2) }))
  assert(Math.abs(car.drift) * DEG > 20, `${(car.drift * DEG).toFixed(0)}°`)
  for (let i = 0; i < 300; i++) car.step(DT, input({ throttle: 1 }), flat)
  assert(Math.abs(car.drift) * DEG < 8 && car.speed > 8, `still at ${(car.drift * DEG).toFixed(0)}°`)
})
test('it changes up through four gears, and holding the brake reverses', () => {
  const car = drive(0, 16, { throttle: 1 })
  assert.equal(car.gear, 3); assert(car.speed > 30 && car.speed < 46, `${car.speed.toFixed(1)} m/s`)
  assert(drive(0, 3, { brake: 1 }).position.z < -3)
})
test('trees stop it, signs give way', () => {
  const post = solid => { const c = { x: 0.2, z: 20, r: 0.3, solid, down: false, dx: 0, dz: 0 }; return [c, { ...flat, postsNear: () => [c] }] }
  const [, tree] = post(true), [sign, board] = post(false)
  const a = drive(15, 2, { throttle: 1 }, tree), b = drive(15, 2, { throttle: 1 }, board)
  assert(a.position.z < 20 - 1.5 || Math.abs(a.position.x) > 0.5, 'went through a tree'); assert(sign.down && b.position.z > 25)
})
test('the bot finishes with the car in the air a few times, on the road and upright', () => {
  const run = new Run(road, stage, 0), bot = new Bot(road)
  let jumps = 0, flying = false, worst = 0
  while (run.state !== 'finished' && run.time < 150) {
    run.step(DT, bot.input(run.car, run.s)); worst = Math.max(worst, road.near(run.car.position.x, run.car.position.z)?.d ?? 99)
    const up = run.car.airtime > 0.25; if (up && !flying) jumps++; flying = up
  }
  assert.equal(run.state, 'finished'); assert.equal(run.resets, 0); assert(jumps >= 4, `${jumps} jumps`); assert(worst < 4.5, `${worst.toFixed(1)} m off line`); assert(run.time > 60 && run.time < 110, `${run.time.toFixed(1)} s`)
})
test('someone on a keyboard can finish too', () => {
  // Keys are all or nothing: steer when more than a little off line, brake late, and never lift by halves
  const run = new Run(road, stage, 0), bot = new Bot(road, 0.86)
  let steer = 0
  while (run.state !== 'finished' && run.time < 200) {
    const want = bot.input(run.car, run.s), key = Math.abs(want.steer) > 0.22 ? Math.sign(want.steer) : 0
    steer += Math.sign(key - steer) * Math.min(Math.abs(key - steer), (key && Math.sign(key) === Math.sign(steer) ? 3.4 : 7) * DT)
    run.step(DT, input({ steer, throttle: +(want.throttle > 0), brake: +(want.brake > 0.5) }))
  }
  assert.equal(run.state, 'finished'); assert(run.resets <= 1, `${run.resets} resets`)
})
test('the same driving always gives the same time', () => {
  const go = () => { const run = new Run(road, stage, 0), bot = new Bot(road); for (let i = 0; i < 2400; i++) run.step(DT, bot.input(run.car, run.s)); return run.car.position.toArray() }
  assert.deepEqual(go(), go())
})
test('leaving the road puts it back where it left, five seconds later', () => {
  const run = new Run(road, stage, 0), bot = new Bot(road)
  while (run.s < 300) run.step(DT, bot.input(run.car, run.s))
  const { s, time } = run
  run.car.position.x += 200; for (let i = 0; i < 380; i++) run.step(DT, input())
  assert.equal(run.resets, 1); assert(Math.abs(run.s - s) < 2 && run.time > time + PENALTY)
  const { heading } = road.at(run.s), f = run.car.forward; assert(f.x * Math.sin(heading) + f.z * Math.cos(heading) > 0.95, 'facing the wrong way')
  assert(finish(road) > run.s)
})
for (const other of STAGES.slice(1)) test(`${other.name}: the bot finishes, upright, clear of the edges, and stops before the road does`, () => {
  const road = new Road(other), run = new Run(road, world(road), 0), bot = new Bot(road)
  let worst = 0, lean = 1, hits = 0
  while (run.state !== 'finished' && run.time < 200) { run.step(DT, bot.input(run.car, run.s)); worst = Math.max(worst, where(road, run.car)?.d ?? 99); lean = Math.min(lean, run.car.up.y); hits += run.car.events.hit > 0.5 }
  assert.equal(run.state, 'finished'); assert.deepEqual([run.resets, hits], [0, 0]); assert(worst < other.half - 0.5, `${worst.toFixed(1)} m off line`); assert(lean > 0.6); assert(run.time > 60 && run.time < 130, `${run.time.toFixed(1)} s`)
  for (let i = 0; i < 1200; i++) run.step(DT, input())
  assert(run.car.speed < 0.5 && where(road, run.car).d < other.half - 0.5 && (road.closed || where(road, run.car).s < road.length - 5), 'ran out of road')
})
for (const other of STAGES.filter(s => s.wall)) test(`${other.name}: the barriers hold, at any speed and angle`, () => {
  const road = new Road(other), w = world(road)
  for (const at of road.bridge ? [60, 300, 780, 860, road.bridge.over - 14, road.bridge.over, road.bridge.under - 6, road.bridge.under] : [60, 300, 780, 860]) for (const speed of [8, 18, 30]) for (const angle of [-1.4, -0.7, -0.25, 0.25, 0.7, 1.4]) {
    const car = new Vehicle(), p = road.at(at), h = p.heading + angle
    car.reset(p.x, road.heightAt(p.x, p.z, p.y), p.z, h); car.velocity.set(Math.sin(h) * speed, 0, Math.cos(h) * speed)
    for (let i = 0; i < 300; i++) { car.step(DT, input({ throttle: 1 }), w); const n = where(road, car); assert(n && Math.abs(n.side) < other.wall, `through it at ${at} m, ${speed} m/s, ${angle}`) }
    assert(car.up.y > 0.5, `on its roof at ${at} m, ${speed} m/s, ${angle}`)
  }
})
for (const other of STAGES.filter(s => s.laps)) test(`${other.name}: two laps, over the bridge and under it on each, and rolling back over the line isn't one`, () => {
  const road = new Road(other), run = new Run(road, world(road), 0), bot = new Bot(road), { over, under } = road.bridge, seen = []
  assert.equal(run.lap, 1); run.car.velocity.set(-Math.sin(run.car.previousRotation.y), 0, -6)
  while (run.state !== 'finished' && run.time < 200) {
    const was = run.s; run.step(DT, bot.input(run.car, run.s)); assert(Math.abs(run.s - was) < 3, `jumped from ${was} to ${run.s}`)
    for (const [name, at] of [['over', over], ['under', under], ['line', LINE]]) for (const lap of [0, 1, 2]) if (was < at + lap * road.length && run.s >= at + lap * road.length) seen.push(`${name} ${run.lap} ${(run.car.position.y - road.at(at).y).toFixed(0)}`)
  }
  assert.deepEqual(seen, ['line 1 1', 'over 1 1', 'under 1 1', 'line 2 1', 'over 2 1', 'under 2 1', 'line 2 1']); assert(run.s >= LINE + road.length * 2)
})
test('no surface has enough grip to roll the car on the flat', () => {
  for (const { road: { grip } } of STAGES) for (const speed of [12, 20, 30]) for (const handbrake of [0, 1]) {
    let lean = 1; drive(speed, 2.5, t => ({ steer: t > 0.5 ? -1 : 1, throttle: 1, brake: 0, handbrake: +(handbrake && t < 0.8) }), { ...flat, surfaceAt: () => ({ grip, drag: 1 }) }, c => { lean = Math.min(lean, c.up.y) })
    assert(lean > 0.9, `grip ${grip} at ${speed} m/s: ${lean.toFixed(2)}`)
  }
})
