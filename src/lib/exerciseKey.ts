// A loose "same exercise?" key: "Dumbbell Rear Foot Elevated Split Squats" and "DB RFESS" give the same key.
// Used by the importer so different wordings land on the exercise already in the library.

const SUBS: [RegExp, string][] = [
  [/\bdumb ?bells?\b/g, 'db'], [/\bbar ?bells?\b/g, 'bb'], [/\bkettle ?bells?\b/g, 'kb'],
  [/\b(single|one|1)[ -]arm\b|\bsa\b/g, 'sa'], [/\b(single|one|1)[ -]leg(ged)?\b|\bsl\b/g, 'sl'],
  [/\bmedicine ball\b|\bmed ball\b|\bmb\b/g, 'mb'], [/\bromanian deadlifts?\b/g, 'rdl'],
  [/\brear[ -]?foot[ -]?elev(ated|\.)?[ -]split[ -]squats?\b|\brfess?\b|\brfe split squats?\b/g, 'rfess'],
  [/\btrap[ -]bar deadlifts?\b|\btb ?dl\b|\bhex bar deadlifts?\b/g, 'tbdl'],
  [/\bpull[ -]?ups?\b/g, 'pullup'], [/\bpush[ -]?ups?\b/g, 'pushup'], [/\bchin[ -]?ups?\b/g, 'chinup'],
  [/\bsit[ -]?ups?\b/g, 'situp'], [/\bstep[ -]?ups?\b/g, 'stepup'], [/\bstep[ -]?downs?\b/g, 'stepdown'],
  [/\bbench press(es)?\b/g, 'bench'], [/&/g, ' and '], [/\bext\b/g, 'extension'], [/\bdl\b/g, 'deadlift'],
  [/\btricep\b/g, 'triceps'], [/\bbicep\b/g, 'biceps'], [/\bw\//g, 'with '],
  [/\bhamstrings?\b/g, 'hamstring'], [/\byards?\b|\byds?\b/g, 'yd'], [/\bdegrees?\b|°/g, ' deg'],
]
// Lifts that mean the barbell version when no tool is named
const BB_DEFAULT = new Set(['back squat', 'bench', 'front squat', 'deadlift', 'incline bench', 'close grip bench', 'box squat', 'overhead press', 'hip thrust', 'good morning', 'pause squat', 'pause bench'])

export function exerciseKey(name: string): string {
  let s = name.toLowerCase().replace(/[’']/g, '')
  for (const [re, to] of SUBS) s = s.replace(re, to)
  s = s.replace(/[^a-z0-9]+/g, ' ').trim()
  s = s.split(' ').map(w => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)).join(' ')
  if (s.startsWith('bb ') && BB_DEFAULT.has(s.slice(3))) s = s.slice(3)
  // A rear-foot-elevated split squat with no tool named is the dumbbell one (Bulgarian and barbell stay separate)
  if (s === 'rfess') s = 'db rfess'
  return s
}
