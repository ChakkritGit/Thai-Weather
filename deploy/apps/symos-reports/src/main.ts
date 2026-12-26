/**
 * bun src/main.ts public         the form's receiver, 8080, behind symos.chakkritton.com's nginx
 * bun src/main.ts desk           the owner's side, 8081, behind Dock
 * bun src/main.ts list [all]     the open reports (or all) as text
 */
import { asText, deskApp, watch } from './desk'
import { publicApp } from './public'
import { Store } from './store'

const store = new Store(`${process.env.DATA_DIR ?? '/data'}/reports.db`)
const SITE = process.env.SITE_DIR ?? '/srv/site'
const role = process.argv[2]

if (role === 'public') {
  const frame = (lang: 'en' | 'th') => Bun.file(`${SITE}/${lang === 'th' ? 'th/' : ''}report/view.html`).text()
  publicApp({ store, frame }).listen({ port: Number(process.env.PORT ?? 8080), maxRequestBodySize: 64 * 1024 })
} else if (role === 'desk') {
  deskApp(store).listen({ port: Number(process.env.PORT ?? 8081), maxRequestBodySize: 64 * 1024 })
  const { ALERT_URL, ALERT_SECRET } = process.env
  const look = watch(store, async (alert) => {
    if (!ALERT_URL || !ALERT_SECRET) return false
    const r = await fetch(ALERT_URL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-alert-secret': ALERT_SECRET }, body: JSON.stringify({ alert }) }).catch(() => null)
    return r?.ok ?? false
  })
  setInterval(() => look().catch((e) => console.error('watch:', e)), 60_000)
} else if (role === 'list') {
  const all = process.argv[3] === 'all'
  const open = store.list().filter((r) => all || r.state === 'new' || r.state === 'looking')
  console.log(open.map((r) => asText(r, store.notes(r.id).map((n) => n.text))).join('\n\n') || 'nothing')
  process.exit(0)
} else {
  console.error('usage: main.ts public | desk | list [all]')
  process.exit(2)
}
