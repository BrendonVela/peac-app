import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { AthleteNav } from '@/components/layout/AthleteNav'
import { ViewAsBanner } from '@/components/ViewAsBanner'
import { getViewAs, athleteMatch } from '@/lib/acting'
import { brandFromRow, brandStyle } from '@/lib/brand'
import { VoiceCoach } from '@/components/voice/VoiceCoach'
import { VoiceGate } from '@/components/voice/VoiceGate'
import { voiceAllowed } from '@/lib/voice/server'

export default async function AthleteLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) redirect('/login')

  const viewAs = await getViewAs(supabase)
  const viewingAthlete = viewAs?.kind === 'athlete'
  if (user.user_metadata?.role !== 'athlete' && !viewingAthlete) redirect('/coach/dashboard')

  const { data: me } = await supabase
    .from('athletes')
    .select('id, coaches(brand_name, brand_color, brand_logo_path)')
    .match(await athleteMatch(supabase, user.id))
    .maybeSingle()
  // Their own logo -> their team's -> the coach's (falls back to the coach's if team_logos.sql isn't run yet)
  const { data: picked, error: pickErr } = me?.id
    ? await supabase.rpc('athlete_brand', { aid: me.id })
    : { data: null, error: null }
  const brand = !pickErr && Array.isArray(picked)
    ? brandFromRow(picked[0])
    : brandFromRow((me as any)?.coaches)
  const voiceOn = await voiceAllowed(supabase)

  return (
    <div className={`min-h-screen bg-zinc-950 ${brand?.color ? 'branded' : ''}`} style={brandStyle(brand)}>
      <VoiceGate allowed={voiceOn} />
      <AthleteNav brand={brand ? { name: brand.name, logoUrl: brand.logoUrl } : null} />
      <main className="md:ml-60 min-h-screen">
        {viewingAthlete && <ViewAsBanner viewAs={viewAs!} />}
        <div className="mobile-main px-4 md:px-8 py-6 md:py-8 max-w-5xl mx-auto">
          {children}
        </div>
      </main>
      <VoiceCoach />
    </div>
  )
}
