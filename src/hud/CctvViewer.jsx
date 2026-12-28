import { useEffect, useRef, useState } from 'react'
import Hls from 'hls.js'

const WAIT = 20000 // 이 시간 안에 첫 화면이 안 나오면 재생 실패로 본다

// 화면 가운데 영상 창. 재생이 안 될 때만 목록을 한 번 다시 받아 새 주소로 시도한다
export default function CctvViewer({ cam, area, onRefresh, onClose }) {
  const video = useRef(), close = useRef(), retried = useRef(false), [state, setState] = useState('연결하는 중'), [playing, setPlaying] = useState(false), [failed, setFailed] = useState(false)
  useEffect(() => { close.current.focus() }, [])
  useEffect(() => {
    let on = true, hls
    const v = video.current
    setPlaying(false); setFailed(false)
    const giveUp = (why) => { if (on) { setFailed(true); setState(why) } }
    const fail = async () => {
      if (!on) return
      clearTimeout(timer); hls?.destroy(); hls = null; v.onerror = null
      if (!cam.url) return giveUp('이 카메라는 영상 주소가 없습니다')
      if (retried.current) return giveUp('이 카메라는 지금 영상을 보내지 않습니다')
      retried.current = true; setState('영상 주소를 새로 받는 중')
      try {
        const next = (await onRefresh(cam.type)).items.find((c) => c.id === cam.id)
        if (!next?.url || next.url === cam.url) giveUp('이 카메라는 지금 영상을 보내지 않습니다') // 주소가 바뀌었으면 cam.url이 갱신되어 다시 시도된다
      } catch (e) { giveUp(`영상 주소를 새로 받지 못했습니다: ${e.message}`) }
    }
    const timer = setTimeout(fail, WAIT)
    v.onloadeddata = () => { clearTimeout(timer); on && setPlaying(true) }
    setState(retried.current ? '새 주소로 다시 연결하는 중' : '연결하는 중')
    if (!cam.url) fail()
    else if (Hls.isSupported()) { hls = new Hls(); hls.on(Hls.Events.ERROR, (_, d) => d.fatal && fail()); hls.loadSource(cam.url); hls.attachMedia(v) }
    else { v.onerror = fail; v.src = cam.url } // Safari는 HLS를 직접 재생
    return () => { on = false; clearTimeout(timer); hls?.destroy(); v.onloadeddata = v.onerror = null; v.removeAttribute('src') }
  }, [cam.id, cam.url])
  return <section className="viewer" role="dialog" aria-label={`CCTV ${cam.name}`}>
    <video ref={video} autoPlay muted playsInline controls={playing} />
    {!playing && <div className="intro">
      <h2>{cam.name}</h2><p>{[area, cam.road].filter(Boolean).join(' · ')}</p><p>위도 {cam.lat.toFixed(5)}, 경도 {cam.lon.toFixed(5)}</p>
      <p className={failed ? 'warn' : 'wait'} role="status">{state}</p>
    </div>}
    <button ref={close} className="x" onClick={onClose} aria-label="CCTV 닫기">×</button>
  </section>
}
