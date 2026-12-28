// /api/* 프록시. vite dev와 vite preview 양쪽에서 동작한다.
import { air, weather } from './sources.js'
import { cctvStore } from './cctv-store.js'

export default function api(env) {
  const cache = new Map()
  const memo = (k, ttl, fn) => {
    const c = cache.get(k)
    if (c && Date.now() < c.exp) return c.p
    const p = fn(); cache.set(k, { p, exp: Date.now() + ttl }); p.then((v) => v?.error && cache.delete(k), () => cache.delete(k)); return p
  }
  const routes = {
    '/api/air': () => memo('air', 5 * 60e3, () => air(env.DATA_GO_KR_KEY)),
    '/api/weather': () => memo('weather', 10 * 60e3, weather),
    '/api/cctv': async (q) => { if (!env.ITS_KEY) throw new Error('.env에 ITS_KEY가 없음'); return cctvStore(env.ITS_KEY, q.get('refresh')) },
  }
  const install = (server) => { server.middlewares.use(async (req, res, next) => {
    const fn = routes[req.url.split('?')[0]]
    if (!fn) return next()
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    try { res.end(JSON.stringify(await fn(new URLSearchParams(req.url.split('?')[1])))) } catch (e) {
      console.error(req.url, e.message, e.cause?.code ?? '')
      res.statusCode = 502; res.end(JSON.stringify({ error: `${e.message}${e.cause?.code ? ` (${e.cause.code})` : ''}` }))
    }
  }) }
  return { name: 'control-api', configureServer: install, configurePreviewServer: install }
}
