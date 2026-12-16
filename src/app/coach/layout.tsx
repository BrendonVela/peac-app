import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { CoachNav } from '@/components/layout/CoachNav'
import { ViewAsBanner } from '@/components/ViewAsBanner'
import { getViewAs, coachMatch } from '@/lib/acting'
import { brandFromRow, brandStyle } from '@/lib/brand'
import { VoiceGate } from '@/components/voice/VoiceGate'
import { voiceAllowed } from '@/lib/voice/server'
import { TeamSwitcher } from '@/components/layout/TeamSwitcher'

export default async function CoachLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')
  if (user.user_metadata?.role !== 'coach') redirect('/athlete/dashboard')

  const { data: isAdmin } = await supabase.rpc('is_admin')
  const viewAs = await getViewAs(supabase)
  // Not viewing as anyone (cookie gone or expired): make sure the database isn't still acting as someone
  if (isAdmin === true && !viewAs) await supabase.rpc('set_view_as', { p_coach: null })
  // An admin viewing as an athlete belongs on the athlete side
  if (viewAs?.kind === 'athlete') redirect('/athlete/dashboard')

  const { data: team } = await supabase
    .from('coaches')
    .select('brand_name, brand_color, brand_logo_path')
    .match(await coachMatch(supabase, user.id))
    .maybeSingle()
  let brand = brandFromRow(team)
  // Assistants see the branding of a team they're assigned to (teams before sub-groups), else the head coach's
  const { data: asst } = await supabase.rpc('is_assistant')
  if (asst === true) {
    const { data: myRow } = await supabase.rpc('my_coach_row_id')
    const { data: grants } = await supabase.from('staff_access').select('group_id').eq('staff_coach_id', myRow as string).not('group_id', 'is', null)
    const gids = (grants ?? []).map((g: { group_id: string }) => g.group_id)
    if (gids.length) {
      const { data: gs } = await supabase.from('athlete_groups').select('name, parent_id, brand_name, brand_color, brand_logo_path').in('id', gids)
      const pick = ((gs ?? []) as { name: string; parent_id: string | null; brand_name: string | null; brand_color: string | null; brand_logo_path: string | null }[])
        .filter(g => g.brand_name || g.brand_color || g.brand_logo_path)
        .sort((a, b) => Number(!!a.parent_id) - Number(!!b.parent_id) || a.name.localeCompare(b.name))[0]
      if (pick) brand = brandFromRow({ ...pick, brand_name: pick.brand_name || (pick.brand_logo_path ? pick.name : null) })
    }
  }
  const voiceOn = await voiceAllowed(supabase)

  // Assistants who work for more than one head coach pick which team they're in
  let switcher: { current: string; teams: { id: string; name: string }[] } | null = null
  if (!viewAs) {
    const { data: me } = await supabase.from('coaches').select('id, head_coach_id').eq('user_id', user.id).maybeSingle()
    if (me?.head_coach_id) {
      const { data: links } = await supabase.from('coach_teams').select('head_coach_id').eq('staff_coach_id', me.id)
      const ids = (links ?? []).map((l: { head_coach_id: string }) => l.head_coach_id)
      if (ids.length > 1) {
        const { data: heads } = await supabase.from('coaches').select('id, name').in('id', ids).order('name')
        if ((heads ?? []).length > 1) switcher = { current: me.head_coach_id, teams: heads as { id: string; name: string }[] }
      }
    }
  }

  return (
    <div className={`min-h-screen bg-zinc-950 ${brand?.color ? 'branded' : ''}`} style={brandStyle(brand)}>
      <VoiceGate allowed={voiceOn} />
      <CoachNav isAdmin={isAdmin === true} brand={brand ? { name: brand.name, logoUrl: brand.logoUrl } : null} />
      <main className="md:ml-60 min-h-screen">
        {viewAs && <ViewAsBanner viewAs={viewAs} />}
        <div className="mobile-main px-4 md:px-8 py-6 md:py-8 max-w-6xl mx-auto">
          {switcher && <TeamSwitcher current={switcher.current} teams={switcher.teams} />}
          {children}
        </div>
      </main>
    </div>
  )
}
