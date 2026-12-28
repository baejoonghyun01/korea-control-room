// 정적 공간데이터 수집 → public/data. 원본은 .cache에 보관하므로 재실행이 빠르다 (--fresh: 다시 받기)
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { WIDE_BBOX } from '../src/regions.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = path.join(ROOT, '.cache'), OUT = path.join(ROOT, 'public/data')
const FRESH = process.argv.includes('--fresh')
await fs.mkdir(CACHE, { recursive: true }); await fs.mkdir(OUT, { recursive: true })

const r5 = (n) => Math.round(n * 1e5) / 1e5
const r6 = (n) => Math.round(n * 1e6) / 1e6
const FC = (features, extra = {}) => ({ type: 'FeatureCollection', ...extra, features })
async function save(name, obj) {
  const s = JSON.stringify(obj)
  await fs.writeFile(path.join(OUT, name), s)
  console.log(`✔ ${name}  ${(s.length / 1e6).toFixed(2)}MB  ${obj.features ? obj.features.length + ' features' : ''}`)
}
async function cached(name, get) {
  const f = path.join(CACHE, name)
  if (!FRESH) try { return await fs.readFile(f) } catch {}
  const b = await get(); await fs.writeFile(f, b); return b
}
async function download(url, opt = {}) {
  let err
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(150000) })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return Buffer.from(await r.arrayBuffer())
    } catch (e) { err = e; await new Promise((r) => setTimeout(r, 4000 * (i + 1))) }
  }
  throw new Error(`${url}: ${err.message}`)
}
async function overpass(name, body, scope = 'rel["ISO3166-2"="KR-27"]["boundary"="administrative"];map_to_area->.a;') {
  const b = await cached(`osm-${name}.json`, async () => {
    const q = `[out:json][timeout:120];${scope}(${body});out geom;`
    const buf = await download('https://overpass-api.de/api/interpreter', {
      method: 'POST', headers: { 'User-Agent': 'osm-data-script/1.0' }, body: new URLSearchParams({ data: q }) })
    const j = JSON.parse(buf)
    if (j.remark || !j.elements.length) throw new Error(`Overpass ${name}: ${j.remark ?? '빈 응답'}`)
    return buf
  })
  return JSON.parse(b).elements
}

// Douglas-Peucker (tol: 도)
function simplify(p, tol) {
  if (p.length < 5) return p
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1
  // 닫힌 링은 시작=끝이라 가장 먼 점으로 먼저 나눈다
  const st = [[0, p.length - 1]]
  while (st.length) {
    const [a, b] = st.pop(); let m = 0, k = -1
    const [ax, ay] = p[a], dx = p[b][0] - ax, dy = p[b][1] - ay, L = dx * dx + dy * dy
    for (let i = a + 1; i < b; i++) {
      const px = p[i][0] - ax, py = p[i][1] - ay
      const t = L ? Math.max(0, Math.min(1, (px * dx + py * dy) / L)) : 0
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2
      if (d > m) { m = d; k = i }
    }
    if (m > tol * tol) { keep[k] = 1; st.push([a, k], [k, b]) }
  }
  return p.filter((_, i) => keep[i])
}
const pts = (g) => g.filter(Boolean).map((p) => [p.lon, p.lat])
const same = (a, b) => a[0] === b[0] && a[1] === b[1]
function stitch(lines) { // 끊어진 way들을 닫힌 링으로 연결
  const rest = lines.filter((l) => l.length > 1).map((l) => l.slice()), rings = []
  while (rest.length) {
    let c = rest.pop()
    while (!same(c[0], c.at(-1))) {
      const i = rest.findIndex((l) => same(l[0], c.at(-1)) || same(l.at(-1), c.at(-1)))
      if (i < 0) break
      const [l] = rest.splice(i, 1)
      c = c.concat((same(l[0], c.at(-1)) ? l : l.reverse()).slice(1))
    }
    if (c.length > 3 && same(c[0], c.at(-1))) rings.push(c)
  }
  return rings
}
function inRing([x, y], r) {
  let c = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c
  return c
}
function area(r) { // m²
  let s = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return Math.abs(s / 2) * 111320 * 111320 * Math.cos((r[0][1] * Math.PI) / 180)
}
function polygons(el, tol, round = r5) { // OSM 요소 → 폴리곤 배열 (외곽+구멍)
  const fin = (r) => simplify(r, tol).map(([x, y]) => [round(x), round(y)])
  if (el.type === 'way') {
    const p = pts(el.geometry)
    return p.length > 3 && same(p[0], p.at(-1)) ? [[fin(p)]].filter((q) => q[0].length > 3) : []
  }
  const role = (f) => stitch(el.members.filter((m) => m.type === 'way' && m.geometry && f(m.role)).map((m) => pts(m.geometry)))
  const outer = role((r) => r !== 'inner'), inner = role((r) => r === 'inner')
  return outer.map((o) => [o, ...inner.filter((h) => inRing(h[0], o))].map(fin).filter((r) => r.length > 3)).filter((p) => p.length)
}
const geom = (ps) => ps.length === 1 ? { type: 'Polygon', coordinates: ps[0] } : { type: 'MultiPolygon', coordinates: ps }

async function korea() {
  const base = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/'
  const [a, b] = await Promise.all([
    cached('ne0.json', () => download(base + 'ne_10m_admin_0_countries_kor.geojson')),
    cached('ne1.json', () => download(base + 'ne_10m_admin_1_states_provinces.geojson'))])
  const round = (g) => ({ type: g.type, coordinates: JSON.parse(JSON.stringify(g.coordinates), (k, v) => typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v) })
  await save('korea-boundary.geojson', FC(JSON.parse(a).features
    .filter((f) => ['KOR', 'PRK'].includes(f.properties.ADM0_A3))
    .map((f) => ({ type: 'Feature', properties: { code: f.properties.ADM0_A3, name: f.properties.NAME_KO }, geometry: round(f.geometry) }))))
  // 에어코리아 sidoName과 맞춘 약칭
  const S = { 11: '서울', 26: '부산', 27: '대구', 28: '인천', 29: '광주', 30: '대전', 31: '울산', 41: '경기', 42: '강원', 43: '충북', 44: '충남', 45: '전북', 46: '전남', 47: '경북', 48: '경남', 49: '제주', 50: '세종' }
  await save('korea-provinces.geojson', FC(JSON.parse(b).features.filter((f) => f.properties.adm0_a3 === 'KOR')
    .map((f) => ({ type: 'Feature', properties: { code: f.properties.iso_3166_2, sido: S[f.properties.iso_3166_2.slice(3)], name: f.properties.name_ko }, geometry: round(f.geometry) }))))
}

async function terrain() {
  const [W, S, E, N] = WIDE_BBOX, Z = 11, n = 2 ** Z
  const tx = (lon) => ((lon + 180) / 360) * n
  const ty = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n
  const x0 = Math.floor(tx(W)), x1 = Math.floor(tx(E)), y0 = Math.floor(ty(N)), y1 = Math.floor(ty(S))
  const tiles = {}, jobs = []
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push([x, y])
  await Promise.all(jobs.map(async ([x, y]) => {
    tiles[`${x}/${y}`] = PNG.sync.read(await cached(`dem-${Z}-${x}-${y}.png`, () => download(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`)))
  }))
  const px = (X, Y) => {
    const t = tiles[`${X >> 8}/${Y >> 8}`]; if (!t) return 0
    const i = ((Y & 255) * 256 + (X & 255)) * 4
    return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768
  }
  const cols = 1000, rows = 1230, heights = []
  let min = 1e9, max = -1e9
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const X = tx(W + ((E - W) * i) / (cols - 1)) * 256 - 0.5, Y = ty(N - ((N - S) * j) / (rows - 1)) * 256 - 0.5
    const a = Math.floor(X), b = Math.floor(Y), u = X - a, v = Y - b
    const h = Math.round((px(a, b) * (1 - u) + px(a + 1, b) * u) * (1 - v) + (px(a, b + 1) * (1 - u) + px(a + 1, b + 1) * u) * v)
    heights.push(h)
  }
  // 원본 타일의 음수 노이즈 셀은 주변 9x9의 중앙값으로 대체
  const raw = heights.slice()
  raw.forEach((h, k) => {
    if (h >= 5) return
    const near = [], ci = k % cols, cj = Math.floor(k / cols)
    for (let j = Math.max(0, cj - 4); j <= Math.min(rows - 1, cj + 4); j++) for (let i = Math.max(0, ci - 4); i <= Math.min(cols - 1, ci + 4); i++) near.push(raw[j * cols + i])
    heights[k] = Math.max(0, near.sort((a, b) => a - b)[near.length >> 1])
  })
  for (const h of heights) { min = Math.min(min, h); max = Math.max(max, h) }
  console.log(`  지형 고도 ${min}~${max}m`)
  // 경위도 등간격 격자, terrarium 인코딩: 고도(m) = R*256 + G + B/256 - 32768
  const png = new PNG({ width: cols, height: rows, colorType: 2 })
  heights.forEach((h, k) => { const v = h + 32768; png.data.set([v >> 8, v & 255, 0, 255], k * 4) })
  const buf = PNG.sync.write(png, { colorType: 2 })
  await fs.writeFile(path.join(OUT, 'daegu-terrain.png'), buf)
  console.log(`✔ daegu-terrain.png  ${(buf.length / 1e6).toFixed(2)}MB  ${cols}x${rows}`)
}

async function districts() {
  const els = await overpass('districts', 'rel(area.a)[boundary=administrative][admin_level=6];rel["ISO3166-2"="KR-27"][boundary=administrative];')
  await save('daegu-districts.geojson', FC(els.map((e) => ({ type: 'Feature',
    properties: { id: e.id, name: e.tags.name, level: e.tags['ISO3166-2'] ? 'city' : 'district' }, geometry: geom(polygons(e, 0.0001)) }))))
}

// 층수가 없는 건물의 추정치. 화면에서 '추정'으로 구분 표시한다
const EST = { apartments: 15, commercial: 5, office: 8, retail: 3, hospital: 6, hotel: 10, school: 4, university: 5, industrial: 2, warehouse: 1, house: 2, detached: 2, residential: 3, church: 3, garage: 1, shed: 1, roof: 1, greenhouse: 1 }
async function buildings() {
  const els = await overpass('buildings', 'way(area.a)[building];rel(area.a)[building][type=multipolygon];')
  const out = []; let known = 0
  for (const e of els) {
    const ps = polygons(e, 0.000005, r6); if (!ps.length) continue
    const t = e.tags, lv = parseFloat(t['building:levels']), ht = parseFloat(t.height)
    const est = !(lv > 0 || ht > 0)
    const levels = lv > 0 ? lv : ht > 0 ? Math.max(1, Math.round(ht / 3.2)) : EST[t.building] ?? (area(ps[0][0]) > 1500 ? 3 : 2)
    if (!est) known++
    const p = { id: e.id, levels, h: ht > 0 ? ht : Math.round(levels * 3.2 * 10) / 10 }
    if (est) p.est = 1
    if (t.name) p.name = t.name
    if (t.building !== 'yes') p.type = t.building
    out.push({ type: 'Feature', properties: p, geometry: geom(ps) })
  }
  console.log(`  층수/높이 실제 태그 ${known} / 추정 ${out.length - known}`)
  await save('daegu-buildings.geojson', FC(out))
}

// tol: 단순화 허용오차(도), minArea: 이보다 작은 면은 생략(m²)
async function mapLayer(file, roads, nature, tol, minArea) {
  const out = [], line = (e) => ({ type: 'LineString', coordinates: simplify(pts(e.geometry), tol).map(([x, y]) => [r5(x), r5(y)]) })
  for (const e of roads) out.push({ type: 'Feature', properties: { kind: 'road', class: e.tags.highway, ...(e.tags.name && { name: e.tags.name }), ...(e.tags.tunnel && { tunnel: 1 }) }, geometry: line(e) })
  for (const e of nature) {
    const t = e.tags, name = t.name && { name: t.name }
    if (/^(river|stream)$/.test(t.waterway ?? '') && e.type === 'way') { out.push({ type: 'Feature', properties: { kind: 'river', class: t.waterway, ...name }, geometry: line(e) }); continue }
    const ps = polygons(e, tol).filter((p) => area(p[0]) >= minArea)
    if (ps.length) out.push({ type: 'Feature', properties: { kind: t.natural === 'wood' || t.landuse === 'forest' ? 'forest' : 'water', ...name }, geometry: geom(ps) })
  }
  const c = {}; out.forEach((f) => (c[f.properties.kind] = (c[f.properties.kind] ?? 0) + 1)); console.log('  ', c)
  await save(file, FC(out))
}
async function cityMap() {
  const roads = await overpass('roads', 'way(area.a)[highway~"^(motorway|trunk|primary|secondary|tertiary)$"];')
  const nature = await overpass('nature', 'wr(area.a)[natural~"^(wood|water)$"];wr(area.a)[landuse~"^(forest|reservoir)$"];way(area.a)[waterway~"^(river|stream)$"];wr(area.a)[waterway=riverbank];')
  await mapLayer('daegu-map.geojson', roads, nature, 0.00004, 0)
}
async function wideMap() { // 대구 주변 광역: 배경용이라 큰 요소만
  const [W, S, E, N] = WIDE_BBOX, b = `(${S},${W},${N},${E})`
  const roads = await overpass('wide-roads', `way[highway~"^(motorway|trunk|primary)$"]${b};`, '')
  const nature = await overpass('wide-nature', `wr[natural~"^(wood|water)$"]${b};wr[landuse~"^(forest|reservoir)$"]${b};way[waterway=river]${b};`, '')
  await mapLayer('daegu-wide-map.geojson', roads, nature, 0.0003, 50000)
}

// Overpass는 IP당 동시 요청 수가 제한되므로 두 줄로만 병렬 실행
const res = await Promise.allSettled([korea(), terrain(), buildings().then(wideMap), districts().then(cityMap)])
const bad = res.filter((r) => r.status === 'rejected')
bad.forEach((b) => console.error('✘', b.reason.message))
process.exit(bad.length ? 1 : 0)
