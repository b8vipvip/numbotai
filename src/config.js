const required = (ok, field) => {
  if (!ok) throw new Error('Invalid or missing ' + field)
}
function number(value, name, limit = 10_000_000) {
  const n = Number(value)
  required(Number.isSafeInteger(n) && n > 0 && n <= limit, name)
  return n
}

function price(value, name) {
  if (!value) return null
  required(/^(0|[1-9]\d{0,5})(\.\d{1,8})?$/.test(value), name)
  return value
}

export function config(env) {
  const flag = name => {
    required(!env[name] || ['true', 'false'].includes(env[name]), name)
    return env[name] === 'true'
  }
  const model = env.PUBLIC_MODEL || 'numbot-multimodal'
  required(/^[a-zA-Z0-9][\w./-]{0,119}$/.test(model), 'PUBLIC_MODEL')
  const endpoint = env.UPSTREAM_BASE_URL?.replace(/\/+$/, '')
  const image = flag('IMAGE_INPUT')
  const policy = [env.DATA_POLICY_ZH?.trim(), env.DATA_POLICY_EN?.trim()]
  if (endpoint) {
    const url = new URL(endpoint)
    const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
    required(!url.username && !url.password && !url.search && !url.hash &&
      (url.protocol === 'https:' || (local && url.protocol === 'http:')), 'UPSTREAM_BASE_URL')
    required(env.UPSTREAM_MODEL?.trim(), 'UPSTREAM_MODEL')
    required(policy.every(Boolean), 'DATA_POLICY_ZH / DATA_POLICY_EN')
  }
  const email = env.CONTACT_EMAIL?.trim() || ''
  required(!email || /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email), 'CONTACT_EMAIL')
  const input = price(env.INPUT_PRICE, 'INPUT_PRICE')
  const output = price(env.OUTPUT_PRICE, 'OUTPUT_PRICE')
  const perImage = image ? price(env.IMAGE_PRICE, 'IMAGE_PRICE') : null
  required((input === null) === (output === null), 'INPUT_PRICE / OUTPUT_PRICE')
  const max = number(env.OUTPUT_LIMIT || 2048, 'OUTPUT_LIMIT')
  const context = env.CONTEXT_LENGTH ? number(env.CONTEXT_LENGTH, 'CONTEXT_LENGTH') : null
  required(!context || context >= max, 'CONTEXT_LENGTH')
  const rpm = number(env.REQUESTS_PER_MINUTE || 20, 'REQUESTS_PER_MINUTE', 100000)
  // Only this allowlist is sent to the browser.
  const site = {model, live: !!endpoint, image, policy, email, input, output, perImage, max, context, rpm}
  const listing = flag('PROVIDER_LISTING')
  const created = env.MODEL_CREATED ? number(env.MODEL_CREATED, 'MODEL_CREATED', Math.floor(Date.now()/1000)) : null
  let provider = null
  if (listing) {
    const {DATACENTER_COUNTRY: country_code, DATACENTER_REGION: region} = env
    required(endpoint && context && input && (!image || perImage) && created &&
      /^[A-Z]{2}$/.test(country_code || '') && region?.trim(), 'provider metadata')
    const cost = (type, usd, unit = 'token') => {
      // Convert the exact decimal USD / 1M price to USD / unit without floating-point rounding.
      const [whole, frac = ''] = usd.split('.')
      const digits = whole.padStart(7, '0')
      const cost_usd = unit === 'image' ? usd :
        (digits.slice(0,-6) + '.' + digits.slice(-6) + frac).replace(/0+$/, '').replace(/\.$/, '')
      return [{type, unit, cost_usd}]
    }
    const tokens = value => ({value, unit: 'token'})
    const input_modalities = [{
      type:'text', supported_inputs:{max_context_length:tokens(context)}, pricing:cost('prompt',input)
    }]
    if (image) input_modalities.push({
      type:'image', supported_inputs:{
        sources:{type:'enum',values:['base64']},
        formats:{type:'enum',values:['image/jpeg','image/png','image/webp']},
        max_content_size_bytes:{value:4194304,unit:'byte'}
      }, pricing:cost('prompt', perImage, 'image')
    })
    provider = {
      schema_version:'2.4', id:model, name:'Numbot AI', created, quantization:null,
      description:'Numbot AI by numbot.cn', is_ready:true, datacenters:[{country_code,region}],
      input_modalities, output_modalities:[{
        type:'text', max_length:tokens(max), streaming:true,
        supported_parameters:{
          max_tokens:{type:'integer',min:1,max,unit:'token'},
          temperature:{type:'range',min:0,max:2}, top_p:{type:'range',min:0,max:1}
        }, pricing:cost('completion',output)
      }]
    }
  }
  return {site, endpoint, upstreamKey:env.UPSTREAM_API_KEY, upstreamModel:env.UPSTREAM_MODEL, provider, created}
}
