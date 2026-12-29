import test, { after } from 'node:test'
import assert from 'node:assert'
import { modules } from './harness.mjs'
const saved = new Map()
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) }, configurable: true })
const { server, result: [{ loadCar, saveCar, loadBest, saveBest, loadNight, saveNight, loadCommentary, saveCommentary, loadMuted, saveMuted }, { CARS }] } = await modules(['game/Storage', 'game/Cars'])
after(() => server.close())

test('the car keeps its model, colour and number, even 00, and anything unreadable gives the red Mini, 27', () => {
  const first = { model: 'mini', colour: 'red', number: '27' }
  assert.deepEqual(loadCar(), first)
  for (const model of Object.keys(CARS)) for (const look of [{ colour: 'green', number: '00' }, { colour: 'yellow', number: '07' }, { colour: 'orange', number: '99' }]) { const car = { model, ...look }; saveCar(car); assert.deepEqual(loadCar(), car) }
  for (const bad of ['', 'blue 12', 'red 7', 'red 100', '<b> 12', 'red 12 tractor', 'red 12 ']) { saved.set('rd:car', bad); assert.deepEqual(loadCar(), first) }
  saved.set('rd:car', 'green 08'); assert.deepEqual(loadCar(), { model: 'mini', colour: 'green', number: '08' }) // saved before there was a choice of car
})
test('each stage keeps its own best time', () => {
  saveBest(1, 91.4); saveBest(2, 80); assert.deepEqual([loadBest(1), loadBest(2), loadBest(3)], [91.4, 80, null])
})
test('the co-driver is on by default and remembered separately from the master mute', () => {
  assert.equal(loadCommentary(), true)
  saveCommentary(false); saveMuted(true); saveMuted(false)
  assert.deepEqual([loadCommentary(), loadMuted()], [false, false])
  saveMuted(true); saveCommentary(true)
  assert.deepEqual([loadCommentary(), loadMuted()], [true, true])
})
test('a night has its own best time, and the choice of day or night is kept', () => {
  saveBest(4, 70); saveBest(4, 75.5, true); assert.deepEqual([loadBest(4), loadBest(4, true), loadBest(5, true)], [70, 75.5, null])
  assert.equal(loadNight(), false); for (const night of [true, false]) { saveNight(night); assert.equal(loadNight(), night) }
})
