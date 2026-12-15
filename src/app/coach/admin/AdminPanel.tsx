'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  ShieldCheck, Trash2, KeyRound, Copy, Check, UserPlus, RotateCcw, Search, ChevronRight, Eye, Lock,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { createClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import {
  createCoachInvite, deleteCoachInvite, setAdmin, moveAthlete,
  setCoachSignupCode, generateCoachSignupCode, adminSetPassword,
  deleteAthlete, deleteCoach, resetAthleteData, setStaffTeams,
} from '@/app/actions/admin'
import { startViewAs } from '@/app/actions/viewAs'
import { adminSetJoinCode } from '@/app/actions/invites'
import { APP_TIMEZONE } from '@/lib/schedule'

export interface Person {
  kind: 'coach' | 'athlete'
  id: string
  user_id: string | null
  name: string
  email: string | null
  coach_id: string | null
  coach_name: string | null
  is_admin: boolean
  athlete_count: number
  created_at: string
  last_sign_in_at: string | null
}

export interface CoachInvite {
  code: string
  note: string | null
  created_at: string
  expires_at: string
  used_by: string | null
  used_at: string | null
}

function fmt(ts: string | null) {
  if (!ts) return 'Never'
  return new Date(ts).toLocaleDateString('en-US', { timeZone: APP_TIMEZONE, month: 'short', day: 'numeric', year: 'numeric' })
}

const selectCls =
  'bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500'

type Dialog =
  | { type: 'deleteAthlete'; p: Person }
  | { type: 'deleteCoach'; p: Person }
  | { type: 'reset'; p: Person }
  | { type: 'password'; p: Person }
  | null

export function AdminPanel({ people, invites, myCoachId, coachCode, joinCodes, headOf = {}, teamsOf = {}, access = {} }: {
  people: Person[]; invites: CoachInvite[]; myCoachId: string | null; coachCode: string | null; joinCodes: Record<string, string | null>
  headOf?: Record<string, string | null>; teamsOf?: Record<string, string[]>; access?: Record<string, { teams: number; athletes: number; programs: number }>
}) {
  const router = useRouter()
  const allCoaches = people.filter(p => p.kind === 'coach').sort((a, b) => a.name.localeCompare(b.name))
  const coaches = allCoaches.filter(c => !headOf[c.id])
  const assistants = allCoaches.filter(c => !!headOf[c.id])
  const nameOf = (id: string | null | undefined) => allCoaches.find(c => c.id === id)?.name ?? 'Unknown coach'
  const teamList = (id: string) => teamsOf[id]?.length ? teamsOf[id] : headOf[id] ? [headOf[id]!] : []
  const assistantCount = (id: string) => assistants.filter(a => teamList(a.id).includes(id)).length
  const [openTeams, setOpenTeams] = useState<string | null>(null)
  const athletes = people.filter(p => p.kind === 'athlete').sort((a, b) => a.name.localeCompare(b.name))

  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [confirmText, setConfirmText] = useState('')
  const [transferTo, setTransferTo] = useState<string>('')
  const [resetCheckins, setResetCheckins] = useState(false)
  const [resetTests, setResetTests] = useState(false)
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState<string | null>(null)
  const [codeDraft, setCodeDraft] = useState(coachCode ?? '')
  const [newPw, setNewPw] = useState('')
  const [codeEditFor, setCodeEditFor] = useState<string | null>(null)
  const [joinDraft, setJoinDraft] = useState('')
  const [showPw, setShowPw] = useState(false)

  const filteredAthletes = useMemo(() => {
    const q = search.toLowerCase()
    return athletes.filter(a =>
      a.name.toLowerCase().includes(q) || (a.email ?? '').toLowerCase().includes(q) || (a.coach_name ?? '').toLowerCase().includes(q)
    )
  }, [athletes, search])

  function flash(text: string, ok = true) {
    setMsg({ text, ok })
    setTimeout(() => setMsg(null), 4000)
  }

  async function run(key: string, fn: () => Promise<any>, okText: string) {
    setBusy(key)
    const res = await fn()
    setBusy(null)
    if (res && 'error' in res && res.error) { flash(res.error, false); return false }
    flash(okText)
    router.refresh()
    return true
  }

  async function sendReset(p: Person) {
    if (!p.email) return
    if (!confirm(`Send a password-reset email to ${p.email}?`)) return
    setBusy(`reset-pw-${p.id}`)
    const supabase = createClient()
    const { error } = await supabase.auth.resetPasswordForEmail(p.email, {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    setBusy(null)
    flash(error ? error.message : `Reset email sent to ${p.email}`, !error)
  }

  function inviteLink(c: string) {
    return `${window.location.origin}/join-coach/${c}`
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied(null), 2000)
    } catch { flash('Could not copy', false) }
  }

  function openDialog(d: Dialog) {
    setConfirmText('')
    setTransferTo(myCoachId ?? '')
    setResetCheckins(false)
    setResetTests(false)
    setDialog(d)
  }

  const now = Date.now()

  async function viewAs(kind: 'coach' | 'athlete', id: string) {
    setBusy(`view-${id}`)
    const res = await startViewAs(kind, id)
    setBusy(null)
    if (res && 'error' in res && res.error) flash(res.error, false)
  }

  function ViewAsButton({ kind, id }: { kind: 'coach' | 'athlete'; id: string }) {
    return (
      <button
        onClick={() => viewAs(kind, id)}
        disabled={busy === `view-${id}`}
        className="flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 text-sm font-medium text-amber-300 hover:bg-amber-500/20"
        title={`Open the app as this ${kind}`}
      >
        <Eye className="w-3.5 h-3.5" /> {busy === `view-${id}` ? 'Opening…' : 'View as'}
      </button>
    )
  }

  return (
    <div className="space-y-6">
      {msg && (
        <div className={cn(
          'fixed top-4 right-4 z-50 rounded-lg px-4 py-2.5 text-sm shadow-xl border',
          msg.ok ? 'bg-green-950 border-green-700 text-green-300' : 'bg-red-950 border-red-700 text-red-300'
        )}>
          {msg.text}
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['Coaches', coaches.length],
          ['Assistant coaches', assistants.length],
          ['Athletes', athletes.length],
          ['Unassigned athletes', athletes.filter(a => !a.coach_id).length],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <CardContent className="py-4">
              <p className="text-2xl font-bold text-white">{value}</p>
              <p className="text-xs text-zinc-500">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Shared coach sign-up code */}
      <Card>
        <CardHeader>
          <CardTitle>Coach sign-up code</CardTitle>
          <p className="text-xs text-zinc-500 mt-1">
            Anyone with this code can sign up as a coach: on the Sign up page they choose <b>Coach</b> and enter it. It works for everyone until you change it or turn it off.
          </p>
        </CardHeader>
        <CardContent className="pt-0 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {coachCode ? (
              <>
                <span className="font-mono text-xl font-bold tracking-wider text-white">{coachCode}</span>
                <Badge variant="green">On</Badge>
                <button onClick={() => copy(coachCode, '__code')} className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300">
                  {copied === '__code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied === '__code' ? 'Copied' : 'Copy'}
                </button>
              </>
            ) : (
              <>
                <span className="text-sm text-zinc-400">No code — coaches can only join with an invite link.</span>
                <Badge variant="default">Off</Badge>
              </>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={codeDraft}
              onChange={e => setCodeDraft(e.target.value.toUpperCase().replace(/\s/g, ''))}
              placeholder="New code, e.g. PEACCOACH27"
              className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm font-mono text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <Button size="sm" loading={busy === 'code-save'} disabled={!codeDraft.trim() || codeDraft === coachCode}
              onClick={() => run('code-save', () => setCoachSignupCode(codeDraft), 'Coach code updated')}>
              Save code
            </Button>
            <Button size="sm" variant="secondary" loading={busy === 'code-gen'}
              onClick={async () => {
                setBusy('code-gen')
                const res = await generateCoachSignupCode()
                setBusy(null)
                if ('error' in res && res.error) { flash(res.error, false); return }
                setCodeDraft(('code' in res && res.code) || '')
                flash('New coach code made')
                router.refresh()
              }}>
              Random code
            </Button>
            {coachCode && (
              <Button size="sm" variant="ghost" loading={busy === 'code-off'}
                onClick={async () => { if (await run('code-off', () => setCoachSignupCode(null), 'Coach code turned off')) setCodeDraft('') }}>
                Turn off
              </Button>
            )}
          </div>
          <p className="text-xs text-zinc-500">Changing the code doesn&apos;t affect coaches who already signed up.</p>
        </CardContent>
      </Card>

      {/* Coach invites */}
      <Card>
        <CardHeader>
          <CardTitle>Invite a coach</CardTitle>
          <p className="text-xs text-zinc-500 mt-1">Each link works once and expires after 14 days. Athletes use the invite link on your Athletes page instead.</p>
        </CardHeader>
        <CardContent className="pt-0 space-y-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={note}
              onChange={e => setNote(e.target.value)}
              placeholder="Who is it for? (optional, e.g. Coach Smith)"
              className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <Button
              size="sm"
              loading={busy === 'invite'}
              onClick={async () => {
                const ok = await run('invite', () => createCoachInvite(note), 'Coach invite created')
                if (ok) setNote('')
              }}
            >
              <UserPlus className="w-4 h-4" /> Create coach invite
            </Button>
          </div>

          {invites.length > 0 && (
            <div className="divide-y divide-zinc-800 border border-zinc-800 rounded-lg">
              {invites.map(inv => {
                const used = !!inv.used_at
                const expired = !used && new Date(inv.expires_at).getTime() < now
                return (
                  <div key={inv.code} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-white font-mono truncate">/join-coach/{inv.code}</p>
                      <p className="text-xs text-zinc-500">
                        {inv.note ? `${inv.note} · ` : ''}
                        {used ? `Used ${fmt(inv.used_at)}` : expired ? `Expired ${fmt(inv.expires_at)}` : `Expires ${fmt(inv.expires_at)}`}
                      </p>
                    </div>
                    <Badge variant={used ? 'green' : expired ? 'default' : 'blue'}>{used ? 'Used' : expired ? 'Expired' : 'Active'}</Badge>
                    {!used && !expired && (
                      <button onClick={() => copy(inviteLink(inv.code), inv.code)} className="flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300">
                        {copied === inv.code ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied === inv.code ? 'Copied' : 'Copy link'}
                      </button>
                    )}
                    <button
                      onClick={() => run(`inv-${inv.code}`, () => deleteCoachInvite(inv.code), 'Invite removed')}
                      className="text-zinc-500 hover:text-red-400 p-1"
                      title="Remove invite"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Coaches */}
      <Card>
        <CardHeader><CardTitle>Coaches</CardTitle></CardHeader>
        <CardContent className="px-0 py-0">
          <div className="divide-y divide-zinc-800">
            {coaches.map(c => {
              const isMe = c.id === myCoachId
              return (
                <div key={c.id} className="space-y-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white flex items-center gap-2">
                      {c.name}
                      {c.is_admin && <Badge variant="purple"><ShieldCheck className="w-3 h-3 mr-1" />Admin</Badge>}
                      {isMe && <span className="text-xs text-zinc-500">(you)</span>}
                    </p>
                    <p className="text-xs text-zinc-400 break-all">{c.email ?? 'No login'}</p>
                    <p className="text-xs text-zinc-500">
                      {c.athlete_count} athlete{c.athlete_count === 1 ? '' : 's'}
                      {assistantCount(c.id) > 0 && ` · ${assistantCount(c.id)} assistant${assistantCount(c.id) === 1 ? '' : 's'}`}
                      {' '}· Last sign-in {fmt(c.last_sign_in_at)}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-zinc-500">Athlete code:</span>
                      {codeEditFor === c.id ? (
                        <>
                          <input
                            value={joinDraft}
                            onChange={e => setJoinDraft(e.target.value.toUpperCase().replace(/\s/g, ''))}
                            maxLength={20}
                            autoFocus
                            className="w-32 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 font-mono text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            disabled={busy === `jc-${c.id}` || joinDraft.length < 4}
                            onClick={async () => { if (await run(`jc-${c.id}`, () => adminSetJoinCode(c.id, joinDraft), `Code changed for ${c.name}`)) setCodeEditFor(null) }}
                            className="px-2 py-1 rounded-md bg-blue-600 text-white disabled:opacity-50"
                          >Save</button>
                          <button
                            disabled={busy === `jc-${c.id}`}
                            onClick={async () => { if (await run(`jc-${c.id}`, () => adminSetJoinCode(c.id, null), `New random code for ${c.name}`)) setCodeEditFor(null) }}
                            className="px-2 py-1 rounded-md border border-zinc-700 text-zinc-300 hover:text-white"
                          >Random</button>
                          <button onClick={() => setCodeEditFor(null)} className="text-zinc-500 hover:text-white">Cancel</button>
                        </>
                      ) : (
                        <>
                          <span className="font-mono font-semibold text-white">{joinCodes[c.id] ?? 'none yet'}</span>
                          {joinCodes[c.id] && (
                            <button onClick={() => copy(joinCodes[c.id]!, `jc-${c.id}`)} className="text-blue-400 hover:text-blue-300">
                              {copied === `jc-${c.id}` ? 'Copied' : 'Copy'}
                            </button>
                          )}
                          <button onClick={() => { setJoinDraft(joinCodes[c.id] ?? ''); setCodeEditFor(c.id) }} className="text-zinc-400 hover:text-white">
                            {joinCodes[c.id] ? 'Change' : 'Set code'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!isMe && <ViewAsButton kind="coach" id={c.id} />}
                    <button
                      onClick={() => run(`admin-${c.id}`, () => setAdmin(c.id, !c.is_admin), c.is_admin ? 'Admin removed' : 'Made admin')}
                      disabled={busy === `admin-${c.id}`}
                      className="h-10 shrink-0 whitespace-nowrap rounded-lg border border-zinc-700 px-3 text-sm text-zinc-300 hover:border-zinc-500 hover:text-white"
                    >
                      {c.is_admin ? 'Remove admin' : 'Make admin'}
                    </button>
                    {c.user_id && (
                      <button onClick={() => { setNewPw(''); setShowPw(false); openDialog({ type: 'password', p: c }) }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-white" title="Set password">
                        <Lock className="w-4 h-4" />
                      </button>
                    )}
                    {c.email && (
                      <button onClick={() => sendReset(c)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-white" title="Send password reset">
                        <KeyRound className="w-4 h-4" />
                      </button>
                    )}
                    {!isMe && assistantCount(c.id) === 0 && (
                      <select
                        value=""
                        onChange={e => e.target.value && run(`head-${c.id}`, () => setStaffTeams(c.id, [e.target.value]), `${c.name} is now an assistant`)}
                        disabled={busy === `head-${c.id}`}
                        className={`${selectCls} h-10 text-sm`}
                        title="Make this coach an assistant"
                      >
                        <option value="">Make assistant of…</option>
                        {coaches.filter(h => h.id !== c.id).map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
                      </select>
                    )}
                    {!isMe && (
                      <button onClick={() => openDialog({ type: 'deleteCoach', p: c })} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-red-400" title="Delete coach">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Assistant coaches */}
      <Card>
        <CardHeader><CardTitle>Assistant coaches</CardTitle></CardHeader>
        <CardContent className="px-0 py-0">
          {assistants.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-zinc-500">No assistant coaches yet. Use &quot;Make assistant of…&quot; on a coach above, or send an assistant invite from Coach → Staff.</p>
          ) : (
            <div className="divide-y divide-zinc-800">
              {assistants.map(s => {
                const acc = access[s.id]
                const parts = acc ? [
                  acc.teams && `${acc.teams} team${acc.teams === 1 ? '' : 's'}`,
                  acc.athletes && `${acc.athletes} athlete${acc.athletes === 1 ? '' : 's'}`,
                  acc.programs && `${acc.programs} program${acc.programs === 1 ? '' : 's'}`,
                ].filter(Boolean) : []
                return (
                  <div key={s.id} className="space-y-3 px-5 py-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white flex flex-wrap items-center gap-2">
                        {s.name}
                        <Badge variant="blue">Assistant</Badge>
                        {s.is_admin && <Badge variant="purple"><ShieldCheck className="w-3 h-3 mr-1" />Admin</Badge>}
                      </p>
                      <p className="text-xs text-zinc-400 break-all">{s.email ?? 'No login'}</p>
                      <p className="text-xs text-zinc-500">
                        {teamList(s.id).length > 1 ? 'Coaches' : 'Coach'}: <span className="text-zinc-300">{teamList(s.id).map(nameOf).join(', ')}</span>
                        {teamList(s.id).length > 1 && <span> (working in {nameOf(headOf[s.id])} now)</span>}
                        {' '}· Last sign-in {fmt(s.last_sign_in_at)}
                      </p>
                      <p className="text-xs text-zinc-500">
                        Can see: {parts.length ? <span className="text-zinc-300">{parts.join(' · ')}</span> : <span className="text-amber-400">nothing yet (head coach gives access in Coach → Staff)</span>}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {s.id !== myCoachId && <ViewAsButton kind="coach" id={s.id} />}
                      <div className="relative">
                        <button
                          onClick={() => setOpenTeams(openTeams === s.id ? null : s.id)}
                          disabled={busy === `head-${s.id}`}
                          className={`${selectCls} h-10 min-w-[12rem] flex items-center justify-between gap-2 text-sm`}
                          aria-label={`Coaches for ${s.name}`}
                        >
                          <span className="truncate">{teamList(s.id).length === 1 ? nameOf(teamList(s.id)[0]) : `${teamList(s.id).length} coaches`}</span>
                          <ChevronRight className={cn('w-3.5 h-3.5 transition-transform', openTeams === s.id ? '-rotate-90' : 'rotate-90')} />
                        </button>
                        {openTeams === s.id && (
                          <>
                            <div className="fixed inset-0 z-10" onClick={() => setOpenTeams(null)} />
                            <div className="absolute left-0 top-11 z-20 w-64 rounded-lg border border-zinc-700 bg-zinc-900 p-1.5 shadow-xl">
                              <p className="px-2 py-1 text-[11px] uppercase tracking-wider text-zinc-500">Assistant to</p>
                              {coaches.map(c => {
                                const list = teamList(s.id)
                                const on = list.includes(c.id)
                                const last = on && list.length === 1
                                return (
                                  <label key={c.id} className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-sm', last ? 'text-zinc-400' : 'text-zinc-200 hover:bg-zinc-800 cursor-pointer')}>
                                    <input
                                      type="checkbox"
                                      checked={on}
                                      disabled={last || busy === `head-${s.id}`}
                                      onChange={() => run(`head-${s.id}`, () => setStaffTeams(s.id, on ? list.filter(x => x !== c.id) : [...list, c.id]), on ? `Removed from ${c.name}` : `Added to ${c.name}`)}
                                      className="accent-blue-600"
                                    />
                                    {c.name}
                                  </label>
                                )
                              })}
                              <button
                                onClick={() => { setOpenTeams(null); run(`head-${s.id}`, () => setStaffTeams(s.id, []), `${s.name} is now a head coach`) }}
                                className="mt-1 w-full rounded-md border-t border-zinc-800 px-2 py-2 text-left text-xs text-zinc-400 hover:text-white"
                              >Make head coach (not an assistant)</button>
                            </div>
                          </>
                        )}
                      </div>
                      {s.user_id && (
                        <button onClick={() => { setNewPw(''); setShowPw(false); openDialog({ type: 'password', p: s }) }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-white" title="Set password">
                          <Lock className="w-4 h-4" />
                        </button>
                      )}
                      {s.email && (
                        <button onClick={() => sendReset(s)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-white" title="Send password reset">
                          <KeyRound className="w-4 h-4" />
                        </button>
                      )}
                      {s.id !== myCoachId && (
                        <button onClick={() => openDialog({ type: 'deleteCoach', p: s })} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-red-400" title="Delete assistant">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Athletes */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle>Athletes</CardTitle>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search name, email, coach"
              className="bg-zinc-800 border border-zinc-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </CardHeader>
        <CardContent className="px-0 py-0">
          {filteredAthletes.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-zinc-500">No athletes found.</p>
          ) : (
            <div className="divide-y divide-zinc-800">
              {filteredAthletes.map(a => (
                <div key={a.id} className="space-y-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white flex items-center gap-2">
                      {a.coach_id === myCoachId ? (
                        <Link href={`/coach/athletes/${a.id}`} className="hover:text-blue-300 flex items-center gap-1">
                          {a.name} <ChevronRight className="w-3.5 h-3.5 text-zinc-600" />
                        </Link>
                      ) : a.name}
                      {!a.coach_id && <Badge variant="yellow">Unassigned</Badge>}
                    </p>
                    <p className="text-xs text-zinc-400 break-all">{a.email ?? 'No login (added by coach)'}</p>
                    <p className="text-xs text-zinc-500">Last sign-in {fmt(a.last_sign_in_at)}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ViewAsButton kind="athlete" id={a.id} />
                    <select
                      value={a.coach_id ?? ''}
                      onChange={e => run(`move-${a.id}`, () => moveAthlete(a.id, e.target.value || null), 'Athlete moved')}
                      disabled={busy === `move-${a.id}`}
                      className={`${selectCls} h-10 min-w-0 flex-1 basis-40 text-sm sm:flex-none sm:basis-auto`}
                      title="Coach"
                      aria-label={`Coach for ${a.name}`}
                    >
                      <option value="">No coach</option>
                      {allCoaches.map(c => <option key={c.id} value={c.id}>{c.name}{headOf[c.id] ? ' (assistant)' : ''}</option>)}
                    </select>
                    <button onClick={() => openDialog({ type: 'reset', p: a })} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-amber-400" title="Reset training data">
                      <RotateCcw className="w-4 h-4" />
                    </button>
                    {a.user_id && (
                      <button onClick={() => { setNewPw(''); setShowPw(false); openDialog({ type: 'password', p: a }) }} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-white" title="Set password">
                        <Lock className="w-4 h-4" />
                      </button>
                    )}
                    {a.email && (
                      <button onClick={() => sendReset(a)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-white" title="Send password reset">
                        <KeyRound className="w-4 h-4" />
                      </button>
                    )}
                    <button onClick={() => openDialog({ type: 'deleteAthlete', p: a })} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-800 text-zinc-400 hover:text-red-400" title="Delete athlete">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Dialogs */}
      <Modal open={dialog?.type === 'deleteAthlete'} onClose={() => setDialog(null)} title="Delete athlete">
        {dialog?.type === 'deleteAthlete' && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-300">
              This permanently deletes <strong>{dialog.p.name}</strong>
              {dialog.p.email ? <> and their login (<span className="text-zinc-400">{dialog.p.email}</span>)</> : null},
              plus all their logged workouts, check-ins, tests and messages. This can&apos;t be undone.
            </p>
            <ConfirmInput name={dialog.p.name} value={confirmText} onChange={setConfirmText} />
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setDialog(null)}>Cancel</Button>
              <Button
                variant="danger"
                className="flex-1"
                disabled={confirmText.trim().toLowerCase() !== dialog.p.name.trim().toLowerCase()}
                loading={busy === 'dialog'}
                onClick={async () => { if (await run('dialog', () => deleteAthlete(dialog.p.id), 'Athlete deleted')) setDialog(null) }}
              >
                Delete athlete
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={dialog?.type === 'deleteCoach'} onClose={() => setDialog(null)} title="Delete coach">
        {dialog?.type === 'deleteCoach' && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-300">
              This permanently deletes <strong>{dialog.p.name}</strong> and their login. They have{' '}
              {dialog.p.athlete_count} athlete{dialog.p.athlete_count === 1 ? '' : 's'}.
            </p>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-400 uppercase tracking-wide">Their athletes and programs go to</label>
              <select value={transferTo} onChange={e => setTransferTo(e.target.value)} className={`${selectCls} w-full py-2.5 text-sm`}>
                {allCoaches.filter(c => c.id !== dialog.p.id).map(c => (
                  <option key={c.id} value={c.id}>{c.name}{c.id === myCoachId ? ' (you)' : ''}</option>
                ))}
                <option value="">Nobody — delete their programs, athletes become unassigned</option>
              </select>
            </div>
            <ConfirmInput name={dialog.p.name} value={confirmText} onChange={setConfirmText} />
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setDialog(null)}>Cancel</Button>
              <Button
                variant="danger"
                className="flex-1"
                disabled={confirmText.trim().toLowerCase() !== dialog.p.name.trim().toLowerCase()}
                loading={busy === 'dialog'}
                onClick={async () => { if (await run('dialog', () => deleteCoach(dialog.p.id, transferTo || null), 'Coach deleted')) setDialog(null) }}
              >
                Delete coach
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={dialog?.type === 'password'} onClose={() => setDialog(null)} title="Set password">
        {dialog?.type === 'password' && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-300">
              New password for <b>{dialog.p.name}</b>{dialog.p.email ? <> ({dialog.p.email})</> : null}. It changes right away — tell them the new password yourself.
            </p>
            <div className="flex gap-2">
              <input
                type={showPw ? 'text' : 'password'}
                value={newPw}
                onChange={e => setNewPw(e.target.value)}
                placeholder="At least 6 characters"
                autoComplete="new-password"
                className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <Button variant="secondary" size="sm" type="button" onClick={() => setShowPw(v => !v)}>{showPw ? 'Hide' : 'Show'}</Button>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setDialog(null)}>Cancel</Button>
              <Button
                size="sm"
                disabled={newPw.length < 6}
                loading={busy === 'set-pw'}
                onClick={async () => {
                  const p = dialog.p
                  if (await run('set-pw', () => adminSetPassword(p.user_id!, newPw), `Password changed for ${p.name}`)) {
                    setDialog(null); setNewPw('')
                  }
                }}
              >
                <Lock className="w-4 h-4" /> Set password
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={dialog?.type === 'reset'} onClose={() => setDialog(null)} title="Reset training data">
        {dialog?.type === 'reset' && (
          <div className="space-y-4">
            <p className="text-sm text-zinc-300">
              Clears <strong>{dialog.p.name}</strong>&apos;s logged sets, warm-up checks and moved workout days, so their
              calendar, charts and PRs start fresh. Their account, programs and maxes stay.
            </p>
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <input type="checkbox" checked={resetCheckins} onChange={e => setResetCheckins(e.target.checked)} />
              Also delete daily check-ins
            </label>
            <label className="flex items-center gap-2 text-sm text-zinc-300">
              <input type="checkbox" checked={resetTests} onChange={e => setResetTests(e.target.checked)} />
              Also delete performance tests
            </label>
            <div className="flex gap-3">
              <Button variant="secondary" className="flex-1" onClick={() => setDialog(null)}>Cancel</Button>
              <Button
                variant="danger"
                className="flex-1"
                loading={busy === 'dialog'}
                onClick={async () => {
                  if (await run('dialog', () => resetAthleteData(dialog.p.id, resetCheckins, resetTests), 'Training data cleared')) setDialog(null)
                }}
              >
                Clear data
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function ConfirmInput({ name, value, onChange }: { name: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs text-zinc-400">
        Type <span className="font-semibold text-white">{name}</span> to confirm
      </label>
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-red-500"
      />
    </div>
  )
}
