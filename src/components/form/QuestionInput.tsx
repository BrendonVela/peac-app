'use client'

// One question's answer box, used by the athlete form and the public link form.
import { Plus, X } from 'lucide-react'
import { docBlanks, type Question, type SubField, type RepeatAnswer } from '@/lib/forms'
import { cn } from '@/lib/utils'

const OTHER = /^other\b/i

/** A boxes-on-a-line question whose title just repeats its box labels (shown once, on the boxes) */
export const sameAsBoxes = (q: Question) => q.type === 'doc' || (q.type === 'fields' && q.label === (q.fields ?? []).map(f => f.label).join(' · '))

/** **bold** inside a run of text */
function Bold({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/).map((t, i) => (/^\*\*[^*]+\*\*$/.test(t) ? <strong key={i}>{t.slice(2, -2)}</strong> : <span key={i}>{t}</span>))}</>
}

/** A document (waiver, agreement) shown as written, on a white page, with fill-in boxes on the lines */
/** With onChange: boxes to type in. Without (results, PDF): the filled-in copy, answers written on the lines.
 *  flat = no page card around it (for the printed PDF, which is already a white page) */
export function DocView({ q, value, onChange, flat = false, preview = false }: { q: Question; value: unknown; onChange?: (v: unknown) => void; flat?: boolean; preview?: boolean }) {
  const filled = !onChange && !preview
  const showDate = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(5, 7)}/${v.slice(8, 10)}/${v.slice(0, 4)}` : v)
  const ans = (value && typeof value === 'object' ? value : {}) as Record<string, string>
  const blanks = docBlanks(q.text)
  let n = 0
  const paras = String(q.text ?? '').replace(/\r/g, '').split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
  return (
    <div className={cn('bg-white text-zinc-900 font-serif text-[15px] leading-relaxed space-y-4', !flat && 'rounded-lg shadow-inner px-5 py-6 sm:px-10 sm:py-10')}>
      {paras.map((p, pi) => {
        const heading = /^#\s+/.test(p)
        const body = p.replace(/^#\s+/, '')
        const parts = body.split(/(\[\[\*?[^\]]*\]\])/)
        const content = parts.map((part, i) => {
          if (!/^\[\[/.test(part)) {
            return <span key={i} className="whitespace-pre-line"><Bold text={part} /></span>
          }
          const b = blanks[n++]
          if (!b) return null
          const v = ans[b.key] ?? ''
          if (filled) {
            return (
              <span key={i} title={b.label} className={cn('mx-1 inline-block min-w-[8rem] border-b border-zinc-800 px-1 text-center font-sans text-sm', b.kind === 'sign' && v && 'font-serif italic text-base', !v && 'text-transparent')}>
                {v ? (b.kind === 'date' ? showDate(String(v)) : String(v)) : '\u00a0'}
              </span>
            )
          }
          return (
            <input
              key={i}
              type={b.kind === 'date' ? 'date' : 'text'}
              value={v}
              readOnly={!onChange}
              onChange={e => onChange?.({ ...ans, [b.key]: e.target.value })}
              placeholder={b.kind === 'date' ? undefined : b.label}
              aria-label={b.label}
              title={b.label + (b.required ? ' (required)' : '')}
              className={cn(
                'mx-1 inline-block align-baseline border-0 border-b-2 bg-amber-50 px-1.5 py-0.5 font-sans text-sm text-zinc-900 placeholder-zinc-400 focus:outline-none focus:bg-amber-100',
                b.required ? 'border-blue-600' : 'border-zinc-400',
                b.kind === 'sign' ? 'min-w-[14rem] italic' : b.kind === 'date' ? 'w-40' : 'min-w-[10rem]',
                !v && b.required && 'bg-blue-50'
              )}
            />
          )
        })
        return heading
          ? <h3 key={pi} className={cn('font-bold', pi === 0 ? 'text-center text-lg leading-snug' : 'pt-2 text-base')}>{content}</h3>
          : <p key={pi}>{content}</p>
      })}
      {!filled && blanks.some(b => b.required) && (
        <p className="pt-2 font-sans text-xs text-zinc-500">Boxes underlined in blue are required. Type your full name to sign.</p>
      )}
    </div>
  )
}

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
  if (q.type === 'doc') return <DocView q={q} value={value} onChange={onChange} />

  if (q.type === 'fields') {
    const o = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    return <FieldRow fields={q.fields ?? []} value={o} onChange={v => onChange(v)} big={big} />
  }

  if (q.type === 'repeat') {
    const a = (value && typeof value === 'object' ? value : { rows: [] }) as RepeatAnswer
    const rows = a.rows ?? []
    const open = !q.gate || a.has === true
    const blank = () => Object.fromEntries((q.fields ?? []).map(f => [f.key, '']))
    return (
      <div className="space-y-3">
        {q.gate && (
          <div className="space-y-2">
            <p className="text-sm text-zinc-300">{q.gate}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => onChange({ has: true, rows: rows.length ? rows : [blank()] })} className={pill(a.has === true)}>Yes</button>
              <button type="button" onClick={() => onChange({ has: false, rows: [] })} className={pill(a.has === false)}>No</button>
            </div>
          </div>
        )}
        {open && (
          <>
            {(rows.length ? rows : q.gate ? [] : [blank()]).map((r, k, all) => (
              <div key={k} className="relative rounded-lg border border-zinc-700/70 bg-zinc-950/40 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">{q.fields?.length === 1 ? `#${k + 1}` : `${(q.addLabel ?? 'Item').replace(/^add\s+(an?\s+)?/i, '')} ${k + 1}`}</span>
                  {all.length > 1 && (
                    <button type="button" aria-label="Remove" onClick={() => onChange({ ...a, rows: all.filter((_, m) => m !== k) })} className="p-1 text-zinc-500 hover:text-red-400"><X className="h-4 w-4" /></button>
                  )}
                </div>
                <FieldRow fields={q.fields ?? []} value={r} big={big} onChange={v => onChange({ ...a, rows: all.map((x, m) => (m === k ? v : x)) })} />
              </div>
            ))}
            <button type="button" onClick={() => onChange({ ...a, rows: [...(rows.length ? rows : q.gate ? [] : [blank()]), blank()] })}
              className="flex items-center gap-1.5 text-sm font-medium text-blue-400 hover:text-blue-300">
              <Plus className="h-4 w-4" /> {q.addLabel ?? 'Add another'}
            </button>
          </>
        )}
      </div>
    )
  }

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

/** A section heading inside a form (number + title, like the paper form) */
export function SectionHeading({ q, n }: { q: Question; n?: number }) {
  if (q.sub) {
    return (
      <div className="pt-2">
        <h4 className="text-sm font-bold uppercase tracking-wider text-blue-300">{q.label}</h4>
        {q.help && <p className="mt-0.5 text-xs text-zinc-400">{q.help}</p>}
      </div>
    )
  }
  return (
    <div className="flex items-start gap-3 border-t border-zinc-800 pt-6 first:border-0 first:pt-0">
      {n != null && (
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-600 text-sm font-bold text-white">{n}</span>
      )}
      <div>
        <h3 className="font-display text-xl font-extrabold uppercase tracking-wide text-white">{q.label}</h3>
        {q.help && <p className="mt-0.5 text-sm text-zinc-400 whitespace-pre-line">{q.help}</p>}
      </div>
    </div>
  )
}

/** Several boxes side by side (they stack on a phone) */
function FieldRow({ fields, value, onChange, big }: {
  fields: SubField[]
  value: Record<string, unknown>
  onChange: (v: Record<string, unknown>) => void
  big: boolean
}) {
  const cols = fields.length >= 3 ? 'sm:grid-cols-3' : fields.length === 2 ? 'sm:grid-cols-2' : ''
  return (
    <div className={cn('grid grid-cols-1 gap-3', cols)}>
      {fields.map(f => (
        <label key={f.key} className="block space-y-1">
          <span className="text-xs font-medium text-zinc-400">{f.label}{f.required && <span className="text-red-400"> *</span>}</span>
          <SubFieldInput f={f} value={value[f.key]} big={big} onChange={v => onChange({ ...value, [f.key]: v })} />
        </label>
      ))}
    </div>
  )
}

function SubFieldInput({ f, value, onChange, big }: { f: SubField; value: unknown; onChange: (v: unknown) => void; big: boolean }) {
  const cls = cn('w-full bg-zinc-800 border border-zinc-700 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500',
    big ? 'rounded-xl px-3 py-2.5 text-base' : 'rounded-lg px-3 py-2 text-sm')
  if (f.type === 'choice') {
    return (
      <select value={String(value ?? '')} onChange={e => onChange(e.target.value)} className={cls}>
        <option value="">Select…</option>
        {(f.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    )
  }
  if (f.type === 'yesno') {
    return (
      <select value={value === true ? 'yes' : value === false ? 'no' : ''} onChange={e => onChange(e.target.value === 'yes' ? true : e.target.value === 'no' ? false : '')} className={cls}>
        <option value="">Select…</option>
        <option value="yes">Yes</option>
        <option value="no">No</option>
      </select>
    )
  }
  if (f.type === 'date') return <input type="date" value={String(value ?? '')} onChange={e => onChange(e.target.value)} className={cls} />
  if (f.type === 'number') {
    return (
      <div className="relative">
        <input value={String(value ?? '')} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value.replace(/[^\d.]/g, '')))} inputMode="decimal" className={cn(cls, f.unit && 'pr-12')} />
        {f.unit && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-zinc-500">{f.unit}</span>}
      </div>
    )
  }
  return <input value={String(value ?? '')} onChange={e => onChange(e.target.value)} placeholder={f.unit} className={cls} />
}
