import { useEffect, useState } from 'react'

const files = new Map()
async function pixels(r) { // 색 보정 없이 원본 RGB를 읽는다 (높이값이 색에 담겨 있음)
  const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const c = new OffscreenCanvas(b.width, b.height).getContext('2d', { willReadFrequently: true })
  c.drawImage(b, 0, 0); return c.getImageData(0, 0, b.width, b.height)
}
export function loadJson(name) {
  if (!files.has(name)) files.set(name, fetch(`/data/${name}`).then((r) => { if (!r.ok) throw new Error(`${name} (HTTP ${r.status})`); return name.endsWith('.png') ? pixels(r) : r.json() }))
  return files.get(name)
}
export function useFiles(names) {
  const [s, set] = useState({ data: null, error: null })
  useEffect(() => {
    let on = true
    Promise.all(names.map(loadJson)).then((data) => on && set({ data, error: null }), (e) => on && set({ data: null, error: e.message }))
    return () => { on = false }
  }, [names.join()])
  return s
}
// 주기적으로 갱신. 실패하면 마지막 정상값을 유지하고 error만 채운다
// store를 주면 마지막 값을 localStorage에 저장해 새로고침 직후 바로 보여 준다
const load = (k) => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* 저장 공간이 막혀도 화면은 동작 */ } }
export function usePoll(url, ms, store) {
  const [s, set] = useState(() => ({ data: store ? load(store) : null, error: null }))
  useEffect(() => {
    let on = true
    const run = async () => {
      try {
        const r = await fetch(url).catch(() => { throw new Error('관제 서버에 연결할 수 없음') })
        const j = await r.json().catch(() => { throw new Error(`관제 서버 응답 오류 (HTTP ${r.status})`) })
        if (!r.ok) throw new Error(j.error)
        if (!on) return
        const { error = null, ...data } = j // error가 있으면 data는 대체값
        if (store && !error) save(store, data)
        // 대체값은 저장된 실측값이 없을 때만 쓴다
        set((p) => ({ data: error && p.data && !p.fallback ? p.data : data, error, fallback: !!error && (!p.data || !!p.fallback) }))
      } catch (e) { on && set((p) => ({ ...p, error: e.message })) }
    }
    run(); const t = setInterval(run, ms)
    return () => { on = false; clearInterval(t) }
  }, [url, ms])
  return s
}
