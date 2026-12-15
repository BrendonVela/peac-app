'use client'

// One question's answer box, used by the athlete form and the public link form.
import type { Question } from '@/lib/forms'
import { cn } from '@/lib/utils'

const OTHER = /^other\b/i

export function QuestionInput({ q, value, onChange, size = 'md' }: {
  q: Question
  value: unknown
  onChange: (v: unknown) => void
  size?: 'md' | 'lg'
}) {
  const big = size === 'lg'
  const inputCls = cn('w-full bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500',
    big ? 'rounded-xl px-3 py-3 text-base' : 'rounded-lg px-3 py-2.5 text-sm')
  const pill = (on: boolean) => cn('border font-medium transition-colors', big ? 'rounded-xl px-3 py-2.5 text-sm' : 'rounded-lg px-3 py-2 text-sm',
    on ? 'border-blue-500 bg-blue-600 text-white' : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:border-zinc-500')

  if (q.type === 'section') return null

  if (q.type === 'scale') {
    return (
      <div className="grid grid-cols-10 gap-1">
        {Array.from({ length: 10 }, (_, k) => k + 1).map(n => (
          <button type="button" key={n} onClick={() => onChange(n)} className={cn('h-10 rounded-md text-sm font-semibold border', value === n ? 'bg-blue-600 border-blue-600 text-white' : 'bg-zinc-800 border-zinc-700 text-zinc-300')}>{n}</button>
        ))}
      </div>
    )
  }
  if (q.type === 'yesno') {
    return (
      <div className="flex gap-2">
        <button type="button" onClick={() => onChange(true)} className={pill(value === true)}>Yes</button>
        <button type="button" onClick={() => onChange(false)} className={pill(value === false)}>No</button>
      </div>
    )
  }
  if (q.type === 'choice') {
    const cur = typeof value === 'string' ? value : ''
    const otherOn = OTHER.test(cur)
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {(q.options ?? []).map(o => {
            const isOther = q.other && OTHER.test(o)
            const on = isOther ? otherOn : cur === o
            return <button type="button" key={o} onClick={() => onChange(isOther ? 'Other: ' : o)} className={pill(on)}>{o}</button>
          })}
        </div>
        {q.other && otherOn && (
          <input autoFocus value={cur.replace(/^Other:\s*/i, '')} onChange={e => onChange(`Other: ${e.target.value}`)} placeholder="Type it here" className={inputCls} />
        )}
      </div>
    )
  }
  if (q.type === 'multi') {
    const picked = Array.isArray(value) ? (value as string[]) : []
    const otherVal = picked.find(p => OTHER.test(p))
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {(q.options ?? []).map(o => {
            const isOther = q.other && OTHER.test(o)
            const on = isOther ? otherVal !== undefined : picked.includes(o)
            const toggle = () => {
              if (isOther) onChange(on ? picked.filter(p => !OTHER.test(p)) : [...picked, 'Other: '])
              else onChange(on ? picked.filter(x => x !== o) : [...picked, o])
            }
            return (
              <button type="button" key={o} onClick={toggle} aria-pressed={on} className={pill(on)}>
                {on ? '✓ ' : ''}{o}
              </button>
            )
          })}
        </div>
        {q.other && otherVal !== undefined && (
          <input autoFocus value={otherVal.replace(/^Other:\s*/i, '')}
            onChange={e => onChange(picked.map(p => (OTHER.test(p) ? `Other: ${e.target.value}` : p)))}
            placeholder="Type it here" className={inputCls} />
        )}
        <p className="text-xs text-zinc-500">Pick all that apply.</p>
      </div>
    )
  }
  if (q.type === 'number') {
    return (
      <div className="flex items-center gap-2">
        <input value={String(value ?? '')} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value.replace(/[^\d.]/g, '')))}
          inputMode="decimal" className={cn(inputCls, q.unit ? 'max-w-[10rem]' : '')} />
        {q.unit && <span className="text-sm text-zinc-400">{q.unit}</span>}
      </div>
    )
  }
  if (q.type === 'date') {
    return <input type="date" value={String(value ?? '')} onChange={e => onChange(e.target.value)} className={cn(inputCls, 'max-w-[13rem]')} />
  }
  return <textarea value={String(value ?? '')} onChange={e => onChange(e.target.value)} rows={2} placeholder={q.unit ?? undefined} className={cn(inputCls, 'resize-none')} />
}

/** A section heading inside a form */
export function SectionHeading({ q }: { q: Question }) {
  return (
    <div className="pt-3">
      <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-white">{q.label}</h3>
      {q.help && <p className="mt-0.5 text-sm text-zinc-400 whitespace-pre-line">{q.help}</p>}
    </div>
  )
}
