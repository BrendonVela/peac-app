'use server'

import { randomInt } from 'crypto'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { actingCoach } from '@/lib/acting'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')

async function headCoach() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not signed in' as const }
  // Admins "viewing as" a head coach manage that coach's staff
  const me = await actingCoach(supabase, user.id)
  if (!me) return { error: 'Coach not found' as const }
  if (me.head_coach_id) return { error: 'Only the head coach can manage staff.' as const }
  return { supabase, user, coachId: me.id }
}

export async function createStaffInvite(note: string) {
  const ctx = await headCoach()
  if ('error' in ctx) return { error: ctx.error }
  for (let i = 0; i < 5; i++) {
    const code = newCode()
    const { error } = await ctx.supabase.from('coach_invites').insert({
      code,
      note: note.trim() || null,
      created_by: ctx.user.id,
      head_coach_id: ctx.coachId,
    })
    if (!error) { revalidatePath('/coach/staff'); return { code } }
    if (!/duplicate|unique/i.test(error.message)) return { error: error.message }
  }
  return { error: 'Could not make an invite. Try again.' }
}

export async function deleteStaffInvite(code: string) {
  const ctx = await headCoach()
  if ('error' in ctx) return { error: ctx.error }
  const { error } = await ctx.supabase.from('coach_invites').delete().eq('code', code).eq('head_coach_id', ctx.coachId)
  if (error) return { error: error.message }
  revalidatePath('/coach/staff')
  return { ok: true }
}

export async function removeStaff(staffCoachId: string) {
  const ctx = await headCoach()
  if ('error' in ctx) return { error: ctx.error }
  const { error } = await ctx.supabase.rpc('remove_staff', { staff_coach_id: staffCoachId })
  if (error) return { error: error.message }
  revalidatePath('/coach/staff')
  return { ok: true }
}

export type AccessKind = 'athlete' | 'group' | 'program'
const ACCESS_COLUMN: Record<AccessKind, 'athlete_id' | 'group_id' | 'program_id'> = {
  athlete: 'athlete_id', group: 'group_id', program: 'program_id',
}

/** Head coach (or admin): turn an athlete, team or program on/off for one assistant coach */
export async function setStaffAccess(staffCoachId: string, kind: AccessKind, targetId: string, on: boolean) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not signed in' }
  const col = ACCESS_COLUMN[kind]
  if (!col) return { error: 'Unknown type' }
  // The database only lets the assistant's head coach or the admin change this
  if (on) {
    const { error } = await supabase.from('staff_access').insert({ staff_coach_id: staffCoachId, [col]: targetId })
    if (error && !/duplicate|unique/i.test(error.message)) return { error: error.message }
  } else {
    const { error } = await supabase.from('staff_access').delete().eq('staff_coach_id', staffCoachId).eq(col, targetId)
    if (error) return { error: error.message }
  }
  revalidatePath('/coach/staff')
  return { ok: true }
}

/** Assistant coach: switch which head coach's team you are working in */
export async function switchTeam(headCoachId: string) {
  const supabase = createClient()
  const { error } = await supabase.rpc('switch_team', { p_head: headCoachId })
  if (error) return { error: error.message }
  revalidatePath('/', 'layout')
  return { ok: true }
}

/** Head coach: how many weeks of a program this assistant can see (null = every week) */
export async function setStaffProgramWeeks(staffCoachId: string, programId: string, weeks: number | null) {
  const supabase = createClient()
  const { error } = await supabase
    .from('staff_access')
    .update({ visible_weeks: weeks && weeks > 0 ? Math.round(weeks) : null })
    .eq('staff_coach_id', staffCoachId)
    .eq('program_id', programId)
  if (error) return { error: /visible_weeks/.test(error.message) ? 'Run staff_view.sql in Supabase first.' : error.message }
  revalidatePath('/coach/staff')
  return { ok: true }
}

export type StaffPerm = 'exercises' | 'forms' | 'programs'

/** Head coach (or admin): let an assistant change things made by others */
export async function setStaffPerm(staffCoachId: string, perm: StaffPerm, on: boolean) {
  if (!['exercises', 'forms', 'programs'].includes(perm)) return { error: 'Unknown right' }
  const supabase = createClient()
  const { error } = on
    ? await supabase.from('staff_perms').insert({ staff_coach_id: staffCoachId, perm })
    : await supabase.from('staff_perms').delete().eq('staff_coach_id', staffCoachId).eq('perm', perm)
  if (error && !/duplicate|unique/i.test(error.message)) {
    return { error: /staff_perms/.test(error.message) ? 'Run staff_perms.sql in Supabase first.' : error.message }
  }
  revalidatePath('/coach/staff')
  return { ok: true }
}

/** What the signed-in (or "viewed as") coach may change: assistants only their own things plus the rights they were given */
export async function myEditRights(): Promise<{ assistant: boolean; userId: string | null; coachRowId: string | null; perms: StaffPerm[] }> {
  const supabase = createClient()
  const [{ data: asst }, { data: uid }, { data: row }] = await Promise.all([
    supabase.rpc('is_assistant'), supabase.rpc('acting_user_id'), supabase.rpc('my_coach_row_id'),
  ])
  if (asst !== true) return { assistant: false, userId: (uid as string) ?? null, coachRowId: (row as string) ?? null, perms: [] }
  const { data: perms } = await supabase.from('staff_perms').select('perm').eq('staff_coach_id', row as string)
  return { assistant: true, userId: (uid as string) ?? null, coachRowId: (row as string) ?? null, perms: (perms ?? []).map((p: { perm: StaffPerm }) => p.perm) }
}
