import * as THREE from 'three'
import { px, pn, polys } from '../geo.js'

const inRing = (r, x, y) => {
  let on = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) on = !on
  return on
}
const radius = (g) => { // 면적이 같은 원의 반지름 (km)
  let a = 0
  for (const [r] of polys(g)) for (let i = 1; i < r.length; i++) a += (px(r[i - 1][0]) * pn(r[i][1]) - px(r[i][0]) * pn(r[i - 1][1])) / 2
  return Math.sqrt(Math.abs(a) / Math.PI)
}
export const zoneAt = (zones, lon, lat) => zones.find((z) => lon >= z.box[0] && lon <= z.box[2] && lat >= z.box[1] && lat <= z.box[3] && z.rings.some((r) => inRing(r, lon, lat)))

// 구별 경계, 건물 묶음, 클로즈업 위치. rest는 어느 구에도 들지 않은 건물
export function makeZones(districts, buildings) {
  const zones = districts.features.filter((f) => f.properties.level === 'district').map((f) => {
    const rings = polys(f.geometry).map((p) => p[0]), xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1])
    return { name: f.properties.name, geometry: f.geometry, rings, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], r: radius(f.geometry), list: [] }
  })
  const rest = []
  for (const f of buildings.features) (zoneAt(zones, ...polys(f.geometry)[0][0][0])?.list ?? rest).push(f)
  const lo = Math.log(Math.min(...zones.map((z) => z.r))), hi = Math.log(Math.max(...zones.map((z) => z.r)))
  zones.forEach((z, i) => {
    z.dist = 1 + 1.5 * ((Math.log(z.r) - lo) / (hi - lo)) // 가장 작은 구 1km ~ 가장 큰 구 2.5km
    z.period = 3 + (i - (zones.length - 1) / 2) * 0.13 // 3초 안팎으로 조금씩 다르게
    // 넓은 구는 한가운데가 산이라, 건물이 가장 많이 모인 1km 칸을 본다
    const cells = new Map()
    for (const f of z.list) { const [a, b] = polys(f.geometry)[0][0][0], k = `${Math.floor(px(a))},${Math.floor(pn(b))}`; const c = cells.get(k) ?? [0, 0, 0]; c[0]++; c[1] += a; c[2] += b; cells.set(k, c) }
    const top = [...cells.values()].sort((a, b) => b[0] - a[0])[0]
    z.center = top ? [top[1] / top[0], top[2] / top[0]] : [(z.box[0] + z.box[2]) / 2, (z.box[1] + z.box[3]) / 2]
  })
  return { zones, rest }
}

// 볼록 다각형으로 다각형을 자른다 (Sutherland–Hodgman)
function clip(ring, hull) {
  let out = ring
  const s = Math.sign((hull[1][0] - hull[0][0]) * (hull[2][1] - hull[0][1]) - (hull[1][1] - hull[0][1]) * (hull[2][0] - hull[0][0]))
  for (let e = 0; e < hull.length && out.length; e++) {
    const [ax, ay] = hull[e], [bx, by] = hull[(e + 1) % hull.length], d = (p) => s * ((bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax)), src = out
    out = []
    for (let i = 0; i < src.length; i++) {
      const p = src[i], q = src[(i + 1) % src.length], dp = d(p), dq = d(q)
      if (dp >= 0) out.push(p)
      if (dp >= 0 !== dq >= 0) { const k = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]) }
    }
  }
  return out
}

// 구 모양대로 자른 지형 덮개. 안쪽은 지형 격자를 그대로, 경계 칸은 구 경계선으로 잘라 쓴다
export function coverMesh(t, zone, lift) {
  const dx = (t.E - t.W) / (t.cols - 1), dy = (t.N - t.S) / (t.rows - 1), pos = [], idx = [], grid = new Map()
  const put = (x, y) => { const lon = t.W + x * dx, lat = t.N - y * dy; pos.push(px(lon), t.y(lon, lat) + lift, -pn(lat)); return pos.length / 3 - 1 }
  const node = (i, j) => { const k = j * t.cols + i; if (!grid.has(k)) grid.set(k, put(i, j)); return grid.get(k) }
  for (const src of zone.rings) {
    const r = src.slice(0, -1).map(([a, b]) => [(a - t.W) / dx, (t.N - b) / dy]), edge = new Set()
    r.forEach((p, i) => { const q = r[(i + 1) % r.length], n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) * 20) || 1; for (let k = 0; k <= n; k++) edge.add(Math.floor(p[1] + ((q[1] - p[1]) * k) / n) * t.cols + Math.floor(p[0] + ((q[0] - p[0]) * k) / n)) })
    const xs = r.map((p) => p[0]), ys = r.map((p) => p[1])
    const x0 = Math.floor(Math.min(...xs)), x1 = Math.max(...xs)
    for (let j = Math.floor(Math.min(...ys)); j <= Math.max(...ys); j++) {
     const row = clip(r, [[x0 - 1, j], [x0 - 1, j + 1], [x1 + 1, j + 1], [x1 + 1, j]]) // 한 줄만 남겨 이후 계산을 줄인다
     for (let i = x0; i <= x1; i++) {
      if (!edge.has(j * t.cols + i)) {
        if (inRing(row, i + 0.5, j + 0.5)) { const a = node(i, j), b = node(i + 1, j), c = node(i, j + 1), d = node(i + 1, j + 1); idx.push(a, c, b, b, c, d) }
        continue
      }
      for (const tri of [[[i, j], [i, j + 1], [i + 1, j]], [[i + 1, j], [i, j + 1], [i + 1, j + 1]]]) {
        const c = clip(row, tri).map(([x, y]) => new THREE.Vector2(x, y)); if (c.length < 3) continue
        const base = pos.length / 3; c.forEach((v) => put(v.x, v.y))
        for (const f of THREE.ShapeUtils.triangulateShape(c, [])) idx.push(...f.map((k) => base + k))
      }
     }
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setIndex(idx)
}

export function borderPoints(t, zone, lift) { // 땅을 따라가는 경계선 (선분 쌍)
  const out = []
  for (const r of zone.rings) for (let i = 1; i < r.length; i++) {
    const a = r[i - 1], b = r[i], n = Math.max(1, Math.ceil(Math.hypot(px(b[0]) - px(a[0]), pn(b[1]) - pn(a[1])) / 0.05))
    for (let k = 0; k < n; k++) for (const s of [k / n, (k + 1) / n]) { const x = a[0] + (b[0] - a[0]) * s, y = a[1] + (b[1] - a[1]) * s; out.push([px(x), t.y(x, y) + lift, -pn(y)]) }
  }
  return out
}
