import type { Lang, Note, Report } from './store'

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const say = (lang: Lang, en: string, th: string): string => (lang === 'th' ? th : en)
const lines = (s: string): string => esc(s).replaceAll('\n', '<br>')

export const date = (lang: Lang, at: number): string =>
  new Intl.DateTimeFormat(lang === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Bangkok' }).format(at)

export function stateWords(lang: Lang, r: Pick<Report, 'state' | 'fixedIn'>): string {
  if (r.state === 'looking') return say(lang, 'We are looking into it', 'กำลังตรวจสอบ')
  if (r.state === 'fixed') return r.fixedIn ? say(lang, `Fixed in SymOS ${r.fixedIn}`, `แก้แล้วใน SymOS ${r.fixedIn}`) : say(lang, 'Fixed', 'แก้แล้ว')
  if (r.state === 'closed') return say(lang, 'Closed', 'ปิดเรื่องแล้ว')
  return say(lang, 'Received', 'ได้รับแล้ว')
}

export interface Piece {
  title: string
  body: string
  /** The same page in the other language, when it is not the form's. */
  other?: string
}

/** A person's own report, as only the owner of its address sees it. */
export function reportPage(r: Report, notes: Note[], lang: Lang): Piece {
  const at = `${lang === 'th' ? '/th' : ''}/report/${r.code}`
  const title = say(lang, `Report ${r.id}`, `รายงานหมายเลข ${r.id}`)
  return {
    title,
    other: `${lang === 'th' ? '' : '/th'}/report/${r.code}`,
    body: `<header><h1>${title}</h1><p class="meta">${esc(date(lang, r.created))}</p></header>
<p class="note"><b>${esc(stateWords(lang, r))}</b><br>${say(lang, 'Keep the address of this page: it is the only way back to your report.', 'เก็บที่อยู่ของหน้านี้ไว้ เป็นทางเดียวที่จะกลับมาดูรายงานของคุณ')}</p>
${r.answer ? `<section><h2>${say(lang, 'Our answer', 'คำตอบจากเรา')}</h2><p>${lines(r.answer)}</p></section>` : ''}
<section><h2>${say(lang, 'What you wrote', 'สิ่งที่คุณเขียน')}</h2><p>${lines(r.what)}</p>${r.steps ? `<p>${lines(r.steps)}</p>` : ''}
${notes.map((n) => `<p><span class="meta">${esc(date(lang, n.created))}</span><br>${lines(n.text)}</p>`).join('')}</section>
<section><h2>${say(lang, 'Add something', 'เพิ่มเติม')}</h2>
<form method="post" action="${at}/note"><label for="text" class="visually-hidden">${say(lang, 'Your words', 'ข้อความ')}</label>
<textarea id="text" name="text" rows="4" maxlength="4000" required></textarea><button class="button">${say(lang, 'Send', 'ส่ง')}</button></form></section>
<section><h2>${say(lang, 'Delete this report', 'ลบรายงานนี้')}</h2><p>${say(lang, 'It goes at once, with everything you wrote in it.', 'ข้อมูลทั้งหมดที่คุณเขียนจะถูกลบทันที')}</p>
<form method="post" action="${at}/delete"><button class="button quiet">${say(lang, 'Delete', 'ลบ')}</button></form></section>`,
  }
}

export type Trouble = 'missing' | 'often' | 'full' | 'gone' | 'deleted' | 'elsewhere'

export function troublePage(what: Trouble, lang: Lang): Piece {
  const [title, text] = {
    missing: [say(lang, 'Something is missing', 'ข้อมูลยังไม่ครบ'), say(lang, 'Say in a few words what went wrong, then send it again.', 'เขียนสั้น ๆ ว่าเกิดอะไรขึ้น แล้วส่งอีกครั้ง')],
    often: [say(lang, 'That was a lot at once', 'ส่งถี่เกินไป'), say(lang, 'You can send more in an hour. What you sent before has arrived.', 'ส่งเพิ่มได้ในอีกหนึ่งชั่วโมง รายงานก่อนหน้านี้ถึงเราแล้ว')],
    full: [say(lang, 'Too many reports today', 'วันนี้มีรายงานเข้ามาเต็มแล้ว'), say(lang, 'Try again tomorrow, please.', 'ลองส่งใหม่พรุ่งนี้')],
    gone: [say(lang, 'There is no such report', 'ไม่พบรายงานนี้'), say(lang, 'The address is not complete, or the report was deleted.', 'ที่อยู่อาจไม่ครบ หรือรายงานถูกลบไปแล้ว')],
    deleted: [say(lang, 'Deleted', 'ลบแล้ว'), say(lang, 'Nothing of your report is left.', 'ไม่มีข้อมูลของรายงานนี้เหลืออยู่')],
    elsewhere: [say(lang, 'Not from here', 'คำขอไม่ได้มาจากเว็บนี้'), say(lang, 'Open the form on this website and send it from there.', 'เปิดแบบฟอร์มในเว็บนี้แล้วส่งจากที่นั่น')],
  }[what]
  const to = `${lang === 'th' ? '/th' : ''}/report`
  return { title, body: `<header><h1>${title}</h1></header><p>${text}</p><p><a class="button" href="${to}">${say(lang, 'To the form', 'ไปที่แบบฟอร์ม')}</a></p>` }
}
