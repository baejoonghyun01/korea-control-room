// ITS CCTV 목록 저장소. 월 호출 한도가 100건이라 목록을 파일에 하루 동안 보관하고 호출 수를 센다
import fs from 'node:fs'
import { cctvList } from './sources.js'

const FILE = '.cache/its-cctv.json', DAY = 24 * 3600e3
const LIMIT = 95 // 한도 100건에서 여유분을 남긴다
const FRESH = 30 * 60e3 // 이보다 새 목록은 영상 실패로 다시 불러도 달라질 것이 없다
const TYPES = ['ex', 'its'] // 고속도로, 국도. 한 종류에 1건씩 든다
const month = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7)

function read() {
  let s; try { s = JSON.parse(fs.readFileSync(FILE, 'utf8')) } catch { s = {} }
  return { lists: s.lists ?? {}, month: month(), calls: s.month === month() ? s.calls ?? 0 : 0 }
}
function write(s) { fs.mkdirSync('.cache', { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(s)) }

const running = new Map(), failed = new Map()
function call(key, type) { // 동시에 눌러도 한 번만, 실패하면 10분 동안은 다시 부르지 않는다
  if (running.has(type)) return running.get(type)
  const f = failed.get(type); if (f && Date.now() - f.at < 10 * 60e3) return Promise.reject(f.error)
  const p = (async () => {
    const s = read(); if (s.calls >= LIMIT) throw new Error(`이번 달 CCTV 호출 한도에 도달했습니다 (${s.calls}건)`)
    write({ ...s, calls: s.calls + 1 }) // 실패한 호출도 한도에 포함될 수 있어 먼저 센다
    const items = await cctvList(key, type), now = read()
    now.lists[type] = { at: Date.now(), items }; write(now)
  })()
  running.set(type, p)
  p.then(() => failed.delete(type), (error) => failed.set(type, { at: Date.now(), error })).finally(() => running.delete(type))
  return p
}

// refresh: 영상이 재생되지 않은 카메라의 종류('ex' | 'its'). 없으면 하루가 지난 것만 다시 받는다
export async function cctvStore(key, refresh) {
  const lists = read().lists, age = (t) => Date.now() - (lists[t]?.at ?? 0)
  const need = TYPES.filter((t) => age(t) > (t === refresh ? FRESH : DAY))
  const errors = (await Promise.allSettled(need.map((t) => call(key, t)))).filter((r) => r.status === 'rejected').map((r) => r.reason.message)
  const s = read(), got = TYPES.filter((t) => s.lists[t])
  if (!got.length) throw new Error(errors[0] ?? 'CCTV 목록 없음')
  return { at: Math.min(...got.map((t) => s.lists[t].at)), items: got.flatMap((t) => s.lists[t].items), calls: s.calls, note: errors[0] ?? null }
}
