// Saves parsed program weeks as a new program. Server-only (used by the Excel and PDF/photo importers).
import { revalidatePath } from 'next/cache'
import type { ParsedWeek } from './parseExcelProgram'
import { createExerciseMatcher } from './exerciseMatcher'
import { liftForExercise } from './maxes'
import { fetchAll } from './fetchAll'
import { splitCombosInWeeks } from './splitCombo'
import { exerciseKey } from './exerciseKey'

function guessCategory(section: string | null): string {
  const s = (section || '').toUpperCase()
  if (s.includes('PLYO')) return 'Plyometrics'
  if (s.includes('POWER') || s.includes('NEURAL') || s.includes('SPEED')) return 'Speed'
  if (s.includes('MOBILITY')) return 'Mobility'
  if (s.includes('CORE')) return 'Core'
  if (s.includes('ARM CARE') || s.includes('RECOVERY')) return 'Recovery'
  if (s.includes('CONDITIONING')) return 'Conditioning'
  return 'Strength'
}

/** Step 1: match/create every exercise and create the empty program. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function prepareImport(supabase: any, coachId: string, weeks: ParsedWeek[], title: string, description: string): Promise<{ programId: string; nameToId: Record<string, string> }> {
  // "A + B" in one cell = two exercises done as a superset
  splitCombosInWeeks(weeks)
  // Every unique exercise name in the Excel file + its section (for category)
  const nameToSection = new Map<string, string | null>()
  const swapPairs: [string, string][] = []
  for (const week of weeks) {
    for (const day of week.days) {
      for (const ex of day.exercises) {
        if (!nameToSection.has(ex.name)) nameToSection.set(ex.name, ex.section)
        for (const alt of ex.alts ?? []) {
          if (!nameToSection.has(alt)) nameToSection.set(alt, ex.section)
          swapPairs.push([ex.name, alt])
        }
      }
    }
  }

  // Load the library
  // (the whole library — Supabase only sends 1,000 rows per request, so page through it)
  const { data: existingExercises, error: exLoadError } = await fetchAll<{ id: string; title: string; video_url: string | null }>(
    (from, to) => supabase.from('exercises').select('id, title, video_url').order('id').range(from, to)
  )
  if (exLoadError) throw new Error(`Could not load exercises: ${exLoadError.message}`)

  // Only exercises WITH a video are used for smart matching
  const matcher = createExerciseMatcher(
    (existingExercises || [])
      .filter((ex: any) => !!ex.video_url)
      .map((ex: any) => ({ id: ex.id, name: ex.title, hasVideo: true }))
  )

  // Exact title -> id for everything (so no-video exercises are reused, not duplicated)
  const titleToId = new Map<string, string>()
  // Loose key -> id, so "Dumbbell RFESS" finds "DB Rear-Foot Elev. Split Squat" (exercises with a video win)
  const keyToId = new Map<string, string>()
  const hasVideo = new Set<string>()
  for (const ex of existingExercises || []) {
    titleToId.set(ex.title.replace(/\s+/g, ' ').trim().toLowerCase(), ex.id)
    const k = exerciseKey(ex.title)
    if (k && (!keyToId.has(k) || ex.video_url)) keyToId.set(k, ex.id)
    if (ex.video_url) hasVideo.add(ex.id)
  }

  const nameToId = new Map<string, string>()
  const noVideo: string[] = []
  let createdCount = 0

   for (const [name, section] of Array.from(nameToSection.entries())) {
    const key = name.replace(/\s+/g, ' ').trim().toLowerCase()
    if (nameToId.has(key)) continue

    // 1. Try to link to a library exercise with a video
    const hit = matcher.match(name)
    if (hit) {
      nameToId.set(key, hit.id)
      if (hit.name.trim().toLowerCase() !== key) {
        console.log(`[import] "${name}" -> "${hit.name}" (${hit.how}${hit.score ? ' ' + hit.score.toFixed(2) : ''})`)
      }
      continue
    }

    // 2. No video match: reuse an existing no-video exercise with the same title
    noVideo.push(name)
    const byKey = keyToId.get(exerciseKey(name))
    const existingId = (byKey && hasVideo.has(byKey) ? byKey : undefined) ?? titleToId.get(key) ?? byKey
    if (existingId) {
      nameToId.set(key, existingId)
      continue
    }

    // 3. Otherwise create it without a video
    const { data: newEx, error: exError } = await supabase
      .from('exercises')
      .insert({ title: name, category: guessCategory(section) })
      .select('id')
      .single()

    if (exError || !newEx) {
      // Maybe it already exists (e.g. someone added it a moment ago) — use that one instead of failing
      const { data: found } = await supabase.from('exercises').select('id').ilike('title', name.trim()).limit(1).maybeSingle()
      if (found?.id) {
        nameToId.set(key, found.id)
        titleToId.set(key, found.id)
        continue
      }
      throw new Error(`Failed to create exercise "${name}": ${exError?.message}`)
    }

    nameToId.set(key, newEx.id)
    titleToId.set(key, newEx.id)
    createdCount++
  }

  // "Barbell or DB Bench": the two are swaps for each other
  const swapRows: { exercise_id: string; alternative_id: string }[] = []
  for (const [a, b] of swapPairs) {
    const ia = nameToId.get(a.trim().toLowerCase()), ib = nameToId.get(b.trim().toLowerCase())
    if (ia && ib && ia !== ib) swapRows.push({ exercise_id: ia, alternative_id: ib }, { exercise_id: ib, alternative_id: ia })
  }
  if (swapRows.length) {
    const { error: swapErr } = await supabase.from('exercise_alternatives').upsert(swapRows, { onConflict: 'exercise_id,alternative_id', ignoreDuplicates: true })
    if (swapErr) console.error(`[import] swaps: ${swapErr.message}`)
  }

  for (const name of noVideo) console.log(`[import] NO VIDEO: "${name}"`)
  console.log(`[import] With video: ${nameToId.size - noVideo.length}, no video: ${noVideo.length} (${createdCount} newly created)`)

  // Plans with real dates remember their first day, so assigning defaults to it
  const planStart = weeks.find(w => w.planStart)?.planStart ?? null
  let { data: program, error: programError } = await supabase
    .from('programs')
    .insert({ coach_id: coachId, title, description, ...(planStart ? { plan_start: planStart } : {}) })
    .select('id')
    .single()
  if (programError && planStart && /plan_start/.test(programError.message)) {
    ;({ data: program, error: programError } = await supabase.from('programs').insert({ coach_id: coachId, title, description }).select('id').single())
  }

  if (programError || !program) {
    throw new Error(`Failed to create program: ${programError?.message}`)
  }

  return { programId: program.id as string, nameToId: Object.fromEntries(nameToId) }
}

/** Step 2: save some weeks (blocks, workouts, exercises) into the program. Safe to call in chunks. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function saveWeeks(supabase: any, programId: string, weeks: ParsedWeek[], idMap: Record<string, string>): Promise<{ workouts: number; exercises: number; firstError: string | null }> {
  splitCombosInWeeks(weeks)
  const nameToId = new Map(Object.entries(idMap))
  const program = { id: programId }
  let workoutCount = 0
  let exerciseInstanceCount = 0
  let firstError: string | null = null

  for (const week of weeks) {
    if (week.days.length === 0) continue // nothing to save for this week
    const { data: block, error: blockError } = await supabase
      .from('training_blocks')
      .insert({
        program_id: program.id,
        title: `${week.phaseTitle} — Week ${week.localWeek}${week.label && /\bWK\s*[A-Z]\b/i.test(week.label) ? ` (${week.label})` : ''}`,
        week_number: week.absoluteWeek,
        order: week.absoluteWeek,
      })
      .select('id')
      .single()

    if (blockError || !block) {
      firstError ??= `week ${week.absoluteWeek}: ${blockError?.message}`
      console.error(`[import] week ${week.absoluteWeek} failed: ${blockError?.message}`)
      continue
    }

    // All of the week's workouts in one request (day_of_week = order in the week, so we can match them back up)
    const dated = week.days.some(d => d.dayOffset != null)
    const workoutRows = week.days.map((day, dayIdx) => ({
      program_id: program.id,
      block_id: block.id,
      title: (day.title || '').trim() || `Day ${dayIdx + 1}`,
      day_of_week: dayIdx + 1,
      notes: day.notes ?? null,
      warmup: day.warmup,
      ...(dated ? { day_offset: day.dayOffset ?? null } : {}),
    }))
    let { data: saved, error: workoutError } = await supabase.from('workouts').insert(workoutRows).select('id, day_of_week')
    if (workoutError && dated && /day_offset/.test(workoutError.message)) {
      // Database not updated yet: save without the dates
      ;({ data: saved, error: workoutError } = await supabase.from('workouts')
        .insert(workoutRows.map(({ day_offset: _d, ...r }: any) => r)).select('id, day_of_week')) // eslint-disable-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-explicit-any
    }
    if (workoutError || !saved) {
      console.error(`[import] workouts for week ${week.absoluteWeek} failed: ${workoutError?.message}`)
      firstError ??= `week ${week.absoluteWeek}: ${workoutError?.message}`
      continue
    }
    const idByOrder = new Map<number, string>((saved as { id: string; day_of_week: number }[]).map(r => [r.day_of_week, r.id]))
    workoutCount += saved.length

    const exerciseRows = week.days.flatMap((day, dayIdx) => {
      const workoutId = idByOrder.get(dayIdx + 1)
      if (!workoutId) return []
      return day.exercises
        .filter((ex) => nameToId.has(ex.name.trim().toLowerCase()))
        .map((ex, i) => {
          const firstSet = ex.sets[0]
          const lift = liftForExercise(ex.name)
          const refMax = lift ? week.refMaxes[lift] ?? null : null
          // Keep every set's target when they differ (e.g. pyramids)
          const varies = ex.sets.some(
            st => st.prescWt !== firstSet?.prescWt || st.prescReps !== firstSet?.prescReps
          )
          return {
            workout_id: workoutId,
            exercise_id: nameToId.get(ex.name.trim().toLowerCase()),
            sets: String(ex.sets.length),
            reps: firstSet?.prescReps ?? null,
            load: firstSet?.prescWt ?? null,
            tempo: null,
            rest: ex.rest ?? null,
            notes: ex.coachingNote,
            section: ex.section,
            max_lift: lift && refMax ? lift : null,
            ref_max: lift && refMax ? refMax : null,
            order: i + 1,
            set_targets: varies
              ? ex.sets.map(st => ({ label: st.setLabel, weight: st.prescWt, reps: st.prescReps }))
              : null,
          }
        })
    })

    for (let k = 0; k < exerciseRows.length; k += 500) {
      const part = exerciseRows.slice(k, k + 500)
      const { error: wxError } = await supabase.from('workout_exercises').insert(part)
      if (wxError) {
        console.error(`[import] exercises for week ${week.absoluteWeek} failed: ${wxError.message}`)
        firstError ??= `exercises for week ${week.absoluteWeek}: ${wxError.message}`
      } else exerciseInstanceCount += part.length
    }
  }

  return { workouts: workoutCount, exercises: exerciseInstanceCount, firstError }
}

/** Both steps at once (PDF/photo importer). Returns the program id. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function importWeeks(supabase: any, coachId: string, weeks: ParsedWeek[], title: string, description: string): Promise<string> {
  const { programId, nameToId } = await prepareImport(supabase, coachId, weeks, title, description)
  const res = await saveWeeks(supabase, programId, weeks, nameToId)
  console.log(`[import] Created ${res.workouts} workouts, ${res.exercises} exercise entries`)
  if (res.workouts === 0) {
    await supabase.from('programs').delete().eq('id', programId)
    throw new Error(res.firstError
      ? `No workouts could be saved (${res.firstError}).`
      : 'No workouts were found in that file. Check that each day has exercises listed.')
  }
  revalidatePath('/coach/programs')
  revalidatePath('/coach/exercises')
  return programId
}
