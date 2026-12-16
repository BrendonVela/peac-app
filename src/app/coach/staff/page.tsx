import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getStaffInfo, getViewAs } from '@/lib/acting'
import { Card, CardContent } from '@/components/ui/Card'
import { StaffPanel } from './StaffPanel'

export const dynamic = 'force-dynamic'

export default async function StaffPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const viewAs = await getViewAs(supabase)
  const info = await getStaffInfo(supabase, user.id)

  // The admin can manage access while viewing as a head coach
  const headId = viewAs?.kind === 'coach' ? viewAs.id : info.ownId

  if (info.isAssistant || (viewAs && viewAs.kind !== 'coach')) {
    return (
      <div className="space-y-6 max-w-2xl">
        <h1 className="text-2xl font-bold">Staff</h1>
        <Card><CardContent className="py-8 text-sm text-zinc-400">
          {viewAs ? 'Staff is managed by each coach from their own account.' : 'You are an assistant coach on this team. Only the head coach can add or remove staff.'}
        </CardContent></Card>
      </div>
    )
  }

  const [{ data: staff }, { data: invites }, { data: athletes }, { data: groups }, { data: programs }] = await Promise.all([
    (async () => {
      const { data: links } = await supabase.from('coach_teams').select('staff_coach_id').eq('head_coach_id', headId ?? '')
      const ids = (links ?? []).map((l: { staff_coach_id: string }) => l.staff_coach_id)
      const q = supabase.from('coaches').select('id, name, created_at')
      return ids.length ? q.or(`head_coach_id.eq.${headId},id.in.(${ids.join(',')})`) : q.eq('head_coach_id', headId ?? '')
    })(),
    viewAs
      ? Promise.resolve({ data: [] })
      : supabase.from('coach_invites').select('code, note, expires_at, used_at').eq('head_coach_id', headId ?? '').order('created_at', { ascending: false }),
    supabase.from('athletes').select('id, name').eq('coach_id', headId ?? '').order('name'),
    (async () => {
      const r = await supabase.from('athlete_groups').select('id, name, parent_id').eq('coach_id', headId ?? '').order('name')
      return r.error ? supabase.from('athlete_groups').select('id, name').eq('coach_id', headId ?? '').order('name') : r
    })(),
    supabase.from('programs').select('id, title, is_template').eq('coach_id', headId ?? '').order('title'),
  ])
  const staffIds = (staff ?? []).map((s: { id: string }) => s.id)
  let { data: access } = staffIds.length
    ? await supabase.from('staff_access').select('staff_coach_id, athlete_id, group_id, program_id, visible_weeks').in('staff_coach_id', staffIds)
    : { data: [] as any[] } // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!access && staffIds.length) ({ data: access } = await supabase.from('staff_access').select('staff_coach_id, athlete_id, group_id, program_id').in('staff_coach_id', staffIds))
  const { data: permRows } = staffIds.length
    ? await supabase.from('staff_perms').select('staff_coach_id, perm').in('staff_coach_id', staffIds)
    : { data: [] as { staff_coach_id: string; perm: string }[] }
  // How many weeks each program has (for the "can see weeks" picker)
  const progIds = (programs ?? []).map((p: { id: string }) => p.id)
  const { data: blockRows } = progIds.length
    ? await supabase.from('training_blocks').select('program_id, week_number').in('program_id', progIds)
    : { data: [] as { program_id: string; week_number: number }[] }
  const weeksOf: Record<string, number> = {}
  ;(blockRows ?? []).forEach((b: { program_id: string; week_number: number | null }) => { weeksOf[b.program_id] = Math.max(weeksOf[b.program_id] ?? 0, Number(b.week_number) || 1) })
  // Teams in name order, each followed by its sub-groups
  type G = { id: string; name: string; parent_id?: string | null }
  const gl = (groups ?? []) as G[]
  const orderedGroups = gl.filter(g => !g.parent_id || !gl.some(p => p.id === g.parent_id))
    .flatMap(t => [{ id: t.id, name: t.name }, ...gl.filter(g => g.parent_id === t.id).map(g => ({ id: g.id, name: g.name, sub: true }))])

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold">Staff</h1>
        <p className="text-zinc-400 text-sm mt-0.5">
          Assistant coaches only see the teams, athletes and programs you turn on for them below. They can coach, log, edit those programs and message those athletes — but can&apos;t delete programs or athletes, change your sign-up codes, or manage staff.
        </p>
      </div>
      <StaffPanel
        staff={(staff ?? []) as { id: string; name: string; created_at: string }[]}
        invites={(invites ?? []) as { code: string; note: string | null; expires_at: string; used_at: string | null }[]}
        canInvite={!viewAs}
        athletes={(athletes ?? []) as { id: string; name: string }[]}
        groups={orderedGroups}
        programs={((programs ?? []) as { id: string; title: string; is_template: boolean | null }[]).map(p => ({ id: p.id, name: p.title, template: !!p.is_template, weeks: weeksOf[p.id] ?? 0 }))}
        perms={(permRows ?? []) as { staff_coach_id: string; perm: 'exercises' | 'forms' | 'programs' }[]}
        access={(access ?? []) as { staff_coach_id: string; athlete_id: string | null; group_id: string | null; program_id: string | null; visible_weeks?: number | null }[]}
      />
    </div>
  )
}
