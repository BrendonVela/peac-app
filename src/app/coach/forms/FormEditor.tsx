'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Plus, Trash2, ArrowUp, ArrowDown, ChevronDown } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { saveForm } from '@/app/actions/forms'
import { listGroups, listMyAthletes, iAmAssistant, type Group } from '@/app/actions/groups'
import { groupLabel } from '@/lib/groups'
import { DocView } from '@/components/form/QuestionInput'
import { docBlanks, TYPE_LABEL, FREQ_LABEL, hasOptions, publicFormUrl, type Question, type QuestionType, type FormRow, type SubField } from '@/lib/forms'
import type { FormDraft } from '@/lib/formParse'
import { cn } from '@/lib/utils'

const inputCls = 'w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500'

const TEMPLATES: { title: string; frequency: FormRow['frequency']; questions: Omit<Question, 'id'>[] }[] = [
  { title: 'Injury / pain report', frequency: 'daily', questions: [
    { label: 'Any pain or injury today?', type: 'yesno', required: true },
    { label: 'Where does it hurt?', type: 'text' },
    { label: 'How bad is it?', type: 'scale' },
  ] },
  { title: 'Weekly sleep & recovery', frequency: 'weekly', questions: [
    { label: 'Average hours of sleep per night', type: 'number', required: true },
    { label: 'How recovered do you feel?', type: 'scale', required: true },
    { label: 'Anything your coach should know?', type: 'text' },
  ] },
  { title: 'Season goals', frequency: 'once', questions: [
    { label: 'Your #1 goal this season', type: 'text', required: true },
    { label: 'Position', type: 'choice', options: ['Pitcher', 'Catcher', 'Infield', 'Outfield'] },
  ] },
  { title: 'PEAC Quick Assessment', frequency: 'once', questions: [
    { label: 'Age range', type: 'choice', options: ['Under 15', '15–17', '18–24', '25–34', '35–44', '45+'] },
    { label: 'Gender identity', type: 'choice', options: ['Male', 'Female', 'Non-binary', 'Prefer not to say'] },
    { label: 'Sport or activity', type: 'choice', required: true, options: ['Football', 'Soccer', 'Basketball', 'Baseball / Softball', 'Track & Field', 'Swimming', 'Wrestling / Combat', 'Volleyball', 'Rugby', 'Tennis', 'General Fitness', 'Other'] },
    { label: 'Competition level', type: 'choice', options: ['Youth', 'Recreational', 'High School', 'College', 'Semi-Pro / Pro', 'Masters / Veteran'] },
    { label: 'Experience level', type: 'choice', required: true, options: ['Beginner (under 1 year)', 'Intermediate (1–3 years)', 'Advanced (3–5 years)', 'Elite (5+ years)'] },
    { label: 'Days available to train per week', type: 'choice', required: true, options: ['2', '3', '4', '5', '6', '6+'] },
    { label: 'Preferred session length', type: 'choice', options: ['Under 45 min', '45–60 min', '60–90 min', '90+ min'] },
    { label: 'Current season or training phase', type: 'choice', options: ['Off-season', 'Pre-season', 'In-season', 'Post-season', 'Year-round'] },
    { label: 'Available equipment', type: 'multi', options: ['Full gym', 'Olympic platform', 'Dumbbells / kettlebells', 'Resistance bands', 'Pull-up / dip station', 'Cardio machines', 'Turf / agility track', 'Bodyweight only'] },
    { label: 'Preferred training methods', type: 'multi', options: ['Heavy compound lifts', 'Olympic lifting', 'Dumbbell / kettlebell', 'Plyometrics / jumps', 'Sprint / speed work', 'HIIT / circuits', 'Steady-state cardio', 'Mobility / flexibility', 'Machine isolation', 'Agility drills'] },
    { label: 'Training goals', type: 'multi', required: true, options: ['Build muscle & strength', 'Lose body fat', 'Sport performance', 'Speed & power', 'Cardio endurance', 'Injury prevention', 'General health', 'Return to sport', 'Agility / change of direction', 'Vertical jump'] },
    { label: 'Target timeline', type: 'choice', options: ['4–6 weeks', '8–12 weeks', '3–6 months', '6–12 months', 'Ongoing'] },
    { label: 'Motivation level right now (1 = just getting started, 10 = fully committed)', type: 'scale' },
    { label: 'Current body weight range', type: 'choice', options: ['Under 120 lbs', '120–149 lbs', '150–179 lbs', '180–209 lbs', '210–239 lbs', '240+ lbs', 'Prefer not to say'] },
    { label: 'Estimated body fat %', type: 'choice', options: ['Under 10%', '10–15%', '16–20%', '21–25%', '26–30%', '30%+', 'Not sure'] },
    { label: 'Primary body composition focus', type: 'choice', options: ['Gain lean muscle', 'Lose body fat', 'Recomposition', 'Maintain', 'Weight class'] },
    { label: 'Nutrition approach', type: 'choice', options: ['No specific approach', 'Tracking macros', 'High protein', 'Vegan / plant-based', 'Keto', 'Intermittent fasting', 'With a dietitian'] },
    { label: 'Current injury status', type: 'choice', options: ['Fully healthy', 'Minor niggles', 'Need modifications', 'Post-surgery / recovering'] },
    { label: 'Areas to be cautious with', type: 'multi', options: ['Lower back', 'Knee(s)', 'Shoulder(s)', 'Hip(s)', 'Ankle(s)', 'Neck / upper back', 'Elbow(s) / wrist(s)', 'None'] },
    { label: 'Average sleep per night', type: 'choice', options: ['Under 5 hrs', '5–6 hrs', '6–7 hrs', '7–8 hrs', '8+ hrs'] },
    { label: 'Overall stress level (1 = very low, 10 = extremely high)', type: 'scale' },
    { label: 'Health conditions relevant to training', type: 'multi', options: ['Asthma / respiratory', 'High blood pressure', 'Diabetes', 'Cardiac condition', 'Joint / arthritis', 'None'] },
    { label: 'How did you hear about PEAC Performance?', type: 'choice', options: ['Coach referral', 'Friend / teammate', 'Instagram', 'Google', 'Other'] },
  ] },
]

const newId = () => Math.random().toString(36).slice(2, 10)

export function FormEditor({ form, trigger, draft, defaultOpen = false, onClosed }: {
  form?: FormRow
  trigger?: React.ReactNode
  /** Questions read from an imported file: opens the editor pre-filled, not saved yet */
  draft?: FormDraft
  defaultOpen?: boolean
  onClosed?: () => void
}) {
  const router = useRouter()
  const [open, setOpenRaw] = useState(defaultOpen)
  const setOpen = (v: boolean) => { setOpenRaw(v); if (!v) onClosed?.() }
  const [title, setTitle] = useState(form?.title ?? draft?.title ?? '')
  const [description, setDescription] = useState(form?.description ?? draft?.description ?? '')
  const [frequency, setFrequency] = useState<FormRow['frequency']>(form?.frequency ?? 'once')
  const [groupIds, setGroupIds] = useState<string[]>(form?.group_ids?.length ? form.group_ids : form?.group_id ? [form.group_id] : [])
  const [athleteIds, setAthleteIds] = useState<string[]>(form?.athlete_ids ?? [])
  const [whoOpen, setWhoOpen] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [whoSearch, setWhoSearch] = useState('')
  const [roster, setRoster] = useState<{ id: string; name: string }[]>([])
  const [active, setActive] = useState(form?.active ?? true)
  const [isPublic, setIsPublic] = useState(!!form?.public_slug)
  const [showAthletes, setShowAthletes] = useState(form?.show_athletes ?? true)
  const [questions, setQuestions] = useState<Question[]>(
    form?.questions ?? draft?.questions.map(q => ({ ...q, id: newId() })) ?? [{ id: newId(), label: '', type: 'scale', required: true }]
  )
  const [groups, setGroups] = useState<Group[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { if (open) listGroups().then(setGroups) }, [open])
  useEffect(() => { if (open) listMyAthletes().then(setRoster) }, [open])
  const [assistant, setAssistant] = useState(false)
  useEffect(() => { if (open) iAmAssistant().then(setAssistant) }, [open])
  const whoSummary = (() => {
    if (!groupIds.length && !athleteIds.length) return assistant ? 'Pick teams or athletes' : 'All my athletes'
    const names = [
      ...groupIds.map(id => groups.find(g => g.id === id)).filter((g): g is Group => !!g).map(g => groupLabel(g, groups)),
      ...athleteIds.map(id => roster.find(a => a.id === id)?.name).filter((n): n is string => !!n),
    ]
    if (!names.length) return `${groupIds.length + athleteIds.length} selected`
    return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2} more`
  })()

  function update(i: number, patch: Partial<Question>) {
    setQuestions(qs => qs.map((q, k) => (k === i ? { ...q, ...patch } : q)))
  }
  function move(i: number, d: number) {
    setQuestions(qs => {
      const j = i + d
      if (j < 0 || j >= qs.length) return qs
      const n = [...qs]; [n[i], n[j]] = [n[j], n[i]]; return n
    })
  }
  function useTemplate(t: (typeof TEMPLATES)[number]) {
    setTitle(t.title); setFrequency(t.frequency)
    setQuestions(t.questions.map(q => ({ ...q, id: newId() })))
  }

  async function save() {
    setBusy(true); setError('')
    const res = await saveForm({ id: form?.id, title, description, frequency, questions, group_id: null, group_ids: groupIds, athlete_ids: athleteIds, active, isPublic, showAthletes })
    setBusy(false)
    if ('error' in res && res.error) { setError(res.error); return }
    setOpen(false)
    router.refresh()
  }

  return (
    <>
      {trigger && <span onClick={() => setOpen(true)}>{trigger}</span>}
      <Modal open={open} onClose={() => setOpen(false)} title={form ? 'Edit form' : draft ? 'Check your imported form' : 'New form'} className="max-w-2xl">
        <div className="space-y-4">
          {draft && (
            <p className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-100">
              {draft.questions.some(q => q.type === 'doc')
                ? <>We kept your document as written, with {draft.questions.filter(q => q.type === 'doc').reduce((n, q) => n + docBlanks(q.text).length, 0)} boxes to fill in where the lines were. Tap <b>Preview</b> to see it the way athletes will, then tap <b>Save form</b>.</>
                : <>We read {draft.questions.filter(q => q.type !== 'section').length} questions in {draft.questions.filter(q => q.type === 'section').length} sections from your file. Check each one (wording, answer type, options), then tap <b>Save form</b>.</>}
            </p>
          )}
          {!form && !draft && (
            <div className="flex flex-wrap gap-2">
              <span className="text-xs text-zinc-500">Start from:</span>
              {TEMPLATES.map(t => (
                <button key={t.title} onClick={() => useTemplate(t)} className="rounded-full border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:text-white">{t.title}</button>
              ))}
            </div>
          )}
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Form title" className={inputCls} />
          <input value={description} onChange={e => setDescription(e.target.value)} placeholder="Short description (optional)" className={inputCls} />
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs text-zinc-400 space-y-1">How often
              <select value={frequency} onChange={e => setFrequency(e.target.value as FormRow['frequency'])} className={inputCls}>
                {Object.entries(FREQ_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <div className="text-xs text-zinc-400 space-y-1 relative">
              <span className="block">Who</span>
              <button type="button" onClick={() => setWhoOpen(o => !o)} className={cn(inputCls, 'flex items-center justify-between text-left')}>
                <span className="truncate">{whoSummary}</span>
                <ChevronDown className={cn('w-4 h-4 shrink-0 text-zinc-400 transition-transform', whoOpen && 'rotate-180')} />
              </button>
              {whoOpen && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setWhoOpen(false)} />
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 p-1.5 shadow-xl">
                    {assistant ? (
                      <p className="px-2 py-1.5 text-xs text-zinc-400">Pick which of your teams or athletes get this form.</p>
                    ) : (
                    <label className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-white hover:bg-zinc-800 cursor-pointer">
                      <input type="checkbox" checked={!groupIds.length && !athleteIds.length} onChange={() => { setGroupIds([]); setAthleteIds([]) }} className="accent-blue-600" />
                      All my athletes
                    </label>
                    )}
                    {groups.length > 0 && <p className="px-2 pt-2 pb-1 text-[11px] uppercase tracking-wider text-zinc-500">Teams &amp; groups</p>}
                    {groups.map(g => (
                      <label key={g.id} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800 cursor-pointer', g.parentId && 'pl-7')}>
                        <input type="checkbox" checked={groupIds.includes(g.id)} onChange={() => setGroupIds(ids => ids.includes(g.id) ? ids.filter(x => x !== g.id) : [...ids, g.id])} className="accent-blue-600" />
                        <span className="truncate">{g.parentId ? g.name : groupLabel(g, groups)}</span>
                        <span className="ml-auto text-xs text-zinc-500">{g.athleteIds.length}</span>
                      </label>
                    ))}
                    <p className="px-2 pt-2 pb-1 text-[11px] uppercase tracking-wider text-zinc-500">Athletes</p>
                    <input value={whoSearch} onChange={e => setWhoSearch(e.target.value)} placeholder="Search athletes" className="mx-1 mb-1 w-[calc(100%-0.5rem)] bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1.5 text-sm text-white placeholder-zinc-500 focus:outline-none" />
                    {roster.filter(a => a.name.toLowerCase().includes(whoSearch.trim().toLowerCase())).map(a => (
                      <label key={a.id} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800 cursor-pointer">
                        <input type="checkbox" checked={athleteIds.includes(a.id)} onChange={() => setAthleteIds(ids => ids.includes(a.id) ? ids.filter(x => x !== a.id) : [...ids, a.id])} className="accent-blue-600" />
                        <span className="truncate">{a.name}</span>
                      </label>
                    ))}
                    {roster.length === 0 && <p className="px-2 py-1.5 text-xs text-zinc-500">No athletes yet.</p>}
                  </div>
                </>
              )}
              {(groupIds.length > 0 || athleteIds.length > 0) && <span className="block text-[11px] text-zinc-500">Anyone in a checked group or checked by name gets it.</span>}
            </div>
          </div>

          <div className="space-y-3">
            {questions.map((q, i) => (
              <div key={q.id} className={cn('rounded-lg border p-3 space-y-2', q.type === 'section' ? 'border-blue-600/40 bg-blue-600/5' : 'border-zinc-800 bg-zinc-800/30')}>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-500 w-7 shrink-0 text-right">{q.type === 'section' ? '§' : `${questions.slice(0, i + 1).filter(x => x.type !== 'section').length}.`}</span>
                  <input value={q.label} onChange={e => update(i, { label: e.target.value })} placeholder={q.type === 'section' ? 'Section heading' : 'Question'} className={cn(inputCls, q.type === 'section' && 'font-semibold uppercase')} />
                </div>
                <div className="flex flex-wrap items-center gap-2 pl-7">
                  <select value={q.type} onChange={e => { const t = e.target.value as QuestionType; update(i, { type: t, options: hasOptions(t) ? (q.options?.length ? q.options : ['', '']) : undefined, fields: t === 'fields' || t === 'repeat' ? (q.fields?.length ? q.fields : [{ key: 'f1', label: '', type: 'text' }]) : undefined, text: t === 'doc' ? (q.text ?? '') : undefined }) }} className="bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-white">
                    {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  {q.type !== 'section' && q.type !== 'doc' && (
                    <label className="flex items-center gap-1.5 text-xs text-zinc-400">
                      <input type="checkbox" checked={!!q.required} onChange={e => update(i, { required: e.target.checked })} className="accent-blue-600" /> Required
                    </label>
                  )}
                  {q.type === 'number' && (
                    <input value={q.unit ?? ''} onChange={e => update(i, { unit: e.target.value })} placeholder="Unit (lbs)" className="w-24 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-xs text-white placeholder-zinc-500" />
                  )}
                  {hasOptions(q.type) && (
                    <label className="flex items-center gap-1.5 text-xs text-zinc-400">
                      <input type="checkbox" checked={!!q.other} onChange={e => update(i, { other: e.target.checked })} className="accent-blue-600" /> &quot;Other&quot; box
                    </label>
                  )}
                  <span className="flex-1" />
                  <button onClick={() => move(i, -1)} className="p-1 text-zinc-500 hover:text-white"><ArrowUp className="w-3.5 h-3.5" /></button>
                  <button onClick={() => move(i, 1)} className="p-1 text-zinc-500 hover:text-white"><ArrowDown className="w-3.5 h-3.5" /></button>
                  <button onClick={() => setQuestions(qs => qs.filter((_, k) => k !== i))} className="p-1 text-zinc-500 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                {(q.type === 'section' || q.help) && (
                  <div className="pl-7">
                    <input value={q.help ?? ''} onChange={e => update(i, { help: e.target.value })} placeholder="Small text under it (optional)" className={cn(inputCls, 'py-1.5 text-xs')} />
                  </div>
                )}
                {q.type === 'doc' && (
                  <div className="pl-9 space-y-2">
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="text-zinc-400">{docBlanks(q.text).length} boxes to fill in · {docBlanks(q.text).filter(b => b.required).length} required</span>
                      <button type="button" onClick={() => setPreview(p => (p === q.id ? null : q.id))} className="text-blue-400 hover:text-blue-300">{preview === q.id ? 'Edit text' : 'Preview'}</button>
                    </div>
                    {preview === q.id ? (
                      <div className="max-h-[32rem] overflow-y-auto rounded-lg"><DocView q={q} value={{}} preview /></div>
                    ) : (
                      <>
                        <textarea
                          value={q.text ?? ''}
                          onChange={e => update(i, { text: e.target.value })}
                          rows={14}
                          className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 font-mono text-xs leading-relaxed text-white"
                        />
                        <p className="text-[11px] text-zinc-500">
                          Blank line = new paragraph · <code># </code> at the start = heading · <code>**bold**</code> · <code>[[Phone]]</code> = box to fill in · <code>[[*Participant Signature]]</code> = required box. Boxes with &quot;date&quot; in the name get a date picker.
                        </p>
                      </>
                    )}
                  </div>
                )}
                {(q.type === 'fields' || q.type === 'repeat') && (
                  <div className="pl-9 space-y-1.5">
                    {q.type === 'repeat' && (
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        <input value={q.gate ?? ''} onChange={e => update(i, { gate: e.target.value })} placeholder="Yes/No asked first (optional)" className={cn(inputCls, 'py-1.5 text-xs')} />
                        <input value={q.addLabel ?? ''} onChange={e => update(i, { addLabel: e.target.value })} placeholder="Button text, e.g. Add injury" className={cn(inputCls, 'py-1.5 text-xs')} />
                      </div>
                    )}
                    <p className="text-[11px] uppercase tracking-wider text-zinc-500">{q.type === 'repeat' ? 'Boxes in each row' : 'Boxes on this line'}</p>
                    {(q.fields ?? []).map((f, k) => {
                      const setF = (patch: Partial<SubField>) => update(i, { fields: (q.fields ?? []).map((x, m) => (m === k ? { ...x, ...patch } : x)) })
                      return (
                        <div key={k} className="flex flex-wrap items-center gap-1.5">
                          <input value={f.label} onChange={e => setF({ label: e.target.value })} placeholder="Box label" className={cn(inputCls, 'py-1.5 text-xs flex-1 min-w-[8rem]')} />
                          <select value={f.type} onChange={e => setF({ type: e.target.value as SubField['type'], options: e.target.value === 'choice' ? (f.options?.length ? f.options : []) : undefined })} className="bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-white">
                            <option value="text">Text</option><option value="number">Number</option><option value="date">Date</option><option value="yesno">Yes / No</option><option value="choice">Drop-down</option>
                          </select>
                          {f.type === 'number' && <input value={f.unit ?? ''} onChange={e => setF({ unit: e.target.value })} placeholder="Unit" className="w-16 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-white placeholder-zinc-500" />}
                          {f.type === 'choice' && <input value={(f.options ?? []).join(', ')} onChange={e => setF({ options: e.target.value.split(',').map(x => x.trim()) })} placeholder="Choices, comma separated" className={cn(inputCls, 'py-1.5 text-xs flex-1 min-w-[10rem]')} />}
                          <label className="flex items-center gap-1 text-[11px] text-zinc-400"><input type="checkbox" checked={!!f.required} onChange={e => setF({ required: e.target.checked })} className="accent-blue-600" />Req.</label>
                          <button onClick={() => update(i, { fields: (q.fields ?? []).filter((_, m) => m !== k) })} className="p-1 text-zinc-500 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
                        </div>
                      )
                    })}
                    <button onClick={() => update(i, { fields: [...(q.fields ?? []), { key: `f${Date.now() % 100000}`, label: '', type: 'text' }] })} className="text-xs text-blue-400">+ Add box</button>
                  </div>
                )}
                {hasOptions(q.type) && (
                  <div className="pl-7 space-y-1.5">
                    {(q.options ?? []).map((o, k) => (
                      <div key={k} className="flex gap-2">
                        <input value={o} onChange={e => update(i, { options: (q.options ?? []).map((x, m) => (m === k ? e.target.value : x)) })} placeholder={`Option ${k + 1}`} className={cn(inputCls, 'py-1.5')} />
                        <button onClick={() => update(i, { options: (q.options ?? []).filter((_, m) => m !== k) })} className="p-1 text-zinc-500 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    ))}
                    <button onClick={() => update(i, { options: [...(q.options ?? []), ''] })} className="text-xs text-blue-400">+ Add option</button>
                  </div>
                )}
              </div>
            ))}
            <div className="flex flex-wrap gap-4">
              <button onClick={() => setQuestions(qs => [...qs, { id: newId(), label: '', type: 'text' }])} className="flex items-center gap-1.5 text-sm text-blue-400 hover:text-blue-300">
                <Plus className="w-4 h-4" /> Add question
              </button>
              <button onClick={() => setQuestions(qs => [...qs, { id: newId(), label: '', type: 'section' }])} className="flex items-center gap-1.5 text-sm text-blue-400 hover:text-blue-300">
                <Plus className="w-4 h-4" /> Add section heading
              </button>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-zinc-800 p-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Who can fill it out</p>
            <label className="flex items-start gap-2 text-sm text-zinc-300">
              <input type="checkbox" checked={showAthletes} onChange={e => setShowAthletes(e.target.checked)} className="mt-0.5 accent-blue-600" />
              <span>My athletes, inside the app</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-zinc-300">
              <input type="checkbox" checked={isPublic} onChange={e => setIsPublic(e.target.checked)} className="mt-0.5 accent-blue-600" />
              <span>Anyone with a link, no account needed <span className="block text-xs text-zinc-500">For new clients: put the link on your website, Instagram bio or in a text. They give their name and email.</span></span>
            </label>
            {isPublic && form?.public_slug && (
              <p className="break-all rounded-md bg-zinc-800 px-2 py-1.5 text-xs text-blue-300">{publicFormUrl(form.public_slug)}</p>
            )}
            {isPublic && !form?.public_slug && <p className="text-xs text-zinc-500">The link appears after you save.</p>}
            <label className="flex items-center gap-2 border-t border-zinc-800 pt-2 text-sm text-zinc-300">
              <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} className="accent-blue-600" /> Turned on (uncheck to pause the form)
            </label>
          </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={save} loading={busy}>Save form</Button>
          </div>
        </div>
      </Modal>
    </>
  )
}
