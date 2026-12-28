import { useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { toShapes, polys, px, pn, world, gradePm10, DAEGU_PINK } from '../geo.js'
import { ANCHORS } from '../regions.js'

const DARK = '#10171b', DARK_DAEGU = '#1d282e' // 대구 상세 화면에서의 판 색
export const LAND_TOP = -0.4 // 대구 지형(0m 이상)이 국토 판 위로 솟아 보이게 한다
export const BAR = 0.7 // PM10 1µg/m³당 km

function outline(g, y) {
  const v = []
  for (const p of polys(g)) for (const r of p) for (let i = 1; i < r.length; i++) v.push(px(r[i - 1][0]), y, -pn(r[i - 1][1]), px(r[i][0]), y, -pn(r[i][1]))
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
}
const slab = (g, depth) => new THREE.ExtrudeGeometry(toShapes(g), { depth, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, LAND_TOP - depth, 0)

function Province({ f, value, national, active, onPick, onHover }) {
  const { sido } = f.properties
  const [hover, setHover] = useState(false)
  const geo = useMemo(() => slab(f.geometry, 6), [f]), line = useMemo(() => outline(f.geometry, LAND_TOP + 0.02), [f])
  const bar = useRef(), mat = useRef(), h = (value?.pm10 ?? 0) * BAR, g = gradePm10(value)
  const lit = national && (hover || active)
  const plate = useMemo(() => {
    const c = new THREE.Color(sido === '대구' ? DAEGU_PINK : g.color)
    return national ? (lit ? c.lerp(new THREE.Color('#fff'), 0.12) : c) : new THREE.Color(sido === '대구' ? DARK_DAEGU : DARK)
  }, [sido, g.color, national, lit])
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-dt * 5), b = bar.current
    b.scale.y = THREE.MathUtils.lerp(b.scale.y, national ? Math.max(h, 0.01) : 0.001, k); b.visible = b.scale.y > 0.05
    mat.current.color.lerp(plate, k)
  })
  const [x, , z] = world(...ANCHORS[sido])
  // 판과 막대 어디에 올려도 같은 시도로 반응한다
  return <group onClick={national ? (e) => { if (e.delta < 5) { e.stopPropagation(); onPick(sido) } } : undefined}
      onPointerOver={national ? (e) => { e.stopPropagation(); setHover(true); onHover(sido); document.body.style.cursor = 'pointer' } : undefined}
      onPointerOut={national ? () => { setHover(false); onHover((s) => (s === sido ? null : s)); document.body.style.cursor = '' } : undefined}>
    <mesh geometry={geo}>
      {/* 대구 상세에서는 조명을 받지 않는 어두운 재질로 바꾼다 */}
      {national ? <meshLambertMaterial key="lit" ref={mat} color={DARK} /> : <meshBasicMaterial key="dark" ref={mat} color={DARK} />}
    </mesh>
    <lineSegments geometry={line} visible={national}><lineBasicMaterial color={lit ? '#ffffff' : '#10181c'} transparent opacity={0.75} /></lineSegments>
    <group position={[x, LAND_TOP, z]}>
      <mesh ref={bar} scale={[1, 0.001, 1]}>
        <cylinderGeometry args={[3.4, 3.4, 1, 24]} onUpdate={(s) => { if (!s.userData.up) { s.translate(0, 0.5, 0); s.userData.up = true } }} />
        <meshLambertMaterial color={g.color} emissive={g.color} emissiveIntensity={0.35} />
      </mesh>
    </group>
  </group>
}

export default function Korea({ boundary, provinces, air, national, picked, onPick, onHover }) {
  const [north, coast] = useMemo(() => {
    const by = (c) => boundary.features.find((f) => f.properties.code === c).geometry
    return [slab(by('PRK'), 3), outline(by('KOR'), LAND_TOP + 0.05)]
  }, [boundary])
  return <>
    <mesh geometry={north}>{national ? <meshLambertMaterial key="lit" color="#141c21" /> : <meshBasicMaterial key="dark" color={DARK} />}</mesh>
    <lineSegments geometry={coast} visible={national}><lineBasicMaterial color="#a9cbd8" transparent opacity={0.9} /></lineSegments>
    {provinces.features.map((f) => <Province key={f.properties.code} f={f} value={air?.sido[f.properties.sido]} national={national} active={picked === f.properties.sido} onPick={onPick} onHover={onHover} />)}
  </>
}
