import { useState } from 'react'
import { gradePm10 } from '../geo.js'

const SKY = [[0, '맑음'], [2, '대체로 맑음'], [3, '흐림'], [48, '안개'], [57, '이슬비'], [67, '비'], [77, '눈'], [82, '소나기'], [86, '소낙눈'], [99, '뇌우']] // WMO 코드 상한
const sky = (c) => (c == null ? '–' : SKY.find(([max]) => c <= max)?.[1] ?? '–')
const man = (v) => `${(v / 1e4).toFixed(v < 1e5 ? 2 : 1)}만`
const f = (v, d = 0) => (v == null ? '–' : v.toFixed(d))
const Badge = () => <em className="badge">예시 데이터</em>
const DUMMY = { weather: { code: 0, temp: 8, humidity: 45, wind: 2 }, air: { pm10: 34, pm25: 18 } }

const W = 260, H = 132, L = 42, R = 14, T = 20, B = 22
function PopChart({ years, values, name }) {
  const [at, setAt] = useState(null), last = values.length - 1
  const lo = Math.min(...values), hi = Math.max(...values), raw = (hi - lo || hi * 0.02) / 2, mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw), y0 = Math.floor(lo / step) * step, y1 = Math.ceil(hi / step) * step
  const X = (i) => L + (i / last) * (W - L - R), Y = (v) => H - B - ((v - y0) / (y1 - y0 || 1)) * (H - T - B)
  const digits = [0, 1, 2, 3].find((d) => Math.abs((step / 1e4) * 10 ** d - Math.round((step / 1e4) * 10 ** d)) < 1e-6) ?? 3
  const ticks = []; for (let v = y0; v <= y1 + step / 2; v += step) ticks.push(v)
  const move = (e) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(last, Math.round((((e.clientX - r.left) / r.width) * W - L) / ((W - L - R) / last))))) }
  const key = (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); setAt((i) => Math.max(0, Math.min(last, (i ?? last) + d))) } }
  return <div className="chart">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" tabIndex={0} aria-label={`${name} 인구 추이, ${years[0]}년 ${man(values[0])}명에서 ${years[last]}년 ${man(values[last])}명`}
      onPointerMove={move} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
      {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} className="grid" /><text x={L - 6} y={Y(v) + 3.5} textAnchor="end">{`${(v / 1e4).toFixed(digits)}만`}</text></g>)}
      {years.map((y, i) => (i % 2 === 0 || last < 5) && <text key={y} x={X(i)} y={H - 6} textAnchor="middle">{y}</text>)}
      {at != null && <line x1={X(at)} x2={X(at)} y1={T} y2={H - B} className="cross" />}
      <polyline points={values.map((v, i) => `${X(i)},${Y(v)}`).join(' ')} className="trend" />
      <circle cx={X(at ?? last)} cy={Y(values[at ?? last])} r={4.5} className="dot" />
    </svg>
    {at != null && <div className="tip" style={{ left: `${(X(at) / W) * 100}%`, transform: `translateX(${at > last / 2 ? '-105%' : '5%'})` }}><b>{values[at].toLocaleString()}명</b>{years[at]}년</div>}
  </div>
}

export default function ZonePanel({ name, pop, weather, air, onClose }) {
  const values = pop?.gu[name], w = weather ?? DUMMY.weather, a = air?.pm10 != null || air?.pm25 != null ? air : DUMMY.air, g = gradePm10(a)
  const last = values?.at(-1), diff = values && last - values[0]
  return <aside className="panel right zone" aria-label={`${name} 정보`}>
    <header><h2>{name}</h2><button className="x" onClick={onClose} aria-label="구 정보 닫고 도시 전체 보기">×</button></header>
    <h3>인구 추이{pop?.dummy && <Badge />}</h3>
    {values ? <>
      <p className="big">{last.toLocaleString()}<small>명, {pop.years.at(-1)}년</small></p>
      <p className="note">{pop.years[0]}년보다 {Math.abs(diff).toLocaleString()}명 {diff < 0 ? '감소' : '증가'} ({diff < 0 ? '−' : '+'}{Math.abs((diff / values[0]) * 100).toFixed(1)}%)</p>
      <PopChart key={name} name={name} years={pop.years} values={values} />
      <details><summary>표로 보기</summary><table><tbody>{pop.years.map((y, i) => <tr key={y}><th scope="row">{y}년</th><td>{values[i].toLocaleString()}명</td></tr>)}</tbody></table></details>
    </> : <p className="note">인구 데이터를 불러오지 못했습니다</p>}
    <h3>날씨{!weather && <Badge />}</h3>
    <dl className="stats">
      <div><dt>하늘</dt><dd>{sky(w.code)}</dd></div><div><dt>기온</dt><dd>{f(w.temp, 1)}<small>°C</small></dd></div>
      <div><dt>습도</dt><dd>{f(w.humidity)}<small>%</small></dd></div><div><dt>바람</dt><dd>{f(w.wind, 1)}<small>m/s</small></dd></div>
    </dl>
    <h3>미세먼지{a === DUMMY.air ? <Badge /> : <span className="grade"><i style={{ background: g.color }} />{g.name}</span>}</h3>
    <dl className="stats"><div><dt>PM10</dt><dd>{f(a.pm10)}<small>µg/m³</small></dd></div><div><dt>PM2.5</dt><dd>{f(a.pm25)}<small>µg/m³</small></dd></div></dl>
    {a !== DUMMY.air && <p className="note">{a.from}, {a.time} 기준</p>}
  </aside>
}
