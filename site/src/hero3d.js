// The hero's 3D scene: DevFlow's real screens floating beside the headline, stepping back like the bars of its
// logo and running off the stage's edge. They assemble on load, lean toward the pointer, and part as the page
// scrolls.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

// Front to back. Sizes in scene units; a 1440×900 screen is 1.6:1.
const SCREENS = [
  { src: '/images/popup-dark.webp', w: 1.9, h: 2.85, pos: [3.05, -1.55, 1.4] },
  { src: '/images/roadmap.webp', w: 6.4, h: 4.0, pos: [0, 0, 0] },
  { src: '/images/task-dark.webp', w: 6.4, h: 4.0, pos: [1.3, 1.25, -2.1] },
  { src: '/images/overview.webp', w: 6.4, h: 4.0, pos: [2.6, 2.5, -4.2] },
]
const BASE_ROT = new THREE.Euler(0.1, -0.52, 0.03)

export async function mountHero(host, { reduced }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping

  const scene = new THREE.Scene()
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100)
  // A cool light from below catches the screens' edges.
  const rim = new THREE.PointLight(0x6f9bff, 30, 30, 1.6)
  rim.position.set(-2, -5, 5)
  scene.add(rim)

  const loader = new THREE.TextureLoader()
  const maxAniso = renderer.capabilities.getMaxAnisotropy()
  const textures = await Promise.all(SCREENS.map((s) => loader.loadAsync(s.src)))
  for (const t of textures) {
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = maxAniso
    t.minFilter = THREE.LinearMipmapLinearFilter
  }

  const rig = new THREE.Group()
  rig.rotation.copy(BASE_ROT)
  scene.add(rig)

  const shadowTex = softShadow()
  const sheenTex = sheenTexture()
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: 0x15171c, metalness: 0.7, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.2 })

  const panels = SCREENS.map((s, i) => {
    const panel = new THREE.Group()
    const r = s.w < 3 ? 0.2 : 0.15
    const body = new THREE.Mesh(new RoundedBoxGeometry(s.w + 0.1, s.h + 0.1, 0.09, 5, r + 0.05), bodyMat)
    body.position.z = -0.05
    const screenMat = new THREE.MeshBasicMaterial({ map: textures[i], toneMapped: false, transparent: true })
    const screen = new THREE.Mesh(roundedRect(s.w, s.h, r), screenMat)
    screen.position.z = 0.002
    // A faint band of light across the glass that slides as the scene turns.
    const sheenMat = new THREE.MeshBasicMaterial({ map: sheenTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    const sheen = new THREE.Mesh(roundedRect(s.w, s.h, r), sheenMat)
    sheen.position.z = 0.004
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0, depthWrite: false })
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(s.w * 1.4, s.h * 1.5), shadowMat)
    shadow.position.set(0.2, -0.3, -0.7)
    panel.add(shadow, body, screen, sheen)
    panel.position.fromArray(s.pos)
    panel.userData = { home: new THREE.Vector3().fromArray(s.pos), screenMat, shadowMat, sheenMat, i }
    rig.add(panel)
    return panel
  })

  host.appendChild(renderer.domElement)
  host.classList.add('is-3d')

  // Fit the front screen and its steps to the canvas; the far ones may run off its right edge.
  const resize = () => {
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    const narrow = w < 700
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
    const fitW = narrow ? 10 : 8
    const fitH = narrow ? 7.6 : 9.6
    const dist = Math.max(fitH / 2 / half, fitW / 2 / (half * camera.aspect))
    const cx = narrow ? 0.9 : 1.1
    camera.position.set(cx, 0.55, dist)
    camera.lookAt(cx, 0.55, 0)
    camera.updateProjectionMatrix()
    if (!running) render(performance.now())
  }

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  if (!reduced) {
    addEventListener('pointermove', (e) => {
      pointer.tx = (e.clientX / innerWidth) * 2 - 1
      pointer.ty = (e.clientY / innerHeight) * 2 - 1
    }, { passive: true })
  }

  const t0 = performance.now()
  const easeOut = (t) => 1 - Math.pow(1 - t, 4)

  const render = (now) => {
    const t = (now - t0) / 1000
    pointer.x += (pointer.tx - pointer.x) * 0.045
    pointer.y += (pointer.ty - pointer.y) * 0.045
    const scroll = reduced ? 0 : Math.min(1, scrollY / innerHeight)
    rig.rotation.set(
      BASE_ROT.x + pointer.y * 0.06 + scroll * 0.25,
      BASE_ROT.y + pointer.x * 0.12 - scroll * 0.12,
      BASE_ROT.z,
    )
    rig.position.y = scroll * 1.4

    for (const p of panels) {
      const { home, screenMat, shadowMat, sheenMat, i } = p.userData
      // The back screens arrive first, the popup last.
      const k = reduced ? 1 : easeOut(Math.min(1, Math.max(0, (now - t0 - 150 - (SCREENS.length - 1 - i) * 140) / 1500)))
      const float = reduced ? 0 : Math.sin(t * 0.7 + i * 1.3) * 0.06
      const spread = 1 + scroll * 0.35
      p.position.set(home.x * spread, home.y * spread + float - (1 - k) * 2, home.z * spread - (1 - k) * 5)
      p.rotation.x = (1 - k) * 0.35
      screenMat.opacity = k
      screenMat.transparent = k < 1
      shadowMat.opacity = 0.55 * k
      sheenMat.opacity = 0.07 * k
    }
    sheenTex.offset.x = pointer.x * 0.25 + rig.rotation.y * 0.3
    renderer.render(scene, camera)
  }

  let running = false, visible = true, raf = 0
  const loop = (now) => { render(now); raf = requestAnimationFrame(loop) }
  const update = () => {
    const should = visible && !document.hidden && !reduced
    if (should && !running) { running = true; raf = requestAnimationFrame(loop) }
    if (!should && running) { running = false; cancelAnimationFrame(raf) }
  }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; update() }).observe(host)
  document.addEventListener('visibilitychange', update)
  new ResizeObserver(resize).observe(host)
  resize()
  update()
  if (reduced) render(performance.now())
}

// A rounded rectangle whose UVs run 0–1 across it, so a screenshot fills it edge to edge.
function roundedRect(w, h, r) {
  const s = new THREE.Shape()
  const x = -w / 2, y = -h / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r)
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y)
  const g = new THREE.ShapeGeometry(s, 10)
  const pos = g.attributes.position, uv = g.attributes.uv
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + w / 2) / w, (pos.getY(i) + h / 2) / h)
  return g
}

// A blurred rectangle: the alpha of a shadow, darkest in the middle and gone at the edges.
function softShadow() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  g.filter = 'blur(24px)'
  g.fillStyle = '#fff'
  g.fillRect(48, 48, 160, 160)
  return new THREE.CanvasTexture(c)
}

function sheenTexture() {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 8
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 512, 0)
  grad.addColorStop(0.4, 'rgba(255,255,255,0)')
  grad.addColorStop(0.5, 'rgba(255,255,255,1)')
  grad.addColorStop(0.62, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 512, 8)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  return t
}
