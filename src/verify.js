import assert from 'node:assert/strict'
import { events } from './chat.js'

export async function verify(origin, key, model) {
  const base = new URL(origin)
  if ((base.protocol !== 'https:' && !(base.protocol === 'http:' && ['127.0.0.1','localhost','[::1]'].includes(base.hostname))) ||
      base.href !== base.origin + '/') throw new Error('Use an HTTPS site origin or loopback HTTP')
  if (!key || !model) throw new Error('Set NUMBOT_API_KEY and PUBLIC_MODEL')
  const request = async (path,payload) => {
    const res = await fetch(base.origin+path,{
      method:payload?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
      body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(130000)
    })
    assert.equal(res.status,200,path+' returned HTTP '+res.status)
    return res
  }
  const feed = await (await request('/v1/models')).json()
  const listing = feed.data.find(x=>x.id===model)
  assert.ok(listing,'Expected public model not found')
  const usage = data=>{
    assert.ok(data?.prompt_tokens>0 && data?.completion_tokens>0,'Expected positive token counts')
    assert.equal(data.total_tokens,data.prompt_tokens+data.completion_tokens)
  }
  const payload = {model,messages:[{role:'user',content:'Reply with the word OK.'}]}
  const regular = await (await request('/v1/chat/completions',payload)).json()
  assert.equal(regular.model,model)
  assert.ok(regular.choices[0].message.content)
  usage(regular.usage)
  const stream = await request('/v1/chat/completions',{...payload,stream:true,stream_options:{include_usage:true}})
  assert.match(stream.headers.get('content-type'),/text\/event-stream/)
  let text=false, finished=false, count=0, done=false
  for await (const data of events(stream.body)) {
    if (data==='[DONE]') { done=true; break }
    const chunk=JSON.parse(data)
    assert.equal(chunk.model,model)
    assert.ok(!chunk.error)
    text ||= !!chunk.choices[0]?.delta?.content
    finished ||= !!chunk.choices[0]?.finish_reason
    if (chunk.usage) { usage(chunk.usage); count++ }
  }
  assert.ok(text && finished && done && count===1,'Invalid stream completion or usage')
  return {model,provider_schema:listing.schema_version??null,chat:true,stream:true,usage:true}
}

if (import.meta.main) {
  const {SITE_ORIGIN,NUMBOT_API_KEY,PUBLIC_MODEL} = process.env
  console.log(await verify(SITE_ORIGIN || 'http://127.0.0.1:3000',NUMBOT_API_KEY,PUBLIC_MODEL || 'numbot-multimodal'))
}
