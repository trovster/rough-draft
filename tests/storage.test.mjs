import test, { after } from 'node:test'
import assert from 'node:assert'
import { modules } from './harness.mjs'
const saved = new Map()
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: k => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) }, configurable: true })
const { server, result: [{ loadCar, saveCar, loadBest, saveBest }] } = await modules(['game/Storage'])
after(() => server.close())

test('the car keeps its colour and number, even 00, and anything unreadable gives the red 27', () => {
  assert.deepEqual(loadCar(), { colour: 'red', number: '27' })
  for (const car of [{ colour: 'green', number: '00' }, { colour: 'yellow', number: '07' }, { colour: 'orange', number: '99' }]) { saveCar(car); assert.deepEqual(loadCar(), car) }
  for (const bad of ['', 'blue 12', 'red 7', 'red 100', '<b> 12']) { saved.set('rd:car', bad); assert.deepEqual(loadCar(), { colour: 'red', number: '27' }) }
})
test('each stage keeps its own best time', () => {
  saveBest(1, 91.4); saveBest(2, 80); assert.deepEqual([loadBest(1), loadBest(2), loadBest(3)], [91.4, 80, null])
})
