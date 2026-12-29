import type { DriveInput } from '../sim/Vehicle'

export type Control = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake' | 'reset' | 'pause' | 'horn' | 'mute' | 'commentary'
const KEYS: Record<string, Control> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'throttle', KeyW: 'throttle', ArrowDown: 'brake', KeyS: 'brake',
  Space: 'handbrake', KeyR: 'reset', KeyP: 'pause', Escape: 'pause', KeyH: 'horn', KeyM: 'mute', KeyV: 'commentary',
}

/** Keys and fingers are separate sources, so letting go of one never lets go of another. */
export class Input {
  private held = new Map<Control, Set<string>>()
  private steer = 0
  onPress: (c: Control) => void = () => {}

  constructor() {
    addEventListener('keydown', e => {
      const c = KEYS[e.code]
      // The menus' own controls keep their keys, except the one that leaves the menu
      if (!c || e.metaKey || e.ctrlKey || e.altKey || e.code !== 'Escape' && e.target instanceof HTMLElement && e.target.matches('input, select') || e.code === 'Space' && e.target instanceof HTMLButtonElement) return
      e.preventDefault()
      if (!e.repeat) this.press(c, e.code)
    })
    addEventListener('keyup', e => { const c = KEYS[e.code]; if (c) this.held.get(c)?.delete(e.code) })
    addEventListener('blur', () => this.clear())
  }
  bind(el: HTMLElement, control: Control) {
    const up = (e: PointerEvent) => { this.held.get(control)?.delete('ptr' + e.pointerId); el.classList.toggle('pressed', this.is(control)) }
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.setPointerCapture(e.pointerId); this.press(control, 'ptr' + e.pointerId); el.classList.add('pressed') })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, up)
    el.addEventListener('contextmenu', e => e.preventDefault())
  }
  private press(c: Control, source: string) {
    if (!this.is(c)) this.onPress(c)
    const set = this.held.get(c) ?? new Set(); set.add(source); this.held.set(c, set)
  }
  private is(c: Control) { return (this.held.get(c)?.size ?? 0) > 0 }
  clear() { this.held.clear(); this.steer = 0; document.querySelectorAll('.pressed').forEach(e => e.classList.remove('pressed')) }

  /** Keys are all or nothing, so the steering winds on and off instead of jumping. */
  read(dt: number): DriveInput {
    const want = +this.is('right') - +this.is('left'), rate = !want || Math.sign(want) !== Math.sign(this.steer) ? 7 : 3.4
    this.steer += Math.sign(want - this.steer) * Math.min(Math.abs(want - this.steer), rate * dt)
    return { steer: this.steer, throttle: +this.is('throttle'), brake: +this.is('brake'), handbrake: +this.is('handbrake') }
  }
}
