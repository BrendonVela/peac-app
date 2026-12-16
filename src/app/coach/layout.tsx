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
  const brand = brandFromRow(team)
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
