'use client'

import { useEffect, useMemo, useState } from 'react'
import { Users, Search, Check, CalendarDays, X, ChevronDown, CornerDownRight, Eye } from 'lucide-react'
import { listGroups, assignProgramToGroup, type Group } from '@/app/actions/groups'
import { groupLabel } from '@/lib/groups'
import { cn, initials } from '@/lib/utils'
import { assignProgram, unassignProgram } from '@/app/actions/programs'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { todayISO, formatShortDate, programPhases } from '@/lib/schedule'
import type { Athlete } from '@/types'

type See = 'all' | 'ahead' | 'through'
type Assignment = { athleteId: string; startDate: string; startWeek: number; visibility?: See; visibleWeeks?: number }

interface Props {
  programId: string
  athletes: Pick<Athlete, 'id' | 'name' | 'sport'>[]
  assignments: Assignment[]
  weeks: { n: number; label: string }[]
  /** The plan's own first day (plans with real dates), used as the default start */
  planStart?: string | null
}

type Filter = 'all' | 'assigned' | 'open'

const inputCls = 'w-full rounded-xl border border-zinc-700 bg-zinc-800 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500'

export function AssignProgramForm({ programId, athletes, assignments, weeks, planStart = null }: Props) {
  const defaultStart = planStart ?? todayISO()
  const [assigned, setAssigned] = useState(() => new Map(assignments.map(a => [a.athleteId, a])))
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [groups, setGroups] = useState<Group[]>([])
  const [groupMsg, setGroupMsg] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  // The athlete being set up in the pop-up
  const [picked, setPicked] = useState<Pick<Athlete, 'id' | 'name' | 'sport'> | null>(null)
  const [date, setDate] = useState(defaultStart)
  const [week, setWeek] = useState(1)
  const [see, setSee] = useState('all:0')
  const [error, setError] = useState('')
  // Assigning a whole team / sub-group
  const [groupPick, setGroupPick] = useState<Group | null>(null)
  const [updateExisting, setUpdateExisting] = useState(true)

  const phases = useMemo(() => programPhases(weeks.map(w => ({ title: w.label, week_number: w.n }))), [weeks])
  const totalWeeks = weeks.length ? Math.max(...weeks.map(w => w.n)) : 1
  const seeOptions = useMemo(() => [
    { v: 'all:0', label: 'Everything (all weeks)' },
    { v: 'ahead:1', label: 'Only the current week' },
    { v: 'ahead:2', label: 'Current week + 1 week ahead' },
    { v: 'ahead:4', label: 'Current week + 3 ahead (about a month)' },
    { v: 'ahead:8', label: 'Current week + 7 ahead (about 2 months)' },
    ...phases.filter(p => p.lastWeek < totalWeeks).map(p => ({ v: `through:${p.lastWeek}`, label: `Up to the end of ${p.label} (wk ${p.lastWeek})` })),
  ], [phases, totalWeeks])
  const seeParts = (v: string) => { const [vis, n] = v.split(':'); return { visibility: vis as See, visibleWeeks: Number(n) || 1 } }

  useEffect(() => { listGroups().then(setGroups) }, [])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return athletes.filter(a => {
      if (q && !a.name.toLowerCase().includes(q) && !(a.sport ?? '').toLowerCase().includes(q)) return false
      if (filter === 'assigned') return assigned.has(a.id)
      if (filter === 'open') return !assigned.has(a.id)
      return true
    })
  }, [athletes, query, filter, assigned])

  function open(a: Pick<Athlete, 'id' | 'name' | 'sport'>) {
    const cur = assigned.get(a.id)
    setPicked(a)
    setDate(cur?.startDate ?? defaultStart)
    setWeek(cur?.startWeek ?? 1)
    setSee(cur?.visibility && cur.visibility !== 'all' ? `${cur.visibility}:${cur.visibleWeeks ?? 1}` : 'all:0')
    setError('')
  }

  function openGroup(g: Group) {
    setGroupPick(g)
    setDate(defaultStart)
    setWeek(1)
    setSee('all:0')
    setUpdateExisting(true)
    setError('')
  }

  async function save() {
    if (!picked) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('Pick a start date.'); return }
    setBusy(picked.id); setError('')
    const res = await assignProgram(programId, picked.id, date, week, seeParts(see))
    setBusy(null)
    if (res && 'error' in res && res.error) { setError(res.error); return }
    setAssigned(prev => new Map(prev).set(picked.id, { athleteId: picked.id, startDate: date, startWeek: week, ...seeParts(see) }))
    setPicked(null)
  }

  async function remove() {
    if (!picked) return
    if (!confirm(`Remove ${picked.name} from this program? Their logged workouts stay saved.`)) return
    setBusy(picked.id)
    await unassignProgram(programId, picked.id)
    setBusy(null)
    setAssigned(prev => { const next = new Map(prev); next.delete(picked.id); return next })
    setPicked(null)
  }

  const [openTeam, setOpenTeam] = useState<string | null>(null)

  async function assignGroup() {
    const g = groupPick
    if (!g) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setError('Pick a start date.'); return }
    setBusy(`g-${g.id}`); setGroupMsg(''); setError('')
    const res = await assignProgramToGroup(programId, g.id, { startDate: date, startWeek: week, ...seeParts(see), updateExisting })
    setBusy(null)
    if ('error' in res && res.error) { setError(res.error); return }
    if ('ids' in res && res.ids) {
      setAssigned(prev => {
        const next = new Map(prev)
        res.ids!.forEach(id => {
          if (!next.has(id) || updateExisting) next.set(id, { athleteId: id, startDate: date, startWeek: week, ...seeParts(see) })
        })
        return next
      })
      const upd = res.updated ? ` and updated ${res.updated} already on it` : ''
      setGroupMsg(`Assigned to ${res.added} new athlete${res.added === 1 ? '' : 's'}${upd} in ${groupLabel(g, groups)}.`)
    }
    setGroupPick(null)
  }

  // Start date + start week (by phase) + what they can see — same for one athlete or a whole group
  const phaseIdx = Math.max(0, phases.findIndex(p => week >= p.firstWeek && week <= p.lastWeek))
  const phase = phases[phaseIdx] ?? { label: 'Week 1', firstWeek: 1, lastWeek: Math.max(1, totalWeeks) }
  const settings = (who: string) => (
    <>
      <label className="block space-y-1.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-400"><CalendarDays className="h-3.5 w-3.5" /> Start date</span>
        <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputCls} />
      </label>
      {totalWeeks > 1 && (
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold uppercase tracking-wide text-zinc-400">Start at</span>
          <div className="grid gap-2 sm:grid-cols-2">
            {phases.length > 1 && (
              <select value={phaseIdx} onChange={e => setWeek(phases[Number(e.target.value)].firstWeek)} className={inputCls} aria-label="Phase">
                {phases.map((p, i) => <option key={p.firstWeek} value={i}>{p.label}</option>)}
              </select>
            )}
            <select value={week} onChange={e => setWeek(Number(e.target.value))} className={cn(inputCls, phases.length <= 1 && 'sm:col-span-2')} aria-label="Week">
              {Array.from({ length: phase.lastWeek - phase.firstWeek + 1 }, (_, k) => phase.firstWeek + k).map(w => (
                <option key={w} value={w}>{phases.length > 1 ? `Week ${w - phase.firstWeek + 1} of phase (wk ${w})` : `Week ${w}`}</option>
              ))}
            </select>
          </div>
          <span className="block text-xs text-zinc-500">
            {week > 1 ? `${who} begins with ${weekLabel(week)} on this date. Earlier weeks are skipped.` : 'Starts from the beginning of the program.'}
          </span>
        </div>
      )}
      <label className="block space-y-1.5">
        <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-400"><Eye className="h-3.5 w-3.5" /> Athlete can see</span>
        <select value={see} onChange={e => setSee(e.target.value)} className={inputCls}>
          {seeOptions.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
          {!seeOptions.some(o => o.v === see) && <option value={see}>{see.startsWith('ahead') ? `Current week + ${seeParts(see).visibleWeeks - 1} ahead` : `Up to week ${seeParts(see).visibleWeeks}`}</option>}
        </select>
        {see !== 'all:0' && <span className="block text-xs text-amber-300/80">Later weeks stay hidden{see.startsWith('ahead') ? ' and unlock each Monday' : ''}.</span>}
      </label>
    </>
  )

  if (athletes.length === 0) {
    return <p className="text-sm text-zinc-500">Add athletes first to assign this program.</p>
  }

  const tab = (f: Filter, label: string, n: number) => (
    <button
      onClick={() => setFilter(f)}
      className={cn('rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap', filter === f ? 'bg-blue-600 text-white' : 'text-zinc-400 hover:text-white')}
    >
      {label} <span className="opacity-70">{n}</span>
    </button>
  )
  const weekLabel = (n: number) => weeks.find(w => w.n === n)?.label ?? `Week ${n}`

  return (
    <div className="space-y-4">
      {/* Search + filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search athletes"
            aria-label="Search athletes"
            className="w-full rounded-xl border border-zinc-700 bg-zinc-800 py-2.5 pl-9 pr-9 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {query && (
            <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="inline-flex rounded-xl border border-line bg-panel2 p-1">
          {tab('all', 'All', athletes.length)}
          {tab('assigned', 'Assigned', assigned.size)}
          {tab('open', 'Not assigned', athletes.length - assigned.size)}
        </div>
      </div>

      {groups.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs text-zinc-500"><Users className="h-3.5 w-3.5" /> Assign a whole group:</span>
          {groups.filter(g => !g.parentId).map(g => {
            const hasSubs = groups.some(x => x.parentId === g.id)
            return (
              <button
                key={g.id}
                onClick={() => (hasSubs ? setOpenTeam(openTeam === g.id ? null : g.id) : openGroup(g))}
                disabled={busy === `g-${g.id}`}
                className={cn(
                  'flex items-center gap-1 rounded-full border px-3 py-1 text-xs hover:border-blue-500 hover:text-white disabled:opacity-50',
                  openTeam === g.id ? 'border-blue-500 bg-blue-600/20 text-white' : 'border-zinc-700 text-zinc-300'
                )}
              >
                {g.name} ({g.athleteIds.length})
                {hasSubs && <ChevronDown className={cn('h-3 w-3 transition-transform', openTeam === g.id && 'rotate-180')} />}
              </button>
            )
          })}
          {groupMsg && <span className="text-xs text-green-400">{groupMsg}</span>}
        </div>
      )}
      {openTeam && groups.some(g => g.id === openTeam) && (
        <div className="flex flex-wrap items-center gap-2 pl-6 -mt-2">
          <CornerDownRight className="h-3.5 w-3.5 text-zinc-600" />
          {[groups.find(g => g.id === openTeam)!, ...groups.filter(g => g.parentId === openTeam)].map((g, i) => (
            <button
              key={g.id}
              onClick={() => openGroup(g)}
              disabled={busy === `g-${g.id}`}
              className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:border-blue-500 hover:text-white disabled:opacity-50"
            >
              {i === 0 ? 'Whole team' : g.name} ({g.athleteIds.length})
            </button>
          ))}
        </div>
      )}

      {/* Athletes, A to Z */}
      {shown.length === 0 ? (
        <p className="py-6 text-center text-sm text-zinc-500">No athletes match.</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map(a => {
            const cur = assigned.get(a.id)
            return (
              <button
                key={a.id}
                onClick={() => open(a)}
                disabled={busy === a.id}
                className={cn(
                  'flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors',
                  cur ? 'border-blue-500/50 bg-blue-600/15' : 'border-zinc-700 bg-zinc-800/50 hover:border-zinc-500',
                  busy === a.id && 'opacity-50'
                )}
              >
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold', cur ? 'bg-blue-500 text-ink' : 'bg-panel2 text-zinc-300')}>
                  {cur ? <Check className="h-4 w-4" /> : initials(a.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn('block truncate text-sm font-semibold', cur ? 'text-white' : 'text-zinc-200')}>{a.name}</span>
                  <span className="block truncate text-xs text-zinc-500">
                    {cur
                      ? `Starts ${formatShortDate(cur.startDate)}${cur.startWeek > 1 ? ` · at week ${cur.startWeek}` : ''}${cur.visibility && cur.visibility !== 'all' ? ' · limited view' : ''}`
                      : a.sport || 'Tap to assign'}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* Assign / edit pop-up */}
      <Modal open={!!picked} onClose={() => setPicked(null)} title={picked ? (assigned.has(picked.id) ? `${picked.name}'s start` : `Assign to ${picked.name}`) : ''}>
        {picked && (
          <div className="space-y-4">
            {settings(picked.name.split(' ')[0])}
            <p className="text-xs text-zinc-500">Weeks run Monday to Sunday. Later phase dates can be set on the athlete&apos;s page.</p>
            {error && <p className="text-sm text-red-400">{error}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {assigned.has(picked.id) ? (
                <button onClick={remove} disabled={busy === picked.id} className="text-sm font-medium text-red-400 hover:text-red-300">Remove from program</button>
              ) : <span />}
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={() => setPicked(null)}>Cancel</Button>
                <Button size="sm" onClick={save} loading={busy === picked.id}>{assigned.has(picked.id) ? 'Save' : 'Assign'}</Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Assign a whole team / sub-group */}
      <Modal open={!!groupPick} onClose={() => setGroupPick(null)} title={groupPick ? `Assign to ${groupLabel(groupPick, groups)}` : ''}>
        {groupPick && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">{groupPick.athleteIds.length} athlete{groupPick.athleteIds.length === 1 ? '' : 's'} — everyone gets these same settings.</p>
            {settings('Everyone')}
            {groupPick.athleteIds.some(id => assigned.has(id)) && (
              <label className="flex items-start gap-2 text-sm text-zinc-300">
                <input type="checkbox" checked={updateExisting} onChange={e => setUpdateExisting(e.target.checked)} className="mt-0.5 accent-blue-600" />
                <span>Also change these settings for the {groupPick.athleteIds.filter(id => assigned.has(id)).length} already on this program</span>
              </label>
            )}
            {error && <p className="text-sm text-red-400">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" onClick={() => setGroupPick(null)}>Cancel</Button>
              <Button size="sm" onClick={assignGroup} loading={busy === `g-${groupPick.id}`}>Assign {groupPick.athleteIds.length}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
