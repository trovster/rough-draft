import type { Pace } from '../sim/Notes'
import type { Livery } from './CarModel'

const read = (key: string) => { try { const n = Number(localStorage.getItem(key)); return n > 0 && Number.isFinite(n) ? n : null } catch { return null } }
const write = (key: string, n: number) => { try { localStorage.setItem(key, String(n)) } catch { /* private mode or full: nothing to save to */ } }
/** The best time on a stage in seconds, or null. */
export const loadBest = (stage: number) => read(`rd:best:${stage}`)
export const saveBest = (stage: number, time: number) => write(`rd:best:${stage}`, time)
/** The number of the last stage driven, or null. */
export const loadStage = () => read('rd:stage')
export const saveStage = (stage: number) => write('rd:stage', stage)

export const loadMuted = () => read('rd:muted') === 1
export const saveMuted = (muted: boolean) => write('rd:muted', +muted)

const LIVERY = /^(green|yellow|orange|red) (\d\d)$/
/** The colour and number of the car. */
export function loadCar(): Livery {
  let saved: RegExpExecArray | null = null
  try { saved = LIVERY.exec(localStorage.getItem('rd:car') ?? '') } catch { /* private mode */ }
  return saved ? { colour: saved[1] as Pace, number: saved[2] } : { colour: 'red', number: '27' }
}
export const saveCar = ({ colour, number }: Livery) => { try { localStorage.setItem('rd:car', `${colour} ${number}`) } catch { /* as above */ } }
