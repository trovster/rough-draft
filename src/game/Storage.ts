import type { Pace } from '../sim/Notes'
import type { Livery, Model } from './CarModel'
import { CARS } from './Cars'

const read = (key: string) => { try { const n = Number(localStorage.getItem(key)); return n > 0 && Number.isFinite(n) ? n : null } catch { return null } }
const write = (key: string, n: number) => { try { localStorage.setItem(key, String(n)) } catch { /* private mode or full: nothing to save to */ } }
/** The best time on a stage in seconds, or null. It is slower going in the dark, so night has its own. */
export const loadBest = (stage: number, night = false) => read(best(stage, night))
export const saveBest = (stage: number, time: number, night = false) => write(best(stage, night), time)
const best = (stage: number, night: boolean) => `rd:best:${stage}${night ? ':night' : ''}`
/** The number of the last stage driven, or null. */
export const loadStage = () => read('rd:stage')
export const saveStage = (stage: number) => write('rd:stage', stage)

export const loadNight = () => read('rd:night') === 1
export const saveNight = (night: boolean) => write('rd:night', +night)

export const loadMuted = () => read('rd:muted') === 1
export const saveMuted = (muted: boolean) => write('rd:muted', +muted)
export const loadCommentary = () => read('rd:voiceMuted') !== 1
export const saveCommentary = (on: boolean) => write('rd:voiceMuted', +!on)

// Older versions saved no model: there was only the Mini.
const LIVERY = new RegExp(`^(green|yellow|orange|red) (\\d\\d)(?: (${Object.keys(CARS).join('|')}))?$`)
/** Which car, its colour and its number. */
export function loadCar(): Livery {
  let saved: RegExpExecArray | null = null
  try { saved = LIVERY.exec(localStorage.getItem('rd:car') ?? '') } catch { /* private mode */ }
  return saved ? { model: (saved[3] ?? 'mini') as Model, colour: saved[1] as Pace, number: saved[2] } : { model: 'mini', colour: 'red', number: '27' }
}
export const saveCar = ({ model, colour, number }: Livery) => { try { localStorage.setItem('rd:car', `${colour} ${number} ${model}`) } catch { /* as above */ } }
