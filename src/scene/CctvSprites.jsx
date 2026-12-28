import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

const SIZE = 26 // 화면에서의 크기(px). 거리와 상관없이 같다
function icon(on) { // 노란 테두리 카메라
  const c = document.createElement('canvas'); c.width = c.height = 128
  const g = c.getContext('2d'); g.lineJoin = 'round'
  g.beginPath(); g.roundRect(8, 8, 112, 112, 26); g.fillStyle = on ? '#ffd92e' : '#141c21'; g.fill(); g.lineWidth = 11; g.strokeStyle = on ? '#ffffff' : '#ffd92e'; g.stroke()
  g.fillStyle = on ? '#141c21' : '#ffffff'
  g.beginPath(); g.roundRect(29, 44, 44, 40, 7); g.fill(); g.beginPath(); g.moveTo(78, 60); g.lineTo(100, 46); g.lineTo(100, 82); g.lineTo(78, 68); g.fill()
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  // sizeAttenuation: 멀어져도 같은 크기, depthTest: 땅과 건물에 가려지지 않음
  return new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, depthWrite: false, fog: false, toneMapped: false })
}

export default function CctvSprites({ points, cams, selected, onPick }) {
  const group = useRef(), { gl, camera } = useThree()
  const [normal, active] = useMemo(() => [icon(false), icon(true)], [])
  useEffect(() => () => [normal, active].forEach((m) => { m.map.dispose(); m.dispose() }), [normal, active])
  useFrame(({ camera, size }) => {
    const k = (2 * Math.tan((camera.fov * Math.PI) / 360)) / size.height
    for (const s of group.current.children) s.scale.setScalar(k * (s.material === active ? SIZE * 1.35 : SIZE))
  })
  // 지도 클릭(건물·구 선택)보다 먼저 받아야 해서 캡처 단계에서 듣는다
  useEffect(() => {
    const el = gl.domElement, ray = new THREE.Raycaster(); let down
    const hit = (e) => {
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      return ray.intersectObjects(group.current.children, false)[0]?.object.userData.id
    }
    const onDown = (e) => { down = [e.clientX, e.clientY] }
    const onMove = (e) => { if (!e.buttons) el.style.cursor = hit(e) ? 'pointer' : '' }
    const onClick = (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
      const id = hit(e); if (id) { e.stopImmediatePropagation(); onPick(id) }
    }
    el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('click', onClick, true)
    return () => { el.style.cursor = ''; el.removeEventListener('pointerdown', onDown); el.removeEventListener('pointermove', onMove); el.removeEventListener('click', onClick, true) }
  }, [gl, camera, onPick])
  return <group ref={group}>{cams.map((c, i) => <sprite key={c.id} position={points[i]} material={c.id === selected ? active : normal} renderOrder={c.id === selected ? 21 : 20} userData={{ id: c.id }} />)}</group>
}
