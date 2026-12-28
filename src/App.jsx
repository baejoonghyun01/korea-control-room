import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import Korea, { BAR } from './scene/Korea.jsx'
import CctvSprites from './scene/CctvSprites.jsx'
import CctvViewer from './hud/CctvViewer.jsx'
import { useCctv } from './cctv.js'
import Daegu, { AIR_H } from './scene/Daegu.jsx'
import { Label, LabelProjector } from './scene/labels.jsx'
import { FLOOR_M } from './scene/daeguGeometry.js'
import CameraRig from './scene/CameraRig.jsx'
import { useFiles, usePoll } from './data.js'
import { grade, gradePm10, makeTerrain, world } from './geo.js'
import { ANCHORS, CITY_BOX, DAEGU_GU, WIDE_BBOX } from './regions.js'
import { makeZones, zoneAt } from './scene/zones.js'
import ZonePanel from './hud/ZonePanel.jsx'
import { AirDetail, AirList, Clock, GradeLegend, HoverPanel, MapLegend, Source, Weather } from './hud/Hud.jsx'

const NATION = { target: [-112, 0, 62], dist: 800, polar: 0.66, az: 0 }
const CITY = { target: world((CITY_BOX[0] + CITY_BOX[2]) / 2, (CITY_BOX[1] + CITY_BOX[3]) / 2 - 0.05, 0.07), dist: 108, polar: Math.PI / 4, az: 0, ms: 2000 } // 대구 전체가 보이는 거리에서 45도로
// 도시 전체 시점에서 20km 더 위로 올라간 자리
const UP = CITY.dist * Math.cos(CITY.polar) + 20, BACK = CITY.dist * Math.sin(CITY.polar)
const CCTV_VIEW = { ...CITY, dist: Math.hypot(UP, BACK), polar: Math.atan2(BACK, UP) }
const LAYERS = { buildings: '건물', roads: '도로', forest: '숲', water: '하천·호수', districts: '구·군 이름', air: '대기질' }
let n = 0
const view = (v) => ({ ...v, key: ++n })

export default function App() {
  const [city, setCity] = useState(location.hash === '#daegu')
  const [cam, setCam] = useState(() => view(city ? CITY : { ...NATION, ms: 2200 }))
  const [picked, setPicked] = useState(null), [hovered, setHovered] = useState(null)
  const [layers, setLayers] = useState(() => Object.fromEntries(Object.keys(LAYERS).map((k) => [k, true])))
  const [building, setBuilding] = useState(null), [camId, setCamId] = useState(null)

  const [zonesOn, setZonesOn] = useState(false), [zone, setZone] = useState(null)
  const [cctvOn, setCctvOn] = useState(false), pose = useRef(), before = useRef(null) // before: CCTV를 켜기 직전의 시점과 구

  const base = useFiles(['korea-boundary.geojson', 'korea-provinces.geojson'])
  const detail = useFiles(['daegu-terrain.png', 'daegu-districts.geojson', 'daegu-map.geojson', 'daegu-buildings.geojson'])
  const pop = useFiles(['daegu-population.json'])
  const air = usePoll('/api/air', 10 * 60e3, 'korea-control:air'), wx = usePoll('/api/weather', 10 * 60e3)
  const cctv = useCctv()

  const terrain = useMemo(() => detail.data && makeTerrain(detail.data[0], WIDE_BBOX), [detail.data])
  const { zones, rest } = useMemo(() => (detail.data ? makeZones(detail.data[1], detail.data[3]) : { zones: [], rest: [] }), [detail.data])
  const cams = useMemo(() => (cctv.data?.items ?? []).filter((c) => zoneAt(zones, c.lon, c.lat)), [cctv.data, zones])
  const lift = (p, h = 0) => world(p.lon, p.lat, terrain.y(p.lon, p.lat) + h)
  const points = useMemo(() => air.data?.points ?? [], [air.data])
  const airAt = useMemo(() => (terrain ? points.map((p) => lift(p)) : []), [terrain, points])
  const camAt = useMemo(() => (terrain ? cams.map((p) => lift(p)) : []), [terrain, cams])
  const camera = cams.find((c) => c.id === camId)
  const pickCam = useCallback((id) => { setBuilding(null); setCamId(id) }, [])

  const go = useCallback((toCity) => {
    history.replaceState(null, '', toCity ? '#daegu' : location.pathname)
    document.body.style.cursor = ''
    setCity(toCity); setPicked(null); setHovered(null); setBuilding(null); setCamId(null); setZonesOn(false); setZone(null); setCctvOn(false); setCam(view(toCity ? CITY : { ...NATION, ms: 3200 }))
  }, [])
  const pick = useCallback((s) => {
    if (s === '대구') return go(true)
    setPicked(s); setCam(view({ target: world(...ANCHORS[s]), dist: 330, polar: 0.75, az: 0, ms: 1800 }))
  }, [go])
  const focus = (p, dist = 4) => setCam(view({ target: world(p.lon, p.lat, 0.07), dist, polar: 1.02, az: 0, ms: 1800 }))
  const openZone = useCallback((name) => {
    const z = zones.find((v) => v.name === name); if (!z) return
    setZone(name); setBuilding(null); setCamId(null)
    setCam(view({ target: world(...z.center, terrain.y(...z.center)), dist: z.dist, polar: 0.95, az: 0, ms: 2000, exact: true }))
  }, [zones, terrain])
  const closeZone = useCallback(() => { setZone(null); setCam(view(CITY)) }, [])
  const toggleZones = () => { setBuilding(null); setCamId(null); if (zonesOn) closeZone(); setZonesOn(!zonesOn) }
  const toggleCctv = () => {
    setCamId(null); setBuilding(null); setCctvOn(!cctvOn)
    if (!cctvOn) { cctv.open(); before.current = { view: pose.current(), zone }; setZone(null); setCam(view(CCTV_VIEW)) }
    else { setZone(zonesOn ? before.current.zone : null); setCam(view({ ...before.current.view, ms: 2000 })) }
  }
  const pickPoint = (p) => (zonesOn && zones.some((z) => z.name === p.name) ? openZone(p.name) : focus(p))
  const zoneAir = useMemo(() => { // 그 구의 측정값 평균, 없으면 대구 평균
    if (!zone || !air.data) return null
    const own = points.filter((p) => p.name === zone || zoneAt(zones, p.lon, p.lat)?.name === zone)
    const mean = (k) => { const v = own.map((p) => p[k]).filter((x) => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null }
    const v = { pm10: mean('pm10'), pm25: mean('pm25') }, has = v.pm10 != null || v.pm25 != null
    return { ...(has ? v : air.data.sido.대구), time: air.data.time, from: `${air.data.label}${has ? '' : ', 대구 평균'}` }
  }, [zone, zones, points, air.data])
  useEffect(() => {
    const esc = (e) => { if (e.key !== 'Escape') return; if (camId || building) { setCamId(null); setBuilding(null) } else if (zone) closeZone(); else if (city || picked) go(false) }
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc)
  }, [camId, building, zone, city, picked, go, closeZone])

  const by = city ? 'pm25' : 'pm10'
  const desc = (k) => (a, b) => (b[k] ?? -1) - (a[k] ?? -1)
  const sidoRows = useMemo(() => Object.entries(air.data?.sido ?? {}).map(([name, v]) => ({ name, ...v })).sort(desc('pm10')), [air.data])
  const cityRows = useMemo(() => [...(air.data?.points ?? [])].sort(desc('pm25')), [air.data])
  const error = base.error ?? detail.error
  const b = building?.properties

  return <>
    <Canvas dpr={[1, 1.75]} gl={{ logarithmicDepthBuffer: true }} camera={{ fov: 40, position: [-70, 900, 700], near: 0.001, far: 5000 }}>
      <color attach="background" args={['#0d1317']} />
      <fog attach="fog" args={['#0d1317', 1000, 4000]} />
      <hemisphereLight args={['#dcecf3', '#27343b', 1.5]} />
      <directionalLight position={[-60, 80, -40]} intensity={2.6} color="#fff3e2" />
      <CameraRig view={cam} city={city} terrain={terrain} pose={pose} />
      {base.data && <Korea boundary={base.data[0]} provinces={base.data[1]} air={air.data} national={!city} picked={picked} onPick={pick} onHover={setHovered} />}
      {terrain && <Daegu districts={detail.data[1]} map={detail.data[2]} zones={zones} rest={rest} zonesOn={zonesOn} zone={zone} onZone={openZone} terrain={terrain} active={city} layers={layers} airAt={airAt} building={building} onBuilding={setBuilding} />}
      {city && cctvOn && terrain && <CctvSprites points={camAt} cams={cams} selected={camId} onPick={pickCam} />}
      <LabelProjector />
    </Canvas>

    <div className="labels" onWheel={(e) => document.querySelector('canvas').dispatchEvent(new WheelEvent('wheel', e.nativeEvent))}>{/* 라벨 위에서 굴린 휠도 지도 확대로 넘긴다 */}
      {!city && Object.keys(ANCHORS).map((s) => { const v = air.data?.sido[s]; return (
        <Label key={s} at={world(...ANCHORS[s], (v?.pm10 ?? 0) * BAR + 3)} className={`tag ${picked === s ? 'on' : ''} ${s === '대구' ? 'ready' : ''}`}><b>{s}</b><span>{v?.pm10 != null ? Math.round(v.pm10) : '–'}</span></Label>) })}
      {city && terrain && <>
        {layers.districts && !cctvOn && air.data?.source === 'airkorea' && Object.entries(DAEGU_GU).map(([g, [lon, lat]]) => <Label key={g} at={lift({ lon, lat }, 0.15)} className="gu">{g}</Label>)}
        {layers.air && !cctvOn && points.map((p) => { const g = grade(p); return (
          <Label key={p.name} as="button" at={lift(p, AIR_H)} className="tag pin" title={`${p.name} ${g.name}, PM2.5 ${p.pm25 ?? '값 없음'}`} onClick={() => pickPoint(p)}>
            <i style={{ background: g.color }} /><b>{p.name}</b><span>{p.pm25 != null ? Math.round(p.pm25) : '–'}</span></Label>) })}
      </>}
    </div>

    <header className="top">
      <nav aria-label="위치">{city && <button className="back" onClick={() => go(false)}>← 한반도로</button>}<h1><button onClick={() => go(false)} disabled={!city && !picked}>대한민국</button>{(city || picked) && <><span>/</span>{city ? '대구광역시' : picked}</>}</h1></nav>
      <div className="tools">{city && <button className="toggle" aria-pressed={zonesOn} disabled={!terrain} onClick={toggleZones}><i />구 영역</button>}{city && <button className="toggle" aria-pressed={cctvOn} disabled={!terrain} onClick={toggleCctv}><i />CCTV</button>}<Clock /></div>
    </header>

    <aside className="panel left">
      <h2>{city ? (air.data?.source === 'airkorea' ? '측정소별 초미세먼지' : '구·군별 초미세먼지') : '시도별 미세먼지'}<small>{city ? 'PM2.5' : 'PM10'} µg/m³</small></h2>
      <AirList by={by} rows={city ? cityRows : sidoRows} active={picked} onPick={city ? pickPoint : (r) => pick(r.name)} />
      {city && <GradeLegend />}
      <Source air={air.data} />
    </aside>

    {city && zone ? <ZonePanel name={zone} pop={pop.data?.[0]} weather={wx.data?.gu?.[zone]} air={zoneAir} onClose={closeZone} /> : city ? <aside className="panel right">
      <h2>현재 날씨</h2><Weather w={wx.data} error={wx.error} />
      <h2>대기질</h2><AirDetail v={air.data?.sido.대구} />
      <h2>표시 항목</h2>
      <div className="layers">{Object.entries(LAYERS).map(([k, l]) => <label key={k}><input type="checkbox" checked={layers[k]} onChange={() => setLayers((s) => ({ ...s, [k]: !s[k] }))} />{l}</label>)}</div>
      <h2>시점 조작</h2>
      <dl className="keys"><dt>방향키</dt><dd>이동</dd><dt>Shift + 방향키</dt><dd>회전, 기울이기</dd><dt>마우스 왼쪽 / 오른쪽</dt><dd>이동 / 회전</dd><dt>휠</dt><dd>확대, 축소</dd></dl>
      {cctvOn && <p className="note">{cctv.data ? `CCTV ${cams.length}대 (${new Date(cctv.data.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 목록), 이번 달 API 호출 ${cctv.data.calls}/100건` : cctv.busy ? 'CCTV 목록을 불러오는 중입니다' : 'CCTV 목록이 없습니다'}</p>}
      {cctvOn && cctv.error && <p className="note warn">CCTV: {cctv.error}</p>}
    </aside> : picked ? <aside className="panel right">
      <h2>{picked}</h2><AirDetail v={air.data?.sido[picked]} rate={gradePm10} />
      <p className="note">3D 도시 데이터는 현재 대구만 준비되어 있습니다.</p>
      <button className="cta" onClick={() => go(true)}>대구 관제 열기</button>
    </aside> : <button className="cta float" onClick={() => go(true)}>대구 관제 열기</button>}

    {!city && <MapLegend />}
    {!city && hovered && <HoverPanel name={hovered} v={air.data?.sido[hovered]} />}

    {city && camera && <CctvViewer key={camera.id} cam={camera} area={`대구광역시 ${zoneAt(zones, camera.lon, camera.lat)?.name ?? ''}`} onRefresh={cctv.refresh} onClose={() => setCamId(null)} />}
    {city && b && !camera && <section className="panel cctv">
      <header><h2>{b.name ?? '이름 없는 건물'}</h2><button className="x" onClick={() => setBuilding(null)} aria-label="건물 정보 닫기">×</button></header>
      <p>{b.levels}층, 높이 약 {b.levels * FLOOR_M}m</p><p className="note">{b.est ? '층수 정보가 없어 건물 용도와 면적으로 추정한 값입니다' : 'OpenStreetMap에 등록된 층수입니다'}</p>
    </section>}

    {error ? <p className="status warn">데이터를 불러오지 못했습니다: {error}</p> : city && !detail.data && <p className="status">대구 3D 데이터를 불러오는 중입니다</p>}
    <footer>© OpenStreetMap contributors · Natural Earth · AWS Terrain Tiles · {air.data?.source === 'airkorea' ? '한국환경공단 에어코리아 · ' : ''}Open-Meteo</footer>
  </>
}
