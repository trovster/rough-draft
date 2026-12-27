import test, { after } from 'node:test'
import assert from 'node:assert'
import { modules } from './harness.mjs'
const { server, result: [{ Road, STEP }, { findCorners, call }, { STAGES }, { finish, START }] } = await modules(['sim/Road', 'sim/Notes', 'sim/Stages', 'sim/Run'])
after(() => server.close())
const roads = STAGES.map(s => new Road(s)), road = roads[0], corners = findCorners(road)

for (const road of roads) test(`${road.stage.name} is a sensible length, never too steep, and keeps clear of itself`, () => {
  const drive = finish(road) - START, { bridge } = road
  assert(drive > 1400 && drive < 2300, `${drive} m`)
  for (let i = 1; i < road.count; i++) assert(Math.abs(road.y[i] - road.y[i - 1]) / STEP < 0.22, `slope at ${i * STEP} m`)
  for (let i = 0; i < road.count; i++) for (let j = i + 40; j < (road.closed ? Math.min(road.count, road.count + i - 40) : road.count); j++) if (!bridge || road.gap(i * STEP, bridge.over) > 34 || road.gap(j * STEP, bridge.under) > 34) assert(Math.hypot(road.x[i] - road.x[j], road.z[i] - road.z[j]) > (road.stage.wall ?? road.stage.half) * 2 + 9, `${i * STEP} m meets ${j * STEP} m`)
})
for (const road of roads) test(`the land meets the road without a step in ${road.stage.name}`, () => {
  for (let s = 10; s < road.length - 10; s += 7) for (let side = -20; side < 20; side += 0.5) {
    const a = road.at(s, side), b = road.at(s, side + 0.5)
    assert(Math.abs(road.heightAt(a.x, a.z) - road.heightAt(b.x, b.z)) < 0.75, `at ${s} m, ${side} m across`)
  }
})
test('there are eight stages, four to a row, and each row ends with two laps of a figure of eight', () => {
  assert.deepEqual(STAGES.map(s => s.laps ?? 0), [0, 0, 0, 2, 0, 0, 0, 2])
})
for (const road of roads.filter(r => r.closed)) test(`${road.stage.name} joins up, and crosses itself on a bridge that a car fits under`, () => {
  const last = road.count - 1, { over, under, span } = road.bridge, top = road.at(over), low = road.at(under), w = road.stage.wall
  assert(Math.abs(Math.hypot(road.x[0] - road.x[last], road.z[0] - road.z[last]) - STEP) < 0.1, 'a gap at the line'); assert(Math.abs(road.y[0] - road.y[last]) < 0.2 && Math.abs(road.heading[0] - road.heading[last]) < 0.05, 'a kink at the line')
  assert(Math.hypot(top.x - low.x, top.z - low.z) < 1.5); assert(top.y - low.y > 5.3, `${(top.y - low.y).toFixed(1)} m of room`)
  // The same spot on the map is two places, and the height says which
  assert(road.gap(road.near(top.x, top.z, top.y + 0.5).s, over) < 3 && road.gap(road.near(top.x, top.z, low.y + 0.5).s, under) < 3)
  assert(Math.abs(road.heightAt(top.x, top.z, top.y + 0.5) - top.y) < 0.2 && Math.abs(road.heightAt(top.x, top.z) - low.y) < 0.2)
  for (const s of [over - span, over + span]) for (const side of [-w - 0.5, w + 0.5]) { const p = road.at(s, side); assert(road.near(p.x, p.z, low.y).d > w, 'the bridge stands on the road below') }
})
test('a point beside the road knows where it is', () => {
  const p = road.at(400, 2), n = road.near(p.x, p.z)
  assert(Math.abs(n.s - 400) < 1 && Math.abs(n.side - 2) < 0.1, JSON.stringify(n))
})
test('the notes find the hairpins, and use all four colours', () => {
  assert.equal(corners.filter(c => Math.abs(c.turn) > 2.3).length, 2)
  assert.deepEqual([...new Set(corners.map(c => call(c, 60, 24)))].sort(), ['green', 'orange', 'red', 'yellow'])
})
test('arriving more slowly calms the call down', () => {
  const order = ['green', 'yellow', 'orange', 'red']
  for (const c of corners) for (let v = 5; v < 36; v++) assert(order.indexOf(call(c, 20, v)) <= order.indexOf(call(c, 20, v + 1)))
})
test('best times are kept by number, so no two stages share one', () => {
  assert.equal(new Set(STAGES.map(s => s.id)).size, STAGES.length); assert.deepEqual([STAGES[0].id, STAGES[0].name], [1, 'First Sketch']) // times already saved are for this one
})
test('Monte Carlo runs beside the sea, without getting wet', () => {
  const city = roads.find(r => r.stage.place === 'city')
  assert(Math.min(...city.y) > 1); for (const s of [40, city.length - 40]) { const p = city.at(s); assert(city.heightAt(-30, p.z) < -1, `no sea at ${s} m`) }
})
