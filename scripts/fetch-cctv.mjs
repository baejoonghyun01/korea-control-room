// 대구 CCTV 목록 → public/data/daegu-cctv.json
// ITS_KEY가 있으면 국가교통정보센터 목록, 없으면 OSM에 등록된 CCTV 위치. 영상 주소는 만료될 수 있어 저장하지 않고 실행 중 /api/cctv로 받는다.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { cctv } from '../server/sources.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { ITS_KEY } = loadEnv('development', ROOT, '')
let source, items
if (ITS_KEY) {
  source = '국가교통정보센터(ITS)'
  items = (await cctv(ITS_KEY)).map(({ url, ...c }) => c)
} else {
  source = 'OpenStreetMap'
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', headers: { 'User-Agent': 'osm-data-script/1.0' }, signal: AbortSignal.timeout(60000),
    body: new URLSearchParams({ data: '[out:json][timeout:50];rel["ISO3166-2"="KR-27"]["boundary"="administrative"];map_to_area->.a;nwr(area.a)[man_made=surveillance];out center tags;' }) })
  if (!r.ok) throw new Error(`Overpass HTTP ${r.status}`)
  items = (await r.json()).elements.map((e) => ({ id: `osm-${e.id}`, name: e.tags.name ?? `CCTV ${e.id}`, lon: e.lon ?? e.center.lon, lat: e.lat ?? e.center.lat }))
}
if (!items.length) throw new Error('CCTV 목록이 비어 있어 저장하지 않았습니다')
await fs.writeFile(path.join(ROOT, 'public/data/daegu-cctv.json'), JSON.stringify({ source, updated: new Date().toISOString(), items }, null, 1))
console.log(`✔ daegu-cctv.json  ${items.length}대 (${source})`)
