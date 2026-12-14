import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { config } from '../src/config.js'
import { createApp } from '../src/server.js'
import { openStore } from '../src/store.js'
import { events, readJSON, validate } from '../src/chat.js'

const settings = {
  UPSTREAM_BASE_URL:'http://127.0.0.1:1/v1',UPSTREAM_API_KEY:'upstream-test',UPSTREAM_MODEL:'internal-model',
  PUBLIC_MODEL:'numbot-test',DATA_POLICY_ZH:'测试',DATA_POLICY_EN:'test',IMAGE_INPUT:'true',OUTPUT_LIMIT:'512'
}
const body = {model:'numbot-test',messages:[{role:'user',content:'hello'}]}
const usage = {prompt_tokens:9,completion_tokens:2,total_tokens:11}
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const visual = url => ({...body, messages:[{role:'user',content:[
  {type:'text',text:'describe'},{type:'image_url',image_url:{url}}
]}]})
async function listen(t, server) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  return 'http://127.0.0.1:'+server.address().port
}
async function fixture(t, mode = 'normal', env = {}) {
  const db = openStore(':memory:')
  t.after(()=>db.close())
  const seen = []
  const upstream = await listen(t,createServer(async(req,res)=>{
    const payload = await readJSON(req)
    seen.push({auth:req.headers.authorization,path:req.url,payload})
    if (mode==='reject') {res.writeHead(500);res.end('private-diagnostic');return}
    const counts = mode==='no-usage'?undefined:usage
    if (payload.stream) {
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      const data = obj=>res.write('data: '+JSON.stringify(obj)+'\r\n\r\n')
      res.write(': keepalive\r\n\r\n')
      data({model:'internal-model',choices:[{delta:{role:'assistant',content:'你好'},finish_reason:null}]})
      data({choices:[{delta:{},finish_reason:'stop'}]})
      data({choices:[],usage:counts})
      res.end(mode==='partial'?'':'data: [DONE]\r\n\r\n')
      return
    }
    res.end(JSON.stringify({model:'internal-model',choices:[{message:{content:'你好'},finish_reason:'stop'}],usage:counts}))
  }))
  const cfg = config(mode==='demo'?{}:{...settings,UPSTREAM_BASE_URL:upstream+'/v1',...env})
  const url = await listen(t,createApp(cfg,db))
  const alice = db.issue('alice'), bob = db.issue('bob')
  const headers = user=>({Authorization:'Bearer '+user.key,'Content-Type':'application/json'})
  const post = (payload=body,user=alice)=>fetch(url+'/v1/chat/completions',{
    method:'POST',headers:headers(user),body:JSON.stringify(payload)
  })
  const get = (path,user=alice)=>fetch(url+path,{headers:headers(user)})
  return {cfg,db,url,seen,alice,bob,post,get}
}

test('showcase has no advertised models or active chat',async t=>{
  const {get,post,seen} = await fixture(t,'demo')
  assert.equal((await get('/')).status,200)
  assert.equal((await (await get('/api/config')).json()).live,false)
  assert.deepEqual((await (await get('/v1/models')).json()).data,[])
  assert.equal((await post()).status,503)
  assert.equal(seen.length,0)
})

test('public routes serve assets and exclude private settings and files',async t=>{
  const {get} = await fixture(t)
  for (const path of ['/','/app.js','/style.css','/sky.webp','/capabilities.webp','/logo.svg','/robots.txt','/sitemap.xml']) {
    const res = await get(path)
    assert.equal(res.status,200)
    assert.ok((await res.arrayBuffer()).byteLength>0)
    assert.match(res.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/)
  }
  for (const path of ['/.env','/src/store.js','/data/numbot.sqlite']) assert.equal((await get(path)).status,404)
  for (const path of ['/api/config','/healthz','/v1/models']) {
    const result = await (await get(path)).text()
    assert.doesNotMatch(result,/upstream-test|internal-model|127\.0\.0\.1/)
  }
})

test('key required for usage and inference, revocation takes effect immediately',async t=>{
  const {url,get,post,alice,db,seen} = await fixture(t)
  assert.equal((await fetch(url+'/api/usage')).status,401)
  assert.equal((await post(body,{key:'other'})).status,401)
  assert.equal((await get('/api/usage')).status,200)
  assert.equal(db.revoke(alice.id),1)
  assert.equal((await get('/api/usage')).status,401)
  assert.equal((await post()).status,401)
  assert.equal(seen.length,0)
})

test('mapped model, service token, images and separate per-key monthly counters',async t=>{
  const {get,post,bob,seen} = await fixture(t)
  const reply = await (await post(visual(image))).json()
  assert.equal(reply.model,body.model)
  assert.equal(reply.choices[0].message.content,'你好')
  assert.deepEqual(reply.usage,usage)
  assert.equal(seen[0].auth,'Bearer upstream-test')
  assert.equal(seen[0].path,'/v1/chat/completions')
  assert.equal(seen[0].payload.model,'internal-model')
  assert.equal(seen[0].payload.max_tokens,512)
  assert.deepEqual(seen[0].payload.messages,visual(image).messages)
  const a = await (await get('/api/usage')).json()
  const b = await (await get('/api/usage',bob)).json()
  assert.deepEqual([a.calls,a.images,a.input,a.output,b.calls],[1,1,9,2,0])
})

test('stream forwards deltas, includes real usage exactly once and terminates',async t=>{
  const {get,post,seen} = await fixture(t)
  const response = await post({...body,stream:true})
  assert.match(response.headers.get('content-type'),/^text\/event-stream/)
  const frames = await Array.fromAsync(events(response.body))
  assert.equal(frames.pop(),'[DONE]')
  const chunks = frames.map(s=>JSON.parse(s))
  assert.ok(chunks.every(c=>c.model===body.model && c.id===chunks[0].id))
  assert.equal(chunks[0].choices[0].delta.content,'你好')
  assert.deepEqual(chunks.filter(c=>c.usage).map(c=>c.usage),[usage])
  assert.equal(seen[0].payload.stream_options.include_usage,true)
  assert.equal((await (await get('/api/usage')).json()).calls,1)
})

test('SSE decoding tolerates split UTF-8 characters and split CRLF boundaries',async()=>{
  const source = new ReadableStream({start(controller){
    for (const byte of new TextEncoder().encode(': hello\r\n\r\ndata: 雪山\r\n\r\ndata: [DONE]\n\n')) {
      controller.enqueue(Uint8Array.of(byte))
    }
    controller.close()
  }})
  assert.deepEqual(await Array.fromAsync(events(source)),['雪山','[DONE]'])
})

for (const mode of ['partial','no-usage']) {
  test(mode+' stream is reported as incomplete and excluded from completed requests',async t=>{
    const {get,post} = await fixture(t,mode)
    const result = await (await post({...body,stream:true})).text()
    assert.match(result,/"error"/)
    assert.doesNotMatch(result,/\[DONE\]/)
    assert.equal((await (await get('/api/usage')).json()).calls,0)
  })
}

test('upstream error details are kept private, missing non-stream usage is rejected',async t=>{
  for (const mode of ['reject','no-usage']) {
    const {post} = await fixture(t,mode)
    const result = await post()
    assert.equal(result.status,502)
    assert.doesNotMatch(await result.text(),/private-diagnostic/)
  }
})

test('limits isolate callers and return a retry interval',async t=>{
  const {post,bob} = await fixture(t,'normal',{REQUESTS_PER_MINUTE:'1'})
  assert.equal((await post()).status,200)
  const limited = await post()
  assert.equal(limited.status,429)
  assert.ok(Number(limited.headers.get('retry-after'))>0)
  assert.equal((await post(body,bob)).status,200)
})

test('unsupported parameters, remote media and oversized output are rejected before forwarding',async t=>{
  const {post,seen,cfg} = await fixture(t)
  for (const payload of [null,{}, {...body,model:'other'}, {...body,max_tokens:513}, {...body,top_p:-2},
      {...body,temperature:'0.5'},{...body,messages:[]},{...body,stream:'true'},{...body,n:2},
      visual('https://example.org/img.jpg'),visual('data:image/png;base64,AAAA')]) {
    assert.equal((await post(payload)).status,400)
  }
  assert.throws(()=>validate(visual(image),{...cfg.site,image:false}))
  assert.equal(seen.length,0)
})

test('published metadata requires explicit configuration and uses exact decimal per-token rates',()=>{
  const env = {...settings,PROVIDER_LISTING:'true'}
  assert.throws(()=>config(env))
  assert.throws(()=>config({...settings,DATA_POLICY_ZH:''}))
  assert.throws(()=>config({...settings,UPSTREAM_BASE_URL:'http://example.org/v1'}))
  assert.throws(()=>config({...settings,INPUT_PRICE:'-1'}))
  const {provider} = config({...env,INPUT_PRICE:'0.15',OUTPUT_PRICE:'12.3',IMAGE_PRICE:'0.002',MODEL_CREATED:'1700000000',
    DATACENTER_COUNTRY:'US',DATACENTER_REGION:'test',CONTEXT_LENGTH:'4096'})
  assert.equal(provider.schema_version,'2.4')
  assert.equal(provider.input_modalities[0].pricing[0].cost_usd,'0.00000015')
  assert.equal(provider.output_modalities[0].pricing[0].cost_usd,'0.0000123')
  assert.equal(provider.input_modalities[1].pricing[0].cost_usd,'0.002')
  assert.equal(provider.output_modalities[0].streaming,true)
})
test('preflight runs both real HTTP paths against the test upstream',async t=>{
  const {verify} = await import('../src/verify.js')
  const {url,alice,seen} = await fixture(t)
  const result = await verify(url,alice.key,body.model)
  assert.equal(result.stream,true)
  assert.deepEqual(seen.map(s=>s.payload.stream),[false,true])
})

test('key digests, revocations and usage survive a database restart',async t=>{
  const {mkdtempSync, rmSync, readFileSync} = await import('node:fs')
  const {tmpdir} = await import('node:os')
  const {join} = await import('node:path')
  const dir=mkdtempSync(join(tmpdir(),'numbot-test-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'usage.sqlite')
  const a=openStore(path), owner=a.issue('test'), other=a.issue('inactive')
  a.record(owner.id,usage,1)
  a.revoke(other.id)
  a.close()
  const b=openStore(path)
  assert.equal(b.user(owner.key).id,owner.id)
  assert.equal(b.user(other.key),undefined)
  assert.equal(b.usage(owner.id).input,9)
  b.close()
  assert.equal(readFileSync(path).includes(owner.key),false)
})
