import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildPages } from '../scripts/build-pages.js'

function output(t) {
  const dir = mkdtempSync(join(tmpdir(),'numbot-pages-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}

test('Pages publishes only the static showcase and all assets resolve in the project directory',t=>{
  const dir = output(t)
  const base = buildPages(dir)
  assert.equal(base,'https://b8vipvip.github.io/numbotai/')
  const read = f=>readFileSync(join(dir,f),'utf8')
  const names = readdirSync(dir).sort()
  assert.deepEqual(names,['.nojekyll','app.js','capabilities.webp','index.html','logo.svg','robots.txt','sitemap.xml','sky.webp','style.css'])
  const html = read('index.html')
  assert.match(html,/<html data-static /)
  assert.match(html,/connect-src 'none'/)
  assert.ok(html.includes('rel="canonical" href="'+base+'"'))
  assert.ok(html.includes('content="'+base+'sky.webp"'))
  assert.ok(read('sitemap.xml').includes('<loc>'+base+'</loc>'))
  assert.ok(read('robots.txt').includes('Sitemap: '+base+'sitemap.xml'))
  const js = read('app.js')
  assert.ok(js.includes("if (!document.documentElement.hasAttribute('data-static'))"))
  const code = [html,read('style.css'),js].join('\n')
  for (const [,path] of code.matchAll(/["'(]((?:\.?\/)[\w.-]+\.(?:webp|svg|css|js))["')]/g)) {
    const resolved = new URL(path,base)
    assert.ok(resolved.href.startsWith(base),path)
    assert.ok(names.includes(resolved.href.slice(base.length)),path)
  }
  assert.ok(js.includes('https://numbot.cn/v1'))
  assert.doesNotMatch(readFileSync('public/index.html','utf8'),/<html data-static /)
})

test('static build handles a different origin and rejects accidental extra output',t=>{
  const dir = output(t)
  assert.equal(buildPages(dir,'https://example.org/site'),'https://example.org/site/')
  assert.match(readFileSync(join(dir,'sitemap.xml'),'utf8'),/https:\/\/example.org\/site\//)
  assert.throws(()=>buildPages(dir,'http://example.org'),/Invalid Pages/)
  writeFileSync(join(dir,'.env'),'')
  assert.throws(()=>buildPages(dir),/Unexpected output file/)
})

test('the standalone homepage points to the published product center and its four featured entries',t=>{
  const dir = output(t)
  buildPages(dir)
  const root = 'https://b8vipvip.github.io/numbot/products/'
  const html = readFileSync(join(dir,'index.html'),'utf8')
  assert.ok(html.includes('href="'+root+'"'))
  for (const name of ['chat2api','qnbot','GPTWork','koshop']) {
    assert.ok(html.includes('href="'+root+'#product/'+name+'"'))
  }
  assert.ok(!html.includes('href="./products/'))
})

test('Pages requests scripts and styles by the content of each published asset',async t=>{
  const {createHash} = await import('node:crypto')
  const dir = output(t)
  buildPages(dir)
  for (const folder of ['']) {
    const html = readFileSync(join(dir,folder,'index.html'),'utf8')
    const assets = readdirSync(join(dir,folder)).filter(name=>/\.(js|css)$/.test(name))
    assert.ok(assets.length>=2)
    for (const asset of assets) {
      const hash = createHash('sha256').update(readFileSync(join(dir,folder,asset))).digest('hex')
      assert.ok(html.includes('"./'+asset+'?v='+hash.slice(0,12)+'"'),folder+'/'+asset)
    }
  }
})
