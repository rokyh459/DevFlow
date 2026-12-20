// DevFlow's logo in 3D, the centrepiece of the hero: the dark tile and its three bars, the blue one (the work
// moving now) glowing and stepping forward and back. Lit from behind so its edges stand off the dark, it turns
// toward the pointer.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

export function mountLogo(host, { reduced }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping

  const scene = new THREE.Scene()
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.55
  // A long lens, so the tile keeps its square shape as it turns.
  const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 80)
  camera.position.set(0, 0, 23)

  // A soft key from the upper left, and two cool lights from behind for the halo on the rounded edges.
  const key = new THREE.DirectionalLight(0xffffff, 1.1)
  key.position.set(-5, 6, 8)
  const backL = new THREE.DirectionalLight(0x7fa8ff, 2.6)
  backL.position.set(-4, 5, -6)
  const backR = new THREE.DirectionalLight(0x5b8cff, 2)
  backR.position.set(5, -2, -6)
  scene.add(key, backL, backR)

  const logo = new THREE.Group()
  scene.add(logo)

  // The logo's 128-unit drawing, in scene units of 20 to one, each shape extruded with a soft bevel: a satin
  // black tile with its 28-unit corners, and three flat bars with round ends standing off its face.
  const slab = (w, h, r, depth, bevel) => {
    const shape = new THREE.Shape()
    const x = -w / 2, y = -h / 2
    // Only arcs: each draws the straight side to its start, so no point is doubled (that dents the bevel).
    shape.absarc(x + w - r, y + r, r, -Math.PI / 2, 0)
    shape.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2)
    shape.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI)
    shape.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false)
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 8, curveSegments: 32 })
    g.translate(0, 0, -depth / 2)
    return g
  }
  const tile = new THREE.Mesh(
    slab(6.1, 6.1, 1.25, 0.7, 0.16),
    new THREE.MeshPhysicalMaterial({ color: 0x141518, metalness: 0.35, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.35, sheen: 0.4, sheenColor: 0x5b7bb8, sheenRoughness: 0.6 }),
  )
  const white = new THREE.MeshPhysicalMaterial({ color: 0xf1f3f7, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.35 })
  const blue = new THREE.MeshPhysicalMaterial({ color: 0x4a90e8, roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.4, emissive: 0x3478e8, emissiveIntensity: 0.9 })
  const barGeo = slab(2.1, 0.6, 0.3, 0.14, 0.05)
  const FACE = 0.6
  const bars = [[-0.7, 1.15, white], [0, 0, white], [0.7, -1.15, blue]].map(([x, y, m]) => {
    const bar = new THREE.Mesh(barGeo, m)
    bar.position.set(x, y, FACE)
    logo.add(bar)
    return bar
  })
  // The blue bar lights the face around it, like a lamp: the work moving now.
  const glow = new THREE.PointLight(0x4a90e8, 3.5, 4.5, 1.4)
  glow.position.set(0.7, -1.5, 2)
  logo.add(tile, glow)

  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  if (!reduced) {
    addEventListener('pointermove', (e) => {
      const r = host.getBoundingClientRect()
      pointer.tx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (innerWidth / 2)))
      pointer.ty = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (innerHeight / 2)))
    }, { passive: true })
  }

  const resize = () => {
    const s = host.clientWidth
    renderer.setSize(s, s, false)
  }
  host.appendChild(renderer.domElement)

  const t0 = performance.now()
  const render = (now) => {
    const t = (now - t0) / 1000
    pointer.x += (pointer.tx - pointer.x) * 0.06
    pointer.y += (pointer.ty - pointer.y) * 0.06
    // It arrives turning in from the side, then floats.
    const intro = reduced ? 1 : 1 - Math.pow(1 - Math.min(1, t / 1.6), 3)
    logo.rotation.y = -0.38 + (1 - intro) * -1.1 + (reduced ? 0 : Math.sin(t * 0.5) * 0.14) + pointer.x * 0.4
    logo.rotation.x = 0.18 + pointer.y * 0.28
    logo.position.y = (reduced ? 0 : Math.sin(t * 0.9) * 0.12) - (1 - intro) * 0.8
    logo.scale.setScalar(0.86 + intro * 0.14)
    // Every 3.2 s the blue bar steps forward and settles back: the work moving.
    const phase = (t % 3.2) / 3.2
    const step = reduced ? 0.5 : phase < 0.5 ? Math.sin((phase / 0.5) * Math.PI) : 0
    bars[2].position.z = FACE + step * 0.7
    bars[2].position.x = 0.7 + step * 0.2
    glow.position.set(bars[2].position.x, -1.5, 2 + step * 0.7)
    glow.intensity = 3.5 + step * 3
    renderer.render(scene, camera)
  }

  let running = false, visible = false, raf = 0
  const loop = (now) => { render(now); raf = requestAnimationFrame(loop) }
  const update = () => {
    const should = visible && !document.hidden && !reduced
    if (should && !running) { running = true; raf = requestAnimationFrame(loop) }
    if (!should && running) { running = false; cancelAnimationFrame(raf) }
  }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; update() }).observe(host)
  document.addEventListener('visibilitychange', update)
  new ResizeObserver(() => { resize(); if (!running) render(performance.now()) }).observe(host)
  resize()
  render(performance.now())
}
