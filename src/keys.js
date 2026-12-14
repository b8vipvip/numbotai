import { openStore } from './store.js'

process.umask(0o077)
const db = openStore()
const [action, arg] = process.argv.slice(2)
try {
  if (action === 'issue' && arg?.trim() && arg.length <= 80) {
    console.log(JSON.stringify(db.issue(arg)))
  } else if (action === 'revoke' && arg) {
    if (!db.revoke(arg)) throw new Error('No active key with this id')
    console.log('Revoked ' + arg)
  } else if (action === 'list' && (!arg || /^\d{4}-(0[1-9]|1[0-2])$/.test(arg))) {
    console.table(db.list().map(key => ({...key,...db.usage(key.id,arg)})))
  } else {
    console.error('npm run keys -- issue LABEL | revoke ID | list [YYYY-MM]')
    process.exitCode = 1
  }
} finally {
  db.close()
}
