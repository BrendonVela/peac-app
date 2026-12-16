'use server'

import { createClient } from '@/lib/supabase/server'
import { actingCoach } from '@/lib/acting'
import { revalidatePath } from 'next/cache'
import { cleanColor } from '@/lib/brand'

export type BrandTarget = { kind: 'group' | 'athlete'; id: string }

/** Head coach saves team name, color and logo (logo is uploaded from the browser first).
 *  With a target it saves the logo for one team (group) or one athlete instead. */
export async function saveBranding(data: { name: string; color: string | null; logoPath: string | null; removeLogo?: boolean; target?: BrandTarget }) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not signed in' }
  if (data.logoPath && !data.logoPath.startsWith(`${user.id}/`)) return { error: 'Invalid logo upload' }

  // Admins "viewing as" a head coach change that coach's branding
  const acting = await actingCoach(supabase, user.id)
  const { data: me } = acting
    ? await supabase.from('coaches').select('id, head_coach_id, brand_logo_path').eq('id', acting.id).maybeSingle()
    : { data: null }
  if (!me) return { error: 'Coach not found' }
  if (me.head_coach_id) return { error: 'Only the head coach can change the team branding.' }

  if (data.target) return saveTargetBranding(supabase, data, data.target)

  const patch: Record<string, unknown> = {
    brand_name: data.name.trim().slice(0, 40) || null,
    brand_color: cleanColor(data.color),
  }
  if (data.logoPath) patch.brand_logo_path = data.logoPath
  if (data.removeLogo) patch.brand_logo_path = null
  const { error } = await supabase.from('coaches').update(patch).eq('id', me.id)
  if (error) return { error: error.message }

  // Tidy up the old logo file
  if ((data.logoPath || data.removeLogo) && me.brand_logo_path && me.brand_logo_path !== data.logoPath) {
    await supabase.storage.from('brand-logos').remove([me.brand_logo_path])
  }
  revalidatePath('/', 'layout')
  return { ok: true }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function saveTargetBranding(supabase: any, data: { name: string; color: string | null; logoPath: string | null; removeLogo?: boolean }, target: BrandTarget) {
  const table = target.kind === 'group' ? 'athlete_groups' : 'athletes'
  const { data: row } = await supabase.from(table).select('id, brand_logo_path').eq('id', target.id).maybeSingle()
  if (!row) return { error: target.kind === 'group' ? 'Team not found' : 'Athlete not found' }

  const patch: Record<string, unknown> = {
    brand_name: data.name.trim().slice(0, 40) || null,
    brand_color: cleanColor(data.color),
  }
  if (data.logoPath) patch.brand_logo_path = data.logoPath
  if (data.removeLogo) patch.brand_logo_path = null
  const { data: saved, error } = await supabase.from(table).update(patch).eq('id', target.id).select('id')
  if (error) return { error: /column/i.test(error.message) ? 'Run supabase/team_logos.sql in Supabase first.' : error.message }
  if (!saved?.length) return { error: 'Could not save. Only the head coach can change logos.' }

  if ((data.logoPath || data.removeLogo) && row.brand_logo_path && row.brand_logo_path !== data.logoPath) {
    await supabase.storage.from('brand-logos').remove([row.brand_logo_path])
  }
  revalidatePath('/', 'layout')
  return { ok: true }
}
