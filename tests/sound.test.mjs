import test, { after } from 'node:test'
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { modules } from './harness.mjs'
const { server, result: [{ ENGINE, EDGE, mix }, { distance }] } = await modules(['game/Sound', 'sim/Run'])
after(() => server.close())

test('the engine is as loud at any revs, and its loops play at the same pitch', () => {
  for (let rpm = 800; rpm < 7600; rpm += 50) {
    const m = mix(rpm), heard = m.filter(v => v.gain > 0.01)
    assert.ok(Math.abs(m.reduce((s, v) => s + v.gain ** 2, 0) - 1) < 1e-9, `${rpm} rpm`)
    assert.ok(heard.length <= 2 && heard.every(v => v.rate > 0.5 && v.rate < 2), `${rpm} rpm stretches a recording too far`)
    m.forEach((v, i) => assert.ok(Math.abs(v.rate * ENGINE[i][1] - rpm) < 1e-6))
  }
})
test('each loop goes round without a click: its edges are its own other end', () => {
  for (const name of [...ENGINE.map(([n]) => n), 'gravel', 'skid']) {
    const file = readFileSync(new URL(`../src/game/sounds/${name}.wav`, import.meta.url)), rate = file.readUInt32LE(24), edge = Math.round(EDGE * rate), x = new Int16Array(file.buffer.slice(file.byteOffset + 44, file.byteOffset + file.length)), length = x.length - edge * 2
    assert.ok(length > rate / 2 - 1, `${name} is very short`)
    for (let i = 0; i < edge * 2; i++) assert.equal(x[i], x[i + length], `${name} at ${i}`)
  }
})
test('distances are in miles, then metres for the last 1000', () => {
  assert.deepEqual([distance(1800, 1), distance(1609.344), distance(1000), distance(994), distance(42), distance(0)], ['1.1 mi', '1.00 mi', '0.62 mi', '990 m', '40 m', '0 m'])
})
