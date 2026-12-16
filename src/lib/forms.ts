// Custom forms / questionnaires shared types and helpers

import { todayISO, startOfWeek } from './schedule'

// 'section' is a heading (no answer); 'date' is a date picker
// 'fields' = several boxes on one line (Height ft + in, Weight + Reps)
// 'repeat' = a list the athlete adds rows to (injuries, goal targets), optionally behind a Yes/No
// 'doc' = a whole document kept as written (a waiver), with fill-in blanks where the lines are
export type QuestionType = 'scale' | 'yesno' | 'text' | 'number' | 'choice' | 'multi' | 'date' | 'section' | 'fields' | 'repeat' | 'doc'

/** One box inside a 'fields' or 'repeat' question */
export interface SubField {
  key: string
  label: string
  type: 'text' | 'number' | 'date' | 'yesno' | 'choice'
  unit?: string
  options?: string[]
  required?: boolean
}

export interface Question {
  id: string
  label: string
  type: QuestionType
  options?: string[]
  required?: boolean
  /** Small text under the question or section heading */
  help?: string
  /** Shown after a number box, e.g. "lbs", "sec", "yrs" */
  unit?: string
  /** Choice / multi: picking "Other" opens a box to type in */
  other?: boolean
  /** 'fields' and 'repeat': the boxes */
  fields?: SubField[]
  /** 'repeat': button text, e.g. "Add injury" */
  addLabel?: string
  /** 'repeat': a Yes/No asked first; rows only show after Yes */
  gate?: string
  /** 'section': a smaller heading inside a section (not numbered) */
  sub?: boolean
  /** 'doc': the document text. Paragraphs split by a blank line, "# " = heading, **bold**,
   *  [[Label]] = fill-in box, [[*Label]] = required box */
  text?: string
}

export interface DocBlank { key: string; label: string; required: boolean; kind: 'date' | 'sign' | 'text' }

const BLANK_RE = /\[\[(\*?)([^\]]*)\]\]/g

/** The fill-in boxes in a document, in order (b1, b2, …) */
export function docBlanks(text: string | undefined): DocBlank[] {
  const out: DocBlank[] = []
  for (const m of Array.from(String(text ?? '').matchAll(BLANK_RE))) {
    const label = m[2].trim() || `Blank ${out.length + 1}`
    out.push({
      key: `b${out.length + 1}`,
      label,
      required: m[1] === '*',
      kind: /\b(date|birth|dob)\b/i.test(label) ? 'date' : /signature|^by$/i.test(label) ? 'sign' : 'text',
    })
  }
  return out
}

/** Section number for a heading (sub-headings aren't numbered) */
export function sectionNumber(qs: Pick<Question, 'type' | 'sub'>[], i: number): number | undefined {
  if (qs[i]?.type !== 'section' || qs[i]?.sub) return undefined
  return qs.slice(0, i + 1).filter(q => q.type === 'section' && !q.sub).length
}

/** Answer shapes: fields -> { key: value }, repeat -> { has?: boolean, rows: { key: value }[] } */
export type RepeatAnswer = { has?: boolean; rows: Record<string, unknown>[] }

export interface FormRow {
  id: string
  coach_id: string
  title: string
  description: string | null
  frequency: 'once' | 'daily' | 'weekly'
  questions: Question[]
  group_id: string | null
  /** Teams / sub-groups and single athletes who get it (none = all my athletes) */
  group_ids?: string[]
  athlete_ids?: string[]
  active: boolean
  created_at: string
  public_slug?: string | null
  show_athletes?: boolean
}

export const publicFormUrl = (slug: string) => `https://peac-app.vercel.app/f/${slug}`

export const FREQ_LABEL: Record<FormRow['frequency'], string> = {
  once: 'One time',
  daily: 'Every day',
  weekly: 'Every week',
}

export const TYPE_LABEL: Record<QuestionType, string> = {
  scale: '1–10 scale',
  yesno: 'Yes / No',
  text: 'Short answer',
  number: 'Number',
  choice: 'Pick one',
  multi: 'Pick all that apply',
  date: 'Date',
  section: 'Section heading',
  fields: 'Boxes on one line',
  repeat: 'List (add rows)',
  doc: 'Document (waiver) with blanks',
}

/** Questions that take an answer (section headings don't) */
export const isAnswerable = (q: Pick<Question, 'type'>) => q.type !== 'section'

/** "Please answer" check for required questions */
export function isBlank(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || (typeof v === 'string' && /^Other:\s*$/.test(v))
}

/** Is this question answered well enough to submit? (handles the boxes-on-a-line and list types) */
export function isMissing(q: Question, v: unknown): boolean {
  if (q.type === 'section') return false
  if (q.type === 'doc') {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    return docBlanks(q.text).some(b => b.required && isBlank(o[b.key]))
  }
  if (q.type === 'fields') {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    const req = (q.fields ?? []).filter(f => f.required)
    if (req.length) return req.some(f => isBlank(o[f.key]))
    return !!q.required && (q.fields ?? []).every(f => isBlank(o[f.key]))
  }
  if (q.type === 'repeat') {
    const a = (v && typeof v === 'object' ? v : {}) as RepeatAnswer
    if (q.gate) return !!q.required && a.has === undefined
    return !!q.required && !(a.rows ?? []).some(r => Object.values(r).some(x => !isBlank(x)))
  }
  return !!q.required && isBlank(v)
}

const fmtSub = (f: SubField, x: unknown) =>
  f.type === 'yesno' ? (x === true ? 'Yes' : x === false ? 'No' : '') : isBlank(x) ? '' : `${x}${f.unit ? ` ${f.unit}` : ''}`

export const hasOptions = (t: QuestionType) => t === 'choice' || t === 'multi'

/** Which "slot" a response belongs to: once, today, or this week */
export function currentPeriod(freq: FormRow['frequency']): string {
  if (freq === 'daily') return todayISO()
  if (freq === 'weekly') return `week-${startOfWeek(todayISO())}`
  return 'once'
}

export function formatAnswer(q: Question, v: unknown): string {
  if (q.type === 'doc') {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    const parts = docBlanks(q.text).filter(b => !isBlank(o[b.key])).map(b => `${b.label}: ${o[b.key]}`)
    return parts.length ? parts.join(' · ') : '—'
  }
  if (q.type === 'fields') {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
    const parts = (q.fields ?? []).map(f => [f.label, fmtSub(f, o[f.key])]).filter(([, t]) => t).map(([l, t]) => `${l}: ${t}`)
    return parts.length ? parts.join(' · ') : '—'
  }
  if (q.type === 'repeat') {
    const a = (v && typeof v === 'object' ? v : {}) as RepeatAnswer
    if (q.gate && a.has === false) return 'No'
    const rows = (a.rows ?? []).map(r => (q.fields ?? []).map(f => fmtSub(f, r[f.key]) ? ((q.fields ?? []).length > 1 ? `${f.label}: ${fmtSub(f, r[f.key])}` : fmtSub(f, r[f.key])) : '').filter(Boolean).join(', ')).filter(Boolean)
    return rows.length ? rows.map((r, i) => `${rows.length > 1 ? `${i + 1}) ` : ''}${r}`).join('; ') : q.gate && a.has ? 'Yes' : '—'
  }
  if (v === null || v === undefined || v === '') return '—'
  if (q.type === 'yesno') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—'
  return String(v)
}
