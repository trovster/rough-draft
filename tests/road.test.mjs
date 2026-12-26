import test, { after } from 'node:test'
import assert from 'node:assert'
import { modules } from './harness.mjs'
const { server, result: [{ Road, STEP }, { findCorners, call }, { STAGES }] } = await modules(['sim/Road', 'sim/Notes', 'sim/Stages'])
after(() => server.close())
const roads = STAGES.map(s => new Road(s)), road = roads[0], corners = findCorners(road)

for (const road of roads) test(`${road.stage.name} is a sensible length, never too steep, and keeps clear of itself`, () => {
  assert(road.length > 1400 && road.length < 2300, `${road.length} m`)
  for (let i = 1; i < road.count; i++) assert(Math.abs(road.y[i] - road.y[i - 1]) / STEP < 0.22, `slope at ${i * STEP} m`)
  for (let i = 0; i < road.count; i++) for (let j = i + 40; j < road.count; j++) assert(Math.hypot(road.x[i] - road.x[j], road.z[i] - road.z[j]) > (road.stage.wall ?? road.stage.half) * 2 + 9, `${i * STEP} m meets ${j * STEP} m`)
})
for (const road of roads) test(`the land meets the road without a step in ${road.stage.name}`, () => {
  for (let s = 10; s < road.length - 10; s += 7) for (let side = -20; side < 20; side += 0.5) {
    const a = road.at(s, side), b = road.at(s, side + 0.5)
    assert(Math.abs(road.heightAt(a.x, a.z) - road.heightAt(b.x, b.z)) < 0.75, `at ${s} m, ${side} m across`)
  }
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
