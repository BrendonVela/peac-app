import { scaleLoad, liftForExercise, type LiftKey } from './maxes'

export type AthleteMaxes = Partial<Record<LiftKey, number>>

// Per-set targets for a workout exercise.
// Uses set_targets when the program has different targets per set,
// otherwise repeats the exercise's load/reps for each set.

export interface SetTarget {
  label: string
  weight: string | null
  reps: string | null
}

/** "8" -> "8 reps", but "8 reps" or "20yd" stays as-is */
export function formatReps(reps: string | null | undefined): string | null {
  if (reps == null || String(reps).trim() === '') return null
  const r = String(reps).trim()
  return /^\d+$/.test(r) ? `${r} reps` : r
}

/**
 * How much to scale this exercise's weights for an athlete:
 * athlete's max / the max the program was written for. 1 = unchanged.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function maxRatio(wx: any, maxes?: AthleteMaxes | null): number {
  const lift = wx?.max_lift as LiftKey | null
  const ref = Number(wx?.ref_max)
  const mine = lift && maxes ? maxes[lift] : undefined
  if (!lift || !ref || !mine) return 1
  return mine / ref
}

/** "75%" with a linked lift -> "215 lb (75%)" from the athlete's max */
function resolvePercent(load: string | null, lift: LiftKey | null, maxes?: AthleteMaxes | null): string | null {
  if (!load || !lift || !maxes?.[lift]) return null
  const m = String(load).match(/^\s*(\d+(?:\.\d+)?)\s*%/)
  if (!m) return null
  const pct = Number(m[1])
  const perDb = lift === 'db_bench'
  const base = perDb ? maxes[lift]! / 2 : maxes[lift]!
  const w = Math.max(5, Math.round((base * pct) / 100 / 5) * 5)
  return `${w} lb${perDb ? '/DB' : ''} (${pct}%)`
}

/** "0", "0 lb", "0lbs" mean no weight was written */
const isZero = (w: string | null) => !!w && /^\s*0+(\.0+)?\s*(lbs?|kg)?\s*$/i.test(w)

/**
 * Per-set targets. swapTitle = the exercise the athlete swapped to, if any: then
 * a % load uses the max for the lift they're actually doing, a fixed weight is converted
 * between their two maxes, and when that can't be worked out no weight is shown (a squat
 * weight means nothing for a trap bar deadlift).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildSetTargets(wx: any, maxes?: AthleteMaxes | null, swapTitle?: string | null): SetTarget[] {
  const ratio = maxRatio(wx, maxes)
  const lift = (wx?.max_lift as LiftKey | null) ?? liftForExercise(wx?.exercises?.title ?? '') ?? null
  const swapLift = swapTitle ? liftForExercise(swapTitle) : null
  const weightFor = (raw: string | null) => {
    const load = isZero(raw) ? null : raw
    if (!load) return null
    if (!swapTitle) return resolvePercent(load, lift, maxes) ?? scaleLoad(load, ratio)
    // Swapped: % of the max for what they're doing
    const pct = resolvePercent(load, swapLift, maxes)
    if (pct) return pct
    // Fixed weight: convert from the original lift's max to the swapped lift's max
    const from = lift ? maxes?.[lift] : undefined
    const to = swapLift ? maxes?.[swapLift] : undefined
    if (from && to && /\d/.test(load) && /lb/i.test(scaleLoad(load, ratio) ?? '')) return scaleLoad(scaleLoad(load, ratio), to / from)
    // Weights that aren't numbers (e.g. "moderate", "BW") still apply
    return /\d/.test(load) ? null : load
  }
  if (Array.isArray(wx?.set_targets) && wx.set_targets.length > 0) {
    return wx.set_targets.map((t: any, i: number) => ({
      label: t?.label || `Set ${i + 1}`,
      weight: weightFor(t?.weight ?? null),
      reps: formatReps(t?.reps),
    }))
  }
  const n = Math.min(20, Math.max(1, parseInt(String(wx?.sets ?? '1'), 10) || 1))
  const weight = weightFor(wx?.load ?? null)
  return Array.from({ length: n }, (_, i) => ({
    label: `Set ${i + 1}`,
    weight,
    reps: formatReps(wx?.reps),
  }))
}

/** True when every set has the same target */
export function targetsAreUniform(targets: SetTarget[]): boolean {
  return targets.every(t => t.weight === targets[0]?.weight && t.reps === targets[0]?.reps)
}
