import * as THREE from 'three'
import { px, pn, polys, metersToY } from '../geo.js'
import { LAND_TOP } from './Korea.jsx'

const attr = (a, n) => new THREE.Float32BufferAttribute(a, n)
const outer = (districts) => districts.features.find((f) => f.properties.level === 'city').geometry

// 시 전체를 덮는 지형. 고도 격자점을 그대로 정점으로 써서 terrain.y()와 표면이 정확히 일치한다
export function cityMesh(t, districts) {
  const pts = polys(outer(districts)).flatMap((p) => p[0]), lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1])
  const dx = (t.E - t.W) / (t.cols - 1), dy = (t.N - t.S) / (t.rows - 1)
  const i0 = Math.floor((Math.min(...lons) - t.W) / dx) - 1, i1 = Math.ceil((Math.max(...lons) - t.W) / dx) + 1
  const j0 = Math.floor((t.N - Math.max(...lats)) / dy) - 1, j1 = Math.ceil((t.N - Math.min(...lats)) / dy) + 1
  const nx = i1 - i0 + 1, ny = j1 - j0 + 1, pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2), idx = new Uint32Array((nx - 1) * (ny - 1) * 6)
  for (let j = 0, k = 0, q = 0; j < ny; j++) for (let i = 0; i < nx; i++, k++) {
    const lon = t.W + (i0 + i) * dx, lat = t.N - (j0 + j) * dy
    pos.set([px(lon), metersToY(t.heights[(j0 + j) * t.cols + i0 + i]), -pn(lat)], k * 3); uv.set([i / (nx - 1), 1 - j / (ny - 1)], k * 2)
    if (i < nx - 1 && j < ny - 1) { idx.set([k, k + nx, k + 1, k + 1, k + nx, k + nx + 1], q); q += 6 }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geometry.setIndex(new THREE.BufferAttribute(idx, 1))
  geometry.computeVertexNormals()
  return { geometry, box: [t.W + i0 * dx, t.N - j1 * dy, t.W + i1 * dx, t.N - j0 * dy] }
}

export function skirt(t, districts) { // 시 경계를 따라 지형 단면을 세운다
  const pos = []
  for (const p of polys(outer(districts))) for (const r of p) for (let i = 1; i < r.length; i++) {
    const [a, b] = [r[i - 1], r[i]], n = Math.max(1, Math.ceil(Math.hypot(px(b[0]) - px(a[0]), pn(b[1]) - pn(a[1])) / 0.1))
    for (let k = 0; k < n; k++) {
      const [A, B] = [k / n, (k + 1) / n].map((s) => { const x = a[0] + (b[0] - a[0]) * s, y = a[1] + (b[1] - a[1]) * s; return [px(x), t.y(x, y), -pn(y)] })
      pos.push(...A, A[0], LAND_TOP, A[2], ...B, ...B, A[0], LAND_TOP, A[2], B[0], LAND_TOP, B[2])
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', attr(pos, 3)); g.computeVertexNormals(); return g
}

export const TEX = 4096
const COLOR = { land: '#59636a', forest: '#a5d38a', water: '#1f78d8', road: '#d9dde0' }
const ROAD_M = { tertiary: 11, secondary: 16, primary: 22, trunk: 28, motorway: 34 } // 등급별 폭(m), 큰 길이 위로
const roadsOf = (map) => map.features.filter((f) => f.properties.kind === 'road' && !f.properties.tunnel)
// 숲, 하천, 도로를 텍스처 한 장에 그린다. 시 경계 밖은 투명
export function paintGround(canvas, [W, S, E, N], districts, map, show) {
  const M = TEX / ((pn(N) - pn(S)) * 1000) // 1m당 픽셀
  canvas.height = TEX; canvas.width = Math.round((px(E) - px(W)) * 1000 * M)
  const c = canvas.getContext('2d'), X = (lon) => ((lon - W) / (E - W)) * canvas.width, Y = (lat) => ((N - lat) / (N - S)) * TEX
  const trace = (r) => r.forEach((q, i) => (i ? c.lineTo(X(q[0]), Y(q[1])) : c.moveTo(X(q[0]), Y(q[1]))))
  const path = (g) => { c.beginPath(); for (const p of polys(g)) for (const r of p) { trace(r); c.closePath() } }
  const area = (f) => { path(f.geometry); c.fill('evenodd') }
  const line = (f, m) => { c.lineWidth = Math.max(1, m * M); c.beginPath(); trace(f.geometry.coordinates); c.stroke() }
  const kind = (k) => map.features.filter((f) => f.properties.kind === k)
  path(outer(districts)); c.clip('evenodd')
  c.lineJoin = c.lineCap = 'round'
  c.fillStyle = COLOR.land; c.fillRect(0, 0, canvas.width, TEX)
  if (show.forest) { c.fillStyle = COLOR.forest; kind('forest').forEach(area) }
  if (show.water) {
    c.fillStyle = c.strokeStyle = COLOR.water; kind('water').forEach(area)
    for (const f of kind('river')) line(f, f.properties.class === 'river' ? 30 : 10)
  }
  if (show.roads) { c.strokeStyle = COLOR.road; for (const k in ROAD_M) for (const f of roadsOf(map)) if (f.properties.class === k) line(f, ROAD_M[k]) }
}

// 가까이에서도 선명하도록 텍스처 도로 위에 얹는 띠
export function roadMesh(t, districts, map, [W, S, E, N]) {
  const w = 1024, h = 1536, c = new OffscreenCanvas(w, h).getContext('2d') // 시 경계 안팎 판정용
  c.beginPath(); for (const p of polys(outer(districts))) for (const r of p) { r.forEach(([a, b], i) => c[i ? 'lineTo' : 'moveTo'](((a - W) / (E - W)) * w, ((N - b) / (N - S)) * h)); c.closePath() }
  c.fill('evenodd'); const mask = c.getImageData(0, 0, w, h).data
  const inside = ([a, b]) => { const i = Math.floor(((a - W) / (E - W)) * w), j = Math.floor(((N - b) / (N - S)) * h); return i >= 0 && j >= 0 && i < w && j < h && mask[(j * w + i) * 4 + 3] > 127 }
  const pos = [], idx = [], order = Object.keys(ROAD_M)
  for (const f of roadsOf(map)) {
    const half = ROAD_M[f.properties.class] / 2000, lift = 0.003 + order.indexOf(f.properties.class) * 0.0005, src = f.geometry.coordinates, p = [src[0]]
    for (let i = 1; i < src.length; i++) {
      const a = src[i - 1], b = src[i], n = Math.max(1, Math.ceil(Math.hypot(px(b[0]) - px(a[0]), pn(b[1]) - pn(a[1])) / 0.05))
      for (let s = 1; s <= n; s++) p.push([a[0] + ((b[0] - a[0]) * s) / n, a[1] + ((b[1] - a[1]) * s) / n])
    }
    let prev = false
    p.forEach((q, i) => {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], dx = px(b[0]) - px(a[0]), dy = pn(b[1]) - pn(a[1]), L = Math.hypot(dx, dy) || 1
      const nx = (-dy / L) * half, ny = (dx / L) * half, base = pos.length / 3, y = t.y(...q) + lift, on = inside(q)
      pos.push(px(q[0]) + nx, y, -(pn(q[1]) + ny), px(q[0]) - nx, y, -(pn(q[1]) - ny))
      if (on && prev) idx.push(base - 2, base - 1, base, base, base - 1, base + 1)
      prev = on
    })
  }
  const g = new THREE.BufferGeometry(), normal = new Float32Array(pos.length); for (let i = 1; i < normal.length; i += 3) normal[i] = 1
  g.setAttribute('position', attr(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(normal, 3)); g.setIndex(idx); return g
}
export const ROAD_COLOR = COLOR.road

export const FLOOR_M = 3
const GRAY = new THREE.Color('#a4abb0'), PICK = new THREE.Color('#ff9d5c')
// 건물을 층수 × 3m 블록으로 세워 지오메트리 하나로 합친다. ends[i]는 i번째 건물의 정점 끝
export function buildingMesh(t, features) {
  const pos = [], idx = [], ends = []
  for (const f of features) {
    const parts = polys(f.geometry)
    const H = metersToY(f.properties.levels * FLOOR_M)
    for (const poly of parts) {
      const rings = poly.map((r, i) => {
        const q = r.slice(0, -1).map(([a, b]) => new THREE.Vector2(px(a), pn(b)))
        return THREE.ShapeUtils.isClockWise(q) === (i === 0) ? q.reverse() : q
      })
      // 지붕은 바닥 평균 높이 + 층수, 밑면은 가장 낮은 모서리 아래까지 내려 비탈에서 뜨지 않게 한다
      const ground = poly[0].map((p) => t.y(...p)), top = ground.reduce((s, y) => s + y, 0) / ground.length + H, y0 = Math.min(...ground) - 0.003
      const first = pos.length / 3
      let start = first
      for (const q of rings) {
        const n = q.length
        q.forEach((v, i) => {
          pos.push(v.x, y0, -v.y, v.x, top, -v.y);
          const a = start + i * 2, b = start + ((i + 1) % n) * 2
          idx.push(a, b, a + 1, a + 1, b, b + 1)
        })
        start += n * 2
      }
      for (const tri of THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) idx.push(...tri.map((i) => first + i * 2 + 1))
    }
    ends.push(pos.length / 3)
  }
  const g = new THREE.BufferGeometry(), n = pos.length / 3
  g.setAttribute('position', attr(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setIndex(idx)
  tint(g, 0, n, false)
  return { geometry: g, list: features, ends }
}
export function tint(g, from, to, picked) { // 정점 색만 바꿔 선택한 건물을 강조
  const c = picked ? PICK : GRAY, a = g.attributes.color
  for (let i = from; i < to; i++) { const k = i % 2 ? 1 : 0.6; a.setXYZ(i, c.r * k, c.g * k, c.b * k) } // 아래쪽을 어둡게
  a.needsUpdate = true
}
