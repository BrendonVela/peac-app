'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { UserPlus, Copy, Check, Trash2, UserMinus, ChevronDown, ChevronUp, Search } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { createStaffInvite, deleteStaffInvite, removeStaff, setStaffAccess, setStaffProgramWeeks, setStaffPerm, type AccessKind, type StaffPerm } from '@/app/actions/staff'
import { APP_TIMEZONE } from '@/lib/schedule'

type Item = { id: string; name: string; template?: boolean; sub?: boolean; weeks?: number }
type AccessRow = { staff_coach_id: string; athlete_id: string | null; group_id: string | null; program_id: string | null; visible_weeks?: number | null }

export function StaffPanel({ staff, invites, canInvite = true, athletes, groups, programs, access, perms = [] }: {
  staff: { id: string; name: string; created_at: string }[]
  invites: { code: string; note: string | null; expires_at: string; used_at: string | null }[]
  canInvite?: boolean
  athletes: Item[]
  groups: Item[]
  programs: Item[]
  access: AccessRow[]
  perms?: { staff_coach_id: string; perm: StaffPerm }[]
}) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [error, setError] = useState('')
  const open = invites.filter(i => !i.used_at && new Date(i.expires_at).getTime() > Date.now())

  async function make() {
    setBusy(true); setError('')
    const res = await createStaffInvite(note)
    setBusy(false)
    if ('error' in res && res.error) { setError(res.error); return }
    setNote('')
    router.refresh()
  }
  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/join-coach/${code}`)
      setCopied(code); setTimeout(() => setCopied(null), 2000)
    } catch { /* ignore */ }
  }

  return (
    <div className="space-y-5">
      {canInvite && <Card>
        <CardHeader><CardTitle>Invite an assistant coach</CardTitle>
          <p className="text-xs text-zinc-500 mt-1">The link works once and expires in 14 days. They open it and create their account.</p>
        </CardHeader>
        <CardContent className="pt-0 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input value={note} onChange={e => setNote(e.target.value)} placeholder="Who is it for? (optional)" className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500" />
            <Button size="sm" onClick={make} loading={busy}><UserPlus className="w-4 h-4" /> Create invite link</Button>
          </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
          {open.length > 0 && (
            <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
              {open.map(i => (
                <div key={i.code} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="flex-1 min-w-0">
                    <span className="block font-mono text-sm text-white truncate">/join-coach/{i.code}</span>
                    <span className="block text-xs text-zinc-500">{i.note ? `${i.note} · ` : ''}expires {new Date(i.expires_at).toLocaleDateString('en-US', { timeZone: APP_TIMEZONE, month: 'short', day: 'numeric' })}</span>
                  </span>
                  <button onClick={() => copy(i.code)} className="flex items-center gap-1 text-xs text-blue-400">
                    {copied === i.code ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}{copied === i.code ? 'Copied' : 'Copy link'}
                  </button>
                  <button onClick={async () => { await deleteStaffInvite(i.code); router.refresh() }} className="p-1 text-zinc-500 hover:text-red-400"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>}

      <Card>
        <CardHeader><CardTitle>Your staff</CardTitle>
          <p className="text-xs text-zinc-500 mt-1">Tap <b>Manage</b> to choose what each assistant can <b>see</b> and what they can <b>edit</b>. They see nothing until you turn something on, and can only edit things they made themselves.</p>
        </CardHeader>
        <CardContent className="pt-0">
          {staff.length === 0 ? (
            <p className="text-sm text-zinc-500">No assistant coaches yet.</p>
          ) : (
            <div className="divide-y divide-zinc-800">
              {staff.map(s => (
                <StaffRow
                  key={s.id}
                  staff={s}
                  canRemove={canInvite}
                  athletes={athletes}
                  groups={groups}
                  programs={programs}
                  access={access.filter(a => a.staff_coach_id === s.id)}
                  perms={perms.filter(p => p.staff_coach_id === s.id).map(p => p.perm)}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

const EDIT_RIGHTS: { k: StaffPerm; label: string; on: string; off: string }[] = [
  { k: 'programs', label: 'Programs', on: 'Can change workouts, sets and weeks in the programs they can see.', off: 'Can view and assign programs, and build their own.' },
  { k: 'exercises', label: 'Exercise library', on: 'Can change or delete any exercise: videos, cues and swaps.', off: 'Can add new exercises and change only the ones they added.' },
  { k: 'forms', label: 'Forms', on: 'Can change, turn off or delete your forms.', off: 'Can view answers for their athletes and make their own forms.' },
]

function StaffRow({ staff, canRemove, athletes, groups, programs, access, perms }: {
  staff: { id: string; name: string }
  canRemove: boolean
  athletes: Item[]
  groups: Item[]
  programs: Item[]
  access: AccessRow[]
  perms: StaffPerm[]
}) {
  const [rights, setRights] = useState<Set<StaffPerm>>(() => new Set(perms))
  async function toggleRight(k: StaffPerm) {
    const next = !rights.has(k)
    setError('')
    setRights(prev => { const n = new Set(prev); if (next) n.add(k); else n.delete(k); return n })
    const res = await setStaffPerm(staff.id, k, next)
    if ('error' in res && res.error) {
      setError(res.error)
      setRights(prev => { const n = new Set(prev); if (next) n.delete(k); else n.add(k); return n })
    }
  }
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<AccessKind>('group')
  const [q, setQ] = useState('')
  const [error, setError] = useState('')
  const [on, setOn] = useState(() => {
    const m = new Set<string>()
    for (const a of access) {
      if (a.athlete_id) m.add('athlete:' + a.athlete_id)
      if (a.group_id) m.add('group:' + a.group_id)
      if (a.program_id) m.add('program:' + a.program_id)
    }
    return m
  })
  const count = (k: AccessKind) => Array.from(on).filter(x => x.startsWith(k + ':')).length
  const [weeks, setWeeks] = useState<Record<string, number | null>>(() => Object.fromEntries(access.filter(a => a.program_id).map(a => [a.program_id!, a.visible_weeks ?? null])))
  async function saveWeeks(programId: string, n: number | null) {
    setError('')
    const before = weeks[programId] ?? null
    setWeeks(w => ({ ...w, [programId]: n }))
    const res = await setStaffProgramWeeks(staff.id, programId, n)
    if ('error' in res && res.error) { setError(res.error); setWeeks(w => ({ ...w, [programId]: before })) }
  }
  const namesOn = (k: AccessKind, items: Item[]) => items.filter(i => on.has(k + ':' + i.id)).map(i => i.name)

  async function toggle(kind: AccessKind, id: string) {
    const key = kind + ':' + id
    const next = !on.has(key)
    setError('')
    setOn(prev => { const n = new Set(prev); if (next) n.add(key); else n.delete(key); return n })
    const res = await setStaffAccess(staff.id, kind, id, next)
    if ('error' in res && res.error) {
      setError(res.error)
      setOn(prev => { const n = new Set(prev); if (next) n.delete(key); else n.add(key); return n })
    }
  }

  const list = tab === 'athlete' ? athletes : tab === 'group' ? groups : programs
  const shown = list.filter(i => i.name.toLowerCase().includes(q.trim().toLowerCase()))
  const tabs: { k: AccessKind; label: string }[] = [
    { k: 'group', label: 'Teams' }, { k: 'athlete', label: 'Athletes' }, { k: 'program', label: 'Programs' },
  ]
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  const summary = [
    count('group') ? plural(count('group'), 'team') : '',
    count('athlete') ? plural(count('athlete'), 'athlete') : '',
    count('program') ? plural(count('program'), 'program') : '',
  ].filter(Boolean).join(' · ') || 'Sees nothing yet'

  return (
    <div className="py-2.5">
      <div className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-600/20 text-xs font-bold text-blue-300">
          {staff.name.split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()}
        </span>
        <span className="flex-1 min-w-0 space-y-1">
          <span className="block text-sm font-medium text-white">{staff.name}</span>
          <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-zinc-500">Sees:</span>
            {summary === 'Sees nothing yet'
              ? <span className="text-amber-400">nothing yet</span>
              : [...namesOn('group', groups), ...namesOn('athlete', athletes), ...namesOn('program', programs)].slice(0, 6).map(n => (
                  <span key={n} className="rounded-full bg-zinc-800 px-2 py-0.5 text-zinc-300 max-w-[12rem] truncate">{n}</span>
                ))}
            {[...namesOn('group', groups), ...namesOn('athlete', athletes), ...namesOn('program', programs)].length > 6 && (
              <span className="text-zinc-500">+{[...namesOn('group', groups), ...namesOn('athlete', athletes), ...namesOn('program', programs)].length - 6} more</span>
            )}
          </span>
          <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="text-zinc-500">Can edit:</span>
            {rights.size === 0
              ? <span className="text-zinc-400">only what they make</span>
              : EDIT_RIGHTS.filter(r => rights.has(r.k)).map(r => <span key={r.k} className="rounded-full bg-green-500/10 px-2 py-0.5 text-green-300">{r.label}</span>)}
          </span>
        </span>
        <button onClick={() => setOpen(o => !o)} className="flex shrink-0 items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-blue-300 hover:text-white">
          Manage {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
        {canRemove && (
          <button
            onClick={async () => { if (confirm(`Remove ${staff.name} from your staff? They keep their login but lose access to your athletes.`)) { await removeStaff(staff.id); router.refresh() } }}
            className="flex items-center gap-1 text-xs text-zinc-400 hover:text-red-400"
          >
            <UserMinus className="w-3.5 h-3.5" /> Remove
          </button>
        )}
      </div>

      {open && (
        <div className="mt-3 space-y-3">
        <div className="rounded-lg border border-zinc-800 p-3 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">What they can see</p>
          <div className="flex gap-1">
            {tabs.map(t => (
              <button key={t.k} onClick={() => { setTab(t.k); setQ('') }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium ${tab === t.k ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'}`}>
                {t.label}{count(t.k) ? ` (${count(t.k)})` : ''}
              </button>
            ))}
          </div>
          <p className="text-xs text-zinc-500">
            {tab === 'group' && 'They see everyone on the team or sub-group (including athletes you add later) and those athletes’ programs.'}
            {tab === 'athlete' && 'They see these athletes, plus their programs, logs and check-ins.'}
            {tab === 'program' && 'They can see and edit these programs. Use the drop-down to only show the first few weeks. Programs they make themselves always show for them.'}
          </p>
          {list.length > 8 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-zinc-500" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search"
                className="w-full bg-zinc-800 border border-zinc-700 rounded-lg pl-8 pr-3 py-1.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500" />
            </div>
          )}
          <div className="max-h-72 overflow-y-auto divide-y divide-zinc-800">
            {shown.length === 0 && (
              <p className="text-sm text-zinc-500 py-2">
                {list.length === 0 ? `No ${tab === 'group' ? 'teams' : tab + 's'} yet.` : 'No matches.'}
              </p>
            )}
            {shown.map(i => {
              const checked = on.has(tab + ':' + i.id)
              return (
                <div key={i.id} className={`flex flex-wrap items-center gap-3 py-2 ${tab === 'group' && i.sub ? 'pl-7' : ''}`}>
                  <label className="flex flex-1 min-w-0 items-center gap-3 cursor-pointer">
                    <input type="checkbox" checked={checked} onChange={() => toggle(tab, i.id)} className="w-4 h-4 accent-green-500" />
                    <span className={`flex-1 truncate ${tab === 'group' && i.sub ? 'text-sm text-zinc-300' : 'text-sm text-white'}`}>
                      {tab === 'group' && i.sub && <span className="text-zinc-600">↳ </span>}{i.name}
                    </span>
                    {i.template && <span className="text-[10px] uppercase tracking-wide text-zinc-500">Template</span>}
                  </label>
                  {tab === 'program' && checked && (i.weeks ?? 0) > 1 && (
                    <select
                      value={weeks[i.id] ?? ''}
                      onChange={e => saveWeeks(i.id, e.target.value ? Number(e.target.value) : null)}
                      className="bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 text-xs text-white"
                      aria-label={`Weeks ${staff.name} can see of ${i.name}`}
                    >
                      <option value="">Sees all {i.weeks} weeks</option>
                      {Array.from({ length: (i.weeks ?? 1) - 1 }, (_, k) => k + 1).map(n => (
                        <option key={n} value={n}>Sees weeks 1–{n}</option>
                      ))}
                    </select>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 p-3 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">What they can edit</p>
          <p className="text-xs text-zinc-500">They can always add their own exercises, programs and forms and change those. Turn these on to let them change yours.</p>
          <div className="divide-y divide-zinc-800">
            {EDIT_RIGHTS.map(r => {
              const isOn = rights.has(r.k)
              return (
                <label key={r.k} className="flex cursor-pointer items-start gap-3 py-2.5">
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm text-white">{r.label}</span>
                    <span className="block text-xs text-zinc-500">{isOn ? r.on : r.off}</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    onClick={() => toggleRight(r.k)}
                    className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${isOn ? 'bg-green-500' : 'bg-zinc-700'}`}
                  >
                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${isOn ? 'left-[1.375rem]' : 'left-0.5'}`} />
                  </button>
                </label>
              )
            })}
          </div>
        </div>
          {error && <p className="text-sm text-red-400">{error}</p>}
        </div>
      )}
    </div>
  )
}
