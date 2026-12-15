// Custom forms / questionnaires shared types and helpers

import { todayISO, startOfWeek } from './schedule'

// 'section' is a heading (no answer); 'date' is a date picker
export type QuestionType = 'scale' | 'yesno' | 'text' | 'number' | 'choice' | 'multi' | 'date' | 'section'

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
}

export interface FormRow {
  id: string
  coach_id: string
  title: string
  description: string | null
  frequency: 'once' | 'daily' | 'weekly'
  questions: Question[]
  group_id: string | null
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
}

/** Questions that take an answer (section headings don't) */
export const isAnswerable = (q: Pick<Question, 'type'>) => q.type !== 'section'

/** "Please answer" check for required questions */
export function isBlank(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) || (typeof v === 'string' && /^Other:\s*$/.test(v))
}

export const hasOptions = (t: QuestionType) => t === 'choice' || t === 'multi'

/** Which "slot" a response belongs to: once, today, or this week */
export function currentPeriod(freq: FormRow['frequency']): string {
  if (freq === 'daily') return todayISO()
  if (freq === 'weekly') return `week-${startOfWeek(todayISO())}`
  return 'once'
}

export function formatAnswer(q: Question, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (q.type === 'yesno') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.length ? v.join(', ') : '—'
  return String(v)
}
