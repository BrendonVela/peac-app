import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { AdminPanel, type Person, type CoachInvite } from './AdminPanel'
import { VoiceSwitch } from './VoiceSwitch'
import { voiceAllowed } from '@/lib/voice/server'

export default async function AdminPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: isAdmin } = await supabase.rpc('is_admin')
  if (isAdmin !== true) redirect('/coach/dashboard')

  const [{ data: people, error }, { data: invites }, { data: codeRow }] = await Promise.all([
    supabase.rpc('admin_list_people'),
    supabase.from('coach_invites').select('*').order('created_at', { ascending: false }),
    supabase.from('app_settings').select('value').eq('key', 'coach_signup_code').maybeSingle(),
  ])
  const voiceOn = await voiceAllowed(supabase)

  const adminDb = createAdminClient()
  const db = adminDb ?? supabase
  const [{ data: codeRows }, { data: accessRows }] = await Promise.all([
    db.from('coaches').select('id, join_code, head_coach_id'),
    db.from('staff_access').select('staff_coach_id, athlete_id, group_id, program_id'),
  ])
  const joinCodes: Record<string, string | null> = {}
  const headOf: Record<string, string | null> = {}
  ;(codeRows ?? []).forEach((r: { id: string; join_code: string | null; head_coach_id: string | null }) => { joinCodes[r.id] = r.join_code; headOf[r.id] = r.head_coach_id })
  const { data: teamRows } = await db.from('coach_teams').select('staff_coach_id, head_coach_id').order('created_at')
  const teamsOf: Record<string, string[]> = {}
  ;(teamRows ?? []).forEach((r: { staff_coach_id: string; head_coach_id: string }) => { (teamsOf[r.staff_coach_id] ??= []).push(r.head_coach_id) })
  // Before multi_team_staff.sql is run, fall back to the one head coach
  Object.entries(headOf).forEach(([id, h]) => { if (h && !(teamsOf[id] ?? []).includes(h)) (teamsOf[id] ??= []).unshift(h) })
  const access: Record<string, { teams: number; athletes: number; programs: number }> = {}
  ;(accessRows ?? []).forEach((r: { staff_coach_id: string; athlete_id: string | null; group_id: string | null; program_id: string | null }) => {
    const a = (access[r.staff_coach_id] ??= { teams: 0, athletes: 0, programs: 0 })
    if (r.group_id) a.teams++
    else if (r.athlete_id) a.athletes++
    else if (r.program_id) a.programs++
  })

  const me = ((people ?? []) as Person[]).find(p => p.kind === 'coach' && p.user_id === user.id)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Admin</h1>
        <p className="text-zinc-400 text-sm mt-0.5">Manage every coach and athlete in PEAC.</p>
      </div>
      <VoiceSwitch everyone={voiceOn} />
      {error ? (
        <p className="text-sm text-red-400">Could not load people: {error.message}</p>
      ) : (
        <AdminPanel
          people={(people ?? []) as Person[]}
          invites={(invites ?? []) as CoachInvite[]}
          myCoachId={me?.id ?? null}
          coachCode={codeRow?.value ?? null}
          joinCodes={joinCodes}
          headOf={headOf}
          teamsOf={teamsOf}
          access={access}
        />
      )}
    </div>
  )
}
