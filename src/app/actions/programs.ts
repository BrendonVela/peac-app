'use server'

import { createClient } from '@/lib/supabase/server'
import { coachMatch } from '@/lib/acting'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { todayISO } from '@/lib/schedule'

interface WorkoutExerciseDraft {
  exercise_id: string
  sets: string
  reps: string
  load: string
  tempo: string
  rest: string
  notes: string
  order: number
}

interface WorkoutDraft {
  title: string
  day_of_week: number
  notes: string
  exercises: WorkoutExerciseDraft[]
}

interface BlockDraft {
  title: string
  week_number: number
  order: number
  workouts: WorkoutDraft[]
}

export interface ProgramPayload {
  title: string
  description: string
  blocks: BlockDraft[]
}

export async function createProgram(payload: ProgramPayload) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { data: coach } = await supabase
    .from('coaches')
    .select('id')
    .match(await coachMatch(supabase, user.id))
    .single()

  if (!coach) return { error: 'Coach profile not found' }

  const { data: program, error: programError } = await supabase
    .from('programs')
    .insert({ coach_id: coach.id, title: payload.title, description: payload.description || null })
    .select('id')
    .single()

  if (programError || !program) return { error: programError?.message ?? 'Failed to create program' }

  for (const block of payload.blocks) {
    const { data: dbBlock, error: blockError } = await supabase
      .from('training_blocks')
      .insert({
        program_id: program.id,
        title: block.title,
        week_number: block.week_number,
        order: block.order,
      })
      .select('id')
      .single()

    if (blockError || !dbBlock) continue

    for (const workout of block.workouts) {
      const { data: dbWorkout, error: workoutError } = await supabase
        .from('workouts')
        .insert({
          program_id: program.id,
          block_id: dbBlock.id,
          title: workout.title,
          day_of_week: workout.day_of_week,
          notes: workout.notes || null,
        })
        .select('id')
        .single()

      if (workoutError || !dbWorkout) continue

      if (workout.exercises.length > 0) {
        await supabase.from('workout_exercises').insert(
          workout.exercises.map(ex => ({
            workout_id: dbWorkout.id,
            exercise_id: ex.exercise_id,
            sets: ex.sets ? parseInt(ex.sets) : null,
            reps: ex.reps || null,
            load: ex.load || null,
            tempo: ex.tempo || null,
            rest: ex.rest || null,
            notes: ex.notes || null,
            order: ex.order,
          }))
        )
      }
    }
  }

  revalidatePath('/coach/programs')
  redirect(`/coach/programs/${program.id}`)
}

export type SeeSetting = { visibility: 'all' | 'ahead' | 'through'; visibleWeeks: number }

export async function assignProgram(programId: string, athleteId: string, startDate?: string, startWeek?: number, see?: SeeSetting) {
  const supabase = createClient()
  const date = startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : todayISO()
  const week = Math.max(1, Math.round(startWeek ?? 1) || 1)
  const seeCols = see && ['all', 'ahead', 'through'].includes(see.visibility)
    ? { visibility: see.visibility, visible_weeks: Math.max(1, Math.round(see.visibleWeeks) || 1) } : {}
  const { data: existing } = await supabase.from('program_assignments').select('id').eq('program_id', programId).eq('athlete_id', athleteId).maybeSingle()
  // Only touch the start (and "can see") fields, so phase dates are kept
  let { error } = existing
    ? await supabase.from('program_assignments').update({ start_date: date, start_week: week, ...seeCols }).eq('id', existing.id)
    : await supabase.from('program_assignments').insert({ program_id: programId, athlete_id: athleteId, start_date: date, start_week: week, ...seeCols })
  if (error && /visib/.test(error.message)) {
    ;({ error } = existing
      ? await supabase.from('program_assignments').update({ start_date: date, start_week: week }).eq('id', existing.id)
      : await supabase.from('program_assignments').insert({ program_id: programId, athlete_id: athleteId, start_date: date, start_week: week }))
  }
  if (error && /start_week/.test(error.message)) {
    // Database not updated for "start at week" yet: save the date only
    ;({ error } = existing
      ? await supabase.from('program_assignments').update({ start_date: date }).eq('id', existing.id)
      : await supabase.from('program_assignments').insert({ program_id: programId, athlete_id: athleteId, start_date: date }))
  }
  if (error) return { error: error.message }
  revalidatePath(`/coach/programs/${programId}`)
  revalidatePath(`/coach/athletes/${athleteId}`)
  return { ok: true }
}

export async function unassignProgram(programId: string, athleteId: string) {
  const supabase = createClient()
  const { error } = await supabase
    .from('program_assignments')
    .delete()
    .eq('program_id', programId)
    .eq('athlete_id', athleteId)
  if (error) return { error: error.message }
  revalidatePath(`/coach/programs/${programId}`)
}

export async function deleteProgram(id: string) {
  {
    const sb = createClient()
    const { data: { user } } = await sb.auth.getUser()
    if (user) {
      const { data: me } = await sb.from('coaches').select('head_coach_id').eq('user_id', user.id).maybeSingle()
      if (me?.head_coach_id) return { error: 'Only the head coach can delete programs.' }
    }
  }
  const supabase = createClient()
  const { error } = await supabase.from('programs').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidatePath('/coach/programs')
  redirect('/coach/programs')
}

export async function createAthlete(formData: FormData) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { data: coach } = await supabase
    .from('coaches')
    .select('id')
    .match(await coachMatch(supabase, user.id))
    .single()

  if (!coach) return { error: 'Coach not found' }

  const { error } = await supabase.from('athletes').insert({
    coach_id: coach.id,
    name: formData.get('name') as string,
    sport: (formData.get('sport') as string) || null,
    position: (formData.get('position') as string) || null,
    graduation_year: formData.get('graduation_year')
      ? parseInt(formData.get('graduation_year') as string)
      : null,
  })

  if (error) return { error: error.message }
  revalidatePath('/coach/athletes')
}
export async function claimAthlete(athleteId: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { data: coach } = await supabase
    .from('coaches')
    .select('id')
    .match(await coachMatch(supabase, user.id))
    .single()

  if (!coach) return { error: 'Coach not found' }

  const { error } = await supabase
    .from('athletes')
    .update({ coach_id: coach.id })
    .eq('id', athleteId)
    .is('coach_id', null)

  if (error) return { error: error.message }
  revalidatePath('/coach/athletes')
}
export async function updateAthlete(athleteId: string, payload: {
  name: string
  sport: string
  position: string
  graduation_year: number | null
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { data: coach } = await supabase
    .from('coaches')
    .select('id')
    .match(await coachMatch(supabase, user.id))
    .single()

  if (!coach) return { error: 'Coach profile not found' }

  const { error } = await supabase
    .from('athletes')
    .update({
      name: payload.name,
      sport: payload.sport || null,
      position: payload.position || null,
      graduation_year: payload.graduation_year,
    })
    .eq('id', athleteId)
    .eq('coach_id', coach.id)

  if (error) return { error: error.message }
  revalidatePath('/coach/athletes')
  return { success: true }
}

export async function unclaimAthlete(athleteId: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized' }

  const { data: coach } = await supabase
    .from('coaches')
    .select('id')
    .match(await coachMatch(supabase, user.id))
    .single()

  if (!coach) return { error: 'Coach profile not found' }

  const { error } = await supabase
    .from('athletes')
    .update({ coach_id: null })
    .eq('id', athleteId)
    .eq('coach_id', coach.id)

  if (error) return { error: error.message }
  revalidatePath('/coach/athletes')
  return { success: true }
}
/** Rename a program (and change its short description) */
export async function renameProgram(programId: string, title: string, description: string) {
  const t = title.trim()
  if (!t) return { error: 'Give the program a name.' }
  const supabase = createClient()
  const { data, error } = await supabase
    .from('programs')
    .update({ title: t.slice(0, 200), description: description.trim().slice(0, 500) || null })
    .eq('id', programId)
    .select('id')
  if (error) return { error: error.message }
  if (!data?.length) return { error: "You can't rename this program." }
  revalidatePath(`/coach/programs/${programId}`)
  revalidatePath('/coach/programs')
  return { ok: true }
}
