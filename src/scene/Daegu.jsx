import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import * as THREE from 'three'
import { lonLat } from '../geo.js'
import { cityMesh, skirt, roadMesh, paintGround, buildingMesh, tint, ROAD_COLOR } from './daeguGeometry.js'
import { borderPoints, coverMesh, zoneAt } from './zones.js'

function Poles({ points, height }) {
  const g = useMemo(() => new THREE.BufferGeometry().setFromPoints(points.flatMap(([x, y, z]) => [new THREE.Vector3(x, y, z), new THREE.Vector3(x, y + height, z)])), [points, height])
  return <lineSegments geometry={g} frustumCulled={false}><lineBasicMaterial color="#dff4fb" transparent opacity={0.6} /></lineSegments>
}

function useGround(box, districts, map, show) {
  const gl = useThree((s) => s.gl)
  const tex = useMemo(() => { const t = new THREE.CanvasTexture(document.createElement('canvas')); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = gl.capabilities.getMaxAnisotropy(); return t }, [gl])
  // 비행이 시작될 때 끊기지 않도록 그리자마자 GPU에 올린다
  useMemo(() => { paintGround(tex.image, box, districts, map, show); tex.needsUpdate = true; gl.initTexture(tex) }, [tex, box, districts, map, gl, show.forest, show.water, show.roads])
  return tex
}

// 구별 덮개와 경계선. 도로 띠(지면 +5m)보다 위에 깐다
function Zones({ terrain, zones, covers, selected, visible }) {
  const parts = useMemo(() => zones.map((z) => ({ name: z.name, cover: coverMesh(terrain, z, 0.007), line: borderPoints(terrain, z, 0.012) })), [terrain, zones])
  return <group visible={visible}>{parts.map((p, i) => <group key={p.name}>
    <mesh geometry={p.cover} material={covers[i]} />
    <Line points={p.line} segments color="#ffd92e" lineWidth={selected === p.name ? 4 : 2} toneMapped={false} />
  </group>)}</group>
}

export const AIR_H = 0.9 // 표지 기둥 높이 (km)
const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function Daegu({ districts, map, zones, rest, terrain, active, layers, airAt, building, onBuilding, zonesOn, zone, onZone }) {
  const { geometry: ground, box } = useMemo(() => cityMesh(terrain, districts), [terrain, districts])
  const wall = useMemo(() => skirt(terrain, districts), [terrain, districts])
  const roads = useMemo(() => roadMesh(terrain, districts, map, box), [terrain, districts, map, box])
  const tex = useGround(box, districts, map, layers)
  // 건물은 구마다 하나로 합친다. 마지막은 어느 구에도 들지 않은 건물
  const blocks = useMemo(() => [...zones.map((z) => z.list), rest].filter((l, i) => i < zones.length || l.length).map((l) => ({ ...buildingMesh(terrain, l), material: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }) })), [terrain, zones, rest])
  const covers = useMemo(() => zones.map(() => new THREE.MeshBasicMaterial({ color: '#04070a', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })), [zones])
  const root = useRef(), land = useRef(), towers = useRef(), linger = useRef(0), opened = useRef(false)
  if (zonesOn) opened.current = true // 덮개는 처음 켤 때 한 번만 만든다
  const { camera, gl } = useThree()

  useFrame(({ camera, controls, clock }, dt) => {
    linger.current = active ? 0.8 : linger.current - dt // 나갈 때 바로 사라지지 않게
    root.current.visible = linger.current > 0 && !!controls && camera.position.distanceTo(controls.target) < 300
    zones.forEach((z, i) => { // 투명도와 밝기만 바꿔 점멸. 선택한 구는 밝게 고정
      const dark = !zonesOn || z.name === zone ? 0 : calm ? 0.5 : 0.5 - 0.5 * Math.cos((clock.elapsedTime / z.period) * Math.PI * 2)
      covers[i].opacity = z.name === zone ? 0 : 0.1 + dark * 0.55
      blocks[i].material.color.setScalar(1 - dark * 0.7)
    })
  })

  // 삼각형이 많아 매 포인터 이동마다 교차 검사하지 않고 클릭할 때만 한다
  useEffect(() => {
    if (!active) return
    let down
    const el = gl.domElement, ray = new THREE.Raycaster()
    const onDown = (e) => { down = [e.clientX, e.clientY] }
    const onClick = (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera)
      const hit = layers.buildings ? ray.intersectObjects(towers.current.children, false)[0] : null
      if (zonesOn) {
        const near = [hit, ray.intersectObject(land.current, false)[0]].filter(Boolean).sort((a, b) => a.distance - b.distance)[0]
        const z = near && zoneAt(zones, ...lonLat(near.point.x, near.point.z)); if (z) onZone(z.name)
        return
      }
      if (!hit) return onBuilding(null)
      const { list, ends } = blocks[hit.object.userData.i]; let lo = 0, hi = ends.length - 1
      while (lo < hi) { const m = (lo + hi) >> 1; ends[m] > hit.face.a ? (hi = m) : (lo = m + 1) }
      onBuilding(list[lo])
    }
    el.addEventListener('pointerdown', onDown); el.addEventListener('click', onClick)
    return () => { el.removeEventListener('pointerdown', onDown); el.removeEventListener('click', onClick) }
  }, [active, zonesOn, zones, blocks, layers.buildings, camera, gl, onBuilding, onZone])
  useEffect(() => {
    if (!building) return
    for (const { geometry, list, ends } of blocks) {
      const i = list.indexOf(building); if (i < 0) continue
      const range = [i ? ends[i - 1] : 0, ends[i]]
      tint(geometry, ...range, true); return () => tint(geometry, ...range, false)
    }
  }, [building, blocks])

  return <group ref={root} visible={false}>
    <mesh ref={land} geometry={ground}><meshLambertMaterial map={tex} alphaTest={0.5} /></mesh>
    <mesh geometry={roads} visible={layers.roads}><meshLambertMaterial color={ROAD_COLOR} side={THREE.DoubleSide} /></mesh>
    <mesh geometry={wall}><meshLambertMaterial color="#4a5c65" side={THREE.DoubleSide} /></mesh>
    <group ref={towers} visible={layers.buildings}>{blocks.map((b, i) => <mesh key={i} geometry={b.geometry} material={b.material} userData={{ i }} />)}</group>
    {opened.current && <Zones terrain={terrain} zones={zones} covers={covers} selected={zone} visible={zonesOn} />}
    {active && layers.air && <Poles points={airAt} height={AIR_H} />}
  </group>
}
