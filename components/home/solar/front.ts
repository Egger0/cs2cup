import * as T from 'three'
import { WebGPURenderer } from 'three/webgpu'
import type { Backend } from './hardware'

const SILVER = new T.Color('#c9d4d8')
const GOLD = new T.Color('#d4ab5c')
const metal = (color: string, roughness = 0.3) =>
  new T.MeshStandardMaterial({
    color,
    metalness: 0.72,
    roughness,
    emissive: color,
    emissiveIntensity: 0.08,
  })

function trophy(material: T.Material) {
  const cup = new T.Group()
  const profile = [
    [0, 0],
    [0.55, 0],
    [0.55, 0.09],
    [0.22, 0.16],
    [0.1, 0.22],
    [0.1, 0.5],
    [0.2, 0.58],
    [0.52, 0.74],
    [0.62, 1],
    [0.65, 1.08],
    [0.58, 1.08],
    [0.5, 0.8],
    [0.14, 0.66],
    [0, 0.64],
  ].map(([x, y]) => new T.Vector2(x, y))
  cup.add(new T.Mesh(new T.LatheGeometry(profile, 48), material))
  for (const side of [-1, 1]) {
    const handle = new T.Mesh(new T.TorusGeometry(0.2, 0.045, 12, 32, Math.PI), material)
    handle.position.set(side * 0.58, 0.84, 0)
    handle.rotation.z = (side * -Math.PI) / 2
    cup.add(handle)
  }
  cup.children.forEach(child => (child.position.y -= 0.55))
  return cup
}
export async function startFront(host: HTMLElement, backend: Backend, signal: AbortSignal) {
  const renderer = new WebGPURenderer({
    antialias: true,
    alpha: true,
    forceWebGL: backend === 'webgl',
  })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.setClearColor('#000000', 0)
  await renderer.init()
  if (signal.aborted) {
    renderer.dispose()
    return null
  }
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(28, 1, 0.1, 60)
  camera.position.set(0, 0, 10)
  const key = new T.DirectionalLight('#ffffff', 2.6)
  key.position.set(-3, 4, 6)
  const rim = new T.DirectionalLight('#9bcaeb', 1.8)
  rim.position.set(4, -1, -3)
  scene.add(new T.HemisphereLight('#dfe9ff', '#0c1014', 1.6), key, rim)
  const tint = metal('#c9d4d8', 0.26)
  const companion = trophy(tint)
  scene.add(companion)
  if (backend === 'webgpu') await renderer.compileAsync(scene, camera).catch(() => {})
  if (signal.aborted) {
    renderer.dispose()
    return null
  }
  const canvas = renderer.domElement
  canvas.setAttribute('aria-hidden', 'true')
  host.append(canvas)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const animated = () =>
    !reduced.matches && document.documentElement.dataset.homeEffects !== 'paused'
  const root = document.documentElement
  const colorTarget = SILVER.clone()
  let spin = 0
  let spinTarget = 0
  let tilt = 0
  let tiltTarget = 0
  let route = 0
  let inRoute = false
  let presence = 0
  let drop = 1
  let frame = 0
  let scrollFrame = 0
  let last = performance.now()
  let lastScroll = window.scrollY
  let half = 1
  let aspect = 1
  let unit = 1
  const read = () => {
    scrollFrame = 0
    const y = window.scrollY
    spinTarget = y * 0.0042
    tiltTarget = T.MathUtils.clamp((y - lastScroll) * 0.012, -0.5, 0.5)
    lastScroll = y
    const section = document.getElementById('route')
    const box = section?.getBoundingClientRect()
    const middle = window.innerHeight / 2
    inRoute = Boolean(box && box.top <= middle && box.bottom > middle)
    route = box
      ? T.MathUtils.clamp(-box.top / Math.max(1, box.height - window.innerHeight), 0, 1)
      : 0
    colorTarget.lerpColors(SILVER, GOLD, T.MathUtils.smoothstep(route, 0.55, 0.95))
    invalidate()
  }
  const schedule = () => {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(read)
  }
  const draw = (now: number) => {
    frame = 0
    if (document.hidden) return
    const moving = animated()
    const dt = Math.min((now - last) / 1000, 0.05)
    last = now
    const ease = moving ? 1 - Math.exp(-6 * dt) : 1
    const shown = inRoute ? 1 : 0
    presence += (shown - presence) * (moving ? 1 - Math.exp(-4 * dt) : 1)
    drop += (1 - shown - drop) * (moving ? 1 - Math.exp(-2.6 * dt) : 1)
    spin += ((moving ? spinTarget : 0.6) - spin) * ease
    tilt += ((moving ? tiltTarget : 0) - tilt) * ease
    tiltTarget *= moving ? Math.exp(-5 * dt) : 0
    tint.color.lerp(colorTarget, ease)
    tint.emissive.copy(tint.color)
    const size = (window.innerWidth < 700 ? 50 : 64) * unit
    companion.scale.setScalar((size / 1.1) * presence)
    companion.position.set(
      half * aspect - (window.innerWidth < 700 ? 44 : 64) * unit,
      -half + 150 * unit + drop * drop * half * 1.6,
      0,
    )
    companion.rotation.set(0.28 + tilt, spin, tilt * 0.4)
    renderer.render(scene, camera)
    const settled =
      Math.abs(spinTarget - spin) < 1e-3 &&
      Math.abs(tilt) < 1e-3 &&
      Math.abs(presence - shown) < 1e-3 &&
      Math.abs(drop - (1 - shown)) < 1e-3 &&
      Math.abs(tint.color.r - colorTarget.r) +
        Math.abs(tint.color.g - colorTarget.g) +
        Math.abs(tint.color.b - colorTarget.b) <
        3e-3
    if (moving && !settled) frame = requestAnimationFrame(draw)
  }
  function invalidate() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw)
  }
  const resize = () => {
    aspect = window.innerWidth / window.innerHeight
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    half = 10 * Math.tan(T.MathUtils.degToRad(camera.fov / 2))
    unit = (half * 2) / window.innerHeight
    renderer.setPixelRatio(
      Math.max(
        1,
        Math.min(
          devicePixelRatio,
          1.5,
          Math.sqrt(2.2e6 / Math.max(1, window.innerWidth * window.innerHeight)),
        ),
      ),
    )
    renderer.setSize(window.innerWidth, window.innerHeight)
    read()
  }
  const observer = new MutationObserver(invalidate)
  observer.observe(root, {
    attributes: true,
    attributeFilter: ['data-home-effects'],
  })
  window.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('resize', resize)
  document.addEventListener('visibilitychange', invalidate)
  reduced.addEventListener('change', invalidate)
  resize()
  return {
    destroy() {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(scrollFrame)
      observer.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', invalidate)
      reduced.removeEventListener('change', invalidate)
      scene.traverse(object => {
        if (object instanceof T.Mesh) {
          object.geometry.dispose()
          ;(object.material as T.Material).dispose()
        }
      })
      renderer.dispose()
      canvas.remove()
    },
  }
}
