import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { expect, test } from 'bun:test'
import { deskApp, watch } from './desk'
import { Limits } from './limits'
import { clean, publicApp } from './public'
import { Store } from './store'

const frame = async (lang: string) => `<html lang="${lang}"><title>{{TITLE}}</title><a href="{{OTHER}}"></a><main>{{REPORT}}</main></html>`
const make = (limits?: Limits) => {
  const store = new Store(':memory:')
  return { store, app: publicApp({ store, frame, ...(limits ? { limits } : {}) }), desk: deskApp(store) }
}
const form = (path: string, fields: Record<string, string>, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { method: 'POST', body: new URLSearchParams(fields), headers: { 'sec-fetch-site': 'same-origin', 'x-real-ip': '203.0.113.7', ...headers } })
const whole = { what: 'The screen stays black <b>after</b> the logo', steps: 'Wrote the card\r\n\r\n\r\n\r\nStarted', version: '0.1', board: 'pi4b', area: 'start', contact: 'me' }

test('a report comes in, is seen by its address only, and shows what was written as text', async () => {
  const { app, store } = make()
  const sent = await app.handle(form('/th/report/new', whole))
  expect(sent.status).toBe(303)
  const to = sent.headers.get('location') ?? ''
  expect(to).toMatch(/^\/th\/report\/[2-9a-z]{20}$/)
  const html = await (await app.handle(new Request(`http://localhost${to}`))).text()
  expect(html).toContain('ได้รับแล้ว')
  expect(html).toContain('&#60;b&#62;after')
  expect(html).not.toContain('<b>after')
  expect(store.byId(1)).toMatchObject({ steps: 'Wrote the card\n\nStarted', board: 'pi4b', area: 'start', lang: 'th', state: 'new' })
  expect((await app.handle(new Request('http://localhost/report/abcdefghjkmnpqrstuvw'))).status).toBe(404)
  expect((await app.handle(new Request("http://localhost/report/'%20or%201=1"))).status).toBe(404)
})

test('what is not a report is refused, and a program that fills the hidden field learns nothing', async () => {
  const { app, store } = make()
  expect((await app.handle(form('/report/new', { what: ' ' }))).status).toBe(400)
  expect((await app.handle(form('/report/new', {}))).status).toBe(400)
  expect((await app.handle(form('/report/new', whole, { 'sec-fetch-site': 'cross-site' }))).status).toBe(403)
  expect((await app.handle(form('/report/new', { ...whole, website: 'x' }))).headers.get('location')).toBe('/report')
  expect(store.list()).toHaveLength(0)
  await app.handle(form('/report/new', { ...whole, what: 'buy https://a https://b https://c https://d https://e', board: 'toaster' }))
  expect(store.counts().spam).toBe(1)
  expect(store.list()).toHaveLength(0)
  expect(store.byId(1)?.board).toBe('other')
})

test('the same words twice are one report, and one visitor cannot flood', async () => {
  const { app, store } = make(new Limits(3, 5))
  const send = (n: number, ip = '203.0.113.7') => app.handle(form('/report/new', { ...whole, what: `problem number ${n}` }, { 'x-real-ip': ip }))
  const a = await send(1), b = await send(1)
  expect(a.headers.get('location')).toBe(b.headers.get('location') ?? '')
  expect((await send(2)).status).toBe(303)
  expect((await send(3)).status).toBe(429)
  expect((await send(3, '203.0.113.8')).status).toBe(303)
  expect(store.list()).toHaveLength(3)
})

test('another person with the same words gets a report of their own', () => {
  const { store } = make()
  const draft = { lang: 'en' as const, version: '0.1', board: 'vm' as const, area: 'start' as const, what: 'It does not start', steps: '', contact: '' }
  const now = Date.now(), mine = store.add(draft, 'new', now)
  expect(store.add(draft, 'new', now + 2_000)).toBe(mine)
  expect(store.add({ ...draft, contact: 'you' }, 'new', now + 2_000)).not.toBe(mine)
  expect(store.add(draft, 'new', now + 60_000)).not.toBe(mine)
})

test('the owner answers, the person sees it, writes again, and deletes', async () => {
  const { app, desk, store } = make()
  const to = (await app.handle(form('/report/new', whole))).headers.get('location') ?? ''
  const post = (body: object, type = 'application/json') => desk.handle(new Request('http://localhost/symos-reports/1', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': type } }))
  expect((await post({ state: 'fixed', fixedIn: '0.2', answer: 'Hold <shift>' })).status).toBe(200)
  expect((await post({ state: 'gone' })).status).toBe(422)
  expect((await post({ state: 'closed' }, 'text/plain')).status).not.toBe(200)
  const html = await (await app.handle(new Request(`http://localhost${to}`))).text()
  expect(html).toContain('Fixed in SymOS 0.2')
  expect(html).toContain('Hold &#60;shift&#62;')
  await app.handle(form(`${to}/note`, { text: 'still there' }))
  const one = (await (await desk.handle(new Request('http://localhost/symos-reports/1'))).json()) as { state: string; notes: { text: string }[]; contact: string }
  expect([one.state, one.notes[0]?.text, one.contact]).toEqual(['new', 'still there', 'me'])
  const list = (await (await desk.handle(new Request('http://localhost/symos-reports'))).json()) as { reports: object[] }
  expect(Object.keys(list.reports[0] ?? {})).not.toContain('code')
  await post({ state: 'closed' })
  expect(store.byId(1)?.contact).toBe('')
  expect((await app.handle(form(`${to}/delete`, {}))).status).toBe(200)
  expect(store.byId(1)).toBeNull()
  expect(store.notes(1)).toHaveLength(0)
})

test('one word to the chat for what is new, at most once an hour, and old reports go', async () => {
  const { store } = make()
  const now = Date.now(), hour = 3_600_000, sent: string[] = []
  const draft = { lang: 'en' as const, version: '0.1', board: 'vm' as const, area: 'other' as const, steps: '', contact: '' }
  store.add({ ...draft, what: 'from before' }, 'new', now - hour)
  const look = watch(store, async (a) => (sent.push(a.title), true), now)
  await look(now + 1)
  expect(sent).toHaveLength(0)
  store.add({ ...draft, what: 'secret words' }, 'new', now + 10)
  await look(now + 20)
  store.add({ ...draft, what: 'another' }, 'new', now + 30)
  await look(now + 40)
  await look(now + 2 * hour)
  expect(sent).toHaveLength(2)
  expect(sent.join()).not.toContain('secret')
  expect(store.sweep(now + 366 * 86_400_000)).toBe(3)
})

test('text is cleaned of what cannot be seen', () => {
  expect(clean('a\u0000b\u202ec\r\nd', 99)).toBe('a b c\nd')
  expect(clean('x'.repeat(50), 10)).toHaveLength(10)
})

test('downloads are summed by day and file, and a folder that is not there is no fault', async () => {
  const dir = mkdtempSync(`${tmpdir()}/counts-`)
  writeFileSync(`${dir}/2027-01-02.log`, '/files/a.img.xz\n/kit/k.tar.gz\n/files/a.img.xz\n/files/../x\n')
  writeFileSync(`${dir}/2027-01-01.log`, '/files/a.img.xz\n')
  writeFileSync(`${dir}/unknown.log`, '/files/a.img.xz\n')
  const ask = async (counts: string) => (await deskApp(new Store(':memory:'), counts).handle(new Request('http://localhost/symos-reports/downloads'))).json()
  expect(await ask(dir)).toEqual({
    total: { 'a.img.xz': 3, 'k.tar.gz': 1 },
    days: [{ day: '2027-01-02', files: { 'a.img.xz': 2, 'k.tar.gz': 1 } }, { day: '2027-01-01', files: { 'a.img.xz': 1 } }],
  })
  rmSync(dir, { recursive: true })
  expect(await ask(dir)).toEqual({ total: {}, days: [] })
})
