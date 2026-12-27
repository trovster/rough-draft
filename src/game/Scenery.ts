import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Mesh, Object3D, Shape, ShapeGeometry, Vector2, Vector4,
} from 'three'
import type { Material, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { COLOUR, inkMaterial, mark, repaint } from './Ink'
import { dress, GROUND, TIMBER } from './Places'
import { clamp, random, smooth } from '../sim/maths'
import { call, findCorners } from '../sim/Notes'
import type { Corner, Pace } from '../sim/Notes'
import type { Road } from '../sim/Road'
import { finish, LINE } from '../sim/Run'
import type { Ground, Post } from '../sim/Vehicle'

const GRID = 4, CHUNK = 25 // the land is drawn in squares of 25 × 4 m
export const flat = (g: BufferGeometry) => { const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute('uv'); return f }

/** A pine in six ragged skirts, one metre high. */
function pine(seed: number) {
  const r = random(seed), parts = [flat(mark(new CylinderGeometry(0.012, 0.026, 0.45, 7).translate(0, 0.22, 0), 9, 0.55))]
  for (let i = 0; i < 6; i++) {
    const f = i / 6, g = new ConeGeometry(0.2 * (1 - f * 0.82), 0.27, 11, 1, true), p = g.attributes.position
    for (let k = 0; k < p.count; k++) if (p.getY(k) < 0) { const j = 0.72 + 0.5 * Math.abs(Math.sin(k % 12 * 2.7 + seed + i)); p.setXYZ(k, p.getX(k) * j, p.getY(k) - (j - 0.9) * 0.07, p.getZ(k) * j) }
    parts.push(flat(mark(g.rotateY(r() * 6).translate(0, 0.24 + f * 0.68, 0), i, i % 2 ? 0.42 : 0.12)))
  }
  const g = mergeGeometries(parts); g.computeVertexNormals()
  return g
}

/** A bent arrow, pointing the way the road goes. `turn` is in radians, positive to the right. */
export function arrow(turn: number, width: number, length: number) {
  const left: Vector2[] = [], right: Vector2[] = [], bend = clamp(turn, -2.6, 2.6)
  const at = (t: number) => {
    const a = bend * Math.max(0, (t - 0.3) / 0.7), l = length * 0.7
    return { x: Math.abs(bend) > 0.01 ? (1 - Math.cos(a)) * l / bend : 0, y: Math.min(t, 0.3) * length + (Math.abs(bend) > 0.01 ? Math.sin(a) * l / bend : Math.max(0, t - 0.3) * length), a }
  }
  for (let i = 0; i <= 24; i++) {
    const { x, y, a } = at(i / 24), c = Math.cos(a) * width / 2, s = Math.sin(a) * width / 2
    left.push(new Vector2(x - c, y + s)); right.push(new Vector2(x + c, y - s))
  }
  const { x, y, a } = at(1), c = Math.cos(a) * width, s = Math.sin(a) * width
  return [...right, new Vector2(x + c * 1.15, y - s * 1.15), new Vector2(x + s * 1.9, y + c * 1.9), new Vector2(x - c * 1.15, y + s * 1.15), ...left.reverse()]
}

export interface Place { x: number; y: number; z: number; size: number; turn: number; tilt?: number; tint?: string; shape?: number }
interface Sign { corner: Corner; board: Material; paint: Material; pace: Pace }

/** Everything that stands still: the land, the road, trees, corner signs and bales. It also tells the car what it can hit. */
export class Scenery implements Ground {
  readonly root = new Group()
  readonly corners: Corner[]
  readonly road: Road
  private posts = new Map<number, Post[]>()
  private falling: { post: Post; object: Object3D; tip: number; soft: boolean }[] = []
  private objects = new Map<Post, { object: Object3D; soft: boolean }>()
  private signs: Sign[] = []
  /** What is lit up at night, besides the road ahead: a position, and how far its light reaches in `w`. */
  readonly lamps: Vector4[] = []
  /** How far across the road the road and its verges are drawn, points in metres to the left of the middle. */
  private across: number[]

  constructor(road: Road) {
    this.road = road; this.corners = findCorners(road)
    const { half, wall } = road.stage, side = [...road.stage.road.dust ? [0.55, 0.55, 0.95, 0.95, 1.9] : [half / 2], half, half, ...wall ? [half + 0.2, wall - 0.6, wall, wall + 0.5, wall + 1.4, wall + 2.6, wall + 5] : [0.7, 1.5, 2.5, 4.4, 6.9].map(o => half + o)]
    this.across = [...side.map(o => -o).reverse(), 0, ...side]
    this.land(); this.track(); this.notes(); this.gate(LINE); if (road.closed) this.bridge(); else this.gate(finish(road))
    dress(this)
  }
  groundAt(x: number, z: number, y: number) { return this.road.groundAt(x, z, y) }
  surfaceAt(x: number, z: number, y: number) { return this.road.surfaceAt(x, z, y) }
  wallAt(x: number, z: number, y: number) { return this.road.wallAt(x, z, y) }
  /** Frees the graphics memory, for when another stage takes over. */
  dispose() {
    this.root.traverse(o => { if (o instanceof Mesh) { o.geometry.dispose(); (o.material as Material).dispose(); if (o instanceof InstancedMesh) o.dispose() } })
    this.root.removeFromParent()
  }
  postsNear(x: number, z: number) { return this.posts.get(this.key(x, z)) ?? [] }

  private key(x: number, z: number) { return Math.floor(x / 8) * 65536 + Math.floor(z / 8) }
  light(x: number, y: number, z: number, reach: number) { this.lamps.push(new Vector4(x, y, z, reach)) }
  /** Filed under every square within reach of the car, so looking one up is a single step. */
  addPost(x: number, z: number, r: number, solid: boolean) {
    const post: Post = { x, z, r, solid, down: false, dx: 0, dz: 0 }, seen = new Set<number>()
    for (const a of [-3, 0, 3]) for (const b of [-3, 0, 3]) seen.add(this.key(x + a, z + b))
    for (const k of seen) { const list = this.posts.get(k); if (list) list.push(post); else this.posts.set(k, [post]) }
    return post
  }

  private land() {
    const { x0, z0, x1, z1 } = this.road.bounds, material = inkMaterial({ fill: GROUND[this.road.stage.place] }), size = GRID * CHUNK, reach = this.across.at(-1)!
    for (let cx = x0; cx < x1; cx += size) for (let cz = z0; cz < z1; cz += size) {
      const p = new Float32Array((CHUNK + 1) ** 2 * 3), index: number[] = []
      if (this.road.distance(cx + size / 2, cz + size / 2) > 300) continue
      for (let j = 0, k = 0; j <= CHUNK; j++) for (let i = 0; i <= CHUNK; i++, k += 3) {
        const x = cx + i * GRID, z = cz + j * GRID, near = this.road.near(x, z)
        p[k] = x; p[k + 1] = this.road.heightAt(x, z) - (near ? 0.9 * (1 - smooth(reach - 4, reach - 0.5, near.d)) : 0); p[k + 2] = z // tucked under the road, which has its own finer strip
        if (i < CHUNK && j < CHUNK) { const a = j * (CHUNK + 1) + i, b = a + CHUNK + 1; index.push(a, b, a + 1, a + 1, b, b + 1) }
      }
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(p, 3)); g.setIndex(index); g.computeVertexNormals()
      const m = new Mesh(g, material); m.receiveShadow = true; this.root.add(m)
    }
  }

  /**
   * The road with its verges, in 60 m lengths. Each edge and wheel rut is its own panel or object, so it gets drawn as a line.
   * A ramp has boarded sides, down to the land beside it, and a bridge has nothing beside it.
   */
  private track() {
    const { across, road, road: { stage, bridge, closed, length } } = this, edge = (stage.wall ?? 0) + 0.5, reach = across.at(-1)!, ruts = stage.road.dust > 0, fill = GROUND[stage.place]
    const verge = inkMaterial({ id: 1, fill }), surface = inkMaterial({ id: 2, fill: ruts ? undefined : COLOUR.tarmac }), rut = (o: number) => ruts && Math.abs(o) >= 0.55 && Math.abs(o) <= 0.95
    const run = 60, boards = inkMaterial({ fill: TIMBER })
    for (let from = closed ? 0 : -run; from < length + (closed ? 0 : run); from += run) for (const kind of bridge ? ['verge', 'road', 'boards'] as const : ['verge', 'road'] as const) {
      const p: number[] = [], ink: number[] = [], index: number[] = [], steps = closed ? Math.min(run, length - from) : run
      for (let i = 0; i <= steps; i++) {
        const s = from + i, a = road.at(s), over = closed ? 0 : s < 0 ? s : Math.max(0, s - length), raised = road.raised(s)
        for (const o of across) {
          const x = a.x + Math.cos(a.heading) * o + Math.sin(a.heading) * over, z = a.z - Math.sin(a.heading) * o + Math.cos(a.heading) * over
          p.push(x, road.heightAt(x, z, raised && Math.abs(o) > edge ? undefined : a.y) - (rut(o) ? 0.02 : 0) - smooth(reach - 2, reach, Math.abs(o)) * 0.06, z); ink.push(0, 0)
        }
      }
      for (let k = 0; k + 1 < across.length; k++) {
        const a = across[k], b = across[k + 1], middle = Math.abs((a + b) / 2), inRut = rut(middle), side = middle > edge && middle < edge + 0.9 // the strip beside the barrier
        if (a === b || (middle < stage.half) !== (kind === 'road')) continue
        for (let i = 0; i < steps; i++) {
          const raised = !!bridge && road.raised(from + i) && road.raised(from + i + 1)
          if (raised && middle > edge && road.gap(from + i + 0.5, bridge.over) < bridge.span || (kind === 'boards') !== (raised && side) && kind !== 'road') continue
          const q = i * across.length + k, r = q + across.length; index.push(q, q + 1, r, q + 1, r + 1, r)
        }
        if (inRut) for (let i = 0; i <= steps; i++) for (const c of [k, k + 1]) { const n = (i * across.length + c) * 2; ink[n] = 3; ink[n + 1] = 0.3 }
      }
      if (!index.length) continue
      let g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('ink', new BufferAttribute(new Float32Array(ink), 2)); g.setIndex(index)
      if (kind === 'boards') { g = g.toNonIndexed(); const a = g.attributes.ink; for (let i = 0; i < a.count; i++) a.setX(i, Math.floor(i / 6) % 2) } // upright boards, a metre wide
      g.computeVertexNormals()
      const m = new Mesh(g, { road: surface, verge, boards }[kind]); m.receiveShadow = true; this.root.add(m)
    }
  }

  instances(g: BufferGeometry, material: Material, places: Place[], shadow = true) {
    const o = new Object3D(), m = new InstancedMesh(g, material, places.length), tint = new Color()
    m.geometry = g.clone().setAttribute('inkEach', new InstancedBufferAttribute(new Float32Array(places.map((_, i) => 10 + i % 199)), 1))
    places.forEach((p, i) => { o.position.set(p.x, p.y, p.z); o.rotation.set(p.tilt ?? 0, p.turn, 0); o.scale.setScalar(p.size); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (p.tint) m.setColorAt(i, tint.set(p.tint)) })
    m.castShadow = shadow; m.receiveShadow = true; m.computeBoundingSphere(); this.root.add(m)
    return m
  }
  /** The gap that the bridge crosses: the edge of its deck, its underside, and the walls that hold it up. */
  private bridge() {
    const { road } = this, { over, under, span } = road.bridge!, edge = road.stage.wall! + 0.5, material = inkMaterial({ fill: TIMBER }), foot = road.at(under).y - 1.5, p: number[] = [], index: number[] = []
    this.light(road.at(under).x, foot + 5.6, road.at(under).z, 12)
    this.ribbon([[-edge, -0.03], [-edge, -0.65], [edge, -0.65], [edge, -0.03]], over - span, over + span, material)
    for (const s of [over - span, over + span]) for (const side of [-edge - 0.9, -edge, edge, edge + 0.9]) {
      const a = road.at(s, side), k = p.length / 3
      p.push(a.x, Math.abs(side) > edge ? road.heightAt(a.x, a.z) : a.y - 0.4, a.z, a.x, foot, a.z)
      if (side < edge + 0.9) index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setIndex(index); g.computeVertexNormals()
    const m = new Mesh(g, material); m.castShadow = m.receiveShadow = true; this.root.add(m)
  }

  /** Many copies of a few shapes, grouped by where they are, so that those out of sight aren't drawn. */
  scatter(shapes: BufferGeometry[], material: Material, places: Place[], shadow = true) {
    const groups = new Map<string, Place[]>()
    for (const p of places) { const key = `${Math.floor(p.x / 120)},${Math.floor(p.z / 120)},${p.shape ?? 0}`, list = groups.get(key); if (list) list.push(p); else groups.set(key, [p]) }
    for (const [key, list] of groups) this.instances(shapes[+key.split(',')[2]], material, list, shadow)
  }

  /** Pines, or other shapes a metre high, in clumps, thinning out up the hills. `free` can keep them off something. */
  trees(tries = 15000, free: (x: number, z: number) => boolean = () => true, shapes = [pine(1), pine(4), pine(8)], material = inkMaterial({ id: 0 }), tints?: string[]) {
    const r = random(5), { x0, z0, x1, z1 } = this.road.bounds, places: Place[] = []
    for (let n = 0; n < tries; n++) {
      const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), far = this.road.distance(x, z), pick = r(), size = 4.5 + r() * 5.5, turn = r() * 6, shape = Math.floor(r() * 3)
      if (far > 210 || pick < smooth(60, 230, far) * 0.75 || Math.sin(x * 0.043 + 1) + Math.cos(z * 0.037) + pick < -0.35) continue
      const near = this.road.near(x, z)
      if (near && near.d < this.road.stage.half + 3.7 + size * 0.12 || !free(x, z)) continue
      places.push({ x, y: this.road.heightAt(x, z) - 0.1, z, size, turn, shape, tint: tints?.[Math.floor(turn * 97) % tints.length] }); this.addPost(x, z, 0.12 + size * 0.024, true)
    }
    this.scatter(shapes, material, places)
  }

  pebbles() {
    const r = random(9), g = flat(new IcosahedronGeometry(1, 0)), material = inkMaterial({ tone: 0.5 }), { half } = this.road.stage
    for (let s = 0; s < this.road.length; s += 60) this.instances(g, material, Array.from({ length: 110 }, () => {
      const wide = r() < 0.55 ? half * (0.75 + r() * 0.7) : r() * 9, p = this.road.at(s + r() * 60, wide * (r() < 0.5 ? -1 : 1)), size = 0.022 + r() ** 2 * 0.07
      return { x: p.x, y: this.road.heightAt(p.x, p.z) + size * 0.4, z: p.z, size, turn: r() * 6, tilt: r() * 3 }
    }), false)
  }

  /** Flat paint on the road. Each patch is [from, to, left, right]: metres along it, and to the left of the middle. */
  paint(patches: number[][], material: Material) {
    const p: number[] = [], index: number[] = []
    for (const [from, to, left, right] of patches) for (let i = 0, n = Math.ceil((to - from) / 2); i <= n; i++) {
      const k = p.length / 3
      for (const side of [left, right]) { const a = this.road.at(from + (to - from) * i / n, side); p.push(a.x, this.road.heightAt(a.x, a.z, a.y) + 0.035, a.z) }
      if (i < n) index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setIndex(index); g.computeVertexNormals()
    const m = new Mesh(g, material); m.receiveShadow = true; this.root.add(m)
  }

  /** Something that runs along the road, like a barrier. The profile is [metres to the left, height above the road there]. */
  ribbon(profile: number[][], from: number, to: number, material: Material) {
    for (let start = from; start < to; start += 60) {
      const p: number[] = [], ink: number[] = [], index: number[] = [], end = Math.min(to, start + 60), n = Math.ceil((end - start) / 1.5)
      for (let k = 0; k + 1 < profile.length; k++) for (let i = 0; i <= n; i++) {
        const a = p.length / 3
        for (const [side, up] of [profile[k], profile[k + 1]]) { const q = this.road.at(start + (end - start) * i / n, side); p.push(q.x, q.y + up, q.z); ink.push(k, 0) }
        if (i < n) index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
      const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('ink', new BufferAttribute(new Float32Array(ink), 2)); g.setIndex(index); g.computeVertexNormals()
      const m = new Mesh(g, material); m.castShadow = m.receiveShadow = true; this.root.add(m)
    }
  }

  /** A sign for every corner on the outside of the bend, an arrow painted on the road before it, and bales on the way out. */
  private notes() {
    const { half, wall } = this.road.stage, beside = wall ? wall + 1.3 : half + 3.3, soft = wall ? wall - 0.7 : half + 2.1
    const wood = inkMaterial({ tone: 0.55 }), white = inkMaterial({ fill: COLOUR.white, glow: 0.5 }), straw = inkMaterial({ tone: 0.16 })
    for (const corner of this.corners) {
      const out = Math.sign(corner.turn), board = inkMaterial({ fill: COLOUR.red, glow: 0.5 }), paint = inkMaterial({ fill: COLOUR.red, glow: 0.5 })
      const s = corner.start + Math.min(6, corner.radius * 0.2), at = this.road.at(s, out * beside), sign = new Group(), size = 1.25
      const shape = new Shape(arrow(corner.turn, 0.3, 0.8)), art = new ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }); art.center()
      const panel = new Mesh(new BoxGeometry(1.9, 1.5, 0.07).translate(0, 1.75, 0), board), mark = new Mesh(art.rotateY(Math.PI).translate(0, 1.75, -0.055), white)
      for (const x of [-0.6, 0.6]) sign.add(new Mesh(new CylinderGeometry(0.04, 0.04, 1.3, 6).translate(x, 0.45, 0.06), wood))
      sign.add(panel, mark); sign.scale.setScalar(size)
      sign.position.set(at.x, this.road.heightAt(at.x, at.z), at.z); sign.rotation.y = at.heading - out * 0.12
      this.stand(sign, this.addPost(at.x, at.z, 0.8, false), false)
      this.signs.push({ corner, board, paint, pace: 'red' }); this.colour(this.signs.at(-1)!, call(corner, 200, 0))
      // Painted about where the braking starts
      const g = new ShapeGeometry(new Shape(arrow(clamp(corner.turn, -1.3, 1.3), 0.85, 3)), 1), p = g.attributes.position, a = this.road.at(Math.max(12, corner.start - 26))
      for (let i = 0; i < p.count; i++) {
        const side = -p.getX(i), along = p.getY(i) * 1.25, x = a.x + Math.cos(a.heading) * side + Math.sin(a.heading) * along, z = a.z - Math.sin(a.heading) * side + Math.cos(a.heading) * along
        p.setXYZ(i, x, this.road.heightAt(x, z, a.y) + 0.045, z)
      }
      g.computeVertexNormals()
      const m = new Mesh(g, paint); m.receiveShadow = true; this.root.add(m)
      if (corner.radius < 60) for (let k = 0; k < 3; k++) {
        const b = this.road.at((corner.start + corner.end) / 2 + k * 3.2, out * soft), bale = new Mesh(new CylinderGeometry(0.55, 0.55, 1.1, 18).rotateZ(Math.PI / 2).translate(0, 0.55, 0), straw)
        bale.position.set(b.x, this.road.heightAt(b.x, b.z), b.z); bale.rotation.y = b.heading + Math.PI / 2 + k * 0.2 - 0.2
        this.stand(bale, this.addPost(b.x, b.z, 0.6, false), true)
      }
    }
  }
  private stand(object: Object3D, post: Post, soft: boolean) {
    object.traverse(o => { o.castShadow = o.receiveShadow = true }); this.root.add(object); this.objects.set(post, { object, soft })
  }

  private gate(s: number) {
    const wood = inkMaterial({ tone: 0.6 }), cloth = inkMaterial({ fill: COLOUR.white, glow: 0.5 }), dark = inkMaterial({ tone: 1, line: 0.3 }), a = this.road.at(s), gate = new Group(), { half, wall } = this.road.stage, post = wall ? wall + 0.35 : half + 1.1, checks = Math.round(post * 2.85) * 2
    for (const x of [-post, post]) {
      const p = this.road.at(s, x); this.addPost(p.x, p.z, 0.14, true)
      gate.add(new Mesh(new CylinderGeometry(0.09, 0.11, 5.4, 8).translate(x, 2.2, 0), wood))
    }
    gate.add(new Mesh(new BoxGeometry(post * 2 + 0.2, 1, 0.08).translate(0, 4.3, 0), cloth))
    for (let i = 0; i < checks; i++) gate.add(new Mesh(new BoxGeometry(0.34, 0.3, 0.12).translate((i - (checks - 1) / 2) * 0.355, i % 2 ? 4.63 : 3.97, 0), dark)) // a checked border
    this.light(a.x, a.y + 3.6, a.z, 14)
    gate.position.set(a.x, a.y, a.z); gate.rotation.y = a.heading
    gate.traverse(o => { o.castShadow = true }); this.root.add(gate)
  }

  private colour(sign: Sign, pace: Pace) { sign.pace = pace; repaint(sign.board, COLOUR[pace]); repaint(sign.paint, COLOUR[pace]) }

  /** The colour of each sign follows how fast you are going. Returns the next corner and how far off it is. */
  update(s: number, speed: number, dt: number) {
    let next: { corner: Corner; distance: number; pace: Pace } | null = null
    const { closed, length } = this.road, end = finish(this.road)
    for (const sign of this.signs) {
      const { corner } = sign, lap = closed ? Math.max(0, Math.ceil((s - 5 - corner.end) / length)) * length : 0, distance = corner.start + lap - s // the next time round
      if (corner.end + lap < s - 5 || distance > 260 || corner.start + lap > end) continue
      if (distance > -2) { const pace = call(corner, distance, speed); if (pace !== sign.pace) this.colour(sign, pace) }
      if (s < corner.end + lap && (!next || distance < next.distance)) next = { corner, distance: Math.max(0, distance), pace: sign.pace }
    }
    this.falling = this.falling.filter(f => {
      f.tip = Math.min(1, f.tip + dt * 2.4)
      const { object, post, soft } = f, e = f.tip * f.tip
      if (soft) { // a bale rolls away
        const go = (1 - (1 - f.tip) ** 2) * 7, x = post.x + post.dx * go, z = post.z + post.dz * go
        object.position.set(x, this.road.heightAt(x, z) + Math.sin(f.tip * Math.PI) * 0.9, z); object.rotation.y += dt * 5 * (1 - f.tip)
      } else { object.rotation.order = 'YXZ'; const facing = Math.sin(object.rotation.y) * post.dx + Math.cos(object.rotation.y) * post.dz; object.rotation.x = Math.sign(facing || 1) * e * 1.5 }
      return f.tip < 1
    })
    return next
  }
  fell(posts: Post[]) {
    for (const post of posts) { const o = this.objects.get(post); if (o) this.falling.push({ post, ...o, tip: 0 }) }
  }
  /** Stands everything back up. */
  restore() {
    this.falling = []
    for (const [post, { object }] of this.objects) { post.down = false; object.position.set(post.x, this.road.heightAt(post.x, post.z), post.z); object.rotation.x = 0 }
  }
}

/** Tyre marks: two strips of pencil where the wheels have slid. */
export class Marks {
  readonly mesh: Mesh<BufferGeometry>
  private p: Float32Array
  private next = 0
  private last = new Map<number, { x: number; y: number; z: number; l: number[]; r: number[] }>()
  private count = 1400
  constructor() {
    const g = new BufferGeometry(), index: number[] = []
    this.p = new Float32Array(this.count * 12)
    for (let i = 0; i < this.count; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3)
    g.setAttribute('position', new BufferAttribute(this.p, 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(this.count * 12).map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(index)
    this.mesh = new Mesh(g, inkMaterial({ tone: 0.72, line: 0.3, id: 2 })); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true
  }
  add(wheel: number, on: boolean, at: Vector3, normal: Vector3) {
    if (!on) { this.last.delete(wheel); return }
    const x = at.x, y = at.y + 0.03, z = at.z, was = this.last.get(wheel)
    if (!was) { this.last.set(wheel, { x, y, z, l: [], r: [] }); return }
    const dx = x - was.x, dz = z - was.z, d = Math.hypot(dx, dz)
    if (d < 0.3) return
    if (d > 4) { this.last.delete(wheel); return }
    const w = 0.075, sx = dz / d * w, sz = -dx / d * w, dy = -(normal.x * sx + normal.z * sz) / normal.y, l = [x + sx, y + dy, z + sz], r = [x - sx, y - dy, z - sz]
    if (was.l.length) { this.p.set([...was.l, ...was.r, ...r, ...l], this.next * 12); this.next = (this.next + 1) % this.count; this.mesh.geometry.attributes.position.needsUpdate = true }
    this.last.set(wheel, { x, y, z, l, r })
  }
  clear() { this.p.fill(0); this.last.clear(); this.mesh.geometry.attributes.position.needsUpdate = true }
}

/** Dust, drawn as a tumble of white balls. */
export class Dust {
  readonly mesh: InstancedMesh
  private puffs = Array.from({ length: 150 }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 1, size: 0 }))
  private next = 0
  private o = new Object3D()
  constructor() {
    const g = new IcosahedronGeometry(1, 1).setAttribute('inkEach', new InstancedBufferAttribute(new Float32Array(this.puffs.map((_, i) => 60 + i)), 1))
    this.mesh = new InstancedMesh(g, inkMaterial({ moving: true, id: 0 }), this.puffs.length); this.mesh.frustumCulled = false
    this.o.scale.setScalar(0); this.o.updateMatrix(); this.puffs.forEach((_, i) => this.mesh.setMatrixAt(i, this.o.matrix))
  }
  puff(at: Vector3, vx: number, vy: number, vz: number, size: number, life = 0.9) {
    const r = Math.random
    Object.assign(this.puffs[this.next = (this.next + 1) % this.puffs.length], { x: at.x + (r() - 0.5) * 0.3, y: at.y + size * 0.3, z: at.z + (r() - 0.5) * 0.3, vx: vx + (r() - 0.5) * 1.4, vy: vy * (0.6 + r() * 0.8), vz: vz + (r() - 0.5) * 1.4, age: 0, life: life * (0.7 + r() * 0.6), size: size * (0.6 + r() * 0.8) })
  }
  /** Puffs shrink away near the camera, or one would fill the screen. */
  update(dt: number, eye?: Vector3) {
    const o = this.o
    this.puffs.forEach((p, i) => {
      p.age += dt; const slow = Math.exp(-2.2 * dt); p.vx *= slow; p.vz *= slow; p.vy = p.vy * slow - 0.4 * dt
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt
      const t = Math.min(1, p.age / p.life)
      if (t >= 1) p.size = 0
      o.position.set(p.x, p.y, p.z); o.rotation.set(i, i * 2 + p.age * 0.6, 0); o.scale.setScalar(p.size * Math.min(1, t * 5) ** 0.6 * (0.6 + t * 1.2) * (1 - smooth(0.6, 1, t)) * (eye ? smooth(1.2, 4.6, eye.distanceTo(o.position)) : 1)); o.updateMatrix(); this.mesh.setMatrixAt(i, o.matrix)
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

