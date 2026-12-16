'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { getActingCoachId } from './viewAs'
import { todayISO } from '@/lib/schedule'
import { logoUrl } from '@/lib/brand'

export interface Group {
  id: string
  name: string
  athleteIds: string[]
  /** Set for sub-groups (e.g. Pitchers inside FRC Baseball) */
  parentId?: string | null
  /** The team's own logo / name / color shown to its athletes */
  brand?: { name: string; color: string | null; logoUrl: string | null }
}


function refresh() {
  revalidatePath('/coach/athletes')
  revalidatePath('/coach/reports')
  revalidatePath('/coach/leaderboard')
}

/** The acting coach's groups with their members */
export async function listGroups(): Promise<Group[]> {
  const supabase = createClient()
  const coachId = await getActingCoachId()
  if (!coachId) return []
  let res: { data: any[] | null; error: any } = await supabase
    .from('athlete_groups')
    .select('id, name, parent_id, brand_name, brand_color, brand_logo_path, athlete_group_members(athlete_id)')
    .eq('coach_id', coachId)
    .order('name')
  if (res.error) {
    res = await supabase.from('athlete_groups').select('id, name, parent_id, athlete_group_members(athlete_id)').eq('coach_id', coachId).order('name')
  }
  if (res.error) {
    // before sub_groups.sql is run
    res = await supabase.from('athlete_groups').select('id, name, athlete_group_members(athlete_id)').eq('coach_id', coachId).order('name')
  }
  const list: Group[] = (res.data ?? []).map((g: any) => ({
    id: g.id,
    name: g.name,
    parentId: g.parent_id ?? null,
    brand: { name: g.brand_name ?? '', color: g.brand_color ?? null, logoUrl: logoUrl(g.brand_logo_path) },
    athleteIds: (g.athlete_group_members ?? []).map((m: any) => m.athlete_id),
  }))
  // Teams in name order, each followed by its sub-groups
  const tops = list.filter(g => !g.parentId || !list.some(p => p.id === g.parentId))
  return tops.flatMap(t => [t, ...list.filter(g => g.parentId === t.id)])
}

export async function createGroup(name: string, parentId?: string | null) {
  const supabase = createClient()
  const coachId = await getActingCoachId()
  if (!coachId) return { error: 'Coach not found' }
  const n = name.trim()
  if (!n) return { error: 'Give the group a name.' }
  const { data, error } = await supabase.from('athlete_groups').insert({ coach_id: coachId, name: n, ...(parentId ? { parent_id: parentId } : {}) }).select('id').single()
  if (error) return { error: error.message }
  refresh()
  return { id: data.id as string }
}

export async function renameGroup(groupId: string, name: string) {
  const supabase = createClient()
  const n = name.trim()
  if (!n) return { error: 'Give the group a name.' }
  const { error } = await supabase.from('athlete_groups').update({ name: n }).eq('id', groupId)
  if (error) return { error: error.message }
  refresh()
  return { ok: true }
}

export async function deleteGroup(groupId: string) {
  const supabase = createClient()
  const { error } = await supabase.from('athlete_groups').delete().eq('id', groupId)
  if (error) return { error: error.message }
  refresh()
  return { ok: true }
}

/** Replace the group's members with exactly these athletes */
export async function setGroupMembers(groupId: string, athleteIds: string[]) {
  const supabase = createClient()
  // Only add/remove what changed (taking someone off a team also takes them off its sub-groups)
  const { data: now } = await supabase.from('athlete_group_members').select('athlete_id').eq('group_id', groupId)
  const have = new Set((now ?? []).map((m: any) => m.athlete_id as string))
  const want = new Set(athleteIds)
  const drop = Array.from(have).filter(id => !want.has(id))
  const add = athleteIds.filter(id => !have.has(id))
  if (drop.length) {
    const { error } = await supabase.from('athlete_group_members').delete().eq('group_id', groupId).in('athlete_id', drop)
    if (error) return { error: error.message }
  }
  if (add.length) {
    const { error } = await supabase
      .from('athlete_group_members')
      .insert(add.map(athlete_id => ({ group_id: groupId, athlete_id })))
    if (error) return { error: error.message }
  }
  refresh()
  return { ok: true }
}

export interface GroupAssignOptions {
  startDate?: string
  startWeek?: number
  visibility?: 'all' | 'ahead' | 'through'
  visibleWeeks?: number
  /** Also change start / "can see" for athletes already on the program */
  updateExisting?: boolean
}

/** Assign a program to everyone in a group, with one start date / start week / "can see" setting for all */
export async function assignProgramToGroup(programId: string, groupId: string, opts: GroupAssignOptions = {}) {
  const supabase = createClient()
  const { data: members, error: mErr } = await supabase
    .from('athlete_group_members')
    .select('athlete_id')
    .eq('group_id', groupId)
  if (mErr) return { error: mErr.message }
  const ids = (members ?? []).map((m: any) => m.athlete_id as string)
  if (ids.length === 0) return { error: 'That group has no athletes yet.' }

  const { data: existing } = await supabase
    .from('program_assignments')
    .select('athlete_id')
    .eq('program_id', programId)
    .in('athlete_id', ids)
  const already = new Set((existing ?? []).map((e: any) => e.athlete_id))
  const toAdd = ids.filter(id => !already.has(id))
  // Plans with real dates start on their own first day
  const { data: prog } = await supabase.from('programs').select('*').eq('id', programId).maybeSingle()
  const start = opts.startDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.startDate) ? opts.startDate : (prog as any)?.plan_start ?? todayISO() // eslint-disable-line @typescript-eslint/no-explicit-any
  const extra: Record<string, unknown> = {}
  if (opts.startWeek) extra.start_week = Math.max(1, Math.round(opts.startWeek) || 1)
  if (opts.visibility && ['all', 'ahead', 'through'].includes(opts.visibility)) {
    extra.visibility = opts.visibility
    extra.visible_weeks = Math.max(1, Math.round(opts.visibleWeeks ?? 1) || 1)
  }
  const tryWrite = async (cols: Record<string, unknown>) => {
    if (toAdd.length > 0) {
      const { error } = await supabase
        .from('program_assignments')
        .insert(toAdd.map(athlete_id => ({ program_id: programId, athlete_id, start_date: start, ...cols })))
      if (error) return error
    }
    const keep = ids.filter(id => already.has(id))
    if (opts.updateExisting && keep.length > 0) {
      const { error } = await supabase
        .from('program_assignments')
        .update({ start_date: start, ...cols })
        .eq('program_id', programId)
        .in('athlete_id', keep)
      if (error) return error
    }
    return null
  }
  let err = await tryWrite(extra)
  if (err && /start_week|visib/.test(err.message) && Object.keys(extra).length) err = await tryWrite({}) // older database
  if (err) return { error: err.message }
  revalidatePath(`/coach/programs/${programId}`)
  return { ok: true, added: toAdd.length, updated: opts.updateExisting ? ids.length - toAdd.length : 0, ids, start, startWeek: (extra.start_week as number) ?? 1 }
}

/** The acting coach's athletes (id + name), A to Z */
export async function listMyAthletes(): Promise<{ id: string; name: string }[]> {
  const supabase = createClient()
  const coachId = await getActingCoachId()
  if (!coachId) return []
  const { data } = await supabase.from('athletes').select('id, name').eq('coach_id', coachId).order('name')
  return (data ?? []) as { id: string; name: string }[]
}

/** Is the signed-in (or "viewed as") coach an assistant? */
export async function iAmAssistant(): Promise<boolean> {
  const supabase = createClient()
  const { data } = await supabase.rpc('is_assistant')
  return data === true
}

/** The head coach's assistants, and which of them are assigned to this team / sub-group */
export async function groupStaff(groupId: string): Promise<{ id: string; name: string; on: boolean }[]> {
  const supabase = createClient()
  const coachId = await getActingCoachId()
  if (!coachId) return []
  const { data: asst } = await supabase.rpc('is_assistant')
  if (asst === true) return []
  const { data: links } = await supabase.from('coach_teams').select('staff_coach_id').eq('head_coach_id', coachId)
  const ids = Array.from(new Set((links ?? []).map((l: { staff_coach_id: string }) => l.staff_coach_id)))
  const q = supabase.from('coaches').select('id, name').order('name')
  const { data: staff } = ids.length ? await q.or(`head_coach_id.eq.${coachId},id.in.(${ids.join(',')})`) : await q.eq('head_coach_id', coachId)
  const list = (staff ?? []) as { id: string; name: string }[]
  if (!list.length) return []
  const { data: grants } = await supabase.from('staff_access').select('staff_coach_id').eq('group_id', groupId).in('staff_coach_id', list.map(s => s.id))
  const on = new Set((grants ?? []).map((g: { staff_coach_id: string }) => g.staff_coach_id))
  return list.map(s => ({ ...s, on: on.has(s.id) }))
}
