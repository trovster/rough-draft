import {
  BufferAttribute, Color, DataTexture, DepthTexture, DoubleSide, FloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshLambertMaterial, NearestFilter,
  OrthographicCamera, PlaneGeometry, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, Vector2, WebGLRenderTarget,
} from 'three'
import type { BufferGeometry, Material, PerspectiveCamera, Texture, WebGLRenderer } from 'three'
import { random } from '../sim/maths'

export const COLOUR = { paper: '#f6f3ea', ink: '#1d1d1d', pencil: '#8d8a84', blue: '#8fb4d9', green: '#2e9e5b', yellow: '#e9b91c', orange: '#ee7a1d', red: '#d8322c', lamp: '#fff3c0', white: '#fdfbf4', tarmac: '#e2dfd5' }

/** Smooth noise in four channels, repeating every 64 texels. */
function noiseTexture() {
  const n = 64, r = random(7), data = new Uint8Array(n * n * 4).map(() => r() * 256), t = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType)
  t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  return t
}
const NOISE = noiseTexture()
const shared = { inkNoise: { value: NOISE }, inkPeriod: { value: 9 }, inkFar: { value: 150 }, inkDeep: { value: 0.942 } }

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
}
let nextId = 1

/**
 * A surface to be drawn in ink. It writes three things for the drawing pass: hatching and outline weight, the flat colour,
 * and the direction it faces. three.js does the light and shadows, and their strength picks how dense the hatching is.
 * Geometry can add `ink`, two numbers per vertex: a panel, which gets a thinner line round it, and extra tone
 * (below 0 takes shade away, to keep lettering readable).
 */
export function inkMaterial({ fill, tone = 0, moving = false, line = 1, map, painted = false, id = nextId++ }: Look = {}) {
  const m = new MeshLambertMaterial({ color: fill ?? '#fff', side: DoubleSide, map: map ?? null, vertexColors: painted })
  const own = { inkId: { value: id }, inkTone: { value: tone }, inkLine: { value: line }, inkFilled: { value: fill || map || painted ? 1 : 0 } }
  m.userData.ink = own
  m.customProgramCacheKey = () => moving ? 'moving' : 'still'
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, shared, own)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 ink; attribute float inkEach; uniform float inkId;
        varying vec3 vPlace, vFacing; varying vec3 vInk; varying float vDepth;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 place = vec4(transformed, 1.); vec3 facing = objectNormal;
        #ifdef USE_INSTANCING
          place = instanceMatrix * place; facing = mat3(instanceMatrix) * facing;
        #endif
        ${moving ? '' : 'place = modelMatrix * place; facing = mat3(modelMatrix) * facing;'}
        vPlace = place.xyz; vFacing = facing; vInk = vec3(ink, inkId + inkEach); vDepth = -mvPosition.z;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        layout(location = 1) out vec4 outFill; layout(location = 2) out vec4 outFacing;
        uniform sampler2D inkNoise; uniform float inkTone, inkLine, inkFilled, inkPeriod, inkFar, inkDeep;
        varying vec3 vPlace, vFacing; varying vec3 vInk; varying float vDepth;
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
        gl_FragColor = vec4(h, fract(vInk.z * .61803) * .98 + .01, inkLine, inkFilled);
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
      },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `
        uniform sampler2D A, B, C, Z, N; uniform vec2 size; uniform float scale, near, far, reach, frame; uniform vec3 paper, ink, pencil;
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
          col = mix(col, pen, clamp(max(e.x, e.y * .74) * smoothstep(.25, .7, press + nearest * .5), 0., 1.) * mix(.62, .97, nearest));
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

  render(scene: Scene, camera: PerspectiveCamera, time: number) {
    const r = this.renderer, u = this.pass.uniforms
    u.near.value = camera.near; u.far.value = camera.far; u.reach.value = shared.inkFar.value
    u.frame.value = this.boil ? Math.floor(time * 8) % 64 : 0
    r.setRenderTarget(this.target); r.setClearColor(0, 0); r.clear(); r.render(scene, camera)
    r.setRenderTarget(null); r.render(this.page, this.lens)
  }
}
