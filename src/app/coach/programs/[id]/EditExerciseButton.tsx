'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Search, Shuffle } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { editProgramExercise, exerciseDefaults } from '@/app/actions/programTools'
import { LIFTS, liftForExercise } from '@/lib/maxes'
import { createClient } from '@/lib/supabase/client'
import { fetchAll } from '@/lib/fetchAll'
import { cn } from '@/lib/utils'

type Phase = { label: string; firstWeek: number; lastWeek: number }

interface Props {
  programId: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  wx: { id: string; exercise_id?: string | null; sets: any; reps: string | null; load: string | null; notes: string | null; max_lift?: string | null; ref_max?: number | string | null }
  title: string
  /** The max each lift's weights were written for elsewhere in this program */
  refs?: Record<string, number>
  weekNo?: number
  totalWeeks?: number
  phases?: Phase[]
  dayTitle?: string
}

const inputCls = 'w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500'
const isZero = (w: string | null) => !!w && /^\s*0+(\.0+)?\s*(lbs?|kg)?\s*$/i.test(w)

export function EditExerciseButton({ programId, wx, title, refs = {}, weekNo = 1, totalWeeks = 1, phases = [], dayTitle }: Props) {
  const router = useRouter()
  const start = useMemo(() => ({
    exerciseId: wx.exercise_id ?? '',
    sets: wx.sets != null ? String(wx.sets) : '',
    reps: wx.reps ?? '',
    load: isZero(wx.load) ? '' : wx.load ?? '',
    notes: wx.notes ?? '',
    lift: wx.max_lift ?? '',
    refMax: wx.ref_max ? String(Number(wx.ref_max)) : '',
  }), [wx])
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [f, setF] = useState(start)
  const [exTitle, setExTitle] = useState(title)
  const [picking, setPicking] = useState(false)
  const [lib, setLib] = useState<{ id: string; title: string; category: string }[]>([])
  const [q, setQ] = useState('')
  const [hint, setHint] = useState('')
  const [scope, setScope] = useState('one')
  const [fromW, setFromW] = useState(weekNo)
  const [toW, setToW] = useState(weekNo)
  const [allDays, setAllDays] = useState(false)
  // Fields typed by hand (numbers filled in by "Change exercise" only go on this one)
  const [touched, setTouched] = useState<Set<string>>(new Set())

  const phase = phases.find(p => weekNo >= p.firstWeek && weekNo <= p.lastWeek)
  const set = (k: keyof typeof f, v: string) => { setTouched(t => new Set(t).add(k)); setF(p => ({ ...p, [k]: v })) }

  function openModal() {
    setF(start); setExTitle(title); setPicking(false); setQ(''); setHint(''); setError('')
    setScope('one'); setFromW(weekNo); setToW(weekNo); setAllDays(false); setTouched(new Set())
    setOpen(true)
  }

  function openPicker() {
    setPicking(true); setQ('')
    if (!lib.length) {
      const sb = createClient()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      fetchAll<any>((from, to) => sb.from('exercises').select('id, title, category').order('title').order('id').range(from, to)).then(({ data }) => setLib(data as any))
    }
  }

  // Switching exercise: fill in that exercise's numbers from elsewhere in this plan, and its lift link
  async function pick(e: { id: string; title: string }) {
    setPicking(false)
    setExTitle(e.title)
    const autoLift = liftForExercise(e.title) ?? ''
    const d = await exerciseDefaults(programId, e.id, weekNo)
    if (d.found) {
      setF(p => ({ ...p, exerciseId: e.id, sets: d.sets || p.sets, reps: d.reps || p.reps, load: isZero(d.load) ? '' : d.load, notes: d.notes, lift: d.lift || autoLift, refMax: d.refMax || (autoLift && refs[autoLift] ? String(refs[autoLift]) : '') }))
      setHint(`Filled in from where ${e.title} is used elsewhere in this plan. Change anything below.`)
    } else {
      // Keep sets / reps. A % carries over to the new lift; a fixed weight for the old exercise doesn't.
      setF(p => ({
        ...p,
        exerciseId: e.id,
        load: /%/.test(p.load) && autoLift ? p.load : '',
        notes: '',
        lift: autoLift,
        refMax: autoLift && refs[autoLift] ? String(refs[autoLift]) : '',
      }))
      setHint(autoLift
        ? `Linked to each athlete's ${LIFTS.find(l => l.key === autoLift)?.label} max. Add a weight or a % below.`
        : 'Kept the sets and reps. Add a weight if it needs one.')
    }
  }

  const range = (() => {
    switch (scope) {
      case 'week': return { fromWeek: weekNo, toWeek: weekNo, allDays: true }
      case 'phase': return phase ? { fromWeek: phase.firstWeek, toWeek: phase.lastWeek, allDays } : null
      case 'rest': return { fromWeek: weekNo, toWeek: totalWeeks, allDays }
      case 'all': return { fromWeek: 1, toWeek: totalWeeks, allDays }
      case 'custom': return { fromWeek: fromW, toWeek: toW, allDays }
      default: return null
    }
  })()

  async function save() {
    // Only what changed is sent, so other weeks keep their own numbers
    const changes: Record<string, string> = {}
    ;(Object.keys(f) as (keyof typeof f)[]).forEach(k => { if (f[k] !== start[k]) changes[k] = f[k] })
    if (changes.lift !== undefined || changes.refMax !== undefined) { changes.lift = f.lift; changes.refMax = f.refMax }
    if (!Object.keys(changes).length) { setOpen(false); return }
    setSaving(true); setError('')
    let res: { error?: string } | undefined
    if (scope !== 'one' && range) {
      // Other weeks: the exercise swap, its lift link and note, and anything typed by hand
      const wide: Record<string, string> = {}
      Object.entries(changes).forEach(([k, v]) => {
        if (k === 'exerciseId' || k === 'lift' || k === 'refMax' || touched.has(k) || (k === 'notes' && changes.exerciseId)) wide[k] = v
      })
      res = await editProgramExercise(wx.id, programId, wide, range)
    }
    // This one gets everything
    if (!res || !('error' in res && res.error)) res = await editProgramExercise(wx.id, programId, changes, null)
    setSaving(false)
    if (res && 'error' in res && res.error) { setError(res.error); return }
    setOpen(false)
    router.refresh()
  }

  const matches = lib.filter(e => e.title.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40)
  const changedSomething = (Object.keys(f) as (keyof typeof f)[]).some(k => f[k] !== start[k])

  return (
    <>
      <button onClick={openModal} className="text-zinc-500 hover:text-white p-1" title="Edit exercise">
        <Pencil className="w-3.5 h-3.5" />
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Edit — ${title}`}>
        <div className="space-y-4">
          {/* Exercise */}
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-400">Exercise</p>
            {!picking ? (
              <div className="flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-800/50 px-3 py-2">
                <span className={cn('flex-1 min-w-0 truncate text-sm', f.exerciseId !== start.exerciseId ? 'text-violet-200 font-medium' : 'text-white')}>{exTitle}</span>
                {f.exerciseId !== start.exerciseId && (
                  <button type="button" onClick={() => { setF(p => ({ ...p, ...start, sets: p.sets, reps: p.reps })); setExTitle(title); setHint('') }} className="text-xs text-zinc-400 hover:text-white">Undo</button>
                )}
                <button type="button" onClick={openPicker} className="flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300">
                  <Shuffle className="h-3.5 w-3.5" /> Change exercise
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                  <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search your exercise library…" className={cn(inputCls, 'pl-9')} />
                </div>
                <div className="max-h-56 overflow-y-auto rounded-lg border border-zinc-800 divide-y divide-zinc-800">
                  {matches.map(e => (
                    <button key={e.id} type="button" onClick={() => pick(e)} className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-zinc-800/50">
                      <span className="text-sm text-white truncate">{e.title}</span>
                      <span className="text-[11px] text-zinc-500">{e.category}</span>
                    </button>
                  ))}
                  {!lib.length && <p className="px-3 py-3 text-sm text-zinc-500">Loading…</p>}
                </div>
                <button type="button" onClick={() => setPicking(false)} className="text-xs text-zinc-400 hover:text-white">Cancel</button>
              </div>
            )}
            {hint && <p className="text-[11px] text-violet-300">{hint}</p>}
          </div>

          {/* Numbers */}
          <div className="grid grid-cols-3 gap-3">
            <label className="space-y-1 text-xs text-zinc-400">Sets
              <input type="number" min={1} max={20} value={f.sets} onChange={e => set('sets', e.target.value)} className={inputCls} />
            </label>
            <label className="space-y-1 text-xs text-zinc-400">Reps
              <input value={f.reps} onChange={e => set('reps', e.target.value)} placeholder="8 reps" className={inputCls} />
            </label>
            <label className="space-y-1 text-xs text-zinc-400">Weight
              <input value={f.load} onChange={e => set('load', e.target.value)} placeholder="225 lb or 75%" className={inputCls} />
            </label>
          </div>
          <label className="block space-y-1 text-xs text-zinc-400">Coaching note
            <textarea rows={2} value={f.notes} onChange={e => set('notes', e.target.value)} className={cn(inputCls, 'resize-none')} />
          </label>

          {/* Scale with max */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-800/30 p-3 space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Scale with each athlete&apos;s max</p>
            <select
              value={f.lift}
              onChange={e => { const v = e.target.value; setTouched(t => new Set(t).add('lift')); setF(p => ({ ...p, lift: v, refMax: !p.refMax && refs[v] ? String(refs[v]) : p.refMax })) }}
              className={inputCls}
            >
              <option value="">Don&apos;t scale — use the weight exactly</option>
              {LIFTS.map(l => <option key={l.key} value={l.key}>Link to {l.label}</option>)}
            </select>
            {f.lift && (
              <>
                <label className="flex flex-wrap items-center gap-2 text-sm text-zinc-300">
                  Weights here were written for a max of
                  <input
                    value={f.refMax}
                    onChange={e => set('refMax', e.target.value.replace(/[^\d.]/g, ''))}
                    inputMode="numeric"
                    placeholder="e.g. 300"
                    className="w-20 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-sm text-white text-center"
                  />
                  lb
                </label>
                <p className="text-[11px] text-zinc-500">
                  Each athlete gets the weight × (their max ÷ this number). Or type the weight as a percent like <b>75%</b> and it becomes 75% of their max.
                </p>
              </>
            )}
          </div>

          {/* How long */}
          {totalWeeks > 1 && (
            <div className="rounded-lg border border-zinc-800 p-3 space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-zinc-400">Change it for</p>
              <select value={scope} onChange={e => setScope(e.target.value)} className={inputCls}>
                <option value="one">Just this one (Week {weekNo}{dayTitle ? `, ${dayTitle}` : ''})</option>
                <option value="week">Every day it shows up in Week {weekNo}</option>
                {phase && phase.firstWeek !== phase.lastWeek && <option value="phase">This phase — {phase.label} (weeks {phase.firstWeek}–{phase.lastWeek})</option>}
                {weekNo < totalWeeks && <option value="rest">Week {weekNo} to the end (week {totalWeeks})</option>}
                <option value="all">The entire plan (weeks 1–{totalWeeks})</option>
                <option value="custom">Pick weeks…</option>
              </select>
              {scope === 'custom' && (
                <div className="flex items-center gap-2 text-sm text-zinc-300">
                  Weeks
                  <input type="number" min={1} max={totalWeeks} value={fromW} onChange={e => setFromW(Math.max(1, Math.min(totalWeeks, Number(e.target.value) || 1)))} className="w-16 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-center text-white" />
                  to
                  <input type="number" min={1} max={totalWeeks} value={toW} onChange={e => setToW(Math.max(1, Math.min(totalWeeks, Number(e.target.value) || 1)))} className="w-16 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-center text-white" />
                </div>
              )}
              {scope !== 'one' && scope !== 'week' && (
                <label className="flex items-center gap-2 text-sm text-zinc-300">
                  <input type="checkbox" checked={allDays} onChange={e => setAllDays(e.target.checked)} className="w-4 h-4 accent-blue-600" />
                  Every day it shows up {dayTitle ? <span className="text-zinc-500">(not just {dayTitle})</span> : null}
                </label>
              )}
              {scope !== 'one' && (
                <p className="text-[11px] text-zinc-500">
                  Only what you change is copied to the other weeks. Each week keeps its own numbers for everything else — so swapping the exercise keeps every week&apos;s sets, reps and weights unless you type new ones.
                </p>
              )}
            </div>
          )}

          {error && <p className="text-sm text-red-400">{error}</p>}
          <div className="flex gap-3">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="button" className="flex-1" loading={saving} disabled={!changedSomething} onClick={save}>Save</Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
