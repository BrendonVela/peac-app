import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getViewAs } from '@/lib/acting'
import { AccountSettings } from '@/components/settings/AccountSettings'
import { ReadinessSettings } from '@/components/settings/ReadinessSettings'
import { BrandingSettings } from '@/components/settings/BrandingSettings'
import { OtherBranding, type BrandOption } from '@/components/settings/OtherBranding'
import { logoUrl, cleanColor } from '@/lib/brand'
import { VoiceSettings } from '@/components/voice/VoiceSettings'

export default async function SettingsPage() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: profile }, { data: rules }, { data: brandRow }, viewAs] = await Promise.all([
    supabase.from('coaches').select('name, head_coach_id').eq('user_id', user.id).maybeSingle(),
    supabase.from('coaches').select('readiness_on, readiness_low, readiness_cut').eq('user_id', user.id).maybeSingle(),
    supabase.from('coaches').select('brand_name, brand_color, brand_logo_path').eq('user_id', user.id).maybeSingle(),
    getViewAs(supabase),
  ])
  const isAssistant = !!(profile as any)?.head_coach_id

  // Logos for single teams and athletes (empty until supabase/team_logos.sql has been run)
  let brandOptions: BrandOption[] | null = null
  if (!viewAs && !isAssistant) {
    const { data: own } = await supabase.from('coaches').select('id').eq('user_id', user.id).maybeSingle()
    const [g, a] = await Promise.all([
      supabase.from('athlete_groups').select('id, name, brand_name, brand_color, brand_logo_path').eq('coach_id', own?.id ?? '').order('name'),
      supabase.from('athletes').select('id, name, brand_name, brand_color, brand_logo_path').eq('coach_id', own?.id ?? '').order('name'),
    ])
    if (!g.error && !a.error) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const opt = (kind: 'group' | 'athlete') => (r: any): BrandOption => ({
        kind, id: r.id, label: r.name, name: r.brand_name ?? '', color: cleanColor(r.brand_color), logoUrl: logoUrl(r.brand_logo_path),
      })
      brandOptions = [...(g.data ?? []).map(opt('group')), ...(a.data ?? []).map(opt('athlete'))]
    }
  }

  return (
    <AccountSettings
      email={user.email ?? ''}
      name={profile?.name ?? user.user_metadata?.name ?? ''}
      role="coach"
      viewingAs={viewAs?.name ?? null}
      extra={
        <>
        <VoiceSettings />
        {!viewAs && !isAssistant ? (
          <>
            {brandRow && (
              <BrandingSettings initial={{ name: brandRow.brand_name ?? '', color: cleanColor(brandRow.brand_color), logoUrl: logoUrl(brandRow.brand_logo_path) }} />
            )}
            {brandOptions && <OtherBranding options={brandOptions} />}
            {rules && <ReadinessSettings initial={{ on: rules.readiness_on, low: Number(rules.readiness_low), cut: rules.readiness_cut }} />}
          </>
        ) : null}
        </>
      }
    />
  )
}
