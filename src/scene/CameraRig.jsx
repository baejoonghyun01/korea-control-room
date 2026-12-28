import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { lonLat, px, pn } from '../geo.js'
import { CITY_BOX } from '../regions.js'

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches

const [W, S, E, N] = CITY_BOX
const MAP = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }, ORBIT = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
const UP = new THREE.Vector3(0, 1, 0), move = new THREE.Vector3(), off = new THREE.Vector3(), sph = new THREE.Spherical()

// 눌린 방향키를 추적한다. 영상 플레이어와 입력창에서는 원래 동작을 살린다
function useArrows(on) {
  const keys = useRef({ set: new Set(), shift: false })
  useEffect(() => {
    const k = keys.current
    if (!on) return
    const down = (e) => {
      k.shift = e.shiftKey
      if (!e.key.startsWith('Arrow') || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('video, input:not([type=checkbox]), textarea')) return
      e.preventDefault(); k.set.add(e.key)
    }
    const up = (e) => { k.shift = e.shiftKey; k.set.delete(e.key) }
    const clear = () => k.set.clear()
    addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', clear)
    return () => { clear(); removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', clear) }
  }, [on])
  return keys
}

// view = { target:[x,y,z], dist, polar, az, ms, key }. key가 바뀔 때마다 비행한다
// pose.current()는 지금 시점을 view 형태로 돌려준다 (비행 중이면 도착할 시점)
export default function CameraRig({ view, city, terrain, pose }) {
  const ref = useRef(), fly = useRef(null), vel = useRef([0, 0])
  const keys = useArrows(city)
  const { camera, scene, size, gl } = useThree()
  // 세로로 긴 화면에서는 가로 폭이 들어오도록 더 물러난다
  const fit = Math.max(1, (city ? 0.8 : 1.45) / (size.width / size.height))

  useEffect(() => {
    const c = ref.current, s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(c.target))
    let az = s.theta; while (az - view.az > Math.PI) az -= 2 * Math.PI; while (view.az - az > Math.PI) az += 2 * Math.PI
    fly.current = { t: 0, ms: calm ? 1 : view.ms ?? 2600, from: { d: s.radius, p: s.phi, az, tg: c.target.clone() }, to: { d: view.dist * (view.exact ? 1 : fit), p: view.polar, az: view.az, tg: new THREE.Vector3(...view.target) } }
    c.enabled = false
  }, [view.key])

  pose.current = () => {
    const c = ref.current, f = fly.current?.to, s = new THREE.Spherical().setFromVector3(off.copy(camera.position).sub(c.target))
    return f ? { target: f.tg.toArray(), dist: f.d, polar: f.p, az: f.az, exact: true } : { target: c.target.toArray(), dist: s.radius, polar: s.phi, az: s.theta, exact: true }
  }

  // 비행 중 사용자가 조작하면 즉시 멈추고 조작권을 넘긴다 (허용 거리 안에 들어온 뒤부터)
  const [near, far] = city ? [0.15, 180] : [60, 1100]
  const release = () => {
    const c = ref.current, d = camera.position.distanceTo(c.target)
    if (fly.current && d >= near && d <= far * fit) { fly.current = null; c.enabled = true }
  }
  useEffect(() => {
    const el = gl.domElement, o = { capture: true, passive: true }, host = el.parentElement
    host.addEventListener('pointerdown', release, o); host.addEventListener('wheel', release, o)
    return () => { host.removeEventListener('pointerdown', release, o); host.removeEventListener('wheel', release, o) }
  })

  useFrame((_, dt) => {
    if (city && keys.current.set.size) release()
    const c = ref.current, f = fly.current
    if (f) {
      f.t = Math.min(1, f.t + Math.min(dt, 0.3) * 1000 / f.ms)
      const k = ease(f.t), { from: a, to: b } = f
      const d = Math.exp(THREE.MathUtils.lerp(Math.log(a.d), Math.log(b.d), k)) // 로그 줌: 체감 속도가 일정
      const kt = Math.abs(a.d - b.d) > 1 ? (a.d - d) / (a.d - b.d) : k // 줌 비율에 맞춰 목표점 이동
      c.target.lerpVectors(a.tg, b.tg, kt)
      camera.position.setFromSphericalCoords(d, THREE.MathUtils.lerp(a.p, b.p, k), THREE.MathUtils.lerp(a.az, b.az, k)).add(c.target)
      if (f.t >= 1) { fly.current = null; c.enabled = true }
    }
    const { set, shift } = keys.current, v = vel.current, s = Math.min(dt, 0.05), k = 1 - Math.exp(-s * 10)
    const ax = !f && (set.has('ArrowRight') - set.has('ArrowLeft')), ay = !f && (set.has('ArrowUp') - set.has('ArrowDown'))
    if (city && !f) {
      // 이동(방향키)은 부드럽게 가감속, 회전(Shift+방향키)은 바로 적용
      v[0] += ((shift ? 0 : ax) - v[0]) * k; v[1] += ((shift ? 0 : ay) - v[1]) * k
      off.copy(camera.position).sub(c.target)
      if (shift && (ax || ay)) {
        sph.setFromVector3(off); sph.theta -= ax * s * 1.3; sph.phi = THREE.MathUtils.clamp(sph.phi - ay * s * 0.9, 0.05, 1.45)
        camera.position.copy(c.target).add(off.setFromSpherical(sph))
      }
      if (Math.hypot(...v) > 0.002) { // 화면이 바라보는 방향 기준, 멀리서 볼수록 빠르게
        move.set(v[0], 0, -v[1]).applyAxisAngle(UP, Math.atan2(off.x, off.z)).multiplyScalar(off.length() * 0.7 * s)
        const x = c.target.x + move.x, z = c.target.z + move.z
        const y = terrain ? THREE.MathUtils.lerp(c.target.y, terrain.y(...lonLat(x, z)), k * 0.4) : c.target.y
        move.set(x, y, z).sub(c.target); c.target.add(move); camera.position.add(move)
      }
      // 드래그, 방향키, 휠 어느 쪽이든 대구 범위를 벗어나면 카메라째 되돌린다
      move.set(THREE.MathUtils.clamp(c.target.x, px(W), px(E)) - c.target.x, 0, THREE.MathUtils.clamp(c.target.z, -pn(N), -pn(S)) - c.target.z)
      c.target.add(move); camera.position.add(move)
      if (terrain) { // 산을 뚫고 들어가지 않게 지면 위로 유지
        const low = terrain.y(...lonLat(camera.position.x, camera.position.z)) + 0.12 - camera.position.y
        if (low > 0) { camera.position.y += low; c.target.y += low }
      }
    } else v.fill(0)
    const d = camera.position.distanceTo(c.target)
    camera.near = 0.001; camera.far = d * 12 + 400; camera.updateProjectionMatrix()
    camera.lookAt(c.target)
    scene.fog.near = d * 1.7; scene.fog.far = d * 6
  }, -1)

  return <OrbitControls ref={ref} makeDefault enableDamping dampingFactor={0.12} maxPolarAngle={1.45} mouseButtons={city ? MAP : ORBIT} screenSpacePanning={!city} minDistance={near} maxDistance={far * fit} zoomToCursor />
}
