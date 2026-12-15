// Reads a laid-out PDF form (labels on the left, answer boxes, ☐ check boxes, units, tables)
// into PEAC questions, keeping its sections. Uses where things sit on the page and font sizes,
// so "Age *  yrs   School" becomes two questions instead of one run-together line.
// Returns null when the PDF doesn't look like this kind of form, so the plain-text reader is used.

import type { Question, SubField } from './forms'
import type { FormDraft } from './formParse'

type Q = Omit<Question, 'id'> & { _row?: string }
type It = { s: string; x: number; x1: number; y: number; size: number; bold: boolean; page: number }
type Cell = { x0: number; x1: number; y0: number; y1: number; page: number }

const BOX = '☐'
const PAGE_GAP = 10000

// ---------- reading the PDF ----------

function mul(a: number[], b: number[]): number[] {
  return [
    a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5],
  ]
}

async function readLayout(data: Uint8Array): Promise<{ items: It[]; cells: Cell[] }> {
  const { getDocumentProxy, getResolvedPDFJS } = await import('unpdf')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfjs: any = await getResolvedPDFJS()
  const OPS = pdfjs.OPS
  const pdf = await getDocumentProxy(data)
  const items: It[] = []
  const cells: Cell[] = []
  for (let p = 1; p <= Math.min(pdf.numPages, 20); p++) {
    const page = await pdf.getPage(p)
    const H = page.view[3]
    const off = (p - 1) * PAGE_GAP
    const ops = await page.getOperatorList()

    // Light grey filled boxes = the label cells of the form's table
    try {
      let ctm = [1, 0, 0, 1, 0, 0]
      const stack: number[][] = []
      let fill = [0, 0, 0]
      let pending: number[][] = []
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i]
        const args = ops.argsArray[i]
        if (fn === OPS.save) stack.push(ctm)
        else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0]
        else if (fn === OPS.transform) ctm = mul(args as number[], ctm)
        else if (fn === OPS.setFillRGBColor) fill = [Number(args[0]), Number(args[1]), Number(args[2])]
        else if (fn === OPS.constructPath) {
          pending = []
          const sub = args?.[0], co = args?.[1]
          if (Array.isArray(sub) && co && typeof co.length === 'number') {
            let k = 0
            for (const op of sub) {
              if (op === OPS.rectangle) { pending.push([co[k], co[k + 1], co[k + 2], co[k + 3]]); k += 4 }
              else if (op === OPS.moveTo || op === OPS.lineTo) k += 2
              else if (op === OPS.curveTo) k += 6
              else if (op === OPS.curveTo2 || op === OPS.curveTo3) k += 4
            }
          }
        } else if (fn === OPS.fill || fn === OPS.eoFill) {
          const grey = fill[0] === fill[1] && fill[1] === fill[2] && fill[0] >= 225 && fill[0] <= 250
          if (grey) for (const [x, y, w, h] of pending) {
            const xs = [[x, y], [x + w, y + h]].map(([a, b]) => [ctm[0] * a + ctm[2] * b + ctm[4], ctm[1] * a + ctm[3] * b + ctm[5]])
            const x0 = Math.min(xs[0][0], xs[1][0]), x1 = Math.max(xs[0][0], xs[1][0])
            const y0 = H - Math.max(xs[0][1], xs[1][1]), y1 = H - Math.min(xs[0][1], xs[1][1])
            if (x1 - x0 < 320 && y1 - y0 < 80) cells.push({ x0, x1, y0: y0 + off, y1: y1 + off, page: p })
          }
          pending = []
        }
      }
    } catch { /* no boxes: still works, just without sub-headings */ }

    const tc = await page.getTextContent()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const it of tc.items as any[]) {
      if (typeof it.str !== 'string' || !it.str.trim() || !it.transform) continue
      let bold = false
      try { bold = /bold|black|heavy|semibold/i.test(String(page.commonObjs.get(it.fontName)?.name ?? '')) } catch { /* font not loaded */ }
      const size = Math.abs(it.transform[3]) || Math.abs(it.transform[0])
      items.push({ s: it.str, x: it.transform[4], x1: it.transform[4] + (it.width || 0), y: H - it.transform[5] + off, size: Math.round(size * 10) / 10, bold, page: p })
    }
  }
  return { items, cells }
}

// ---------- tidying the text pieces ----------

/** Join pieces on the same line that touch, and split "☐ Baseball" into a box + text */
function segments(raw: It[]): It[] {
  const sorted = [...raw].sort((a, b) => a.y - b.y || a.x - b.x)
  const out: It[] = []
  for (const it of sorted) {
    const prev = out[out.length - 1]
    if (prev && Math.abs(prev.y - it.y) < 1.5 && it.x - prev.x1 < 6 && prev.size === it.size && prev.bold === it.bold && !it.s.trim().startsWith(BOX) && prev.s.trim() !== BOX) {
      prev.s = `${prev.s}${it.x - prev.x1 > 1 && !prev.s.endsWith(' ') && !it.s.startsWith(' ') ? ' ' : ''}${it.s}`
      prev.x1 = it.x1
    } else out.push({ ...it })
  }
  const res: It[] = []
  for (const it of out) {
    const t = it.s.replace(/\s+/g, ' ').trim()
    if (t.startsWith(BOX) && t.length > 1) {
      res.push({ ...it, s: BOX, x1: it.x + it.size * 0.8 })
      res.push({ ...it, s: t.slice(1).trim(), x: it.x + it.size * 1.2, bold: false })
    } else res.push({ ...it, s: t })
  }
  return res
}

const isUnitText = (s: string) =>
  /^(yrs?|years?|lbs?|kg|sec|secs|s|mph|reps|\/wk|per week|in|ft|cm|min|min\s*:\s*sec|y\s*\/\s*n|%)$/i.test(s.trim()) || /^[_\s/]+$/.test(s.trim())

// ---------- building the questions ----------

export async function parsePdfFormLayout(data: Uint8Array): Promise<FormDraft | null> {
  const { items: raw, cells } = await readLayout(data)
  if (raw.length < 20) return null
  const items = segments(raw)

  // Body text size: the most common size
  const sizes = new Map<number, number>()
  items.forEach(i => sizes.set(i.size, (sizes.get(i.size) ?? 0) + i.s.length))
  const body = Array.from(sizes.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 9
  const labelXs = items.filter(i => i.bold && Math.abs(i.size - body) < 0.6).map(i => Math.round(i.x))
  if (labelXs.length < 8) return null // not a laid-out form with bold labels
  const leftX = Math.min(...labelXs.filter(x => labelXs.filter(y => Math.abs(y - x) < 3).length >= 3))
  if (!isFinite(leftX)) return null

  const footer = (i: It) => /\bpage \d+\s*$/i.test(i.s) || /^return this form/i.test(i.s)
  const inCell = (i: It) => cells.some(c => i.page === c.page && i.x >= c.x0 - 2 && i.x <= c.x1 && i.y >= c.y0 - 2 && i.y <= c.y1 + 4)

  // Kinds
  type Kind = 'title' | 'secnum' | 'section' | 'help' | 'box' | 'option' | 'unit' | 'label' | 'cell' | 'skip' | 'intro'
  const kind = new Map<It, Kind>()
  let firstSectionY = Infinity
  for (const i of items) {
    if (footer(i)) { kind.set(i, 'skip'); continue }
    if (i.size >= body * 1.9) { kind.set(i, 'title'); continue }
    if (i.bold && i.size >= body * 1.3) {
      kind.set(i, /^\d{1,2}$/.test(i.s) ? 'secnum' : 'section')
      firstSectionY = Math.min(firstSectionY, i.y)
      continue
    }
    if (i.s === BOX) { kind.set(i, 'box'); continue }
  }
  const boxes = items.filter(i => kind.get(i) === 'box')
  const titleY = Math.min(...items.filter(i => kind.get(i) === 'title').map(i => i.y), Infinity)
  for (const i of items) {
    if (kind.has(i)) continue
    if (i.y < titleY) { kind.set(i, 'skip'); continue } // brand line above the title
    if (i.y < firstSectionY && !i.bold) { kind.set(i, 'intro'); continue }
    // Option text sits just right of a ☐
    if (!i.bold && boxes.some(b => b.page === i.page && Math.abs(b.y - i.y) < 6 && i.x - b.x > 0 && i.x - b.x < 22)) { kind.set(i, 'option'); continue }
    if (!i.bold && i.x < leftX - 2) { kind.set(i, 'help'); continue }
    if (!i.bold && i.size < body - 0.4 && isUnitText(i.s)) { kind.set(i, 'unit'); continue }
    if (!i.bold && /^[_\s/]{6,}$/.test(i.s)) { kind.set(i, 'unit'); continue }
    kind.set(i, i.bold ? 'label' : 'cell')
  }

  const of = (k: Kind) => items.filter(i => kind.get(i) === k)

  // ---------- tables: a row of 3+ small bold headings ----------
  const used = new Set<It>()
  const tables: { y: number; qs: Q[] }[] = []
  const labelRows = groupRows(of('label'), 2)
  for (const row of labelRows) {
    if (row.length < 3 || !row.every(i => i.size < body)) continue
    const heads = row.sort((a, b) => a.x - b.x)
    heads.forEach(h => used.add(h))
    const colOf = (x: number) => { let c = 0; heads.forEach((h, k) => { if (x >= h.x - 15) c = k }); return c }
    // Body rows until a gap of more than ~30pt
    const below = items.filter(i => i.page === heads[0].page && i.y > heads[0].y + 4 && !used.has(i) && ['label', 'cell', 'box', 'option', 'unit'].includes(kind.get(i)!))
      .sort((a, b) => a.y - b.y)
    const bodyRows: It[][] = []
    let lastY = heads[0].y
    for (const r of groupRows(below, 5)) {
      if (r[0].y - lastY > 30) break
      bodyRows.push(r)
      lastY = r[0].y
    }
    const qs: Q[] = []
    let blankRows = 0
    let repeatFields: SubField[] | null = null
    for (const r of bodyRows) {
      r.forEach(i => used.add(i))
      const first = r.find(i => colOf(i.x) === 0 && kind.get(i) !== 'box' && kind.get(i) !== 'option')
      const fields: SubField[] = []
      heads.forEach((h, c) => {
        if (c === 0 && first) return
        const inCol = r.filter(i => colOf(i.x) === c && i !== first)
        const text = inCol.filter(i => kind.get(i) === 'cell' || kind.get(i) === 'label').map(i => i.s).join(' ').trim()
        const opts = inCol.filter(i => kind.get(i) === 'option').map(i => i.s)
        const head = h.s.replace(/\s*\((lbs?|kg)\)\s*$/i, '').trim()
        const unit = h.s.match(/\((lbs?|kg)\)/i)?.[1]
        const key = `c${c + 1}`
        if (opts.length === 2 && opts.every(o => /^(y|n|yes|no)$/i.test(o))) fields.push({ key, label: head, type: 'yesno' })
        else if (opts.length >= 2) fields.push({ key, label: head, type: 'choice', options: opts })
        else if (/^[—–-]$/.test(text)) { /* this lift has no choice here */ }
        else if (/^(\d+\s+){1,}\d+$/.test(text)) fields.push({ key, label: head, type: 'choice', options: text.split(/\s+/) })
        else if (/\s\/\s/.test(text)) fields.push({ key, label: head, type: 'choice', options: text.split(/\s*\/\s*/) })
        else if (unit || /weight|lbs|kg/i.test(h.s)) fields.push({ key, label: head, type: 'number', unit: unit ?? 'lbs' })
        else fields.push({ key, label: head, type: 'text' })
      })
      if (first) qs.push({ label: first.s.replace(/\s*\*\s*$/, ''), type: 'fields', fields })
      else { blankRows++; repeatFields ??= fields }
    }
    // Blank rows to fill in (an injury list) -> one list the athlete adds rows to
    if (repeatFields && blankRows) {
      const what = heads[0].s.split(/\s*\/\s*/)[0].trim()
      qs.push({ label: `${heads[0].s.replace(/\s*\/\s*/g, ' / ')} list`, type: 'repeat', fields: repeatFields, addLabel: `Add ${what.toLowerCase()}`, gate: '' })
    }
    tables.push({ y: heads[0].y, qs })
  }

  // ---------- labels (joined across lines) ----------
  const rawLabels = of('label').filter(i => !used.has(i)).sort((a, b) => a.y - b.y || a.x - b.x)
  type L = { text: string; x: number; y: number; yEnd: number; page: number; parts: It[] }
  const labels: L[] = []
  for (const i of rawLabels) {
    const prev = labels.find(l => l.page === i.page && Math.abs(l.x - i.x) < 3 && i.y - l.yEnd > 0 && i.y - l.yEnd < 12.5
      && !rawLabels.some(o => o !== i && !l.parts.includes(o) && Math.abs(o.x - i.x) < 3 && o.y > l.yEnd && o.y < i.y))
    // "(e.g. …)" right after a label on the same line belongs to it
    const left = labels.find(l => l.page === i.page && /^\(/.test(i.s) && Math.abs(l.yEnd - i.y) < 2 && i.x > l.x && i.x - (l.parts[l.parts.length - 1].x1) < 12)
    if (left) { left.text += ` ${i.s}`; left.parts.push(i) }
    else if (prev && !/\*\s*$/.test(prev.text)) { prev.text += ` ${i.s}`; prev.yEnd = i.y; prev.parts.push(i) }
    else labels.push({ text: i.s, x: i.x, y: i.y, yEnd: i.y, page: i.page, parts: [i] })
  }
  const leftLabels = labels.filter(l => Math.abs(l.x - leftX) < 6)

  // Option rows grouped into clusters (a grid of check boxes belongs to one label)
  const optItems = items.filter(i => (kind.get(i) === 'option') && !used.has(i))
  const optRows = groupRows(optItems, 6)
  const clusters: { y0: number; y1: number; page: number; opts: It[] }[] = []
  for (const r of optRows) {
    const last = clusters[clusters.length - 1]
    if (last && last.page === r[0].page && r[0].y - last.y1 <= 16) { last.y1 = r[0].y; last.opts.push(...r) }
    else clusters.push({ y0: r[0].y, y1: r[0].y, page: r[0].page, opts: [...r] })
  }
  const optsFor = new Map<L, It[]>()
  for (const c of clusters) {
    const mid = (c.y0 + c.y1) / 2
    const cand = leftLabels.filter(l => l.page === c.page)
    const owner = cand.find(l => l.y >= c.y0 - 8 && l.y <= c.y1 + 8)
      ?? cand.sort((a, b) => Math.abs(a.y - mid) - Math.abs(b.y - mid))[0]
    if (!owner) continue
    // Read a grid column by column, the way it's laid out
    const cols = Array.from(new Set(c.opts.map(o => Math.round(o.x / 8)))).sort((a, b) => a - b)
    // Tall grids (a few columns, many rows) read down each column; wide ones read across
    const rowsN = groupRows(c.opts, 6).length
    const grid = rowsN > 1 && cols.length <= 3
    const ordered = grid ? cols.flatMap(k => c.opts.filter(o => Math.round(o.x / 8) === k).sort((a, b) => a.y - b.y)) : c.opts.sort((a, b) => a.y - b.y || a.x - b.x)
    optsFor.set(owner, [...(optsFor.get(owner) ?? []), ...ordered])
  }

  // Units belong to the nearest label to their left on the same line
  const unitsFor = new Map<L, It[]>()
  for (const u of of('unit')) {
    if (used.has(u)) continue
    const owner = labels.filter(l => l.page === u.page && l.x < u.x && u.y >= l.y - 7 && u.y <= l.yEnd + 7).sort((a, b) => b.x - a.x)[0]
    if (owner) unitsFor.set(owner, [...(unitsFor.get(owner) ?? []), u])
  }

  // ---------- reading order ----------
  type Ev = { y: number; x: number; kind: 'section' | 'help' | 'label' | 'table'; text?: string; label?: L; qs?: Q[] }
  const evs: Ev[] = []
  const secs = groupRows(items.filter(i => kind.get(i) === 'section' || kind.get(i) === 'secnum'), 4)
  for (const r of secs) evs.push({ y: r[0].y, x: 0, kind: 'section', text: r.filter(i => kind.get(i) === 'section').map(i => i.s).join(' ') })
  for (const r of groupRows(of('help'), 3)) evs.push({ y: r[0].y, x: 1, kind: 'help', text: r.map(i => i.s).join(' ') })
  labels.forEach(l => evs.push({ y: l.y, x: l.x, kind: 'label', label: l }))
  tables.forEach(t => evs.push({ y: t.y, x: 0, kind: 'table', qs: t.qs }))
  // Same line (within a few points): left to right
  evs.sort((a, b) => (Math.abs(a.y - b.y) < 8 ? a.x - b.x : a.y - b.y))

  const title = of('title').map(i => i.s).join(' ').trim()
  const description = of('intro').sort((a, b) => a.y - b.y).map(i => i.s).join(' ').replace(/\s+/g, ' ').trim()

  const questions: Q[] = []
  let section: Q | null = null
  let sectionHelp = ''
  let sub = ''
  const push = (q: Q) => { questions.push(q) }

  for (const ev of evs) {
    if (ev.kind === 'section') {
      section = { label: (ev.text ?? '').trim(), type: 'section' }
      sectionHelp = ''
      sub = ''
      push(section)
      continue
    }
    if (ev.kind === 'help') {
      if (section) { section.help = [section.help, ev.text].filter(Boolean).join(' '); sectionHelp = section.help ?? '' }
      continue
    }
    if (ev.kind === 'table') {
      for (const q of ev.qs!) {
        if (q.type === 'repeat') {
          q.label = `${q.fields![0].label} history`
          q.gate = sectionHelp ? `${sectionHelp.replace(/\.\s*$/, '')} — any to list?` : 'Any to list?'
        }
        push(q)
      }
      continue
    }
    const l = ev.label!
    const row = `${l.page}:${Math.round(l.y)}`
    const at = questions.length
    const required = /\*/.test(l.text)
    let label = l.text.replace(/\s*\*\s*/g, ' ').replace(/\s+/g, ' ').trim()
    const opts = (optsFor.get(l) ?? []).map(o => o.s)
    const units = (unitsFor.get(l) ?? []).map(u => u.s.replace(/\s+/g, ' ').trim())

    // A heading inside a section: a left label that isn't in a grey label box, with nothing to answer
    const isLeft = Math.abs(l.x - leftX) < 6
    const hasCells = cells.some(c => c.page === l.page)
    if (isLeft && !opts.length && !units.length && hasCells && !l.parts.some(inCell)) {
      sub = label
      push({ label, type: 'section', sub: true })
      continue
    }
    // Generic names under a heading get the heading's name ("Emergency contact — Name")
    if (/signature/i.test(label)) label = `${label} (type your full name)`

    if (opts.length) {
      const multi = /\(all\)|check|free|can do|apply|throws \/ bats/i.test(label) || /check (everything|all)/i.test(sectionHelp)
      label = label.replace(/\s*\((all|one)\)\s*/i, ' ').trim()
      const options: string[] = []
      const extras: Q[] = []
      let other = false
      for (const o of opts) {
        const m = o.match(/^(.*?):\s*_+\s*(.*)$/)
        if (/^other\b/i.test(o)) { other = true; options.push('Other'); continue }
        if (m) {
          // "Time: ____ sec" / "Goal weight: ____ lbs" -> its own number question
          const extra: Q = { label: `${label} — ${m[1].trim().toLowerCase()}`, type: 'number', ...(m[2] ? { unit: m[2].trim() } : {}) }
          extras.push(extra)
          continue
        }
        options.push(o)
      }
      if (options.length === 2 && options.every(o => /^(yes|no)$/i.test(o))) push({ label, type: 'yesno', required })
      else if (options.length) push({ label, type: multi ? 'multi' : 'choice', required, options, ...(other ? { other: true } : {}) })
      extras.forEach(push)
      continue
    }
    const us = units.filter(u => !/^[_\s/]+$/.test(u))
    if (units.some(u => /^[_\s/]{6,}$/.test(u) && /\//.test(u))) { push({ label, type: 'date', required }); questions[questions.length - 1]._row = row; continue }
    if (us.length >= 2 && us.every(u => /^(ft|in)$/i.test(u))) {
      push({ label, type: 'fields', required, fields: [
        { key: 'ft', label: `${label} (ft)`, type: 'number', unit: 'ft', ...(required ? { required } : {}) },
        { key: 'in', label: `${label} (in)`, type: 'number', unit: 'in' },
      ] })
      questions[questions.length - 1]._row = row
      continue
    }
    if (us.length && /^y\s*\/\s*n$/i.test(us[0])) { push({ label: label.replace(/\?*$/, '?'), type: 'yesno', required }); questions[questions.length - 1]._row = row; continue }
    if (us.length && /min\s*:\s*sec/i.test(us[0])) { push({ label: `${label} (min:sec)`, type: 'text', required, unit: 'min:sec' }); questions[questions.length - 1]._row = row; continue }
    if (us.length) { push({ label, type: 'number', required, unit: us[0] }); questions[questions.length - 1]._row = row; continue }
    if (/^date$|\bdate$/i.test(label) && !/dates/i.test(label)) { push({ label, type: 'date', required }); questions[questions.length - 1]._row = row; continue }
    push({ label, type: 'text', required })
    questions[questions.length - 1]._row = row
    void at
  }

  // ---------- put things that sit on one line together ----------
  const toFields = (q: Q, n: number): SubField[] => q.type === 'fields'
    ? (q.fields ?? []).map(f => ({ ...f, key: `${f.key}${n}` }))
    : [{ key: `f${n}`, label: q.label, type: q.type as SubField['type'], ...(q.unit ? { unit: q.unit } : {}), ...(q.required ? { required: true } : {}) }]
  const merged: Q[] = []
  for (const q of questions) {
    const prev = merged[merged.length - 1]
    if (prev && q._row && prev._row && Math.abs(Number(q._row.split(':')[1]) - Number(prev._row.split(':')[1])) < 8 && q._row.split(':')[0] === prev._row.split(':')[0]) {
      const fields = [...toFields(prev, 1), ...toFields(q, 2)].map((f, k) => ({ ...f, key: `f${k + 1}` }))
      merged[merged.length - 1] = { label: fields.map(f => f.label).join(' · '), type: 'fields', fields, required: fields.some(f => f.required), _row: q._row }
      continue
    }
    merged.push(q)
  }

  // ---------- "Target 1, Target 2, Target 3…" -> one list ----------
  const listed: Q[] = []
  for (let i = 0; i < merged.length; i++) {
    const q = merged[i]
    const parts = q.type === 'fields' ? (q.fields ?? []).map(f => f.label) : q.type === 'text' ? [q.label] : []
    const base = parts.length && parts.every(p => /^(.*\D)\s*1$|^(.*\D)\s*\d+$/.test(p)) ? parts[0].replace(/\s*\d+$/, '') : null
    if (base && parts.every(p => p.replace(/\s*\d+$/, '') === base)) {
      let n = parts.length
      let j = i + 1
      while (j < merged.length) {
        const nq = merged[j]
        const np = nq.type === 'fields' ? (nq.fields ?? []).map(f => f.label) : nq.type === 'text' ? [nq.label] : []
        if (!np.length || !np.every(p => p.replace(/\s*\d+$/, '') === base)) break
        n += np.length; j++
      }
      if (n >= 3) {
        const head = listed[listed.length - 1]
        const fromHead = head && head.type === 'section' && head.sub
        const label = fromHead ? head.label.replace(/\s*\(.*\)\s*$/, '') : `${base}s`
        const help = fromHead ? head.label.match(/\((.*)\)\s*$/)?.[1] : undefined
        if (fromHead) listed.pop()
        listed.push({ label, type: 'repeat', fields: [{ key: 'f1', label: base, type: 'text' }], addLabel: `Add ${base.toLowerCase()}`, ...(help ? { help: cap(help) } : {}) })
        i = j - 1
        continue
      }
    }
    listed.push(q)
  }
  questions.length = 0
  questions.push(...listed.map(({ _row, ...q }) => { void _row; return q }))

  // Drop empty section headings (e.g. a heading with nothing under it)
  const clean = questions.filter((q, i) => q.type !== 'section' || (questions[i + 1] && questions[i + 1].type !== 'section') || q.help)
  if (clean.filter(q => q.type !== 'section').length < 5) return null
  return { title: title || '', description, questions: clean }
}

const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t)

/** Items on (about) the same line */
function groupRows(list: It[], tol: number): It[][] {
  const sorted = [...list].sort((a, b) => a.y - b.y || a.x - b.x)
  const rows: It[][] = []
  for (const i of sorted) {
    const r = rows[rows.length - 1]
    if (r && i.page === r[0].page && i.y - r[r.length - 1].y <= tol && i.y - r[0].y <= tol * 2) r.push(i)
    else rows.push([i])
  }
  return rows.map(r => r.sort((a, b) => a.x - b.x))
}
