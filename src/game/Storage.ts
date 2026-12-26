const read = (key: string) => { try { const n = Number(localStorage.getItem(key)); return n > 0 && Number.isFinite(n) ? n : null } catch { return null } }
const write = (key: string, n: number) => { try { localStorage.setItem(key, String(n)) } catch { /* private mode or full: nothing to save to */ } }
/** The best time on a stage in seconds, or null. */
export const loadBest = (stage: number) => read(`rd:best:${stage}`)
export const saveBest = (stage: number, time: number) => write(`rd:best:${stage}`, time)
/** The number of the last stage driven, or null. */
export const loadStage = () => read('rd:stage')
export const saveStage = (stage: number) => write('rd:stage', stage)
