import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, lstatSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const files = ['index.html','style.css','app.js','logo.svg','sky.webp','capabilities.webp','robots.txt','sitemap.xml']
const source = fileURLToPath(new URL('../public/', import.meta.url))
const target = fileURLToPath(new URL('../pages-dist/', import.meta.url))
const defaultURL = 'https://b8vipvip.github.io/numbotai/'

export function buildPages(directory = target, address = defaultURL) {
  const url = new URL(address)
  if (url.protocol !== 'https:' || url.search || url.hash || url.username || url.password ||
      !/^\/[a-zA-Z0-9._/-]*$/.test(url.pathname)) throw new Error('Invalid Pages base URL')
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  mkdirSync(directory,{recursive:true})
  if (lstatSync(directory).isSymbolicLink()) throw new Error('Refusing symlink output')
  for (const name of readdirSync(directory)) {
    if (![...files,'.nojekyll'].includes(name) || !lstatSync(join(directory,name)).isFile()) {
      throw new Error('Unexpected output file: '+name)
    }
  }
  for (const name of files) {
    const path = join(source,name)
    if (!lstatSync(path).isFile()) throw new Error('Invalid public asset: '+name)
    let data = readFileSync(path)
    if (['index.html','robots.txt','sitemap.xml'].includes(name)) {
      data = data.toString().replaceAll('https://numbot.cn/',url.href)
    }
    if (name === 'index.html') {
      data = data.replace('<html ', '<html data-static ')
        .replace('<head>', '<head>\n  <meta http-equiv="Content-Security-Policy" content="default-src \'self\'; connect-src \'none\'; base-uri \'none\'; object-src \'none\'; form-action \'none\'">')
      if (!data.includes('<html data-static ')) throw new Error('Missing static marker')
    }
    writeFileSync(join(directory,name),data)
  }
  // A cached root script from the previous site cannot initialize the new homepage.
  // Fingerprint only published scripts and styles, relative to each HTML entry.
  const versions = new Map()
  for (const file of files.filter(name=>/\.(js|css)$/.test(name))) {
    const hash = createHash('sha256').update(readFileSync(join(directory,file))).digest('hex')
    versions.set(join(file),hash.slice(0,12))
  }
  for (const page of files.filter(name=>name.endsWith('.html'))) {
    const html = readFileSync(join(directory,page),'utf8')
    const versioned = html.replace(/(src|href)="(\.\/[\w.-]+\.(?:js|css))"/g,(_,attr,ref)=>{
      const version = versions.get(join(dirname(page),ref))
      if (!version) throw new Error('Unpublished asset in '+page+': '+ref)
      return `${attr}="${ref}?v=${version}"`
    })
    writeFileSync(join(directory,page),versioned)
  }
  writeFileSync(join(directory,'.nojekyll'),'')
  return url.href
}

if (import.meta.main) console.log('Built static site for', buildPages(target, process.env.PAGES_BASE_URL))
