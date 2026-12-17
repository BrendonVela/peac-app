// Main-lift history from logged sets: estimated max per workout, best sets and PRs.

import { toLocalISO } from './schedule'
import { fetchAll } from './fetchAll'
import { LIFTS, liftForExercise, type LiftKey } from './maxes'

export interface LiftPoint {
  date: string            // YYYY-MM-DD
  e1rm: number            // best estimated 1-rep max that day
  weight: number          // weight of that best set
  reps: number
}

export interface LiftSummary {
  lift: LiftKey
  label: string
  perDumbbell: boolean
  points: LiftPoint[]
  best: LiftPoint | null      // highest estimated max ever
  heaviest: LiftPoint | null  // heaviest single set ever
  latest: LiftPoint | null
  newPR: boolean              // latest workout set the best estimated max
  savedMax: number | null     // the max the coach entered (per DB for bench)
}

/** Epley estimate; reps capped at 12 because estimates get unreliable past that */
/** Which main lift a logged exercise counts toward. A swap counts only for what was actually done
 *  (Back Squat swapped to Trap Bar DL counts for Trap Bar DL, never for Back Squat). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function liftOfResult(r: any): LiftKey | null {
  if (r?.swapped_exercise_id) {
    const sw = Array.isArray(r.swapped) ? r.swapped[0] : r.swapped
    return sw?.title ? liftForExercise(sw.title) : null
  }
  const wx = r?.workout_exercises
  return (wx?.max_lift as LiftKey) ?? liftForExercise(wx?.exercises?.title ?? '')
}

export function estimateMax(weight: number, reps: number): number {
  if (reps <= 1) return weight
  return Math.round(weight * (1 + Math.min(reps, 12) / 30))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function getLiftHistory(supabase: any, athleteId: string): Promise<LiftSummary[]> {
  const [{ data: results }, { data: maxRows }] = await Promise.all([
    fetchAll<any>((from, to) =>
      supabase
        .from('workout_results')
        .select('workout_id, set_logs, weight_used, reps_completed, logged_at, swapped_exercise_id, swapped:exercises!workout_results_swapped_exercise_id_fkey(title), workout_exercises(max_lift, exercises(title))')
        .eq('athlete_id', athleteId)
        .order('logged_at', { ascending: true })
        .range(from, to), 1000, 10000),
    supabase.from('athlete_maxes').select('lift, value').eq('athlete_id', athleteId),
  ])

  const saved = new Map<string, number>()
  ;(maxRows ?? []).forEach((m: any) => saved.set(m.lift, Number(m.value)))

  // lift -> workout -> best point in that workout
  const byLift = new Map<LiftKey, Map<string, LiftPoint & { at: string }>>()

  for (const r of (results ?? []) as any[]) {
    const lift = liftOfResult(r)
    if (!lift) continue

    let sets: { weight: number; reps: number }[] = []
    if (Array.isArray(r.set_logs)) {
      sets = r.set_logs
        .filter((l: any) => l && l.weight != null && l.reps != null && Number(l.weight) > 0 && Number(l.reps) > 0)
        .map((l: any) => ({ weight: Number(l.weight), reps: Number(l.reps) }))
    }
    if (sets.length === 0 && r.weight_used != null && r.reps_completed != null && r.weight_used > 0 && r.reps_completed > 0) {
      sets = [{ weight: Number(r.weight_used), reps: Number(r.reps_completed) }]
    }
    if (sets.length === 0) continue

    const date = toLocalISO(r.logged_at)
    const key = String(r.workout_id ?? date)
    const workoutMap = byLift.get(lift) ?? new Map<string, LiftPoint & { at: string }>()
    for (const s of sets) {
      const e = estimateMax(s.weight, s.reps)
      const prev = workoutMap.get(key)
      if (!prev || e > prev.e1rm || (e === prev.e1rm && s.weight > prev.weight)) {
        workoutMap.set(key, { date, at: r.logged_at, e1rm: e, weight: s.weight, reps: s.reps })
      }
    }
    byLift.set(lift, workoutMap)
  }

  return LIFTS.map(({ key, label }) => {
    const points: LiftPoint[] = Array.from(byLift.get(key)?.values() ?? [])
      .sort((a, b) => a.at.localeCompare(b.at))
      .map(({ at, ...p }) => p)
    const best = points.reduce<LiftPoint | null>((m, p) => (!m || p.e1rm > m.e1rm ? p : m), null)
    const heaviest = points.reduce<LiftPoint | null>((m, p) => (!m || p.weight > m.weight ? p : m), null)
    const latest = points[points.length - 1] ?? null
    const priorBest = points.slice(0, -1).reduce((m, p) => Math.max(m, p.e1rm), 0)
    const perDumbbell = key === 'db_bench'
    const savedRaw = saved.get(key) ?? null
    return {
      lift: key,
      label,
      perDumbbell,
      points,
      best,
      heaviest,
      latest,
      newPR: points.length > 1 && !!latest && latest.e1rm > priorBest,
      savedMax: savedRaw == null ? null : perDumbbell ? Math.round(savedRaw / 2) : savedRaw,
    }
  })
}
