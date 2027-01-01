import { Elysia, t } from 'elysia'
import { downloads } from './counts'
import { STATES, type Report, type Store } from './store'

/** The owner's side, reached through Dock alone (its nginx asks for the sign-in first; this network has no other door). */
export function deskApp(store: Store, counts = process.env.COUNTS_DIR ?? '/counts') {
  const state = t.Union(STATES.map((s) => t.Literal(s)))
  return new Elysia()
    // JSON only: a form on another site cannot send that without asking first
    .onBeforeHandle(({ request, status }) => {
      if (request.method === 'POST' && !request.headers.get('content-type')?.startsWith('application/json')) return status(415, { error: 'JSON only' })
    })
    .get('/healthz', () => 'ok')
    .get('/symos-reports', ({ query }) => ({ counts: store.counts(), reports: store.list(query.state).map(({ code: _, ...r }) => r) }), { query: t.Object({ state: t.Optional(state) }) })
    .get('/symos-reports/downloads', () => downloads(counts))
    .get('/symos-reports/:id', ({ params, status }) => {
      const r = store.byId(params.id)
      return r ? { ...r, notes: store.notes(r.id) } : status(404, { error: 'no such report' })
    }, { params: t.Object({ id: t.Numeric() }) })
    .post('/symos-reports/:id', ({ params, body, status }) => store.answer(params.id, body) ?? status(404, { error: 'no such report' }), {
      params: t.Object({ id: t.Numeric() }),
      body: t.Object({ state: t.Optional(state), answer: t.Optional(t.String({ maxLength: 4000 })), fixedIn: t.Optional(t.String({ maxLength: 20, pattern: '^[0-9.]*$' })) }),
    })
    .delete('/symos-reports/:id', ({ params }) => {
      store.remove(params.id)
      return { ok: true }
    }, { params: t.Object({ id: t.Numeric() }) })
}

/** The words for Dock's chat when reports came in: only how many, as what strangers write is not for the chat's model. */
export const alertOf = (n: number) => ({
  id: 'symos-reports', kind: 'up',
  title: `SymOS: มีรายงานปัญหาใหม่ ${n} เรื่อง`,
  body: 'อ่านได้ใน Dock ที่ เพิ่มเติม > ปัญหาที่แจ้งเข้ามา',
  link: 'https://docker.chakkritton.com/#/reports',
})

/** Looks once a minute for what is new since the last word, and says so at most once an hour. */
export function watch(store: Store, send: (alert: ReturnType<typeof alertOf>) => Promise<boolean>, now = Date.now()) {
  let told = Math.max(now, ...store.list('new').map((r) => r.changed))
  let last = 0
  return async (at = Date.now()): Promise<void> => {
    store.sweep(at)
    const fresh = store.list('new').filter((r) => r.changed > told)
    if (!fresh.length || at - last < 3_600_000) return
    if (!(await send(alertOf(fresh.length)))) return
    last = at
    told = Math.max(...fresh.map((r) => r.changed))
  }
}

/** One report as text, for reading in a terminal. */
export const asText = (r: Report, notes: string[]): string =>
  [`#${r.id} [${r.state}] ${new Date(r.created).toISOString().slice(0, 16)} SymOS ${r.version} on ${r.board}, ${r.area}, ${r.lang}`, r.what, r.steps && `-- before: ${r.steps}`, ...notes.map((n) => `-- later: ${n}`), r.answer && `-- answer: ${r.answer}`].filter(Boolean).join('\n')
