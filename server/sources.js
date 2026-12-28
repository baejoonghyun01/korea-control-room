// 외부 API 호출과 정규화. 개발 서버(server/api.js)와 scripts/fetch-cctv.mjs가 함께 쓴다.
import { ANCHORS, DAEGU_BBOX, DAEGU_GU } from '../src/regions.js'

const get = (url) => fetch(url, { signal: AbortSignal.timeout(12000) })
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null }
const mean = (a, d = 1) => { const v = a.filter((x) => x != null); return v.length ? +(v.reduce((s, x) => s + x, 0) / v.length).toFixed(d) : null }
// 포털은 인코딩/디코딩 키를 둘 다 주므로 어느 쪽을 넣어도 되게 한다
const enc = (k) => (/%[0-9A-F]{2}/i.test(k) ? k : encodeURIComponent(k))

// 공공데이터포털은 응답이 수시로 늦는다. 6초를 넘기거나 연결이 끊기면 최대 3번 다시 요청한다.
// 인증키 오류처럼 응답이 온 실패는 다시 요청해도 같으므로 바로 알린다
const WAIT = 6000, RETRIES = 3
async function getPatiently(url, retries) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(WAIT) })
      return { status: r.status, text: await r.text() } // 본문 수신까지 6초 안에 끝나야 한다
    } catch (e) {
      const late = e.name === 'TimeoutError'
      console.warn(`공공데이터포털 ${late ? '6초 초과' : '연결 실패'} (${i + 1}/${retries + 1})`)
      if (i >= retries) throw new Error(`${late ? '6초 안에 응답이 없음' : `연결 실패${e.cause?.code ? ` ${e.cause.code}` : ''}`}${retries ? `, ${retries}번 다시 요청함` : ''}`)
    }
  }
}

async function dataGo(path, key, params, retries = RETRIES) {
  const r = await getPatiently(`https://apis.data.go.kr/B552584/${path}?serviceKey=${enc(key)}&returnType=json&${new URLSearchParams(params)}`, retries)
  const t = r.text
  let j; try { j = JSON.parse(t) } catch {
    throw new Error(t.match(/<(?:returnAuthMsg|errMsg)>([^<]+)/)?.[1] ?? `HTTP ${r.status}`)
  }
  const h = j.response?.header
  if (h?.resultCode !== '00') throw new Error(h?.resultMsg ?? j.OpenAPI_ServiceResponse?.cmmMsgHeader?.returnAuthMsg ?? `HTTP ${r.status}`)
  return j.response.body.items
}

const latest = (rows) => rows.map((r) => r.time).filter(Boolean).sort().at(-1) ?? null
let stationCoords // 측정소 위치는 거의 바뀌지 않으므로 프로세스 동안 재사용
async function airKorea(key) {
  const [items, list] = await Promise.all([
    dataGo('ArpltnInforInqireSvc/getCtprvnRltmMesureDnsty', key, { sidoName: '전국', numOfRows: 1000, pageNo: 1, ver: '1.3' }),
    stationCoords ?? dataGo('MsrstnInfoInqireSvc/getMsrstnList', key, { addr: '대구', numOfRows: 100, pageNo: 1 }, 0).catch(() => null)])
  stationCoords = list ?? undefined
  const rows = items.map((i) => ({ sido: i.sidoName, name: i.stationName, time: i.dataTime, pm10: num(i.pm10Value), pm25: num(i.pm25Value), o3: num(i.o3Value), no2: num(i.no2Value) }))
  if (!rows.length) throw new Error('측정값 없음')
  const sido = {}
  for (const k of Object.keys(ANCHORS)) {
    const s = rows.filter((r) => r.sido === k)
    sido[k] = { pm10: mean(s.map((r) => r.pm10)), pm25: mean(s.map((r) => r.pm25)), o3: mean(s.map((r) => r.o3), 3), no2: mean(s.map((r) => r.no2), 3), count: s.length, time: latest(s) }
  }
  // 명세상 dmX=위도, dmY=경도
  const pos = new Map((list ?? []).map((s) => [s.stationName, [num(s.dmY), num(s.dmX)]]))
  const points = rows.filter((r) => r.sido === '대구' && pos.get(r.name)?.every((v) => v != null)).map((r) => ({ ...r, lon: pos.get(r.name)[0], lat: pos.get(r.name)[1] }))
  return { source: 'airkorea', label: '에어코리아 실시간 측정', time: latest(rows), sido, points,
    note: list ? null : '측정소정보 API 활용신청이 필요합니다 (대구 측정소 위치)' }
}

async function openMeteo(error) {
  const names = [...Object.keys(ANCHORS), ...Object.keys(DAEGU_GU)], at = [...Object.values(ANCHORS), ...Object.values(DAEGU_GU)]
  const r = await get(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${at.map((p) => p[1])}&longitude=${at.map((p) => p[0])}&current=pm10,pm2_5,ozone,nitrogen_dioxide&timezone=Asia/Seoul`)
  if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`)
  const vals = (await r.json()).map(({ current: c }) => ({ pm10: c.pm10, pm25: c.pm2_5, // µg/m³ → ppm (20℃)
    o3: c.ozone == null ? null : +(c.ozone / 1996).toFixed(3), no2: c.nitrogen_dioxide == null ? null : +(c.nitrogen_dioxide / 1913).toFixed(3), time: c.time.replace('T', ' ') }))
  const n = Object.keys(ANCHORS).length, sido = {}
  names.slice(0, n).forEach((k, i) => (sido[k] = vals[i]))
  return { source: 'open-meteo', label: 'CAMS 대기모델 추정 (Open-Meteo)', time: vals[0].time, sido,
    points: names.slice(n).map((name, i) => ({ name, lon: at[n + i][0], lat: at[n + i][1], ...vals[n + i] })), error }
}

export async function air(key) {
  let reason = '.env에 DATA_GO_KR_KEY가 없음'
  if (key) try { return await airKorea(key) } catch (e) { reason = e.message }
  // 실패 이유(error)를 함께 보내 화면에 표시한다. 대체값도 못 받으면 원래 이유를 알린다
  try { return await openMeteo(reason) } catch { throw new Error(reason) }
}

export async function weather() {
  const names = Object.keys(DAEGU_GU), at = [[128.6, 35.87], ...Object.values(DAEGU_GU)] // 도심 + 구·군별
  const r = await get(`https://api.open-meteo.com/v1/forecast?latitude=${at.map((p) => p[1])}&longitude=${at.map((p) => p[0])}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation,weather_code&wind_speed_unit=ms&timezone=Asia/Seoul`)
  if (!r.ok) throw new Error(`Open-Meteo HTTP ${r.status}`)
  const [city, ...gu] = (await r.json()).map(({ current: c }) => ({ time: c.time.replace('T', ' '), temp: c.temperature_2m, humidity: c.relative_humidity_2m, wind: c.wind_speed_10m, windDir: c.wind_direction_10m, rain: c.precipitation, code: c.weather_code }))
  return { ...city, gu: Object.fromEntries(names.map((n, i) => [n, gu[i]])) }
}

export function parseCctv(text) { // JSON/XML 응답을 모두 처리 (샘플 키는 getType=json에도 XML로 답함)
  if (text.trimStart().startsWith('{')) {
    const j = JSON.parse(text), d = j.response?.data
    if (!j.response) throw new Error(j.header?.resultMsg ?? j.resultMsg ?? '응답 형식 오류')
    return d ? [].concat(d) : []
  }
  if (!text.includes('<response')) throw new Error(text.match(/<resultMsg>([^<]+)/)?.[1] ?? '응답 형식 오류')
  const un = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  return [...text.matchAll(/<data>([\s\S]*?)<\/data>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/<(\w+)>([^<]*)<\/\1>/g)].map((x) => [x[1], un(x[2])])))
}

// type: 'ex' 고속도로, 'its' 국도. 부를 때마다 월 한도 1건을 쓴다
export async function cctvList(key, type) {
  const [minX, minY, maxX, maxY] = DAEGU_BBOX
  const r = await get(`https://openapi.its.go.kr:9443/cctvInfo?${new URLSearchParams({ apiKey: key, type, cctvType: 4, minX, maxX, minY, maxY, getType: 'json' })}`)
  if (!r.ok) throw new Error(`ITS HTTP ${r.status}`)
  const list = parseCctv(await r.text()).map((c) => ({ name: c.cctvname, lon: +c.coordx, lat: +c.coordy, road: type === 'ex' ? '고속도로' : '국도', type, url: c.cctvurl }))
  return list.filter((c) => c.lon >= minX && c.lon <= maxX && c.lat >= minY && c.lat <= maxY).map((c) => ({ id: `${c.name}@${c.lon},${c.lat}`, ...c }))
}
export const cctv = async (key) => (await Promise.all(['ex', 'its'].map((t) => cctvList(key, t)))).flat()
