import type { Corner, Pace } from '../sim/Notes'
import type { Road } from '../sim/Road'
import { clock, distance, finish, PENALTY, START } from '../sim/Run'
import type { Run } from '../sim/Run'
import type { Livery, Model } from './CarModel'
import { CARS } from './Cars'
import { COLOUR } from './Ink'
import type { Input, Control } from './Input'
import { arrow } from './Scenery'
import { loadBest, saveBest } from './Storage'

/** The same arrow as on the signs, for the top of the screen. */
function arrowIcon(turn: number) {
  const p = arrow(turn, 0.3, 0.8), xs = p.map(q => q.x), ys = p.map(q => -q.y), x = Math.min(...xs), y = Math.min(...ys), w = Math.max(...xs) - x, h = Math.max(...ys) - y, size = Math.max(w, h) + 0.16
  return `<svg viewBox="${x - (size - w) / 2} ${y - (size - h) / 2} ${size} ${size}" aria-hidden="true"><path d="M${p.map(q => `${q.x.toFixed(3)} ${(-q.y).toFixed(3)}`).join('L')}z"/></svg>`
}
const PAINTS: Pace[] = ['green', 'yellow', 'orange', 'red']
const WORDS: Record<Pace, string> = { green: 'Flat out', yellow: 'Lift', orange: 'Brake', red: 'Brake hard' }
const pad = (control: Control, label: string, path: string) => `<button class="pad ${control}" data-control="${control}" aria-label="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`

const SPEAKER = '<button class="plate icon" data-do="mute" aria-label="Sound"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L13 19V5L7.5 9.5z"/><path class="on" d="M16.5 9a4.2 4.2 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/><path class="off" d="M17 9.5l5 5M22 9.5l-5 5"/></svg></button>'
const HEADSET = '<button class="plate icon" data-do="commentary" aria-label="Co-driver" title="Co-driver (V)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11h3v6H3zM18 11h3v6h-3z"/><path d="M3 12v-1a9 9 0 0 1 18 0v5q0 5-6 5h-3"/><path class="off" d="M3 3l18 18"/></svg></button>'

const SPIN = '<button class="plate icon" data-do="spin" aria-label="Turn the car round"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="off" d="M8 5v14l11-7z"/><path class="on" d="M8 5v14M16 5v14"/></svg></button>'

const SUN = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.2v2.4M12 19.4v2.4M2.2 12h2.4M19.4 12h2.4M5.1 5.1l1.7 1.7M17.2 17.2l1.7 1.7M5.1 18.9l1.7-1.7M17.2 6.8l1.7-1.7"/></svg>'
const MOON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 14.6A8.2 8.2 0 0 1 9.4 4.5a8.2 8.2 0 1 0 10.1 10.1z"/></svg>'

/** A stage from above, turned so that it starts off to the right. Where it crosses itself, the bridge covers the road below. */
function route(road: Road) {
  const x = [...road.z], y = [...road.x].map(v => -v), x0 = Math.min(...x), y0 = Math.min(...y), w = Math.max(...x) - x0, h = Math.max(...y) - y0, r = Math.max(w, h * 2) * 0.026, m = r * 1.8
  const dot = (i: number, colour: string) => `<circle cx="${x[i].toFixed(0)}" cy="${y[i].toFixed(0)}" r="${r}" fill="${colour}"/>`
  const points = x.map((v, i) => `${v.toFixed(0)} ${y[i].toFixed(0)}`), { bridge } = road, over = bridge ? points.slice(road.index(bridge.over - 18), road.index(bridge.over + 18)).join('L') : ''
  return `<svg viewBox="${x0 - m} ${y0 - m} ${w + m * 2} ${h + m * 2}" aria-hidden="true"><path d="M${points.filter((_, i) => i % 3 === 0 || i === x.length - 1).join('L')}${road.closed ? 'z' : ''}"/>${bridge ? `<path class="gap" d="M${over}"/><path d="M${over}"/>` : dot(x.length - 1, COLOUR.red)}${dot(0, COLOUR.green)}</svg>`
}

export interface Actions { start(): void; title(): void; pause(): void; stages(): void; pick(stage: number): void; garage(): void; paint(livery: Livery): void; mute(): void; commentary(): void; time(night: boolean): void; spin(): void; turn(by: number): void }

export class UI {
  private root: HTMLElement
  private hud: Record<'time' | 'togo' | 'speed' | 'gear' | 'note' | 'call' | 'metres' | 'big', HTMLElement>
  private shown = { corner: null as Corner | null, pace: '' }
  private penalties = 0
  private lap = 1
  private night = false
  private form: HTMLFormElement
  /** The finger or mouse that is turning the car, and where it was last. */
  held: { id: number; x: number } | null = null

  private roads: readonly Road[]

  constructor(root: HTMLElement, input: Input, roads: readonly Road[], actions: Actions) {
    this.root = root; this.roads = roads
    root.insertAdjacentHTML('beforeend', `
      <section class="screen title" aria-label="Rough Draft">
        <h1><img src="${import.meta.env.BASE_URL}assets/ui/logo.webp" width="1200" height="572" alt="Rough Draft: No perfect lines, only faster ones." /></h1>
        <div class="row">${SPEAKER}${HEADSET}<button class="plate" data-do="garage">Car</button><button class="plate go" data-do="stages">Drive</button></div>
        <p class="keys"><kbd>←</kbd><kbd>→</kbd> steer <kbd>↑</kbd> go <kbd>↓</kbd> brake <kbd>Space</kbd> handbrake <kbd>R</kbd> back on the road <kbd>H</kbd> horn</p>
      </section>
      <section class="screen stages" aria-label="Stages" hidden><h2>Stages</h2>
        <div class="plate time" role="radiogroup" aria-label="Time of day"><label><input type="radio" name="time" value="day">${SUN}<span>Day</span></label><label><input type="radio" name="time" value="night">${MOON}<span>Night</span></label></div>
        <div class="cards">${roads.map((road, i) => `<button class="plate card" data-stage="${i}">${route(road)}<b>${road.stage.name}</b><span>${distance(finish(road) - START, 1)} · ${road.stage.road.name}</span><span class="best"></span>${road.stage.laps ? `<em>Special stage: ${road.stage.laps} laps</em>` : ''}</button>`).join('')}</div>
        <button class="plate" data-do="title">Back</button></section>
      <section class="screen garage" aria-label="Your car" hidden>
        <form class="plate">
          <label class="model"><span>Car</span><select name="model">${Object.entries(CARS).map(([id, { name }]) => `<option value="${id}">${name}</option>`).join('')}</select></label>
          <fieldset><legend>Colour</legend>${PAINTS.map(p => `<label style="--paint: ${COLOUR[p]}"><input type="radio" name="colour" value="${p}" aria-label="${p}"></label>`).join('')}</fieldset>
          <label class="number">Number<select name="number">${Array.from({ length: 100 }, (_, i) => `<option>${String(i).padStart(2, '0')}</option>`).join('')}</select></label>
        </form>
        <div class="row">${SPIN}<button class="plate go" data-do="title">Done</button></div></section>
      <div class="hud">
        <div class="plate times"><b data-hud="time">0:00.00</b><span data-hud="togo"></span></div>
        <div class="note" data-hud="note" hidden><i></i><span><b data-hud="metres"></b><em data-hud="call"></em></span></div>
        <div class="plate speed"><b data-hud="speed">0</b><span>mph<br><em data-hud="gear">1</em></span></div>
        <div class="big" data-hud="big" role="status"></div>
        <button class="plate small pause" data-do="pause" aria-label="Pause"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg></button>
        <div class="pads">
          <button class="plate small horn" data-control="horn" aria-label="Horn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4h4l9 5V5l-9 5zM20 9.5v5"/></svg></button>
          ${pad('left', 'Steer left', 'M15 4L6 12l9 8')}${pad('right', 'Steer right', 'M9 4l9 8-9 8')}
          ${pad('reset', 'Back on the road', 'M19 12a7 7 0 1 1-2.5-5.4M17 2.5v4.3h-4.3')}
          ${pad('handbrake', 'Handbrake', 'M12 6v6M12 16v.5M5 6a9 9 0 0 0 0 12M19 6a9 9 0 0 1 0 12')}${pad('brake', 'Brake and reverse', 'M12 4v15M5 13l7 7 7-7')}${pad('throttle', 'Go', 'M12 20V5M5 11l7-7 7 7')}
        </div>
      </div>
      <section class="screen paused" aria-label="Paused" hidden><h2>Paused</h2>
        <button class="plate go" data-do="pause">Carry on</button><button class="plate" data-do="start">Start again</button><button class="plate" data-do="stages">Stages</button><div class="row">${SPEAKER}${HEADSET}</div></section>
      <section class="screen result" aria-label="Finished" hidden><h2></h2><p class="plate final"></p><p class="detail"></p>
        <button class="plate go" data-do="start">Another draft</button><button class="plate" data-do="stages">Stages</button></section>`)
    this.hud = Object.fromEntries([...root.querySelectorAll<HTMLElement>('[data-hud]')].map(e => [e.dataset.hud, e])) as UI['hud']
    root.querySelectorAll<HTMLElement>('[data-control]').forEach(e => input.bind(e, e.dataset.control as Control))
    root.querySelectorAll<HTMLElement>('[data-do]').forEach(e => e.addEventListener('click', () => { e.blur(); actions[e.dataset.do as 'start' | 'title' | 'pause' | 'stages' | 'garage' | 'mute' | 'commentary' | 'spin']() }))
    this.form = root.querySelector('form')!
    this.form.addEventListener('change', () => { const f = new FormData(this.form); actions.paint({ model: f.get('model') as Model, colour: f.get('colour') as Pace, number: f.get('number') as string }) })
    this.form.addEventListener('submit', e => e.preventDefault())
    const garage = root.querySelector<HTMLElement>('.garage')!
    garage.addEventListener('pointerdown', e => { if (e.target === garage && !e.button && !this.held) { garage.setPointerCapture(e.pointerId); this.held = { id: e.pointerId, x: e.clientX } } })
    garage.addEventListener('pointermove', e => { if (this.held?.id === e.pointerId) { actions.turn((this.held.x - e.clientX) * 0.008); this.held.x = e.clientX } }) // the near side of the car follows the finger
    garage.addEventListener('lostpointercapture', e => { if (this.held?.id === e.pointerId) this.held = null })
    root.querySelectorAll<HTMLElement>('[data-stage]').forEach(e => e.addEventListener('click', () => { e.blur(); actions.pick(Number(e.dataset.stage)) }))
    root.querySelectorAll<HTMLInputElement>('[name=time]').forEach(e => e.addEventListener('change', () => actions.time(e.value === 'night')))
    const touch = () => document.body.classList.add('touch')
    if (matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch')) touch()
    addEventListener('touchstart', touch, { once: true, passive: true })
    this.title()
  }
  private show(name: 'title' | 'stages' | 'garage' | 'playing' | 'paused' | 'result') {
    document.body.dataset.screen = name
    for (const s of ['title', 'stages', 'garage', 'paused', 'result']) this.root.querySelector<HTMLElement>(`.${s}.screen`)!.hidden = s !== name
  }
  title() { this.show('title') }
  muted(muted: boolean) { this.root.querySelectorAll('[data-do=mute]').forEach(e => e.setAttribute('aria-pressed', String(!muted))) }
  commentary(on: boolean) { this.root.querySelectorAll('[data-do=commentary]').forEach(e => e.setAttribute('aria-pressed', String(on))) }
  spinning(on: boolean) { this.root.querySelector('[data-do=spin]')!.setAttribute('aria-pressed', String(on)) }
  time(night: boolean) {
    this.night = night; document.body.dataset.time = night ? 'night' : 'day'
    this.root.querySelectorAll<HTMLInputElement>('[name=time]').forEach(e => { e.checked = (e.value === 'night') === night }); this.bests()
  }
  garage({ model, colour, number }: Livery) {
    this.show('garage'); (this.form.elements.namedItem('model') as HTMLSelectElement).value = model; (this.form.elements.namedItem('colour') as RadioNodeList).value = colour; (this.form.elements.namedItem('number') as HTMLSelectElement).value = number
  }
  /** The choice of stages. `current` is the one that is ready to go. */
  stages(current: number) {
    this.show('stages'); this.bests()
    this.root.querySelectorAll<HTMLElement>('.card')[current].focus({ preventScroll: true })
  }
  private bests() {
    this.root.querySelectorAll<HTMLElement>('.best').forEach((e, i) => { const best = loadBest(this.roads[i].stage.id, this.night); e.textContent = best ? `Best ${clock(best)}` : this.night ? 'Not driven at night' : 'Not driven yet' })
  }
  play() { this.penalties = 0; this.lap = 1; this.shown = { corner: null, pace: '' }; this.hud.note.hidden = true; this.hud.big.textContent = ''; this.show('playing') }
  pause(on: boolean) { this.show(on ? 'paused' : 'playing') }
  finish(run: Run) {
    const { id, name } = run.road.stage, { night } = this, old = loadBest(id, night), record = !old || run.time < old, q = (s: string) => this.root.querySelector<HTMLElement>(`.result ${s}`)!
    if (record) saveBest(id, run.time, night)
    q('h2').textContent = record && old ? 'New best' : 'Finished'
    q('.final').textContent = clock(run.time)
    q('.detail').textContent = [night ? `${name} at night` : name, run.resets && `${run.resets * PENALTY} s of penalties`, old && (record ? `${(old - run.time).toFixed(2)} s faster` : `${(run.time - old).toFixed(2)} s off your best`)].filter(Boolean).join(' · ')
    this.show('result')
  }

  update(run: Run, next: { corner: Corner; distance: number; pace: Pace } | null) {
    const { hud, shown } = this, { laps } = run.road.stage, set = (e: HTMLElement, text: string) => { if (e.textContent !== text) e.textContent = text }
    set(hud.time, clock(run.time)); set(hud.togo, (laps ? `Lap ${run.lap}/${laps} · ` : '') + distance(run.toGo))
    set(hud.speed, String(Math.round(run.car.speed * 2.237))); set(hud.gear, run.car.reversing ? 'R' : String(run.car.gear + 1))
    if (run.resets !== this.penalties) { this.penalties = run.resets; this.flash(`+${PENALTY} s`) }
    else if (run.lap !== this.lap) { this.lap = run.lap; if (run.lap === laps) this.flash('Last lap') }
    else if (run.state === 'countdown') set(hud.big, String(Math.ceil(run.countdown)))
    else if (run.time < 1 && hud.big.textContent !== 'Go') this.flash('Go')
    hud.note.hidden = !next || run.state === 'finished'
    if (!next) return
    if (next.corner !== shown.corner) { shown.corner = next.corner; hud.note.querySelector('i')!.innerHTML = arrowIcon(next.corner.turn) }
    if (next.pace !== shown.pace) { shown.pace = next.pace; hud.note.style.setProperty('--pace', COLOUR[next.pace]); set(hud.call, WORDS[next.pace]) }
    set(hud.metres, next.distance > 4 ? `${Math.ceil(next.distance / 10) * 10} m` : 'Now')
  }
  private flash(text: string) { this.hud.big.textContent = text; setTimeout(() => { if (this.hud.big.textContent === text) this.hud.big.textContent = '' }, 900) }
}
