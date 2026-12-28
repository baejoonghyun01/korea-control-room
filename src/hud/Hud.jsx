import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DAEGU_PINK, grade, gradePm10, GRADES } from '../geo.js'

const f = (v, d = 0) => (v == null ? '–' : v.toFixed(d))
const WIND = ['북', '북동', '동', '남동', '남', '남서', '서', '북서']

export function Clock() {
  const [t, set] = useState(() => new Date())
  useEffect(() => { const i = setInterval(() => set(new Date()), 1000); return () => clearInterval(i) }, [])
  const o = { timeZone: 'Asia/Seoul' }
  return <time className="clock"><b>{t.toLocaleTimeString('en-GB', o)}</b><span>{t.toLocaleDateString('ko-KR', { ...o, month: 'long', day: 'numeric', weekday: 'long' })}</span></time>
}

export function Source({ air }) {
  if (!air) return <p className="note">대기질을 불러오는 중입니다</p>
  return <div className="note"><p>{air.label}, {air.time} 기준</p>{air.note && <p className="warn">{air.note}</p>}</div>
}

// 농도 막대 목록 (3D 막대의 표 역할도 겸한다)
export function AirList({ rows, by, active, onPick }) {
  const rate = by === 'pm10' ? gradePm10 : grade
  const max = Math.max(40, ...rows.map((r) => r[by] ?? 0))
  return <ol className="air">{rows.map((r) => { const g = rate(r); return (
    <li key={r.name}><button className={active === r.name ? 'on' : ''} onClick={() => onPick(r)} title={`PM10 ${f(r.pm10)} · PM2.5 ${f(r.pm25)} µg/m³`}>
      <span>{r.name}</span><i><u style={{ width: `${((r[by] ?? 0) / max) * 100}%`, background: g.color }} /></i><b>{f(r[by])}</b><em>{g.name}</em></button></li>) })}</ol>
}

export function AirDetail({ v, rate = grade }) {
  const g = rate(v)
  return <>
    <p className="grade"><i style={{ background: g.color }} />{g.name}</p>
    <dl className="stats">
      <div><dt>PM10</dt><dd>{f(v?.pm10)}<small>µg/m³</small></dd></div>
      <div><dt>PM2.5</dt><dd>{f(v?.pm25)}<small>µg/m³</small></dd></div>
      <div><dt>오존</dt><dd>{f(v?.o3, 3)}<small>ppm</small></dd></div>
      <div><dt>이산화질소</dt><dd>{f(v?.no2, 3)}<small>ppm</small></dd></div>
    </dl></>
}

export function Weather({ w, error }) {
  if (!w) return <p className="note">{error ? `날씨 갱신 실패: ${error}` : '날씨를 불러오는 중입니다'}</p>
  return <dl className="stats">
    <div><dt>기온</dt><dd>{f(w.temp, 1)}<small>°C</small></dd></div>
    <div><dt>습도</dt><dd>{f(w.humidity)}<small>%</small></dd></div>
    <div><dt>바람 ({WIND[Math.round(w.windDir / 45) % 8]}풍)</dt><dd>{f(w.wind, 1)}<small>m/s</small></dd></div>
    <div><dt>강수</dt><dd>{f(w.rain, 1)}<small>mm</small></dd></div>
  </dl>
}

export const GradeLegend = () => <ul className="legend" aria-label="미세먼지 등급">{GRADES.map((g) => <li key={g.name}><i style={{ background: g.color }} />{g.name}</li>)}</ul>

// 전국 지도 오른쪽 아래 범례
export const MapLegend = () => <section className="map-legend" aria-label="공기질 범례">
  <h2>공기질<small>PM10 µg/m³</small></h2>
  <ul>{GRADES.map((g) => <li key={g.name}><i style={{ background: g.color }} />{g.name}<span>{g.range}</span></li>)}
    <li><i style={{ background: DAEGU_PINK }} />대구광역시<span>위치 표시</span></li></ul>
</section>

// 마우스를 따라다니는 시도 정보. 좌표는 렌더링 없이 DOM에 바로 쓴다
const mouse = { x: 0, y: 0 }
addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY }, { passive: true, capture: true })
export function HoverPanel({ name, v }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current, w = el.offsetWidth, h = el.offsetHeight, gap = 16
      const x = mouse.x + gap + w > innerWidth ? mouse.x - gap - w : mouse.x + gap // 화면 끝에서는 반대쪽으로
      const y = mouse.y + gap + h > innerHeight ? mouse.y - gap - h : mouse.y + gap
      el.style.transform = `translate(${Math.max(0, x)}px, ${Math.max(0, y)}px)`
    }
    place(); addEventListener('pointermove', place, { passive: true })
    return () => removeEventListener('pointermove', place)
  }, [name])
  const g = gradePm10(v)
  return <div ref={ref} className="hover" role="tooltip">
    <h2>{name}<em><i style={{ background: g.color }} />{g.name}</em></h2>
    <dl><dt>미세먼지 PM10</dt><dd>{f(v?.pm10)} µg/m³</dd><dt>초미세먼지 PM2.5</dt><dd>{f(v?.pm25)} µg/m³</dd><dt>측정 시각</dt><dd>{v?.time ?? '–'}</dd></dl>
  </div>
}

