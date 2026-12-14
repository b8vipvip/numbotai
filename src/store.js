import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const hash = key => createHash('sha256').update(key).digest('hex')

export function openStore(path = process.env.DB_PATH || 'data/numbot.sqlite') {
  if (path !== ':memory:') mkdirSync(dirname(path), {recursive:true, mode:0o700})
  const db = new DatabaseSync(path)
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;')
  db.exec(
    'CREATE TABLE IF NOT EXISTS keys (' +
    'id TEXT PRIMARY KEY, digest TEXT UNIQUE, label TEXT, active INTEGER DEFAULT 1);' +
    'CREATE TABLE IF NOT EXISTS usage (' +
    'id TEXT, month TEXT, calls INTEGER, input INTEGER, output INTEGER, images INTEGER,' +
    'PRIMARY KEY(id, month));' +
    'CREATE TABLE IF NOT EXISTS limits (id TEXT PRIMARY KEY, window INTEGER, calls INTEGER)'
  )
  const lookup = db.prepare('SELECT id,label FROM keys WHERE active=1 AND digest=?')
  const spend = db.prepare(
    'INSERT INTO limits VALUES(?,?,1) ON CONFLICT(id) DO UPDATE SET ' +
    'window=excluded.window, calls=CASE WHEN window=excluded.window THEN calls+1 ELSE 1 END RETURNING calls'
  )
  const record = db.prepare(
    'INSERT INTO usage VALUES(?,?,1,?,?,?) ON CONFLICT(id,month) DO UPDATE SET ' +
    'calls=calls+1,input=input+excluded.input,output=output+excluded.output,images=images+excluded.images'
  )
  const summary = db.prepare('SELECT * FROM usage WHERE id=? AND month=?')
  const month = () => new Date().toISOString().slice(0,7)
  return {
    issue(label) {
      const key = 'nb_' + randomBytes(32).toString('base64url')
      const id = randomBytes(8).toString('hex')
      db.prepare('INSERT INTO keys(id,digest,label) VALUES(?,?,?)').run(id,hash(key),label)
      return {id, key}
    },
    user(token) {
      return token && lookup.get(hash(token))
    },
    revoke(id) {
      return db.prepare('UPDATE keys SET active=0 WHERE id=? AND active=1').run(id).changes
    },
    list() { return db.prepare('SELECT id,label,active FROM keys').all() },
    allow(id, limit) {
      return spend.get(id,Math.floor(Date.now()/60000)).calls <= limit
    },
    record(id, usage, images) {
      record.run(id,month(),usage.prompt_tokens,usage.completion_tokens,images)
    },
    usage(id, period = month()) {
      return summary.get(id,period) || {id,month:period,calls:0,input:0,output:0,images:0}
    },
    close() { db.close() }
  }
}
