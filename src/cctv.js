import { useCallback, useRef, useState } from 'react'

// CCTV 목록. 월 호출 한도(100건)를 아끼려고 버튼을 누를 때만 읽고, 받은 목록은 하루 동안 localStorage에서 꺼내 쓴다
const KEY = 'korea-control:cctv', DAY = 24 * 3600e3
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null } }

export function useCctv() {
  const [s, set] = useState({ data: null, error: null, busy: false }), running = useRef(null)
  const request = useCallback((type) => (running.current ??= (async () => {
    set((p) => ({ ...p, busy: true, error: null }))
    try {
      const r = await fetch(`/api/cctv${type ? `?refresh=${type}` : ''}`).catch(() => { throw new Error('관제 서버에 연결할 수 없음') })
      const data = await r.json().catch(() => { throw new Error(`HTTP ${r.status}`) })
      if (!r.ok) throw new Error(data.error)
      try { localStorage.setItem(KEY, JSON.stringify(data)) } catch { /* 저장 공간이 막혀도 서버 저장본이 있어 추가 호출은 없다 */ }
      set({ data, error: data.note, busy: false }); return data
    } catch (e) { // 지난 목록이라도 있으면 계속 보여 준다
      set((p) => ({ data: p.data ?? load(), error: e.message, busy: false })); throw e
    } finally { running.current = null }
  })()), [])
  const open = useCallback(() => { // 버튼을 켤 때
    const saved = load()
    if (saved?.items && Date.now() - saved.at < DAY) set({ data: saved, error: null, busy: false })
    else request().catch(() => {})
  }, [request])
  return { ...s, open, refresh: request }
}
