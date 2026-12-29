import { braking, PULL, TOP } from './Notes'
import type { Corner } from './Notes'
import { CREST_WIDTH } from './Road'
import type { Road } from './Road'
import { finish, LINE } from './Run'
import { TUNNEL } from './Stages'
import { CAR } from './Vehicle'

type Bend = `${1 | 2 | 3 | 4 | 5 | 6 | 'square' | 'hairpin'}-${'left' | 'right'}`
export type Phrase = Bend | 'crest' | 'over-crest' | 'jump' | 'big-jump' | 'over-bridge' | 'under-bridge' | 'tunnel' | 'final-lap' | 'finish'
interface Note { at: number; phrase: Phrase; speed?: number; height?: number }

/** The number describes the bend on this surface. It stays the same even as the arrow changes colour. */
function bend({ turn, radius, speed }: Corner): Bend {
  const angle = Math.abs(turn) * 180 / Math.PI
  const grade = angle > 135 ? 'hairpin' : Math.abs(angle - 90) <= 8 && radius < 36 ? 'square'
    : speed < 14 ? 1 : speed < 17 ? 2 : speed < 20 ? 3 : speed < 24 ? 4 : speed < 29 ? 5 : 6
  return `${grade}-${turn > 0 ? 'right' : 'left'}`
}

/** Like Run.s, distances keep counting up across laps. */
export function stageNotes(road: Road, corners: Corner[]): Note[] {
  const lap: Note[] = corners.map(c => ({ at: c.start, phrase: bend(c), speed: c.speed }))
  const { bridge, stage } = road
  for (const { at, height } of road.crests) {
    if (bridge && road.gap(at, bridge.over) <= bridge.span) continue
    lap.push({ at, height, phrase: height < 1.2 ? 'crest' : 'over-crest' })
  }
  if (bridge) lap.push({ at: bridge.over, phrase: 'over-bridge' }, { at: bridge.under, phrase: 'under-bridge' })
  if (stage.place === 'city') lap.push({ at: TUNNEL[0], phrase: 'tunnel' })

  const notes: Note[] = [], laps = stage.laps ?? 1, end = finish(road)
  for (let i = 0; i < laps; i++) {
    const offset = i * road.length
    if (i && i === laps - 1) notes.push({ at: offset + LINE, phrase: 'final-lap' })
    for (const note of lap) if (offset + note.at < end) notes.push({ ...note, at: offset + note.at })
  }
  notes.push({ at: end, phrase: 'finish' })
  return notes.sort((a, b) => a.at - b.at)
}

export class CoDriver {
  private notes: Note[]
  private brake: number
  private index = 0
  private last = 0

  constructor(road: Road, corners: Corner[]) {
    this.notes = stageNotes(road, corners)
    this.brake = braking(road)
  }

  /** Ask only when there's room to speak. Skip missed calls and never repeat one after reversing or a reset. */
  next(s: number, speed: number): Phrase | undefined {
    const forward = s > this.last
    this.last = s
    if (!forward || speed < 1) return
    while (this.index < this.notes.length) {
      const { at, phrase, speed: target, height } = this.notes[this.index], distance = at - s
      if (phrase === 'final-lap') {
        if (distance > 0) return
        this.index++
        if (distance > -30) return phrase
        continue
      }
      // After turning speech back on, leave out anything we'll reach before the call ends.
      if (distance < speed) { this.index++; continue }

      // About three seconds ahead. For hard braking, allow time to hear the call before getting on the brakes.
      const stop = target === undefined ? 0 : (speed ** 2 - target ** 2) / (2 * this.brake)
      const lead = phrase === 'finish' ? 2 * speed + 5 : Math.max(3 * speed + 9, stop + 1.4 * speed)
      if (distance > lead) return
      this.index++
      if (height) {
        // Allow half throttle on approach. At the top the road falls away at v² times its curvature.
        const drop = Math.min(TOP ** 2, speed ** 2 + PULL * distance) * height / CREST_WIDTH ** 2
        if (drop > CAR.gravity * 1.25) return drop > CAR.gravity * 3.4 ? 'big-jump' : 'jump'
      }
      return phrase
    }
  }
}
