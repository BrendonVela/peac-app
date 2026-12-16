// Turn a waiver / agreement (Word or PDF) into one "document" question, kept as written.
// Lines of underscores (_____) become fill-in boxes.
import type { FormDraft } from './formParse'

const ENT: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'" }
const decode = (s: string) => s.replace(/&(nbsp|amp|lt|gt|quot|#39|apos);/g, m => ENT[m] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))

const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t)

/** Required boxes: the participant signs, prints their name and dates it; the agreement date at the top */
function isRequired(label: string, prevRequired: boolean): boolean {
  if (/^participant (signature|printed name)$/i.test(label)) return true
  if (/^date$/i.test(label) && prevRequired) return true
  return false
}

/** "Participant Signature: _____   Date: ____" -> "Participant Signature: [[*Participant Signature]]   Date: [[*Date]]" */
function blanks(para: string, state: { first: boolean }): string {
  const pieces = para.split(/(_{4,})/)
  let prevReq = false
  for (let i = 1; i < pieces.length; i += 2) {
    const before = pieces[i - 1].replace(/\*\*/g, '')
    const after = (pieces[i + 1] ?? '').replace(/\*\*/g, '')
    let label = ''
    let req = false
    const paren = after.match(/^\s*\(([^)]{1,40})\)/)
    const colon = before.match(/([A-Za-z][A-Za-z/&' ]{0,60}):\s*$/)
    if (paren) { label = cap(paren[1].trim()); req = state.first && /date/i.test(label) }
    else if (colon) label = cap(colon[1].trim().replace(/^(and|or)\s+/i, ''))
    else label = 'Fill in'
    req = req || isRequired(label, prevReq)
    if (/date/i.test(label)) state.first = false
    prevReq = req
    pieces[i] = `[[${req ? '*' : ''}${label}]]`
  }
  return pieces.join('')
}

const clean = (s: string) => s.replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').trim()

/** Word → HTML (mammoth) → our document text */
export function htmlToDocText(html: string): { title: string; text: string } {
  const blocks = Array.from(html.matchAll(/<(p|h[1-6]|li)[^>]*>([\s\S]*?)<\/\1>/gi))
  const state = { first: true }
  let title = ''
  const paras: string[] = []
  for (const [, tag, inner] of blocks) {
    let t = inner
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<(strong|b)\b[^>]*>/gi, '**').replace(/<\/(strong|b)>/gi, '**')
      .replace(/<[^>]+>/g, '')
    t = clean(decode(t)).replace(/\*\*(\s*)\*\*/g, '$1').replace(/\*\*\s+\*\*/g, ' ')
    if (!t || t === '**') continue
    const plain = t.replace(/\*\*/g, '').trim()
    if (!plain) continue
    const allBold = /^\*\*[\s\S]*\*\*$/.test(t) && !t.slice(2, -2).includes('**')
    const heading = /^h/i.test(tag) || (allBold && plain.length < 200 && !/_{4,}/.test(plain))
    if (heading) {
      if (!title) title = plain.split('\n').pop()!.trim()
      paras.push(`# ${plain}`)
    } else {
      paras.push(blanks(t, state))
    }
  }
  return { title, text: paras.join('\n\n') }
}

/** PDF lines → paragraphs (bold is lost in PDFs; numbered short lines become headings) */
export function linesToDocText(raw: string): { title: string; text: string } {
  const lines = raw.split('\n').map(l => l.trim()).filter(Boolean)
  const maxLen = Math.max(40, ...lines.map(l => l.length))
  const paras: string[] = []
  let cur = ''
  const flush = () => { if (cur.trim()) paras.push(cur.trim()); cur = '' }
  for (const l of lines) {
    const isHead = (/^\d{1,2}\.\s+[A-Z]/.test(l) && l.length < 90) || (l === l.toUpperCase() && /[A-Z]/.test(l) && l.length < 120)
    if (isHead || /_{4,}/.test(l)) {
      flush()
      paras.push(isHead && !/_{4,}/.test(l) ? `# ${l}` : l)
      continue
    }
    cur += (cur ? ' ' : '') + l
    if (l.length < maxLen * 0.7 && /[.:!?"”]$/.test(l)) flush()
  }
  flush()
  const state = { first: true }
  const title = (paras.find(p => p.startsWith('# ')) ?? '').replace(/^#\s+/, '')
  return { title, text: paras.map(p => (p.startsWith('# ') ? p : blanks(p, state))).join('\n\n') }
}

/** Long legal-style paragraphs rather than a list of questions? */
export function looksLikeDocument(text: string): boolean {
  const paras = text.split(/\n\s*\n|\n/).map(p => p.trim()).filter(Boolean)
  const long = paras.filter(p => p.length > 250).length
  const qs = (text.match(/\?/g) ?? []).length
  return long >= 4 && qs < long && /\b(agreement|waiver|release|hereby|liability|consent|terms)\b/i.test(text)
}

export function docDraft(d: { title: string; text: string }, fallback: string): FormDraft {
  const title = (d.title || fallback).replace(/\*\*/g, '').trim().slice(0, 120)
  return { title, description: '', questions: [{ label: title, type: 'doc', text: d.text, required: true }] }
}
