import {
  BufferAttribute, Color, DataTexture, DepthTexture, DoubleSide, FloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, NearestFilter,
  Matrix4, OrthographicCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderTarget,
} from 'three'
import type { BufferGeometry, Material, PerspectiveCamera, Texture, WebGLRenderer } from 'three'
import { random } from '../sim/maths'

export const COLOUR = { paper: '#f6f3ea', ink: '#1d1d1d', pencil: '#8d8a84', blue: '#8fb4d9', green: '#2e9e5b', yellow: '#e9b91c', orange: '#ee7a1d', red: '#d8322c', lamp: '#fff3c0', white: '#fdfbf4', tarmac: '#e2dfd5', glass: '#c3ccd1' }

/** Smooth noise in four channels, repeating every 64 texels. */
function noiseTexture() {
  const n = 64, r = random(7), data = new Uint8Array(n * n * 4).map(() => r() * 256), t = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType)
  t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  return t
}
const NOISE = noiseTexture()
const shared = { inkNoise: { value: NOISE }, inkPeriod: { value: 9 }, inkFar: { value: 150 }, inkDeep: { value: 0.942 }, inkNight: { value: 0 }, inkLamp: { value: new Color(COLOUR.lamp) }, inkGlass: { value: new Color(COLOUR.glass) } }
/** The most lamps that light the ground at once, besides the car's. */
const LAMPS = 8

export interface Look {
  /** Flat colour. Without one, it is bare paper. */
  fill?: string
  /** Shading that is always there, from 0 (paper) to 1 (black). */
  tone?: number
  /** Give the hatching the object's own space, for anything that moves, so the lines travel with it. */
  moving?: boolean
  /** Outline weight: 0 draws none. */
  line?: number
  map?: Texture
  /** Takes its colours from the geometry, for things painted in more than one. */
  painted?: boolean
  /** Separates objects that touch, so that a line is drawn between them. */
  id?: number
  /** At night, 1 shines like a lamp, and 0.5 shines back at the headlights, like a road sign. */
  glow?: number
}
let nextId = 1

/**
 * A surface to be drawn in ink. It writes three things for the drawing pass: hatching and outline weight, the flat colour,
 * and the direction it faces. three.js does the light and shadows, and their strength picks how dense the hatching is.
 * Geometry can add `ink`, two numbers per vertex: a panel, which gets a thinner line round it, and extra tone
 * (below 0 takes shade away, to keep lettering readable). In a painted geometry, anything the colour of a lamp shines at night,
 * and so does some of the glass: each panel of each copy is a window, with someone at home or not.
 */
export function inkMaterial({ fill, tone = 0, moving = false, line = 1, map, painted = false, id = nextId++, glow = 0 }: Look = {}) {
  const m = new MeshLambertMaterial({ color: fill ?? '#fff', side: DoubleSide, map: map ?? null, vertexColors: painted })
  const own = { inkId: { value: id }, inkTone: { value: tone }, inkLine: { value: line }, inkFilled: { value: fill || map || painted ? 1 : 0 }, inkGlow: { value: glow } }
  m.userData.ink = own
  m.customProgramCacheKey = () => moving ? 'moving' : 'still'
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, own)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 ink; attribute float inkEach; uniform float inkId; uniform vec3 inkLamp, inkGlass;
        varying vec3 vPlace, vFacing; varying vec3 vInk; varying float vDepth, vGlow;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 place = vec4(transformed, 1.); vec3 facing = objectNormal;
        #ifdef USE_INSTANCING
          place = instanceMatrix * place; facing = mat3(instanceMatrix) * facing;
        #endif
        ${moving ? '' : 'place = modelMatrix * place; facing = mat3(modelMatrix) * facing;'}
        vPlace = place.xyz; vFacing = facing; vInk = vec3(ink, inkId + inkEach); vDepth = -mvPosition.z; vGlow = 0.;
        #ifdef USE_COLOR
          vGlow = max(step(distance(color.rgb, inkLamp), .01), step(distance(color.rgb, inkGlass), .01) * step(.5, fract(sin(ink.x * 12.99 + inkEach * 78.23) * 43758.5)));
        #endif`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        layout(location = 1) out vec4 outFill; layout(location = 2) out vec4 outFacing;
        uniform sampler2D inkNoise; uniform float inkTone, inkLine, inkFilled, inkPeriod, inkFar, inkDeep, inkNight, inkGlow; uniform vec3 inkLamp;
        varying vec3 vPlace, vFacing; varying vec3 vInk; varying float vDepth, vGlow;
        // Pen strokes at a steady width on screen, but fixed to the surface. As it nears, new strokes grow between the old ones.
        float strokes(vec2 q, vec2 dx, vec2 dy, float angle, float px, float wide, float seed) {
          float c = cos(angle), s = sin(angle);
          vec2 across = vec2(-s, c), along = vec2(c, s);
          float fw = max(length(vec2(dot(dx, across), dot(dy, across))), 1e-5), level = log2(fw * px), low = floor(level), t = level - low, period = exp2(low);
          float u = dot(q, along) / period, v = dot(q, across) / period;
          v += (texture2D(inkNoise, vec2(u * .0021, v * .008 + seed)).r - .5) * .9;
          float i = floor(v), odd = mod(i, 2.), d = abs(fract(v) - .5) * period / fw, w = wide * mix(1., 1. - t, odd);
          float gap = smoothstep(.3, .42, texture2D(inkNoise, vec2(u * .0034 + i * .37, i * .213 + seed)).g);
          return (1. - smoothstep(w - .5, w + .5, d)) * step(.05, w) * gap;
        }`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 fillColour = diffuseColor.rgb; diffuseColor.rgb = vec3(1.);')
      .replace('#include <opaque_fragment>', `
        float lit = dot(reflectedLight.directDiffuse, vec3(.3333)); lit = lit / (lit + .55) * 1.55;
        float shade = max(clamp(1. - lit, 0., 1.) * inkDeep * (1. + min(0., vInk.y)), clamp(inkTone + vInk.y, 0., 1.)) * mix(1., .3, smoothstep(inkFar * .12, inkFar, vDepth));
        vec3 a = abs(normalize(vFacing)), ddx = dFdx(vPlace), ddy = dFdy(vPlace); vec2 q, dx, dy;
        if (a.y > max(a.x, a.z)) { q = vPlace.xz; dx = ddx.xz; dy = ddy.xz; } else if (a.x > a.z) { q = vPlace.zy; dx = ddx.zy; dy = ddy.zy; } else { q = vPlace.xy; dx = ddx.xy; dy = ddy.xy; }
        float turn = .8 + mod(vInk.x, 3.) * .13, p = inkPeriod, w = p * .085, h = 0.;
        h = strokes(q, dx, dy, turn, p, w, .1) * smoothstep(.26, .36, shade);
        h = max(h, strokes(q, dx, dy, turn + .55, p * .9, w * 1.1, .4) * smoothstep(.46, .56, shade));
        h = max(h, strokes(q, dx, dy, turn - 1.1, p * .7, w * 1.3, .7) * smoothstep(.7, .8, shade));
        h = max(h, smoothstep(.93, .99, shade));
        vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.);
        float glow = max(inkGlow, vGlow) * inkNight; h *= 1. - glow; fillColour = mix(fillColour, inkLamp, step(.9, vGlow * inkNight));
        gl_FragColor = vec4(h, fract(vInk.z * .61803) * .98 + .01, inkLine, inkFilled * (.6 + .4 * glow));
        outFill = vec4(pow(fillColour, vec3(1. / 2.2)), fract(vInk.x * .3819));
        outFacing = vec4(n * .5 + .5, 1.);`)
  }
  return m
}
/** Repaints a filled surface. */
export const repaint = (m: Material, colour: string) => (m as MeshLambertMaterial).color.set(colour)
/** Marks every vertex with a panel and extra tone. */
export function mark(g: BufferGeometry, panel: number, tone = 0) {
  const n = g.attributes.position.count, a = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) { a[i * 2] = panel; a[i * 2 + 1] = tone }
  return g.setAttribute('ink', new BufferAttribute(a, 2))
}

/** Draws the scene into those buffers, then draws lines from them: outlines, creases, paper and flat colour. */
export class Ink {
  /** 0 keeps every line still, for people who prefer less motion. */
  boil = 1
  private target = new WebGLRenderTarget(4, 4, { count: 3, minFilter: NearestFilter, magFilter: NearestFilter, depthTexture: new DepthTexture(4, 4, FloatType) })
  private page = new Scene()
  private lens = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private pass: ShaderMaterial
  private renderer: WebGLRenderer

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer
    this.target.textures.forEach(t => { t.generateMipmaps = false })
    const c = (hex: string) => ({ value: new Color(hex).convertLinearToSRGB() })
    this.pass = new ShaderMaterial({
      depthTest: false, depthWrite: false,
      uniforms: {
        A: { value: this.target.textures[0] }, B: { value: this.target.textures[1] }, C: { value: this.target.textures[2] }, Z: { value: this.target.depthTexture }, N: { value: NOISE },
        size: { value: new Vector2() }, scale: { value: 1 }, near: { value: 1 }, far: { value: 1 }, reach: { value: 150 }, frame: { value: 0 },
        paper: c(COLOUR.paper), ink: c(COLOUR.ink), pencil: c(COLOUR.pencil),
        night: shared.inkNight, unproject: { value: new Matrix4() }, beam: { value: new Vector3() }, aim: { value: new Vector3() }, lamps: { value: Array.from({ length: LAMPS }, () => new Vector4()) }, sky: { value: new Matrix4() },
      },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        uniform sampler2D A, B, C, Z, N; uniform vec2 size; uniform float scale, near, far, reach, frame, night; uniform vec3 paper, ink, pencil, beam, aim; uniform mat4 unproject, sky; uniform vec4 lamps[${LAMPS}];
        // One over the distance: it changes evenly across any flat surface, so a flat surface never makes an edge, however steep.
        float nearness(vec2 uv) { float z = texture2D(Z, uv).r; return z >= 1. ? 0. : (far - z * (far - near)) / (far * near); }
        vec4 noise(vec2 p) { return texture2D(N, p / 64.); }
        // x: outlines, y: creases and panels, z: how near the nearest thing at this edge is
        vec3 edges(vec2 uv, float wide) {
          vec2 px = wide / size; vec4 a = texture2D(A, uv), c = texture2D(C, uv); float z = nearness(uv), panel = texture2D(B, uv).a, most = z, outline = 0., crease = 0., weight = a.b;
          for (int i = 0; i < 4; i++) {
            float t = float(i) * .7854 + .39; vec2 o = vec2(cos(t), sin(t)) * px;
            float z1 = nearness(uv + o), z2 = nearness(uv - o); most = max(most, max(z1, z2));
            outline = max(outline, smoothstep(.035, .08, abs(z1 + z2 - 2. * z) / max(most, 1e-5)));
            for (int k = 0; k < 2; k++) {
              vec2 at = k == 0 ? uv + o : uv - o; vec4 b = texture2D(A, at), d = texture2D(C, at);
              weight = max(weight, b.b);
              outline = max(outline, step(.002, abs(a.g - b.g)) * d.a * c.a + abs(d.a - c.a));
              crease = max(crease, max(smoothstep(.35, .8, distance(c.xyz, d.xyz) * 2.), step(.02, abs(panel - texture2D(B, at).a))) * d.a * c.a);
            }
          }
          return vec3(outline * step(.5, weight), crease * step(.2, weight), most);
        }
        // How brightly the headlights and the lamps nearby light something. All in the camera's space.
        float light(vec3 at, vec3 facing) {
          vec3 to = at - beam; float far = length(to), c = dot(to, aim) / far;
          float l = max(smoothstep(.84, .95, c) * (1. - smoothstep(26., 72., far)), smoothstep(.25, .7, c) * (1. - smoothstep(6., 18., far))) * smoothstep(-.12, .0, -dot(facing, to) / far);
          for (int i = 0; i < ${LAMPS}; i++) { vec3 up = lamps[i].xyz - at; float d = length(up); l = max(l, (1. - smoothstep(.3, 1., d / max(lamps[i].w, .01))) * smoothstep(-.25, .1, dot(facing, up) / d)); }
          return l;
        }
        // The same drawing in the dark: pale lines on dark paper, only close by, and the day's picture wherever there is light.
        vec3 dark(vec3 day, vec2 q, vec2 p, float line, float nearest) {
          float z = texture2D(Z, q).r; vec4 at = unproject * vec4(vec3(q, z) * 2. - 1., 1.); at.xyz /= at.w;
          vec3 fill = texture2D(B, q).rgb; float d = length(at.xyz), kind = texture2D(A, q).a, seen = 1. - smoothstep(8., 60., d);
          vec3 col = vec3(.05, .062, .105);
          if (z >= 1.) { // stars, on a grid across the sky
            vec3 way = normalize((sky * vec4(at.xyz, 0.)).xyz); vec2 cell = way.xz / (way.y + .35) * 34., spot = fract(cell) - .5; vec4 r = texture2D(N, (floor(cell) + .5) / 64.);
            col = mix(vec3(.12, .15, .25), vec3(.07, .09, .16), smoothstep(0., .5, way.y)) + step(.8, r.r) * (1. - smoothstep(.03, .09 * r.g + .04, length(spot - (r.ba - .5) * .7))) * .6 * smoothstep(.02, .2, way.y);
          } else if (kind > .5) col = mix(col, fill * (kind > .63 ? vec3(.5, .5, .6) : vec3(.2, .24, .36)), .35 + .65 * seen);
          col = mix(col, vec3(.6, .67, .82), line * mix(.0, .75, 1. - smoothstep(6., 70., 1. / max(nearest, 1e-5))));
          if (z >= 1.) return col;
          float l = light(at.xyz, texture2D(C, q).xyz * 2. - 1.), pen = abs(fract(dot(p, vec2(.075, .1)) + (noise(p * .02).r - .5) * 1.4) - .5) * 2.;
          col = mix(col, day * vec3(1., .985, .9), smoothstep(-.12, .12, l - mix(.12, .8, pen))); // the light fades out in strokes
          float shine = kind > .95 ? 1. : kind > .7 ? (1. - smoothstep(80., 140., d)) * smoothstep(.2, .6, dot(normalize(at.xyz - beam), aim)) : 0.;
          return mix(col, mix(fill, ink, line * .9), shine);
        }
        void main() {
          vec2 p = gl_FragCoord.xy / scale, uv = gl_FragCoord.xy / size, shift = vec2(frame * 17.3, frame * 9.1);
          vec4 slow = noise(p * .014 + shift), quick = noise(p * .1 + shift);
          vec2 hand = (slow.rg - .5) * 5. + (quick.rg - .5) * 1.7, stray = (slow.ba - .5) * 9.;
          vec2 q = uv + hand * scale / size;
          float d = 1. / max(nearness(q), 1e-5), close = 1. - smoothstep(reach * .1, reach, d);
          vec3 e = edges(q, scale * mix(.5, 1.05, 1. - smoothstep(2., reach * .35, d)));
          vec3 e2 = edges(uv + stray * scale / size, scale * .35);
          float nearest = 1. - smoothstep(reach * .1, reach, 1. / max(e.z, 1e-5)), press = .62 + .75 * noise(p * .02 + 11.).r;
          vec4 grain = noise(p * .8), fibre = noise(p * .31 + 31.);
          vec3 col = paper * (1. + (grain.r - .5) * .05 + (fibre.g - .5) * .045 + (noise(p * .008).b - .5) * .04);
          vec4 s = texture2D(A, q); vec2 off = uv + (stray * .35 + vec2(1.6, -1.2)) * scale / size;
          if (texture2D(A, off).a > .5) col = mix(col, texture2D(B, off).rgb, .95 - .16 * grain.r); // printed a little out of register
          vec3 pen = mix(pencil, ink, smoothstep(.05, .6, nearest)), hatching = mix(pencil, ink, smoothstep(.05, .6, close));
          col = mix(col, hatching, s.r * .8);
          col = mix(col, pencil, max(e2.x * .5, e2.y * .16) * .6);
          float line = clamp(max(e.x, e.y * .74) * smoothstep(.25, .7, press + nearest * .5), 0., 1.);
          col = mix(col, pen, line * mix(.62, .97, nearest));
          if (night > .5) col = dark(col, q, p, line, e.z);
          gl_FragColor = vec4(col, 1.);
        }`,
    })
    const sheet = new Mesh(new PlaneGeometry(2, 2), this.pass)
    sheet.frustumCulled = false
    this.page.add(sheet)
  }

  /** Width and height in CSS pixels. */
  resize(width: number, height: number, ratio: number) {
    this.renderer.setPixelRatio(ratio); this.renderer.setSize(width, height, false)
    const s = this.renderer.getDrawingBufferSize(this.pass.uniforms.size.value as Vector2)
    this.target.setSize(s.x, s.y)
    // Pens don't get thinner on a small screen, but there is less room for strokes.
    const pen = Math.max(0.8, Math.min(1.15, Math.min(width, height) / 720)) * ratio
    this.pass.uniforms.scale.value = pen; shared.inkPeriod.value = 8 * pen
  }

  /** How dark full shadow is, up to 1. Below 0.7 it has two layers of hatching, not three. */
  set shadow(depth: number) { shared.inkDeep.value = depth }

  /** By night only what is lit shows. */
  get night() { return shared.inkNight.value > 0 }
  set night(on: boolean) { shared.inkNight.value = +on }
  /** The headlights, where they point, and the lamps that matter most: a position, and how far each one reaches in `w`. */
  light(camera: PerspectiveCamera, from: Vector3, way: Vector3, lamps: readonly Vector4[]) {
    const u = this.pass.uniforms, view = camera.matrixWorldInverse, v = new Vector3()
    camera.updateMatrixWorld()
    u.beam.value.copy(from).applyMatrix4(view); u.aim.value.copy(way).transformDirection(view)
    u.unproject.value.copy(camera.projectionMatrixInverse); u.sky.value.copy(camera.matrixWorld)
    for (let i = 0; i < LAMPS; i++) { const l = lamps[i]; if (l) { v.set(l.x, l.y, l.z).applyMatrix4(view); u.lamps.value[i].set(v.x, v.y, v.z, l.w) } else u.lamps.value[i].set(0, 0, 0, 0) }
  }

  render(scene: Scene, camera: PerspectiveCamera, time: number) {
    const r = this.renderer, u = this.pass.uniforms
    u.near.value = camera.near; u.far.value = camera.far; u.reach.value = shared.inkFar.value
    u.frame.value = this.boil ? Math.floor(time * 8) % 64 : 0
    r.setRenderTarget(this.target); r.setClearColor(0, 0); r.clear(); r.render(scene, camera)
    r.setRenderTarget(null); r.render(this.page, this.lens)
  }
}
