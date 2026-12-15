// Extra tabs in a full-season plan workbook (e.g. the Feather River OF/IF plan):
//  - rotating in-season templates ("WK A (80%) · Jan 24 · Feb 21 …") become one week per date
//  - the CALENDAR tab puts every lift on its real date
//  - SPEED & AGILITY, PLYO & MED BALL, MOBILITY and ARM CARE tabs become workouts on the right days,
//    matched to each phase (the "P1 - …", "P4 / P5 - …" headings on those tabs)
// Workbooks without these tabs pass through unchanged.

import * as XLSX from 'xlsx'
import type { ParsedDay, ParsedExercise, ParsedWarmup, ParsedWeek } from './parseExcelProgram'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rows = any[][]

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DATE_RE = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b/gi

const txt = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v == null ? '' : String(v))
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

// ---------- dates ----------

function iso(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
function addDays(isoDate: string, n: number) {
  const t = new Date(`${isoDate}T12:00:00Z`)
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}
function dayDiff(a: string, b: string) {
  return Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000)
}
function mondayOf(isoDate: string) {
  const dow = new Date(`${isoDate}T12:00:00Z`).getUTCDay() // 0 = Sun
  return addDays(isoDate, dow === 0 ? -6 : 1 - dow)
}

/** Month/day pairs in a piece of text, in order */
function monthDays(text: string): { m: number; d: number }[] {
  const out: { m: number; d: number }[] = []
  for (const x of Array.from(text.matchAll(DATE_RE))) out.push({ m: MONTHS.indexOf(x[1].slice(0, 3).toLowerCase()), d: Number(x[2]) })
  return out
}

/** Turns "Dec 16" into a full date: the plan's first month sets the year, later months roll over */
function makeDater(startMonth: number, startYear: number) {
  return (m: number, d: number) => iso(m < startMonth ? startYear + 1 : startYear, m, d)
}

/** "Dec 16 - Dec 26, 2026" anywhere in the book tells us the year of that month */
function findYear(workbook: XLSX.WorkBook, month: number): number {
  for (const name of workbook.SheetNames) {
    const rows: Rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: null })
    for (const row of rows.slice(0, 40)) for (const c of row ?? []) {
      if (typeof c !== 'string') continue
      for (const x of Array.from(c.matchAll(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}\s*,\s*(20\d\d)\b/gi))) {
        const m = MONTHS.indexOf(x[1].slice(0, 3).toLowerCase())
        const y = Number(x[2])
        if (m === month) return y
        if (m < month) return y - 1 // e.g. "Jan 9, 2027" when the plan starts in December
        return y
      }
    }
  }
  return new Date().getFullYear()
}

// ---------- notes ----------

/** "A1  |  RPE cap 8  |  Rest 30s  |  Cue" -> { pair: 'A1', rest: '30s', note: 'RPE cap 8. Cue' } */
export function tidyNotes(raw: string): { note: string | null; rest: string | null; pair: string | null } {
  const parts = raw.split('|').map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean)
  let pair: string | null = null
  let rest: string | null = null
  const keep: string[] = []
  parts.forEach((p, i) => {
    if (i === 0 && /^[A-H]\d$/.test(p)) { pair = p; return }
    const r = p.match(/^rest\s+(.+)$/i)
    if (r && !rest) { rest = r[1]; return }
    keep.push(p)
  })
  return { note: keep.join('. ').replace(/\.\./g, '.') || null, rest, pair }
}

// ---------- rotating in-season templates ----------

/** "WK A (80%) · Jan 24 · Feb 21 · Mar 21" columns become one week per listed date, in date order */
export function expandRotations(weeks: ParsedWeek[]): ParsedWeek[] {
  const out: ParsedWeek[] = []
  let i = 0
  while (i < weeks.length) {
    const phase = weeks[i].phaseTitle
    const group: ParsedWeek[] = []
    while (i < weeks.length && weeks[i].phaseTitle === phase) group.push(weeks[i++])
    const rotating = group.length > 1 && group.every(w => /\bWK\s*[A-Z]\b/i.test(w.label ?? '') && monthDays(w.label ?? '').length > 0)
    if (!rotating) { out.push(...group); continue }
    // Order the dates: months after the first one in the group roll into the next year
    const first = monthDays(group[0].label ?? '')[0]
    const key = (md: { m: number; d: number }) => ((md.m - first.m + 12) % 12) * 100 + md.d
    const slots: { k: number; w: ParsedWeek; md: { m: number; d: number } }[] = []
    for (const w of group) for (const md of monthDays(w.label ?? '')) slots.push({ k: key(md), w, md })
    slots.sort((a, b) => a.k - b.k)
    slots.forEach((s, n) => {
      const tag = (s.w.label ?? '').match(/\bWK\s*[A-Z]\b(\s*\([^)]*\))?/i)?.[0] ?? ''
      out.push({
        ...s.w,
        localWeek: n + 1,
        label: `${tag} · ${MONTHS[s.md.m][0].toUpperCase()}${MONTHS[s.md.m].slice(1)} ${s.md.d}`.trim(),
        days: s.w.days.map(d => ({ ...d, exercises: d.exercises.map(e => ({ ...e, sets: e.sets.map(st => ({ ...st })) })) })),
      })
    })
  }
  out.forEach((w, n) => { w.absoluteWeek = n + 1 })
  return out
}

// ---------- reading the side tabs ----------

type Item = { group: string; section: string; cells: Record<string, string> }

/** Numbered rows under a "# | DRILL | …" header, with the phase heading and ▸ section they sit under */
function readTables(rows: Rows): Item[] {
  const out: Item[] = []
  let cols: Record<string, number> | null = null
  let group = ''
  let section = ''
  for (const row of rows) {
    const a = txt(row?.[0])
    if (a === '#') {
      cols = {}
      row.forEach((c: unknown, k: number) => { const h = txt(c).toUpperCase(); if (h) cols![h] = k })
      if (!Object.keys(cols).some(h => /^(DRILL|EXERCISE)$/.test(h))) cols = null
      continue
    }
    if (typeof row?.[0] === 'number' || /^\d+(\.0)?$/.test(a)) {
      if (!cols) continue
      const cells: Record<string, string> = {}
      for (const [h, k] of Object.entries(cols)) cells[h] = txt(row[k])
      if (cells.DRILL || cells.EXERCISE) out.push({ group, section, cells })
      continue
    }
    if (a.startsWith('▸')) { section = a.replace('▸', '').trim(); continue }
    if (a && !a.startsWith('•') && !/^\d+\.\s/.test(a) && !a.startsWith('⬆')) {
      // A new table title or phase heading
      if (!cols || /^(★\s*)?(P\d|PRE-|POST-|FOREARM|DAILY)/i.test(a.replace(/^★\s*/, '')) || a.startsWith('★')) {
        group = a
        section = ''
      }
    }
  }
  return out
}

/** Which phases a heading covers: "P1 - WINTER" -> [1], "P4 / P5 - IN-SEASON" -> [4, 5] */
function phasesOf(group: string): number[] {
  const m = group.match(/^★?\s*P(\d)(?:\s*\/\s*P(\d))?/i)
  return m ? [Number(m[1]), ...(m[2] ? [Number(m[2])] : [])] : []
}

/** "6 x 10-15 yd" -> 6 sets of "10-15 yd"; "5 reps" -> 5 sets of 1; "8 / side" -> 1 set */
function volume(v: string): { sets: number; reps: string; note: string | null } {
  const s = v.trim()
  let m = s.match(/^(\d+)\s*x\s*\((.+)\)$/i)
  if (m) return { sets: +m[1], reps: m[2], note: null }
  m = s.match(/^(\d+)\s*\/\s*side\s*x\s*(.+)$/i)
  if (m) return { sets: +m[1], reps: `${m[2]} / side`, note: null }
  m = s.match(/^(\d+)\s*-\s*(\d+)\s*x\s*(.+)$/i)
  if (m) return { sets: +m[2], reps: m[3], note: `${m[1]}-${m[2]} sets` }
  m = s.match(/^(\d+)\s*x\s*(.+)$/i)
  if (m) return { sets: +m[1], reps: m[2], note: null }
  m = s.match(/^(\d+)\s*reps?$/i)
  if (m) return { sets: +m[1], reps: '1', note: null }
  return { sets: 1, reps: s || '1', note: null }
}

function toExercise(it: Item, section: string): ParsedExercise {
  const c = it.cells
  const name = c.DRILL || c.EXERCISE
  const vol = volume(c.VOLUME || c['SETS X REPS'] || c.DOSE || '1')
  const notes: string[] = []
  let load: string | null = c.INTENSITY || null
  const contacts = c['CONTACTS / MB WT']
  if (contacts) { if (/lb|kg/i.test(contacts)) load = contacts; else notes.push(`Contacts: ${contacts}`) }
  const school = c['SCHOOL-EQUIPMENT VERSION']
  const ideal = c['IDEAL (PLYO BALLS / J-BANDS)']
  if (school && school !== '-' && !/^same$/i.test(school)) load = school
  if (ideal && ideal !== '-') notes.push(`Ideal: ${ideal}`)
  if (vol.note) notes.push(vol.note)
  const cue = c['COACHING CUE'] || c.CUE
  if (cue) notes.push(cue)
  const sets = Array.from({ length: Math.max(1, Math.min(vol.sets, 20)) }, (_, k) => ({ setLabel: `Set ${k + 1}`, prescWt: load, prescReps: vol.reps }))
  return { name, section, coachingNote: notes.join('. ').replace(/\.\./g, '.') || null, rest: c.REST || null, sets }
}

function sheetRows(workbook: XLSX.WorkBook, re: RegExp): Rows | null {
  const name = workbook.SheetNames.find(n => re.test(n))
  return name ? XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: null }) : null
}

/** The sprint warm-up protocol on the SPEED tab, as a warm-up checklist */
function sprintWarmup(rows: Rows): ParsedWarmup | null {
  const items: string[] = []
  let title = ''
  let stage = ''
  let on = false
  for (const row of rows) {
    const a = txt(row?.[0])
    if (/SPRINT WARM-UP PROTOCOL/i.test(a)) { on = true; title = 'Sprint warm-up'; continue }
    if (!on) continue
    if (a === '#') break
    if (/^▸\s*WARM-UP RULES/i.test(a)) { stage = ''; continue }
    const st = a.match(/^▸\s*\d+\.\s*(.+)$/)
    if (st) { stage = st[1].split(/\s+[—–-]\s+/)[0]; continue }
    if (/^▸/.test(a)) { stage = a.replace('▸', '').replace(/^★\s*/, '').trim(); continue }
    if (a.startsWith('•') && stage) items.push(`${cap(stage.toLowerCase())}: ${a.replace('•', '').trim()}`)
    else if (/^OF \/ IF/i.test(a)) items.push(a)
  }
  return items.length ? { title, items } : null
}

// ---------- the calendar ----------

type CalDay = { week: number; date: string; lift: string; other: string; team: string }

function readCalendar(rows: Rows, dater: (m: number, d: number) => string): CalDay[] {
  const out: CalDay[] = []
  let cols: Record<string, number> | null = null
  for (const row of rows) {
    if (!cols) {
      const heads = (row ?? []).map((c: unknown) => txt(c).toUpperCase())
      if (heads.includes('DATE') && (heads.includes('WK') || heads.includes('WEEK'))) {
        cols = {}
        heads.forEach((h: string, k: number) => { if (h) cols![h] = k })
      }
      continue
    }
    const wk = Number(row?.[cols.WK ?? cols.WEEK])
    const md = monthDays(txt(row?.[cols.DATE]))[0]
    if (!wk || !md) continue
    const liftCol = Object.keys(cols).find(h => /^LIFT/.test(h))
    const otherCol = Object.keys(cols).find(h => /SPEED|CONDITION/.test(h))
    const teamCol = Object.keys(cols).find(h => /TEAM/.test(h))
    out.push({
      week: wk,
      date: dater(md.m, md.d),
      lift: liftCol ? txt(row[cols[liftCol]]) : '',
      other: otherCol ? txt(row[cols[otherCol]]) : '',
      team: teamCol ? txt(row[cols[teamCol]]) : '',
    })
  }
  return out
}

/** "DAY 1 — LOWER …" / "DAY A ★ retest" / "OPTIONAL DAY 3 — …" -> "DAY 1" / "DAY A" / "OPTIONAL DAY 3" */
function dayKey(title: string): string {
  const m = title.toUpperCase().match(/^(OPTIONAL\s+)?(DAY\s*(\d+|[A-Z])\b|LIFT\s*\d+)/)
  return m ? `${m[1] ? 'OPTIONAL ' : ''}${m[2].replace(/\s+/g, ' ')}` : ''
}

// ---------- contrast pairs ----------

/** A jump done 20 s after each heavy set is grouped with that lift ("Complex C — Back Squat + Box Jump") */
function groupContrasts(day: ParsedDay) {
  const used = new Set<string>()
  for (const e of day.exercises) {
    const m = e.name.match(/^([A-H])\d/) ?? (e.section ?? '').match(/(?:SUPERSET|COMPLEX|CIRCUIT)\s+([A-Z])\b/i)
    if (m) used.add(m[1].toUpperCase())
  }
  const nextLetter = () => { for (const l of 'ABCDEFGH') if (!used.has(l)) { used.add(l); return l } return 'Z' }
  for (let i = 1; i < day.exercises.length; i++) {
    const e = day.exercises[i]
    const prev = day.exercises[i - 1]
    // Only "jump 20 sec after each squat set" style contrasts, not whole French-contrast blocks
    const bySection = /CONTRAST.*after each/i.test(e.section ?? '') && !/CONTRAST/i.test(prev.section ?? '')
    const byNote = /^contrast\b.*after each/i.test(e.coachingNote ?? '') && e.section === prev.section && !/^Complex /.test(prev.section ?? '')
    if (!bySection && !byNote) continue
    const how = ((e.section ?? '').match(/[—–-]\s*(\d+\s*sec[^·]*)$/i)?.[1] ?? (e.coachingNote ?? '').match(/^contrast:?\s*([^.|]+)/i)?.[1] ?? '').trim()
    const short = (n: string) => n.replace(/^[A-H]\d\s+/, '').replace(/\s*\(.*\)\s*$/, '')
    const label = `Complex ${nextLetter()} — ${short(prev.name)} + ${short(e.name)}${how ? ` (jump ${how.replace(/^jump\s+/i, '')})` : ''}`
    prev.section = label
    e.section = label
  }
}

// ---------- putting it together ----------

function phaseNum(phaseTitle: string): number | null {
  const m = phaseTitle.match(/^P(\d)\b/i) ?? phaseTitle.match(/^PHASE\s*(\d)/i)
  return m ? Number(m[1]) : null
}

export function applyPlanExtras(workbook: XLSX.WorkBook, weeks: ParsedWeek[]): ParsedWeek[] {
  weeks.forEach(w => w.days.forEach(groupContrasts))

  const calRows = sheetRows(workbook, /^CALENDAR$/i)
  if (!calRows || weeks.length === 0) return weeks

  // Plan start and year
  let firstMd: { m: number; d: number } | null = null
  for (const row of calRows) { for (const c of row ?? []) { const md = typeof c === 'string' ? monthDays(c)[0] : undefined; if (md && /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)/i.test(txt(c))) { firstMd = md; break } } if (firstMd) break }
  if (!firstMd) return weeks
  const year = findYear(workbook, firstMd.m)
  const dater = makeDater(firstMd.m, year)
  const cal = readCalendar(calRows, dater)
  if (cal.length === 0) return weeks
  const planStart = cal[0].date
  const monday1 = mondayOf(planStart)
  const mondayOfWeek = (wn: number) => addDays(monday1, (wn - 1) * 7)
  const offsetOf = (wn: number, date: string) => dayDiff(date, mondayOfWeek(wn))

  // Max reference for Back Squat (MAXES tab) so loads follow each athlete's own max
  const maxRows = sheetRows(workbook, /^MAXES$/i)
  if (maxRows) {
    const head = maxRows.find(r => (r ?? []).some((c: unknown) => /WORKING 1RM/i.test(txt(c))))
    const col = head ? head.findIndex((c: unknown) => /WORKING 1RM/i.test(txt(c))) : -1
    const sq = col >= 0 ? maxRows.find(r => /^back squat$/i.test(txt(r?.[1]))) : null
    const v = sq ? Number(sq[col]) : NaN
    if (isFinite(v) && v > 0) weeks.forEach(w => { if (!w.refMaxes.squat) w.refMaxes = { ...w.refMaxes, squat: v } })
  }

  // Side tabs
  const speedRows = sheetRows(workbook, /SPEED/i)
  const speed = speedRows ? readTables(speedRows) : []
  const warm = speedRows ? sprintWarmup(speedRows) : null
  const plyoRows = sheetRows(workbook, /PLYO|MED ?BALL/i)
  const plyo = plyoRows ? readTables(plyoRows) : []
  const mobRows = sheetRows(workbook, /MOBILITY/i)
  const mob = mobRows ? readTables(mobRows) : []
  const armRows = sheetRows(workbook, /ARM CARE/i)
  const arm = armRows ? readTables(armRows) : []

  const sessions = (items: Item[], phase: number) => {
    const m = new Map<string, Item[]>()
    for (const it of items) if (phasesOf(it.group).includes(phase) && it.section) m.set(it.section, [...(m.get(it.section) ?? []), it])
    return m
  }
  const speedDay = (phase: number, pick: (name: string) => boolean, note: string | null): ParsedDay | null => {
    for (const [name, items] of Array.from(sessions(speed, phase))) {
      if (!pick(name.toUpperCase())) continue
      const nice = name.replace(/\s+-\s+/, ' — ')
        .replace(/^SPEED DAY/i, 'Speed Day').replace(/^SPEED ([A-Z])\b/i, 'Speed $1')
      return {
        title: /^speed/i.test(nice) ? nice : /^primer/i.test(nice) ? `Speed Primer${nice.slice(6)}` : `Speed — ${cap(nice.toLowerCase())}`,
        warmup: warm,
        exercises: items.map(it => toExercise(it, name)),
        notes: note,
      }
    }
    return null
  }
  const bySection = (items: Item[], re: RegExp) => items.filter(it => re.test(it.section))
  const dailyMob: ParsedExercise[] = [
    ...bySection(mob, /DAILY 10/i).map(it => toExercise(it, 'DAILY 10')),
    ...bySection(mob, /OF \/ IF|POSITION/i).map(it => toExercise(it, it.section)),
  ]
  const postGame = bySection(mob, /POST-GAME|RECOVERY/i).map(it => toExercise(it, it.section))
  const armDay: ParsedExercise[] = [
    ...arm.filter(it => /PRE-THROW/i.test(it.group)).map(it => toExercise(it, 'PRE-THROW ROUTINE (before throwing)')),
    ...arm.filter(it => /POST-THROW/i.test(it.group)).map(it => toExercise(it, 'POST-THROW RECOVERY (within 30 min)')),
  ]
  const mobilityDay = (note: string | null): ParsedDay | null =>
    dailyMob.length ? { title: 'Daily Mobility — Daily 10 + OF / IF Block', warmup: null, exercises: dailyMob.map(e => ({ ...e })), notes: note } : null
  const armCareDay = (): ParsedDay | null =>
    armDay.length ? { title: 'Arm Care — Pre-Throw + Post-Throw', warmup: null, exercises: armDay.map(e => ({ ...e })), notes: null } : null
  const postGameDay = (note: string | null): ParsedDay | null =>
    postGame.length ? { title: 'Post-Game Recovery', warmup: null, exercises: postGame.map(e => ({ ...e })), notes: note } : null
  const plyoFor = (phase: number) =>
    plyo.filter(it => phasesOf(it.group).includes(phase)).map(it => toExercise(it, `PLYO & MED BALL — ${it.section}`))

  // Where each lift falls in the calendar weeks, to reuse for later weeks of the same phase
  const lastOffset = new Map<string, number>()
  const calWeeks = new Set(cal.map(c => c.week))
  const join = (...xs: (string | null | undefined)[]) => xs.filter(x => x && x !== '-').join(' · ') || null

  for (const week of weeks) {
    const phase = phaseNum(week.phaseTitle) ?? 0
    week.planStart = planStart
    const lifts = week.days
    const extra: ParsedDay[] = []
    const place = (d: ParsedDay | null, off: number) => { if (d) { d.dayOffset = off; extra.push(d) } }

    if (calWeeks.has(week.absoluteWeek)) {
      const days = cal.filter(c => c.week === week.absoluteWeek)
      let primer = 0
      for (const c of days) {
        const off = offsetOf(week.absoluteWeek, c.date)
        const liftKey = dayKey(c.lift)
        const lift = liftKey ? lifts.find(d => dayKey(d.title) === liftKey) : undefined
        const isGame = /^GAME/i.test(c.lift)
        const speedText = c.other.match(/speed day\s*(\d)/i)
        const isPrimer = /primer/i.test(c.other)

        place(mobilityDay(!lift && !isGame ? join(c.other, c.team) : null), off)
        if (/(?<!no )practice|game/i.test(`${c.team} ${c.lift}`)) place(armCareDay(), off)
        if (speedText) {
          const n = speedText[1]
          place(speedDay(phase, s => new RegExp(`SPEED DAY ${n}\\b`).test(s), c.other), off)
        } else if (isPrimer) {
          primer++
          const pre = /pre-game/i.test(c.other)
          place(speedDay(pre ? 5 : phase, s => pre ? /PRE-GAME/.test(s)
            : phase === 2 ? new RegExp(`SPEED DAY ${primer}\\b`).test(s)
            : phase === 3 ? new RegExp(`SPEED ${primer === 1 ? 'A' : 'B'}\\b`).test(s)
            : /PRIMER|PRE-GAME/.test(s), c.other), off)
        }
        if (lift) {
          lift.dayOffset = off
          lift.notes = join(lift.notes, speedText || isPrimer ? null : c.other, c.team)
          lastOffset.set(`${phase}:${liftKey}`, off)
          lastOffset.set(`*:${liftKey}`, off)
          // "Lift + Medball/Jumps": the PLYO & MED BALL tab's work for this phase goes before the main lift
          if (/med ?ball|jumps/i.test(c.team) && phase <= 2) lift.exercises.unshift(...plyoFor(phase))
        }
        if (isGame) place(postGameDay(join(c.other, c.team)), off)
      }
    } else {
      // Weeks past the calendar: same days as the last calendar week, a speed primer Tue + Thu,
      // and the daily routines every day
      for (const d of lifts) {
        const k = dayKey(d.title)
        const off = lastOffset.get(`${phase}:${k}`) ?? lastOffset.get(`*:${k}`)
        if (off != null) d.dayOffset = off
      }
      for (let off = -1; off <= 5; off++) {
        place(mobilityDay(null), off)
        place(armCareDay(), off)
      }
      const primerPick = (s: string) => /PRIMER|PRE-GAME/.test(s)
      place(speedDay(phase, primerPick, 'Speed primer at the start of practice'), 1)
      place(speedDay(phase, primerPick, 'Speed primer at the start of practice'), 3)
      if (phase === 4) place(speedDay(phase, s => /OFF|LOW DAY/.test(s), 'Optional - flush after a series'), 2)
    }

    // Order inside each day: mobility, arm care, speed, lift, post-game
    const rank = (d: ParsedDay) => /^Daily Mobility/.test(d.title) ? 0 : /^Arm Care/.test(d.title) ? 1 : /^Speed/.test(d.title) ? 2 : /^Post-Game/.test(d.title) ? 4 : 3
    const all = [...lifts, ...extra]
    // Lifts with no date yet keep their order after the dated days
    all.sort((a, b) => ((a.dayOffset ?? 99) - (b.dayOffset ?? 99)) || (rank(a) - rank(b)))
    week.days = all
  }
  return weeks
}
