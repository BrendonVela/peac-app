import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { coachMatch, getStaffInfo, getViewAs } from '@/lib/acting'
import { getTeamBoard } from '@/lib/leaderboard'
import { LeaderboardView } from '@/components/leaderboard/LeaderboardView'

export const dynamic = 'force-dynamic'

export default async function CoachLeaderboardPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: coach } = await supabase.from('coaches').select('id').match(await coachMatch(supabase, user.id)).maybeSingle()
  if (!coach) redirect('/login')

  const admin = createAdminClient()
  // Assistant coaches only see the athletes they were given
  // (works for "View as" too: the database acts as the viewed coach)
  const { data: asst, error: asstErr } = await supabase.rpc('is_assistant')
  const isAssistant = asstErr ? (await getViewAs(supabase) ? false : (await getStaffInfo(supabase, user.id)).isAssistant) : asst === true
  const onlyIds = isAssistant
    ? ((await supabase.from('athletes').select('id').eq('coach_id', coach.id)).data ?? []).map((a: { id: string }) => a.id)
    : undefined
  const board = admin ? await getTeamBoard(admin, coach.id, onlyIds) : { athletes: [], metrics: [] }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold">Leaderboard</h1>
        <p className="text-zinc-400 text-sm mt-0.5">Your athletes ranked on main lifts and tests. Athletes see the same board.</p>
      </div>
      <LeaderboardView metrics={board.metrics} athletes={board.athletes} showGroups />
    </div>
  )
}
