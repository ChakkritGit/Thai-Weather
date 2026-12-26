import { Elysia, t } from 'elysia'
import { Limits } from './limits'
import { reportPage, troublePage, type Piece } from './pages'
import { AREAS, BOARDS, type Lang, type Store } from './store'

const PER_DAY = 200
const CODE = /^[2-9a-hjkmnp-z]{20}$/

/** Plain text of at most `max` characters: no control characters but line breaks, no more than two of those together. */
export const clean = (s: string | undefined, max: number): string =>
  (s ?? '')
    .replaceAll('\r\n', '\n')
    .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === '\n' || c === '\u200d' || c === '\u200c' ? c : ' '))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max)

const oneOf = <T extends string>(all: readonly T[], s: string | undefined, other: T): T => all.find((x) => x === s) ?? other

export interface Options {
  store: Store
  /** The site's empty page for a language, with {{TITLE}}, {{REPORT}} and {{OTHER}} (the other language's address) in it. */
  frame(lang: Lang): Promise<string>
  limits?: Limits
}

/** What symos.chakkritton.com sends on: nothing here reads another service or says who else wrote. */
export function publicApp({ store, frame, limits = new Limits(5, 15) }: Options) {
  const page = async (piece: Piece, lang: Lang, status = 200): Promise<Response> => {
    const words: Record<string, string> = { TITLE: piece.title, REPORT: piece.body, OTHER: piece.other ?? (lang === 'th' ? '/report' : '/th/report') }
    const html = (await frame(lang)).replace(/\{\{(TITLE|REPORT|OTHER)\}\}/g, (_, w: string) => words[w] ?? '')
    return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex' } })
  }
  const go = (to: string): Response => new Response(null, { status: 303, headers: { location: to } })
  /** Browsers say where a form was sent from; one that does not is let through, as the limits hold for it too. */
  const elsewhere = (r: Request): boolean => !['same-origin', null].includes(r.headers.get('sec-fetch-site'))
  const visitor = (r: Request): string => r.headers.get('x-real-ip') ?? 'unknown'

  const routes = (lang: Lang) => {
    const root = lang === 'th' ? '/th' : ''
    return new Elysia({ prefix: root })
      .post('/report/new', async ({ body, request }) => {
        if (elsewhere(request)) return page(troublePage('elsewhere', lang), lang, 403)
        const what = clean(body.what, 4000)
        // A field no person sees: who fills it in is a program, and is told nothing
        if (body.website) return go(`${root}/report`)
        if (what.length < 5) return page(troublePage('missing', lang), lang, 400)
        if (!limits.allow(visitor(request))) return page(troublePage('often', lang), lang, 429)
        if (store.since(Date.now() - 86_400_000) >= PER_DAY) return page(troublePage('full', lang), lang, 503)
        const steps = clean(body.steps, 4000)
        const spam = ((what + steps).match(/https?:|\[url/gi) ?? []).length > 4
        const code = store.add(
          {
            lang, what, steps,
            version: clean(body.version, 20).replace(/[^\w.+-]/g, ''),
            board: oneOf(BOARDS, body.board, 'other'),
            area: oneOf(AREAS, body.area, 'other'),
            contact: clean(body.contact, 200).replaceAll('\n', ' '),
          },
          spam ? 'spam' : 'new',
        )
        return go(`${root}/report/${code}`)
      }, { body: t.Record(t.String(), t.String()), parse: 'urlencoded' })
      .get('/report/:code', ({ params }) => {
        const r = CODE.test(params.code) ? store.byCode(params.code) : null
        return r ? page(reportPage(r, store.notes(r.id), lang), lang) : page(troublePage('gone', lang), lang, 404)
      })
      .post('/report/:code/note', ({ params, body, request }) => {
        if (elsewhere(request)) return page(troublePage('elsewhere', lang), lang, 403)
        const r = CODE.test(params.code) ? store.byCode(params.code) : null
        if (!r) return page(troublePage('gone', lang), lang, 404)
        const text = clean(body.text, 4000)
        if (!text) return page(troublePage('missing', lang), lang, 400)
        if (!limits.allow(visitor(request)) || store.notes(r.id).length >= 20) return page(troublePage('often', lang), lang, 429)
        store.note(r, text)
        return go(`${root}/report/${r.code}`)
      }, { body: t.Record(t.String(), t.String()), parse: 'urlencoded' })
      .post('/report/:code/delete', ({ params, request }) => {
        if (elsewhere(request)) return page(troublePage('elsewhere', lang), lang, 403)
        const r = CODE.test(params.code) ? store.byCode(params.code) : null
        if (!r) return page(troublePage('gone', lang), lang, 404)
        store.remove(r.id)
        return page(troublePage('deleted', lang), lang)
      }, { parse: 'none' })
  }

  return new Elysia()
    .get('/healthz', () => 'ok')
    .use(routes('en'))
    .use(routes('th'))
    .onError(({ code, request }) => {
      const lang: Lang = new URL(request.url).pathname.startsWith('/th/') ? 'th' : 'en'
      if (code === 'NOT_FOUND') return page(troublePage('gone', lang), lang, 404)
      if (code === 'VALIDATION' || code === 'PARSE') return page(troublePage('missing', lang), lang, 400)
      console.error('a request failed:', code)
      return new Response('error', { status: 500 })
    })
}
