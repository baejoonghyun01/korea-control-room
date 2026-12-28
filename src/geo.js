import * as THREE from 'three'

// 하나의 연속된 월드 좌표를 쓴다: 1 unit = 1km, 원점 = 대구 도심, +x 동쪽, -z 북쪽
const LON0 = 128.6, LAT0 = 35.87, KX = 111.32 * Math.cos((LAT0 * Math.PI) / 180), KY = 110.95
export const px = (lon) => (lon - LON0) * KX
export const pn = (lat) => (lat - LAT0) * KY // 북쪽 +
export const world = (lon, lat, y = 0) => [px(lon), y, -pn(lat)]
export const lonLat = (x, z) => [LON0 + x / KX, LAT0 - z / KY]
export const metersToY = (m) => m / 1000 // 높이 과장 없음

export const polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates)
export function toShapes(g) {
  const ring = (r) => r.map(([a, b]) => new THREE.Vector2(px(a), pn(b)))
  return polys(g).map(([o, ...h]) => { const s = new THREE.Shape(ring(o)); s.holes = h.map((r) => new THREE.Path(ring(r))); return s })
}

// 경계값은 한국 환경기준 4단계: PM10 30/80/150, PM2.5 15/35/75 (µg/m³)
export const GRADES = [
  { name: '좋음', color: '#5cc8f5', range: '0~30' }, { name: '보통', color: '#2fae4e', range: '31~80' },
  { name: '주의', color: '#c98f2c', range: '81~150' }, { name: '나쁨', color: '#dc3a30', range: '151~' }]
export const DAEGU_PINK = '#ff7fb8'
export const NO_DATA = { name: '측정값 없음', color: '#66757e' }
const g = (x, lim) => (x == null ? -1 : lim.filter((l) => x > l).length)
// 시도 지도: 표시하는 수치(PM10)와 색이 항상 일치하도록 PM10만 본다
export const gradePm10 = (v) => GRADES[g(v?.pm10 == null ? null : Math.round(v.pm10), [30, 80, 150])] ?? NO_DATA
// 대구 상세: PM10과 PM2.5 중 나쁜 쪽
export function grade(v) {
  return GRADES[Math.max(g(v?.pm10, [30, 80, 150]), g(v?.pm25, [15, 35, 75]))] ?? NO_DATA
}

// daegu-terrain.png (terrarium) → 고도 격자
export function makeTerrain(img, [W, S, E, N]) {
  const { width: cols, height: rows, data } = img, heights = new Float32Array(cols * rows)
  for (let k = 0; k < heights.length; k++) heights[k] = data[k * 4] * 256 + data[k * 4 + 1] + data[k * 4 + 2] / 256 - 32768
  const at = (i, j) => heights[Math.min(rows - 1, Math.max(0, j)) * cols + Math.min(cols - 1, Math.max(0, i))]
  const meters = (lon, lat) => {
    const x = ((lon - W) / (E - W)) * (cols - 1), y = ((N - lat) / (N - S)) * (rows - 1)
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j
    // 지형 메시의 삼각형과 같은 대각선으로 보간해 도로와 건물이 표면에 정확히 붙는다
    const b = at(i + 1, j), c = at(i, j + 1)
    if (u + v <= 1) { const a = at(i, j); return a + u * (b - a) + v * (c - a) }
    const d = at(i + 1, j + 1); return d + (1 - u) * (c - d) + (1 - v) * (b - d)
  }
  return { W, S, E, N, cols, rows, heights, meters, y: (lon, lat) => metersToY(meters(lon, lat)) }
}
