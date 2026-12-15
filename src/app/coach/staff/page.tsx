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
    supabase.from('athlete_groups').select('id, name').eq('coach_id', headId ?? '').order('name'),
    supabase.from('programs').select('id, title, is_template').eq('coach_id', headId ?? '').order('title'),
  ])
  const staffIds = (staff ?? []).map((s: { id: string }) => s.id)
  const { data: access } = staffIds.length
    ? await supabase.from('staff_access').select('staff_coach_id, athlete_id, group_id, program_id').in('staff_coach_id', staffIds)
    : { data: [] }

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
        groups={(groups ?? []) as { id: string; name: string }[]}
        programs={((programs ?? []) as { id: string; title: string; is_template: boolean | null }[]).map(p => ({ id: p.id, name: p.title, template: !!p.is_template }))}
        access={(access ?? []) as { staff_coach_id: string; athlete_id: string | null; group_id: string | null; program_id: string | null }[]}
      />
    </div>
  )
}
