const $ = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
const page = $('#page')
const icons = {
  terminal:'<rect x="2" y="4" width="20" height="16" rx="3"/><path d="m6 9 3 3-3 3m6 0h5"/>',
  play:'<circle cx="12" cy="12" r="9.5"/><path d="m10 8 6 4-6 4Z" fill="currentColor" stroke="none"/>',
  shop:'<path d="M4 8h16l1 13H3L4 8Zm4 2V7a4 4 0 1 1 8 0v3"/>',
  globe:'<circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.3" ry="9.5"/><path d="M3 12h18"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  menu:'<path d="M2 6h20M2 12h20M2 18h20"/>',
  spark:'<path fill="currentColor" stroke="none" d="M10 2Q11.1 11 20 12Q11.1 13 10 22Q9 13 0 12Q9 11 10 2M19 0Q19.5 4 24 5Q19.5 5.4 19 10Q18.5 5.4 14 5Q18.5 4 19 0M20 15Q20.4 18 23.5 18.5Q20.4 19 20 22Q19.6 19 16.5 18.5Q19.6 18 20 15"/>',
  chat:'<path d="M21.5 11.5a9.4 8.8 0 0 1-9.5 8.8q-2 0-4-.8L3 21l1.3-4.5A9.4 8.8 0 1 1 21.5 11.5Z"/><path d="M8 11.5h.1m3.9 0h.1m3.9 0h.1" stroke-width="2.6"/>',
  code:'<path d="m6 6-5 6 5 6M18 6l5 6-5 6M14 4l-4 16"/>',
  copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16q-1 0-1-2V5q0-2 2-2h9q2 0 2 1"/>',
  upload:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 14-4-3-10 10"/>'
}
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`
all('[data-icon]').forEach(el=>el.outerHTML = icon(el.dataset.icon))
const translated = all('[data-en]').map(el=>[el,el.textContent,el.dataset.en])
const escapeHTML = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let lang = 0
try { lang = localStorage.getItem('language') === 'en' ? 1 : 0 } catch {}
const t = (zh,en) => lang ? en : zh
let key = '', summary, active, busy = false, draft = '', fileData = '', history = []
let codeIndex = 0, toastTimer
let cfg = {live:false, model:'numbot-multimodal', input:null, output:null, perImage:null, max:2048, rpm:20}
const base = 'https://numbot.cn/v1'
function status() {
  return cfg.live ? t('邀请测试中，使用 API 密钥连接。','Invitation only. Connect with an API key.')
    : t('API 暂未开放，当前可浏览示例。','API access is not open yet. Explore examples now.')
}
function notify(message) {
  const el = $('#toast')
  el.textContent = message
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(()=>el.hidden=true,3200)
}
function menu(id,open) {
  $(id).setAttribute('aria-expanded', String(open))
  if (id === '#menu') $('#nav').classList.toggle('open', open)
  else $('#languages').hidden = !open
}
function closeMenus() { menu('#menu',false); menu('#language',false) }
document.addEventListener('click',e=>{
  if (e.target.closest('.skip')) { e.preventDefault(); $('#content').focus(); return }
  const section = e.target.closest('#nav a[href^="#"]')
  if (section && $('#nav').classList.contains('open') && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
    requestAnimationFrame(() => {
      const heading = $(section.hash === '#capabilities' ? '#capabilities h2' :
        section.hash === '#home' ? '#home h1' : '#page h1')
      if (heading) { heading.tabIndex = -1; heading.focus({preventScroll:true}) }
    })
  }
  const toggle = e.target.closest('#menu,#language')
  const wasOpen = toggle?.getAttribute('aria-expanded') === 'true'
  closeMenus()
  if (toggle) {
    menu('#'+toggle.id,!wasOpen)
    if (toggle.id === 'menu' && !wasOpen) $('#nav a').focus({preventScroll:true})
  }
  if (e.target.closest('[data-lang]')) {
    lang = Number(e.target.closest('[data-lang]').dataset.lang)
    try {localStorage.setItem('language',t('zh','en'))} catch {}
    render(false)
    $('#language').focus()
  }
  const copy = e.target.closest('[data-copy]')
  if (copy) copyText(copy.closest('.snippet,.bubble').querySelector('pre'))
  const tab = e.target.closest('[data-code]')
  if (tab) {
    codeIndex = Number(tab.dataset.code)
    const panel = tab.closest('.snippet')
    drawCode(panel)
    panel.querySelectorAll('[data-code]')[codeIndex].focus({preventScroll:true})
  }
})
document.addEventListener('keydown',e=>{ if (e.key === 'Escape') {
  const activeMenu = $('.open#nav') ? $('#menu') : !$('#languages').hidden ? $('#language') : null
  closeMenus()
  activeMenu?.focus()
} })
async function copyText(el){
  try {
    await navigator.clipboard.writeText(el.textContent)
    notify(t('已复制','Copied'))
  } catch {
    const range = document.createRange()
    range.selectNodeContents(el)
    window.getSelection().removeAllRanges()
    window.getSelection().addRange(range)
    notify(t('已选中，请手动复制','Text selected. Copy it manually.'))
  }
}
const copyButton = () => `<button data-copy aria-label="${t('复制','Copy')}">${icon('copy')} ${t('复制','Copy')}</button>`
function snippets() {
  const message = t('用一句话解释极光。','Explain the aurora in one sentence.')
  const body = {model:cfg.model,messages:[{role:'user',content:message}]}
  return [
`curl ${base}/chat/completions \\
  -H "Authorization: Bearer $NUMBOT_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify(body,null,2).replace(/\n/g,'\n  ')}'`,
`import os
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["NUMBOT_API_KEY"],
    base_url="${base}",
)
reply = client.chat.completions.create(
    model="${cfg.model}",
    messages=[{"role": "user", "content": "${message}"}],
)
print(reply.choices[0].message.content)`,
`import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.NUMBOT_API_KEY,
  baseURL: "${base}",
});
const reply = await client.chat.completions.create({
  model: "${cfg.model}",
  messages: [{ role: "user", content: "${message}" }],
});
console.log(reply.choices[0].message.content);`]
}
function drawCode(panel) {
  panel.innerHTML = `<div class="tools"><div class="tabs">${['cURL','Python','Node.js'].map((name,i)=>
    `<button data-code="${i}" aria-pressed="${codeIndex===i}">${name}</button>`).join('')}</div>${copyButton()}</div><pre tabindex="0"></pre>`
  panel.querySelector('pre').innerHTML = escapeHTML(snippets()[codeIndex])
    .replace(/(&quot;.*?&quot;)/g,'<span>$1</span>')
}
const rawCode = code => `<div class="snippet"><div class="tools">JSON ${copyButton()}</div><pre tabindex="0">${escapeHTML(code)}</pre></div>`
function link(href,label,style='primary') {
  return `<a class="button ${style}" href="#${href}">${label}</a>`
}
function getAccess() {
  return cfg.email ? `<a class="text" href="mailto:${cfg.email}">${t('申请体验','Request access')}</a>` :
    t('暂未开放自助注册。','Self-service registration is not available yet.')
}
function home() {
  $('.status').textContent = status()
  $('#quick').className = 'snippet'
  drawCode($('#quick'))
  const answers = [
    [t('如何体验 Numbot AI？','How do I try Numbot AI?'),
     t('选择图像、对话或代码示例，查看输入和回答。预设示例不消耗额度。','Explore sample inputs and responses for vision, chat and coding. The examples use no tokens.')+
       ` <a class="text" href="#play">${t('体验模型','Try the model')}</a>`],
    [t('如何找到适合我的产品？','How do I find the right product?'),
     t('按场景、功能或产品名称搜索，例如“千牛”或“API”。勾选两到三个产品，可以对比用途、适用人群和使用方式。','Search by task, feature or product name. Select two or three products to compare their use cases, audiences and platforms.')+
       ` <a class="text" href="https://b8vipvip.github.io/numbot/products/">${t('进入产品中心','Browse products in Chinese')}</a>`],
    [t('如何获取 API 密钥？','How do I get an API key?'),status()+' '+getAccess()],
    [t('可以使用现有的 OpenAI SDK 吗？','Can I use the OpenAI SDK?'),
     t('可以。接口采用 Chat Completions 格式。开放后，在服务端替换 Base URL、模型 ID 和密钥即可。','Yes. The API uses Chat Completions. Once connected, change your server’s base URL, model ID and key.')],
    [t('对话和图片会被保存吗？','Are my messages and images stored?'),
     t('示例在浏览器中展示。真实请求经过网关转发，网关按月汇总用量，不将对话或图片写入数据库。','Examples run in your browser. The gateway forwards live requests and records monthly totals without saving messages or images in its database.')+
       ` <a class="text" href="#privacy">${t('查看数据说明','See the data policy')}</a>`]
  ]
  $('#questions').innerHTML = answers.map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')
}
const title = (heading, subtitle='') => `<h1>${heading}</h1><p class="subtitle">${subtitle}</p>`
const section = (h,p) => `<section><h2>${h}</h2><p>${p}</p></section>`
const definition = rows => `<dl>${rows.map(([a,b])=>`<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`
function docs() {
  const streaming = {model:cfg.model,messages:[{role:'user',content:t('你好','Hello')}], stream:true,stream_options:{include_usage:true}}
  const imageRequest = {model:cfg.model,messages:[{role:'user',content:[
    {type:'text',text:t('描述这张图。','Describe this picture.')},
    {type:'image_url',image_url:{url:'data:image/png;base64,<BASE64>'}}
  ]}]}
  page.innerHTML = title(t('API 文档','API documentation'),status()+' '+getAccess())+
  definition([
    ['Base URL',base],[t('模型 ID','Model ID'),cfg.model],
    [t('认证方式','Authentication'),'Authorization: Bearer $NUMBOT_API_KEY'],
    [t('模型列表','Discovery'),'GET /v1/models'],[t('对话补全','Chat completions'),'POST /v1/chat/completions']
  ])+
  section(t('发送第一个请求','Send a request'),t(
    '在服务端设置环境变量 NUMBOT_API_KEY。使用 Python 或 Node.js 时，先安装 openai 包。请勿将密钥写入网页或代码仓库。',
    'Set NUMBOT_API_KEY in your server environment. For Python or Node.js, install the openai package. Keep keys out of client code and repositories.'))+
  '<div class="snippet" id="sdk"></div>'+
  section(t('请求参数','Request parameters'),t(
    '使用 JSON 请求体，大小上限 8 MiB。下表列出了当前网关接受的参数。','Send up to 8 MiB of JSON. The gateway accepts these parameters.'))+
  definition([
    ['model',cfg.model],['messages',t('1–64 条消息，角色为 system、user 或 assistant。','1–64 messages with system, user or assistant roles.')],
    ['max_tokens',`1–${cfg.max}${t('，默认 ',' · Default ')}${cfg.max}`],
    ['temperature','0–2'],['top_p','0–1'],['stream',t('布尔值，默认 false。','Boolean, defaults to false.')],
    ['stream_options',t('流式请求可传 include_usage。网关始终返回用量。','Accepts include_usage when streaming. The gateway always includes usage.')]
  ])+
  section(t('流式对话','Streaming'),t(
    '开启 stream 后按 SSE 读取 choices[0].delta.content。最后一个数据块的 choices 为空，包含 usage，随后为 [DONE]。若收到 error 或连接中断，请将回复标为未完成。',
    'Read choices[0].delta.content from SSE events. The last chunk has empty choices and usage, followed by [DONE]. Treat errors and interrupted streams as incomplete.'))+
  rawCode(JSON.stringify(streaming,null,2))+
  section(t('图文请求','Image input'),(cfg.live && cfg.image?'':t('此环境尚未启用图片输入。','Image input is unavailable here. '))+t(
    '将 <code>&lt;BASE64&gt;</code> 替换为图片的 Base64 内容，MIME 类型与文件保持一致。每次请求最多 4 张 JPEG、PNG 或 WebP，每张不超过 4 MiB，仍受请求体总大小限制。仅支持内嵌图片。',
    'Replace <code>&lt;BASE64&gt;</code> with the encoded data and match the MIME type. Send up to four inline JPEG, PNG or WebP images, 4 MiB each, within the overall request limit.'))+
  rawCode(JSON.stringify(imageRequest,null,2))+
  section(t('用量与错误处理','Usage and errors'),t(
    `通过 GET /api/usage 携带同一密钥读取本月用量。每个密钥每分钟最多 ${cfg.rpm} 次对话请求。`,
    `Call GET /api/usage with the same key to check this month’s usage. Each key allows ${cfg.rpm} chat requests per minute.`))+
  definition([
    ['400 / 413 / 415',t('检查参数、请求大小及 Content-Type。','Check the payload, size and Content-Type.')],
    ['401',t('请检查密钥是否有效。','Check the API key.')],
    ['429',t('降低请求频率，按 Retry-After 等待。','Reduce frequency and honor Retry-After.')],
    ['502 / 503 / 504',t('上游异常、尚未开放或请求超时。','Upstream failure, service unavailable or timeout.')]
  ])+link('console',t('前往控制台','Open console'))
  drawCode($('#sdk'))
}
function pricing() {
  const unpublished = t('待公布','To be announced')
  const per = price => price === null ? unpublished : '$'+price
  page.innerHTML = title(t('API 价格','API pricing'),status())+
    `<div class="panel"><h2>${cfg.model}</h2>${definition([
      [t('文本输入','Text input'),per(cfg.input)],[t('文本输出','Text output'),per(cfg.output)],
      ...(cfg.image ? [[t('图片输入 / 张','Per image'),per(cfg.perImage)]]:[])
    ])}<p>${t('文本按每百万 Token 标价，币种为美元。示例浏览不计费。','Text rates are in USD per million tokens. Browsing examples is free.')}</p></div>`
  if (cfg.input !== null) {
    page.insertAdjacentHTML('beforeend',`<section><h2>${t('估算费用','Estimate cost')}</h2>
      <form id="estimate">${[t('输入 Token','Input tokens'),t('输出 Token','Output tokens'),...(cfg.perImage!==null?[t('图片数','Images')]:[])].map(name=>
        `<label>${name}<input type="number" min="0" max="1000000000" value="0" required></label>`).join('')}</form>
      <strong id="total" aria-live="polite"></strong><p>${t('仅用于估算，未公布的费用不计入。','Estimate only. Unpublished costs are excluded.')}</p></section>`)
    const estimate = ()=>{
      const [a,b,c=0] = all('#estimate input').map(el=>el.valueAsNumber)
      $('#total').textContent = $('#estimate').checkValidity() ?
        '$'+((a*cfg.input+b*cfg.output)/1e6+c*cfg.perImage).toFixed(8) : t('请输入有效的数量','Enter valid counts')
    }
    $('#estimate').oninput = estimate
    $('#estimate').onsubmit = e=>e.preventDefault()
    estimate()
  } else {
    page.insertAdjacentHTML('beforeend',section(t('如何了解价格？','When will rates be published?'),t(
      '正式定价将在此页公布。当前没有在线充值或自动扣费。','Rates will appear here when available. Online top-ups and automatic billing are unavailable.')))
  }
  page.insertAdjacentHTML('beforeend',link('docs',t('查看 API 文档','Read API docs')))
}
function policies(privacy) {
  page.innerHTML = privacy ? title(t('数据与隐私','Data & privacy'))+
    section(t('浏览与体验','Browsing and examples'),t(
      '语言偏好和产品收藏保存在本地浏览器。分享筛选或对比链接时，链接会包含相应的筛选条件或产品名称。预设示例不调用推理服务。密钥、真实对话与待发送图片仅保留在当前页面内存中，刷新或断开连接即可清除。',
      'Your browser stores your language choice and product bookmarks. Shared links include the selected filters or product names. Preset examples do not use inference. Keys, live chats and attached images stay in page memory until you refresh or disconnect.'))+
    section(t('网关记录','Gateway records'),t(
      '网关会转发你提交的消息、对话上下文与图片。它不在数据库中保存对话正文或图片，也不以这些内容训练模型。网关保存密钥摘要、标签、启用状态、限流计数和每月请求量、图片数及 Token 汇总，直至运营方清除。',
      'The gateway forwards submitted messages, history and images. It neither stores that content in its database nor uses it for training. It retains key hashes, labels, status, rate counters and monthly request, image and token totals until the operator removes them.'))+
    section(t('推理服务与基础设施','Inference and infrastructure'),cfg.live ? escapeHTML(cfg.policy[lang]) :
      t('此环境未连接推理服务。正式开放前将说明托管日志、推理服务的保留期限和训练用途。','This environment has no inference connection. Hosting logs, retention periods and training practices will be disclosed before access opens.')) :
    title(t('使用条款','Terms of use'))+
    section(t('服务范围','Access'),status()+t('示例用于展示交互方式，不代表实际推理结果或性能承诺。',' Examples illustrate the experience and do not guarantee model output or performance.'))+
    section(t('合理使用','Responsible use'),t('请仅提交有权处理的内容，不要上传敏感资料、共享密钥、绕过限流或干扰其他用户。','Submit only content you are authorized to process. Avoid sensitive data. Keep keys private, observe limits and respect other users.'))+
    section(t('核实输出','Verify output'),t('生成的内容可能有误。请在使用前核实事实，并测试生成的代码。','Generated content may contain errors. Verify facts and test generated code before using it.'))
  if (cfg.email) page.insertAdjacentHTML('beforeend',section(t('联系运营方','Contact'),`<a class="text" href="mailto:${cfg.email}">${cfg.email}</a>`))
}
const presets = ['vision','chat','code']
function examples(){
  return [
    [t('视觉理解','Vision'),t('这张图的构图和色彩有什么特点？','How do composition and color work in this image?'),
     t('画面的重心在右侧。玻璃环的两道弧线在空中交叠，视线沿着亮蓝色边缘回到中心。下方的雪山给悬浮的物体提供了尺度参照。\n\n天空从左侧的浅蓝逐渐过渡到右侧的深蓝。玻璃边缘的紫色和白色高光，让画面在统一的冷色里仍有层次。','The glass loop carries the visual weight on the right. Its bright arcs lead the eye back to their intersection. The peaks below give a sense of scale.\n\nThe sky deepens from the left to the right. Hints of violet and bright white reflections bring contrast to a cool palette.')],
    [t('智能对话','Conversation'),t('把会议记录整理成待办事项。周三小林交初稿，小陈周四审稿，排版负责人还没定，周五发布。','Turn these notes into tasks. Lin drafts by Wednesday. Chen reviews Thursday. Layout needs an owner. Publish Friday.'),
     t('周三前 · 小林交付初稿。\n周四 · 小陈完成审稿，汇总修改意见。\n周五 · 完成排版检查并发布。\n\n待确认：谁负责排版？建议今天确定人选，提前预留校对时间。','By Wednesday · Lin delivers the draft.\nThursday · Chen reviews and collects edits.\nFriday · Check the layout and publish.\n\nOpen question — Who owns layout? Assign a person today so there is time to proofread.')],
    [t('代码生成','Code'),t('用 Python 给列表去重，保留原有顺序。','Remove duplicates from a list in Python while preserving order.'),
     `def unique(items):
    return list(dict.fromkeys(items))

print(unique([3, 1, 3, 2, 1]))
# [3, 1, 2]

${t('字典保留键的插入顺序，重复元素只会出现一次。该写法适用于可哈希的元素。','Dictionary keys keep insertion order. This works with hashable elements.')}`]
  ]
}
const talkLabel = () => t('开始对话','Start chatting')
const consoleLabel = () => t('控制台','Console')
function bubble(content, assistant, image, demo=false){
  return `<article class="bubble ${assistant?'answer':'question'}">
    <div class="tools"><strong>${assistant ? `<img src="./logo.svg" alt=""> Numbot AI ${demo ? t('· 示例回答','· Sample answer'):''}` : t('你','You')}</strong>${assistant?copyButton():''}</div>
    ${image?`<img class="attachment" src="${escapeHTML(image)}" alt="${t('问题附图','Attached image')}">`:''}
    <pre>${escapeHTML(content)}</pre></article>`
}
function playground(id) {
  const list = examples(), current = presets.indexOf(id)
  if (!key || current !== -1) {
    const index = Math.max(0,current)
    page.classList.toggle('code', index===2)
    const [,q,a] = list[index]
    page.innerHTML = title(t('模型体验','Playground'),t('以下为预设示例，未调用实时模型。','These curated examples do not use live inference.'))+
      `<div class="pills">${list.map(([label],i)=>`<a href="#play/${presets[i]}" ${index===i?'aria-current="page"':''}>${label}</a>`).join('')}</div>
      <div class="panel conversation">${bubble(q,false,index===0?'./sky.webp':'')}${bubble(a,true,null,true)}</div>
      <div class="row"><p>${key ? t('已连接','Connected') : status()}</p>
      ${key ? link('play',talkLabel()) : cfg.live ? link('console',t('连接 API 密钥','Connect key')):link('docs',t('查看 API 文档','API docs'),'outline')}</div>`
    return
  }
  page.innerHTML = `<div class="row"><h1>${t('与 Numbot 对话','Chat with Numbot')}</h1>
    <button class="button outline" id="clear">${t('新对话','New chat')}</button></div>
    <div class="row"><a class="text" href="#play/vision">${t('切换到示例','Browse examples')}</a> <a href="#privacy" class="text">${t('数据与隐私','Data & privacy')}</a></div>
    <div class="conversation" id="thread"></div><form id="composer" class="panel">
    <div id="attached" hidden><img alt=""><button type="button" id="remove">${t('移除图片','Remove image')}</button></div>
    <textarea rows="3" aria-label="Message" placeholder="${t('输入问题，按 Enter 发送，Shift + Enter 换行','Enter to send, Shift + Enter for a new line')}"></textarea>
    <div class="tools">${cfg.image ? `<button type="button" id="add">${icon('upload')} ${t('添加图片','Attach image')}</button><input id="file" type="file" accept="image/png,image/jpeg,image/webp" hidden>`:'<span></span>'}
    <button class="button primary" type="submit" id="send">${t('发送','Send')}</button></div></form>
    <p class="hint">${t('请勿提交敏感信息。AI 回复可能有误，请核实。','Avoid sensitive data. Check AI answers for errors.')}</p>`
  const area = $('textarea')
  area.value = draft
  area.oninput = ()=>draft = area.value
  area.onkeydown = e=>{
    if (!e.isComposing && e.key==='Enter' && !e.shiftKey) {
      e.preventDefault()
      $('#composer').requestSubmit()
    }
  }
  $('#composer').onsubmit = send
  $('#clear').onclick = ()=>{ clearChat(); playground() }
  $('#remove').onclick = ()=>{ fileData=''; showAttachment() }
  if (cfg.image) {
    $('#add').onclick = ()=>$('#file').click()
    $('#file').onchange = e=>{
      const file=e.target.files[0]
      if (!file) return
      if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>4194304) {
        notify(t('请选择不超过 4 MiB 的 PNG、JPEG 或 WebP 图片。','Choose a PNG, JPEG or WebP up to 4 MiB.'))
      } else {
        const reader = new FileReader()
        reader.onload = ()=>{
          if (area.isConnected && !busy) {fileData = reader.result; showAttachment()}
        }
        reader.readAsDataURL(file)
      }
      e.target.value=''
    }
  }
  showAttachment()
  drawThread()
}
function clearChat() {
  active?.abort()
  active = undefined
  busy = false
  history = []
  draft = fileData = ''
}
function showAttachment() {
  $('#attached').hidden = !fileData
  if (fileData) $('#attached img').src=fileData
  else $('#attached img').removeAttribute('src')
}
function drawThread(){
  if (!$('#thread')) return
  $('#thread').innerHTML = history.map(m=>bubble(m.text,m.role==='assistant',m.image)).join('')
  if (!history.length) $('#thread').innerHTML=`<p>${t('今天想讨论什么？','What would you like to discuss?')}</p>`
  $('#send').textContent = busy ? t('停止','Stop') : t('发送','Send')
  $('textarea').disabled = busy
  if ($('#add')) $('#add').disabled = busy
}
const message = ({role,text,image})=>({role,content:image ? [
  {type:'text',text},{type:'image_url',image_url:{url:image}}
]:text})
async function send(e){
  e.preventDefault()
  if (busy) { active.abort(); return }
  const text = draft.trim()
  if (!text) { $('textarea').focus();return }
  const user = {role:'user',text,image:fileData}
  const answer = {role:'assistant',text:''}
  const messages = [...history,user].map(message)
  const body = JSON.stringify({model:cfg.model,messages,stream:true})
  if (messages.length > 64 || messages.filter(m=>Array.isArray(m.content)).length>4 || new Blob([body]).size > 8388608) {
    return notify(t('对话过长或图片过多，请开启新对话。','Conversation or images exceed limits. Start a new chat.'))
  }
  const ctrl = new AbortController()
  active = ctrl
  history.push(user,answer)
  busy = true
  draft=fileData=$('textarea').value=''
  showAttachment()
  drawThread()
  $('#send').scrollIntoView({block:'nearest'})
  try {
    const response = await fetch('/v1/chat/completions',{method:'POST',signal:ctrl.signal,redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body})
    if (!response.ok) throw new Error(String(response.status))
    let buffer='', done=false
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
    while (!done) {
      const part = await reader.read()
      if (part.done) throw new Error('incomplete')
      buffer+=part.value
      const frames=buffer.split('\n\n')
      buffer=frames.pop()
      for (const frame of frames) {
        if (frame==='data: [DONE]') { done=true; break }
        if (!frame.startsWith('data: ')) continue
        const data=JSON.parse(frame.slice(6))
        if (data.error) throw new Error('incomplete')
        answer.text += data.choices[0]?.delta?.content || ''
      }
      if (ctrl===active && $('#thread')) $('#thread .answer:last-child pre').textContent=answer.text
    }
    summary = undefined
  } catch (err) {
    if (ctrl!==active) return
    history.splice(-2)
    draft = user.text
    fileData = user.image
    notify(ctrl.signal.aborted ? t('已停止，问题已恢复','Stopped. Draft restored.') :
      err.message==='429'?t('请求过于频繁，请稍后再试','Rate limit reached. Try again later.'):
      err.message==='401'?t('密钥无效，请重新连接','Invalid key. Reconnect in the console.'):
      t('未能完成回复，请检查输入或稍后重试。','Reply incomplete. Check your input or retry.'))
  } finally {
    if (ctrl===active) {
      active=undefined
      busy=false
      if ($('#thread')) {
        drawThread()
        $('textarea').value=draft
        showAttachment()
        $('textarea').focus({preventScroll:true})
      }
    }
  }
}
let connection = 0
async function connect(token) {
  const request = ++connection
  try {
    const response = await fetch('/api/usage',{headers:{Authorization:'Bearer '+token},cache:'no-store',redirect:'error'})
    if (!response.ok) throw new Error(String(response.status))
    const data = await response.json()
    if (request !== connection || !$('#account')) return
    key = token
    summary = data
    dashboard()
  } catch (err) {
    if (request!==connection) return
    if (err.message==='401') disconnect()
    notify(err.message==='401'? t('密钥无效或已停用','Invalid or revoked key'):t('无法读取用量，请稍后重试。','Unable to load usage. Retry later.'))
  }
}
function disconnect(){
  connection++
  key=''
  summary=undefined
  clearChat()
  dashboard()
}
function dashboard(){
  page.innerHTML = title(consoleLabel(),cfg.live ? cfg.model : status())+'<div class="panel" id="account"></div>'
  const account = $('#account')
  if (!cfg.live) {
    account.innerHTML = `<h2>${t('API 接入准备中','API access is coming')}</h2>
      <p>${t('开放后可在此连接密钥、查看月度用量并开始实时对话。','Connect a key here to view monthly usage and chat when access opens.')} ${getAccess()}</p>
      <div class="actions">${link('play',t('浏览体验示例','Explore examples'))}${link('docs',t('API 文档','API docs'),'outline')}</div>`
  } else if (!key) {
    account.innerHTML = `<h2>${t('使用 API 密钥连接','Connect your API key')}</h2>
      <p>${t('密钥只保留在当前页面内存中。请使用 Numbot AI 签发的密钥。','Keys stay in this page’s memory. Only use a key issued by Numbot AI.')} ${getAccess()}</p>
      <form id="auth"><input type="password" id="token" aria-label="API key" placeholder="nb_…" autocomplete="off" required maxlength="90">
      <button class="button primary">${t('连接','Connect')}</button></form>
      <a class="text" href="#privacy">${t('查看数据与隐私说明','Review data practices')}</a>`
    $('#auth').onsubmit=e=>{ e.preventDefault();connect($('#token').value.trim()) }
  } else {
    account.innerHTML = `<div class="row"><h2>${t('本月用量','Monthly usage')}</h2><button id="disconnect" class="text">${t('断开连接','Disconnect')}</button></div>
      ${summary?definition([['ID',escapeHTML(summary.id)],['UTC',summary.month],[t('完整请求','Completed requests'),summary.calls],
        [t('输入 Token','Input tokens'),summary.input],[t('输出 Token','Output tokens'),summary.output],[t('图片','Images'),summary.images]]):''}
      <div class="actions">${link('play',talkLabel())}<button class="button outline" id="refresh">${t('刷新用量','Refresh usage')}</button></div>`
    $('#refresh').onclick = ()=>connect(key)
    $('#disconnect').onclick = disconnect
  }
}
// Use the same product links as the integrated Numbot deployment.
function productRoute(hash) {
  const legacy = /^#(?:products(?:\?|$)|product\/|compare\?|(?:scenes|featured|about|faq)$)/.test(hash)
  return legacy ? 'https://b8vipvip.github.io/numbot/products/' + hash : null
}
function render(scroll=true) {
  const legacy = productRoute(location.hash)
  if (legacy) {
    location.replace(legacy)
    return
  }
  const [route,example] = location.hash.slice(1).split('/')
  const routes = new Map([
    ['docs',docs], ['pricing',pricing], ['console',dashboard],
    ['privacy',()=>policies(true)],['terms',()=>policies(false)],['play',()=>playground(example)]
  ])
  const landing = !routes.has(route)
  document.documentElement.lang=t('zh-CN','en')
  translated.forEach(([el,zh,en])=>el.textContent=t(zh,en))
  all('[data-lang]').forEach(el=>el.setAttribute('aria-pressed',String(Number(el.dataset.lang)===lang)))
  all('nav a').forEach(el=>{
    if (el.hash==='#'+(route||'home')) el.setAttribute('aria-current','page')
    else el.removeAttribute('aria-current')
  })
  if (cfg.email) { $('#contact').hidden=false;$('#contact').href='mailto:'+cfg.email }
  $('#home').hidden=!landing
  page.hidden=landing
  page.className='wrap '+(landing?'':route)
  page.replaceChildren()
  connection++
  if (landing) home()
  else {
    routes.get(route)()
    if (route==='console' && key && scroll) connect(key)
  }
  document.title=landing?t('Numbot AI · 多模态大模型','Numbot AI · Multimodal AI'):page.querySelector('h1').textContent+' · Numbot AI'
  if (scroll) {
    if (route==='capabilities') $('#capabilities').scrollIntoView()
    else window.scrollTo({top:0,behavior:'instant'})
  }
}
window.addEventListener('hashchange',()=>render())
render()
if (!document.documentElement.hasAttribute('data-static')) {
  try {
    const response=await fetch('/api/config',{cache:'no-store',signal:AbortSignal.timeout(4500)})
    if (response.ok && response.headers.get('content-type')?.includes('application/json')) {
      const data = await response.json()
      if (typeof data.live==='boolean' && /^[\w./-]+$/.test(data.model)) {
        cfg=data
        render(false)
      }
    }
  } catch { /* Keep examples available when the gateway is unreachable. */ }
}
