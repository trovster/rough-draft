import { CoDriver } from '../sim/CoDriver'
import type { Phrase } from '../sim/CoDriver'
import { clamp } from '../sim/maths'
import type { Corner } from '../sim/Notes'
import type { Road } from '../sim/Road'
import type { Run } from '../sim/Run'
import gravel from './sounds/gravel.wav'
import high from './sounds/high.wav'
import horn from './sounds/horn.mp3'
import idle from './sounds/idle.wav'
import impact from './sounds/impact.mp3'
import low from './sounds/low.wav'
import mid from './sounds/mid.wav'
import pacenotes from './sounds/pacenotes.mp3'
import skid from './sounds/skid.wav'
import start from './sounds/start.mp3'

const FILES = { idle, low, mid, high, gravel, skid, start, horn, impact }
type Name = keyof typeof FILES

/** Start and end in seconds within the one recording. Each cut includes a little silence at both ends. */
export const CALLS: Record<Phrase, [number, number]> = {
  '1-left': [0, 1.02], '2-left': [1.10, 2.10], '3-left': [2.18, 3.12], '4-left': [3.20, 4.20],
  '5-left': [4.28, 5.26], '6-left': [5.34, 6.38], 'square-left': [6.46, 7.63], 'hairpin-left': [7.71, 8.85],
  '1-right': [8.93, 9.91], '2-right': [9.99, 11.05], '3-right': [11.13, 12.31], '4-right': [12.39, 13.35],
  '5-right': [13.43, 14.40], '6-right': [14.48, 15.55], 'square-right': [15.63, 16.80], 'hairpin-right': [16.88, 18.10],
  'crest': [18.18, 19.17], 'over-crest': [19.25, 20.21], 'jump': [20.29, 20.75], 'big-jump': [20.83, 21.73],
  'over-bridge': [21.81, 23.02], 'under-bridge': [23.10, 24.25], 'tunnel': [24.33, 25.54],
  'final-lap': [25.62, 26.57], 'finish': [26.65, 27.64],
}
/** A loop has this much of its other end before and after it (s), because decoding a file can smear its edges. */
export const EDGE = 0.05
/** The engine was recorded at these revs. Each loop is a whole number of cycles, and they all start at the same point of one. */
export const ENGINE = [['idle', 1302], ['low', 2568], ['mid', 4410], ['high', 5700]] as const
/** How loud and how fast each of those plays at some revs: the two nearest are mixed, at the same pitch. */
export function mix(rpm: number) {
  const next = ENGINE.findIndex(([, r]) => r > rpm), i = next < 0 ? ENGINE.length - 1 : Math.max(0, next - 1)
  const t = next < 1 ? 0 : (rpm - ENGINE[i][1]) / (ENGINE[next][1] - ENGINE[i][1])
  return ENGINE.map(([, r], j) => ({ gain: j === i ? Math.cos(t * Math.PI / 2) : j === next && next > 0 ? Math.sin(t * Math.PI / 2) : 0, rate: rpm / r }))
}

/** Recordings of cars (see the credits in the README), and some noise for the wind. Browsers only allow sound after a tap or a key. */
export class Sound {
  private files = Object.entries(FILES).map(async ([name, url]) => [name, await (await fetch(url)).arrayBuffer()] as const)
  private ctx?: AudioContext
  private buffers = new Map<string, AudioBuffer>()
  private master!: GainNode
  /** Engine and road sounds dip under the co-driver. */
  private drive!: GainNode
  private recording = fetch(pacenotes).then(r => r.arrayBuffer()).catch(() => undefined)
  private voice?: AudioBuffer
  private speaking?: AudioBufferSourceNode
  private notes?: CoDriver
  commentary: boolean
  private motor!: GainNode
  private tone!: BiquadFilterNode
  private grit!: BiquadFilterNode
  private loops = new Map<string, { gain: AudioParam; rate: AudioParam }>()
  private starter?: AudioBufferSourceNode
  private began = -9
  private quiet = 0
  private on = false
  muted: boolean

  constructor(muted: boolean, commentary = true) {
    this.muted = muted; this.commentary = commentary
    for (const f of this.files) f.catch(() => {}) // without its sounds the game still plays
    for (const type of ['pointerup', 'click', 'keydown']) addEventListener(type, () => this.wake(), true)
    addEventListener('visibilitychange', () => { if (document.hidden) void this.ctx?.suspend(); else void this.ctx?.resume() })
  }
  private wake() {
    if (this.ctx) { if (this.ctx.state !== 'running') void this.ctx.resume(); return }
    const ctx = this.ctx = new AudioContext(), gain = (value: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g }
    const filter = (type: BiquadFilterType, hz: number, to: AudioNode) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.connect(to); return f }
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 12; limit.attack.value = 0.002; limit.connect(ctx.destination)
    this.master = gain(this.muted ? 0 : 1, limit); this.drive = gain(0, this.master); this.motor = gain(0, this.drive)
    this.tone = filter('lowpass', 1500, this.motor); this.grit = filter('lowpass', 7000, this.drive)
    const loop = (name: string, buffer: AudioBuffer, to: AudioNode, when: number) => {
      const s = ctx.createBufferSource(), g = gain(0, to); s.buffer = buffer; s.connect(g); s.loop = true; s.loopStart = EDGE; s.loopEnd = buffer.duration - EDGE; s.start(when, EDGE); this.loops.set(name, { gain: g.gain, rate: s.playbackRate })
    }
    const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    loop('wind', noise, filter('lowpass', 420, this.drive), 0)
    // Load independently so a missing recording can't silence the engine or delay its start.
    void this.recording.then(async bytes => { if (bytes) this.voice = await ctx.decodeAudioData(bytes) }).catch(() => {})
    void Promise.all(this.files.map(async f => { const [name, bytes] = await f; this.buffers.set(name, await ctx.decodeAudioData(bytes)) })).then(() => {
      const when = ctx.currentTime + 0.05 // together, so that the engine's loops stay in step
      for (const [name] of ENGINE) loop(name, this.buffers.get(name)!, this.tone, when)
      loop('gravel', this.buffers.get('gravel')!, this.grit, when); loop('skid', this.buffers.get('skid')!, this.drive, when)
    }).catch(() => {})
  }

  mute(muted: boolean) {
    this.muted = muted
    if (muted) this.stopCall()
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.02)
  }
  setCommentary(on: boolean) { this.commentary = on; if (!on) this.stopCall() }
  /** Only while driving, not in the menus. */
  active(on: boolean) {
    if (on === this.on || !this.ctx) return
    this.on = on
    if (!on) this.stopCall()
    this.drive.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.06)
  }

  private stopCall() {
    if (!this.speaking) return
    this.speaking.onended = null; this.speaking.stop(); this.speaking.disconnect(); this.speaking = undefined
    if (this.on) this.drive.gain.setTargetAtTime(1, this.ctx!.currentTime, 0.08)
  }
  private readNotes({ state, s, car }: Run) {
    const { ctx, voice } = this
    if (state !== 'driving') { this.stopCall(); return }
    if (ctx?.state !== 'running' || !this.on || this.muted || !this.commentary || !voice || this.speaking || car.reversing) return
    const phrase = this.notes?.next(s, car.speed)
    if (!phrase) return
    const [from, to] = CALLS[phrase], source = this.speaking = ctx.createBufferSource()
    source.buffer = voice; source.connect(this.master)
    this.drive.gain.setTargetAtTime(0.42, ctx.currentTime, 0.025)
    source.onended = () => this.stopCall()
    source.start(0, from, to - from)
  }

  private play(name: Name, level: number, rate = 1, hz = 20000) {
    const { ctx } = this, buffer = this.buffers.get(name)
    if (!ctx || !buffer) return
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter()
    s.buffer = buffer; s.playbackRate.value = rate; g.gain.value = level; f.type = 'lowpass'; f.frequency.value = hz
    s.connect(f).connect(g).connect(this.drive); s.start(); s.onended = () => g.disconnect()
    return s
  }
  /** The starter motor turns, then the engine takes over from the recording. */
  ignition(road: Road, corners: Corner[]) {
    this.stopCall(); this.notes = new CoDriver(road, corners)
    this.starter?.stop(); this.starter = this.play('start', 0.6); this.began = this.ctx?.currentTime ?? 0
  }
  horn() { this.play('horn', 0.6) }
  /** Into a tree, a barrier or a board (m/s). Scraping along something hits it at every step, so that only knocks now and then. */
  hit(speed: number) { if (this.ready(0.14)) this.play('impact', clamp(speed * 0.07, 0.08, 0.6), 0.85 + Math.random() * 0.3) }
  /** Down from a jump: the same knock, but lower and duller. */
  land(speed: number) { if (this.ready(0.2)) this.play('impact', clamp(speed * 0.11, 0.08, 0.55), 0.5 + Math.random() * 0.1, 700) }
  private ready(gap: number) { const now = this.ctx?.currentTime ?? 0; if (now < this.quiet) return false; this.quiet = now + gap; return true }
  beep(go: boolean) {
    const { ctx } = this
    if (!ctx) return
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime, end = t + (go ? 0.55 : 0.16)
    o.type = 'triangle'; o.frequency.value = go ? 1046 : 523; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.3, t + 0.01); g.gain.setValueAtTime(0.3, end - 0.08); g.gain.linearRampToValueAtTime(0, end)
    o.connect(g).connect(this.master); o.start(t); o.stop(end)
  }

  /** Once a frame. */
  update(run: Run, throttle: number) {
    this.readNotes(run)
    const { ctx, loops } = this, { car, road, state } = run
    if (!ctx || !loops.has('idle')) return
    const t = ctx.currentTime, to = (p: AudioParam, value: number, time = 0.04) => p.setTargetAtTime(value, t, time), set = (name: string, gain: number, rate = 1) => { const l = loops.get(name)!; to(l.gain, gain); to(l.rate, rate, 0.02) }
    const pull = state === 'driving' ? throttle : 0, speed = car.speed, down = car.wheels.filter(w => w.grounded), loose = down.filter(w => w.surface!.dust > 0).length / 4
    mix(car.rpm).forEach((m, i) => set(ENGINE[i][0], m.gain, m.rate))
    // On the throttle an engine is louder, but above all brighter
    to(this.motor.gain, clamp((t - this.began - 0.7) / 0.9, 0, 1) * (state === 'finished' ? 0.4 : 0.5 + 0.5 * pull), 0.07)
    to(this.tone.frequency, 700 + car.rpm * 0.22 + pull * 4200, 0.06)
    const slide = clamp((Math.max(0, ...down.map(w => w.slip)) - 1.5) / 7, 0, 1), snow = road.stage.place === 'snow'
    set('gravel', loose * (clamp(speed / 28, 0, 1) * 0.55 + slide * 0.6), 0.75 + speed * 0.012 + slide * 0.15); to(this.grit.frequency, snow ? 1100 : 7500)
    set('skid', (down.length / 4 - loose) * slide * 0.7, 0.86 + slide * 0.16)
    set('wind', clamp(speed / 40, 0, 1) ** 2 * 0.5)
  }
}
