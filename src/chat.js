import { once } from 'node:events'
import { randomUUID } from 'node:crypto'

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
function check(ok, message = 'Invalid request') {
  if (!ok) throw new HttpError(400,message)
}
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x)
const types = {
  'image/png': b => b.subarray(0,8).toString('hex') === '89504e470d0a1a0a',
  'image/jpeg': b => b[0] === 255 && b[1] === 216 && b[2] === 255,
  'image/webp': b => b.toString('ascii',0,4) === 'RIFF' && b.toString('ascii',8,12) === 'WEBP'
}
function validateImage(url) {
  const match = typeof url === 'string' && /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  check(match,'Only inline base64 JPEG, PNG or WebP images are supported')
  const bytes = Buffer.from(match[2],'base64')
  check(bytes.length <= 4194304 && types[match[1]](bytes) && bytes.toString('base64') === match[2], 'Invalid or oversized image')
}

export function validate(body, site) {
  check(object(body) && body.model === site.model, 'Unknown model')
  const allowed = ['model','messages','stream','stream_options','max_tokens','temperature','top_p']
  check(Object.keys(body).every(key => allowed.includes(key)), 'Unsupported parameter')
  const {messages, stream = false, max_tokens = site.max, temperature, top_p} = body
  check(Array.isArray(messages) && messages.length >= 1 && messages.length <= 64,'Expected 1 to 64 messages')
  check(typeof stream === 'boolean','Invalid stream')
  if (body.stream_options !== undefined) {
    check(stream && object(body.stream_options) && typeof body.stream_options.include_usage === 'boolean' &&
      Object.keys(body.stream_options).length === 1, 'Invalid stream_options')
  }
  check(Number.isInteger(max_tokens) && max_tokens >= 1 && max_tokens <= site.max,'Invalid max_tokens')
  if (temperature !== undefined) check(Number.isFinite(temperature) && temperature >= 0 && temperature <= 2,'Invalid temperature')
  if (top_p !== undefined) check(Number.isFinite(top_p) && top_p >= 0 && top_p <= 1,'Invalid top_p')
  let images = 0
  const clean = messages.map(m => {
    check(object(m) && ['system','assistant','user'].includes(m.role),'Invalid message role')
    const {role,content} = m
    if (typeof content === 'string') {
      check(content.trim(),'Empty content')
      return {role,content}
    }
    check(role === 'user' && Array.isArray(content) && content.length && content.length <= 32, 'Invalid content')
    const parts = content.map(p => {
      check(object(p))
      if (p.type === 'text') {
        check(typeof p.text === 'string' && p.text.trim())
        return {type:'text',text:p.text}
      }
      check(site.image && p.type === 'image_url' && ++images <= 4,'Unsupported part or too many images')
      validateImage(p.image_url?.url)
      return {type:'image_url',image_url:{url:p.image_url.url}}
    })
    return {role,content:parts}
  })
  return {images, payload:{messages:clean,max_tokens,temperature,top_p,stream,
    stream_options:stream ? {include_usage:true} : undefined}}
}

export async function readJSON(input, max = 8*1024*1024) {
  const chunks = []
  let size = 0
  for await (const chunk of input) {
    size += chunk.length
    if (size > max) throw new HttpError(413,'Request too large')
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new HttpError(400,'Invalid JSON') }
}

function usageOf(data) {
  const a = data?.prompt_tokens, b = data?.completion_tokens
  if (![a,b].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 100_000_000))
    throw new HttpError(502,'Missing or invalid token usage')
  return {prompt_tokens:a, completion_tokens:b, total_tokens:a+b}
}

// Split complete SSE events after decoding, including fragmented UTF-8 and CRLF boundaries.
export async function* events(source) {
  let buffer = ''
  for await (const chunk of source.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    let end
    while ((end = /\r?\n\r?\n/.exec(buffer))) {
      const lines = buffer.slice(0,end.index).split(/\r?\n/)
      buffer = buffer.slice(end.index + end[0].length)
      const data = lines.filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n')
      if (data) yield data
    }
    if (buffer.length > 1024*1024) throw new HttpError(502,'Upstream event too large')
  }
}

export async function chat(req, res, cfg, store, user) {
  const {site, endpoint, upstreamKey, upstreamModel} = cfg
  if (!endpoint) throw new HttpError(503,'Inference is not enabled')
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw new HttpError(415,'Expected JSON')
  if (!store.allow(user.id,site.rpm)) {
    res.setHeader('Retry-After', String(60 - Math.floor(Date.now()/1000)%60))
    throw new HttpError(429,'Rate limit reached')
  }
  const {images,payload} = validate(await readJSON(req),site)
  const ctrl = new AbortController()
  res.on('close',()=>ctrl.abort())
  const signal = AbortSignal.any([ctrl.signal,AbortSignal.timeout(120000)])
  const headers = {'Content-Type':'application/json'}
  if (upstreamKey) headers.Authorization = 'Bearer ' + upstreamKey
  const upstream = await fetch(endpoint+'/chat/completions',{
    method:'POST', headers, redirect:'error', signal,
    body:JSON.stringify({...payload,model:upstreamModel})
  })
  const bad = () => { throw new HttpError(502,'Invalid response from inference service') }
  if (!upstream.ok) {
    await upstream.body?.cancel()
    if (upstream.status === 429) throw new HttpError(429,'Inference service busy')
    if ([400,413,422].includes(upstream.status)) throw new HttpError(400,'Input rejected by inference service')
    bad()
  }
  const base = {id:'chatcmpl-'+randomUUID(), model:site.model, created:Math.floor(Date.now()/1000)}
  if (!payload.stream) {
    const response = await readJSON(upstream.body).catch(bad)
    const choice = response?.choices?.[0], content = choice?.message?.content
    if (typeof content !== 'string') bad()
    const usage = usageOf(response.usage)
    store.record(user.id,usage,images)
    return {...base,object:'chat.completion',choices:[{index:0,message:{role:'assistant',content},
      finish_reason:choice.finish_reason || 'stop'}],usage}
  }
  if (!upstream.headers.get('content-type')?.includes('text/event-stream')) bad()
  const send = async data => {
    if (!res.headersSent) res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','X-Accel-Buffering':'no'})
    if (!res.write('data: '+JSON.stringify({...base,object:'chat.completion.chunk',...data})+'\n\n')) {
      await once(res,'drain',{signal})
    }
  }
  let usage, finished = false
  for await (const data of events(upstream.body)) {
    if (data.trim() === '[DONE]') {
      if (!usage || !finished) bad()
      store.record(user.id,usage,images)
      await send({choices:[],usage})
      res.end('data: [DONE]\n\n')
      return
    }
    const obj = JSON.parse(data)
    if (obj.error || !Array.isArray(obj.choices)) bad()
    if (obj.usage) usage = usageOf(obj.usage)
    const choice = obj.choices[0]
    if (choice) {
      const delta = {}
      if (choice.delta?.role === 'assistant') delta.role = 'assistant'
      if (typeof choice.delta?.content === 'string') delta.content = choice.delta.content
      const finish_reason = choice.finish_reason ?? null
      if (finish_reason) finished = true
      await send({choices:[{index:0,delta,finish_reason}]})
    }
  }
  bad()
}
