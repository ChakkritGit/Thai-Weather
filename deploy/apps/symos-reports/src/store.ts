import { Database } from 'bun:sqlite'

export const STATES = ['new', 'looking', 'fixed', 'closed', 'spam'] as const
export type State = (typeof STATES)[number]
export const AREAS = ['install', 'start', 'desktop', 'app', 'linux', 'network', 'update', 'site', 'other'] as const
export const BOARDS = ['pi4b', 'pi400', 'cm4', 'pi5', 'pi500', 'cm5', 'vm', 'other'] as const
export type Lang = 'en' | 'th'

export interface Report {
  id: number
  code: string
  created: number
  lang: Lang
  version: string
  board: (typeof BOARDS)[number]
  area: (typeof AREAS)[number]
  what: string
  steps: string
  contact: string
  state: State
  answer: string
  fixedIn: string
  changed: number
}
export interface Note {
  created: number
  text: string
}
export type Draft = Pick<Report, 'lang' | 'version' | 'board' | 'area' | 'what' | 'steps' | 'contact'>

const DAY = 86_400_000
/** The same report again within this long is the same press of the button. */
const TWICE = 10_000
/** Closed reports lose the way to reach the person at once and go for good after this long, all others after a year. */
const KEEP_CLOSED = 90 * DAY
const KEEP = 365 * DAY
const LETTERS = '23456789abcdefghjkmnpqrstuvwxyz'

/** 20 letters of 31: 99 bits, the only key to a report. */
function newCode(): string {
  let code = ''
  while (code.length < 20) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && code.length < 20) code += LETTERS[b % 31]
  return code
}

export class Store {
  private db: Database

  constructor(path: string) {
    this.db = new Database(path, { create: true, strict: true })
    this.db.run('PRAGMA journal_mode = WAL')
    this.db.run('PRAGMA busy_timeout = 3000')
    this.db.run('PRAGMA secure_delete = ON')
    this.db.run(`CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, lang TEXT NOT NULL, version TEXT NOT NULL,
      board TEXT NOT NULL, area TEXT NOT NULL, what TEXT NOT NULL, steps TEXT NOT NULL, contact TEXT NOT NULL,
      state TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '', fixedIn TEXT NOT NULL DEFAULT '', changed INTEGER NOT NULL)`)
    this.db.run(`CREATE TABLE IF NOT EXISTS notes (
      report INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE, created INTEGER NOT NULL, text TEXT NOT NULL)`)
    this.db.run('PRAGMA foreign_keys = ON')
  }

  add(draft: Draft, state: State, now = Date.now()): string {
    // The button pressed twice, and nothing else: the address opens the report, so another person who writes the same
    // words must never be given it
    const same = this.db
      .query<{ code: string }, Record<string, string | number>>(`SELECT code FROM reports WHERE created > $since AND lang = $lang AND version = $version
        AND board = $board AND area = $area AND what = $what AND steps = $steps AND contact = $contact ORDER BY id DESC LIMIT 1`)
      .get({ ...draft, since: now - TWICE })
    if (same) return same.code
    const code = newCode()
    this.db
      .query(`INSERT INTO reports (code, created, lang, version, board, area, what, steps, contact, state, changed)
        VALUES ($code, $now, $lang, $version, $board, $area, $what, $steps, $contact, $state, $now)`)
      .run({ code, now, state, ...draft })
    return code
  }

  byCode(code: string): Report | null {
    return this.db.query<Report, [string]>('SELECT * FROM reports WHERE code = ?').get(code)
  }

  byId(id: number): Report | null {
    return this.db.query<Report, [number]>('SELECT * FROM reports WHERE id = ?').get(id)
  }

  notes(id: number): Note[] {
    return this.db.query<Note, [number]>('SELECT created, text FROM notes WHERE report = ? ORDER BY rowid').all(id)
  }

  /** A person's later words; a report that was closed is open again with them. */
  note(report: Report, text: string, now = Date.now()): void {
    this.db.query('INSERT INTO notes (report, created, text) VALUES (?, ?, ?)').run(report.id, now, text)
    this.db.query("UPDATE reports SET changed = ?, state = CASE state WHEN 'spam' THEN 'spam' ELSE 'new' END WHERE id = ?").run(now, report.id)
  }

  list(state?: State): Report[] {
    return state
      ? this.db.query<Report, [string]>('SELECT * FROM reports WHERE state = ? ORDER BY changed DESC LIMIT 200').all(state)
      : this.db.query<Report, []>("SELECT * FROM reports WHERE state != 'spam' ORDER BY changed DESC LIMIT 200").all()
  }

  counts(): Record<State, number> {
    const all = Object.fromEntries(STATES.map((s) => [s, 0])) as Record<State, number>
    for (const r of this.db.query<{ state: State; n: number }, []>('SELECT state, count(*) AS n FROM reports GROUP BY state').all()) all[r.state] = r.n
    return all
  }

  since(when: number): number {
    return this.db.query<{ n: number }, [number]>('SELECT count(*) AS n FROM reports WHERE created > ?').get(when)?.n ?? 0
  }

  answer(id: number, change: { state?: State; answer?: string; fixedIn?: string }, now = Date.now()): Report | null {
    const old = this.byId(id)
    if (!old) return null
    const next = { state: change.state ?? old.state, answer: change.answer ?? old.answer, fixedIn: change.fixedIn ?? old.fixedIn }
    const contact = next.state === 'closed' || next.state === 'spam' ? '' : old.contact
    this.db.query('UPDATE reports SET state = $state, answer = $answer, fixedIn = $fixedIn, contact = $contact, changed = $now WHERE id = $id').run({ ...next, contact, now, id })
    return this.byId(id)
  }

  remove(id: number): void {
    this.db.query('DELETE FROM reports WHERE id = ?').run(id)
  }

  sweep(now = Date.now()): number {
    return this.db
      .query("DELETE FROM reports WHERE changed < $old OR (state IN ('closed', 'spam') AND changed < $closed)")
      .run({ old: now - KEEP, closed: now - KEEP_CLOSED }).changes
  }
}
