import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { config } from './config.js'
import { openStore } from './store.js'
import { chat, HttpError } from './chat.js'

const files = new Map(Object.entries({
  '/':'text/html; charset=utf-8', '/index.html':'text/html; charset=utf-8',
  '/style.css':'text/css', '/app.js':'text/javascript', '/logo.svg':'image/svg+xml',
  '/sky.webp':'image/webp','/capabilities.webp':'image/webp',
  '/robots.txt':'text/plain','/sitemap.xml':'application/xml'
}))
function json(res, status, obj) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(obj))
}

export function createApp(cfg, db) {
  return createServer({requestTimeout:30000,headersTimeout:15000},async (req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'")
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Cache-Control','no-store')
    try {
      const path = req.url.split('?')[0]
      const get = req.method === 'GET' || req.method === 'HEAD'
      if (get && files.has(path)) {
        const data = await readFile(new URL('../public'+(path==='/'?'/index.html':path),import.meta.url))
        res.writeHead(200,{'Content-Type':files.get(path),'Cache-Control':path.endsWith('webp')?'public, max-age=86400':'no-cache'})
        return res.end(data)
      }
      if (get && path === '/healthz') return json(res,200,{ok:true,inference_configured:cfg.site.live})
      if (get && path === '/api/config') return json(res,200,cfg.site)
      if (get && path === '/v1/models') {
        if (cfg.provider) return json(res,200,{data:[cfg.provider]})
        const model = {id:cfg.site.model,object:'model',owned_by:'numbot',created:cfg.created}
        return json(res,200,{object:'list',data:cfg.site.live ? [model] : []})
      }
      if (!((get && path === '/api/usage') || (req.method === 'POST' && path === '/v1/chat/completions')))
        throw new HttpError(404,'Not found')
      const token = /^Bearer (nb_[a-zA-Z0-9_-]{43})$/i.exec(req.headers.authorization || '')?.[1]
      const user = db.user(token)
      if (!user) throw new HttpError(401,'Invalid or revoked API key')
      const result = get ? db.usage(user.id) : await chat(req,res,cfg,db,user)
      if (result) json(res,200,result)
    } catch (e) {
      if (res.destroyed || res.writableEnded) return
      const status = e instanceof HttpError ? e.status : e.name === 'TimeoutError' ? 504 : 502
      const message = e instanceof HttpError ? e.message : status===504 ? 'Inference timed out' : 'Service unavailable'
      const error = {error:{message,type:status>=500?'server_error':'invalid_request_error',code:status}}
      if (res.headersSent) res.end('data: '+JSON.stringify(error)+'\n\n')
      else json(res,status,error)
    }
  })
}

if (import.meta.main) {
  process.umask(0o077)
  const server = createApp(config(process.env),openStore())
  server.listen(Number(process.env.PORT || 3000),process.env.HOST || '127.0.0.1',() => {
    console.log('Numbot AI listening on port ' + server.address().port)
  })
}
