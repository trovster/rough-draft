import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { modules } from './harness.mjs'
const { server, result: [{ Road }, { STAGES, TUNNEL }, { findCorners }, { CoDriver, stageNotes }, { finish, LINE, START }, { CALLS }] } =
  await modules(['sim/Road', 'sim/Stages', 'sim/Notes', 'sim/CoDriver', 'sim/Run', 'game/Sound'])
after(() => server.close())
const roads = STAGES.map(stage => new Road(stage)), first = roads[0], corners = findCorners(first)

test('the spoken directions match the signs, including both hairpins and square turns', () => {
  const notes = stageNotes(first, corners)
  assert.equal(notes[0].phrase, '6-right')
  assert.deepEqual(notes.filter(n => n.phrase.startsWith('hairpin')).map(n => n.phrase), ['hairpin-left', 'hairpin-right'])
  assert(notes.some(n => n.phrase === 'square-right'))
  for (const road of roads) {
    const bends = findCorners(road), notes = stageNotes(road, bends)
    for (const c of bends) assert(notes.find(n => n.at === c.start).phrase.endsWith(c.turn > 0 ? '-right' : '-left'))
    assert.deepEqual(notes.filter(n => n.phrase === 'tunnel').map(n => n.at), road.stage.place === 'city' ? [TUNNEL[0]] : [])
    assert.deepEqual(notes.at(-1), { at: finish(road), phrase: 'finish' })
  }
})

test('the faster we approach, the earlier the call and the more likely a crest is a jump', () => {
  const driver = () => new CoDriver(first, corners)
  assert.equal(driver().next(START, 0), undefined)
  assert.equal(driver().next(30, 10), undefined)
  assert.equal(driver().next(30, 20), '6-right')
  const s = first.crests[0].at - 35
  assert.equal(driver().next(s, 10), 'over-crest')
  assert.equal(driver().next(s, 26), 'jump')
  assert.equal(driver().next(s, 35), 'big-jump')
})

test('no repeat on reversing, no backlog on unmuting, and a fresh set of calls on restart', () => {
  const d = new CoDriver(first, corners)
  assert.equal(d.next(35, 18), '6-right')
  assert.equal(d.next(35, 18), undefined)
  assert.equal(d.next(10, 18), undefined)
  assert.equal(d.next(50, 18), undefined)
  assert.equal(d.next(184, 18), '5-left')
  assert.equal(new CoDriver(first, corners).next(35, 18), '6-right')
})

test('each lap has one call over the bridge and one under it, with the final lap called on the line', () => {
  for (const road of roads.filter(r => r.closed)) {
    const bends = findCorners(road), notes = stageNotes(road, bends), driver = new CoDriver(road, bends)
    const bridge = notes.filter(n => n.phrase.endsWith('bridge'))
    assert.deepEqual(bridge.map(n => n.phrase), ['over-bridge', 'under-bridge', 'over-bridge', 'under-bridge'])
    assert.equal(notes.filter(n => n.at === road.bridge.over).length, 1)
    const line = LINE + road.length
    assert.equal(driver.next(line - 1, 20), undefined)
    assert.equal(driver.next(line, 20), 'final-lap')
    assert.equal(driver.next(line + 1, 20), undefined)
  }
})

test('every stage has room for each clip to play before its feature, even through close bends', () => {
  const used = new Set()
  for (const road of roads) for (const speed of [14, 26, 34]) {
    const bends = findCorners(road), notes = stageNotes(road, bends), driver = new CoDriver(road, bends)
    let i = 0
    for (let s = START; s < finish(road); s += speed / 30) {
      const phrase = driver.next(s, speed)
      if (!phrase) continue
      used.add(phrase)
      const [from, to] = CALLS[phrase], note = notes[i++], end = s + speed * (to - from)
      assert(to > from && from >= 0)
      if (!note.height) assert.equal(phrase, note.phrase)
      if (phrase !== 'final-lap') assert(end < note.at, `${road.stage.name}: ${phrase} at ${note.at} m`)
      s = end
    }
    assert.equal(i, notes.length, road.stage.name)
  }
  assert.deepEqual(used, new Set(Object.keys(CALLS)))
})
