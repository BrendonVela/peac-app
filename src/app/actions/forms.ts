'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { getActingCoachId } from './viewAs'
import { athleteMatch } from '@/lib/acting'
import { myForms } from '@/lib/dueForms'
import { currentPeriod, hasOptions, isAnswerable, isMissing, type Question, type FormRow, type SubField } from '@/lib/forms'

function cleanFields(fields: SubField[] | undefined): SubField[] {
  return (fields ?? [])
    .map((f, i) => ({
      key: f.key || `f${i + 1}`,
      label: String(f.label ?? '').trim().slice(0, 120),
      type: (['text', 'number', 'date', 'yesno', 'choice'] as const).includes(f.type) ? f.type : 'text',
      ...(f.unit?.trim() ? { unit: f.unit.trim().slice(0, 20) } : {}),
      ...(f.type === 'choice' ? { options: (f.options ?? []).map(o => String(o).trim()).filter(Boolean) } : {}),
      ...(f.required ? { required: true } : {}),
    }))
    .filter(f => f.label)
    .slice(0, 12)
}

function clean(questions: Question[]): Question[] {
  return questions
    .map(q => ({
      id: q.id || Math.random().toString(36).slice(2, 10),
      label: String(q.label ?? '').trim(),
      type: q.type,
      required: isAnswerable(q) ? !!q.required : false,
      ...(hasOptions(q.type) ? { options: (q.options ?? []).map(o => o.trim()).filter(Boolean) } : {}),
      ...(q.help?.trim() ? { help: q.help.trim().slice(0, 600) } : {}),
      ...((q.type === 'number' || q.type === 'text') && q.unit?.trim() ? { unit: q.unit.trim().slice(0, 20) } : {}),
      ...(hasOptions(q.type) && q.other ? { other: true } : {}),
      ...(q.type === 'fields' || q.type === 'repeat' ? { fields: cleanFields(q.fields) } : {}),
      ...(q.type === 'repeat' && q.addLabel?.trim() ? { addLabel: q.addLabel.trim().slice(0, 40) } : {}),
      ...(q.type === 'repeat' && q.gate?.trim() ? { gate: q.gate.trim().slice(0, 300) } : {}),
      ...(q.type === 'section' && q.sub ? { sub: true } : {}),
      ...(q.type === 'doc' ? { text: String(q.text ?? '').slice(0, 120000) } : {}),
    }))
    .filter(q => q.label)
}

export async function saveForm(form: {
  id?: string
  title: string
  description: string
  frequency: FormRow['frequency']
  questions: Question[]
  group_id: string | null
  group_ids?: string[]
  athlete_ids?: string[]
  active: boolean
  isPublic?: boolean
  showAthletes?: boolean
}) {
  const supabase = createClient()
  const coachId = await getActingCoachId()
  if (!coachId) return { error: 'Coach not found' }
  if (!form.title.trim()) return { error: 'Give the form a title.' }
  const questions = clean(form.questions)
  if (questions.length === 0) return { error: 'Add at least one question.' }
  // Assistants send forms only to the teams / athletes they were given
  if (!(form.group_ids?.length) && !(form.athlete_ids?.length) && !form.group_id) {
    const { data: asst } = await supabase.rpc('is_assistant')
    if (asst === true) return { error: 'Pick which of your teams or athletes get this form (under "Who").' }
  }
  const noText = questions.find(q => q.type === 'doc' && !String(q.text ?? '').trim())
  if (noText) return { error: `"${noText.label}" has no text.` }
  const empty = questions.find(q => (q.type === 'fields' || q.type === 'repeat') && !(q.fields ?? []).length)
  if (empty) return { error: `"${empty.label}" needs at least one box.` }
  const few = questions.find(q => hasOptions(q.type) && (q.options?.length ?? 0) < 2)
  if (few) return { error: `"${few.label}" needs at least 2 options.` }

  const row = {
    coach_id: coachId,
    title: form.title.trim(),
    description: form.description.trim() || null,
    frequency: form.frequency,
    questions,
    group_id: null as string | null,
    group_ids: Array.from(new Set(form.group_ids ?? (form.group_id ? [form.group_id] : []))),
    athlete_ids: Array.from(new Set(form.athlete_ids ?? [])),
    active: form.active,
    show_athletes: form.showAthletes ?? true,
    public_slug: null as string | null,
  }
  // Public link: keep the same link once made, so shared links keep working
  if (form.isPublic) {
    const existing = form.id ? (await supabase.from('forms').select('public_slug').eq('id', form.id).maybeSingle()).data?.public_slug : null
    const base = row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'form'
    row.public_slug = existing || `${base}-${Math.random().toString(36).slice(2, 8)}`
  }
  const write = (r: Record<string, unknown>) => form.id
    ? supabase.from('forms').update(r).eq('id', form.id).select('id').single()
    : supabase.from('forms').insert(r).select('id').single()
  let res = await write(row)
  if (res.error && /group_ids|athlete_ids/.test(res.error.message)) {
    // Before form_targets.sql is run: one group only
    if (row.athlete_ids.length || row.group_ids.length > 1) return { error: 'Run form_targets.sql in Supabase first to pick more than one group or single athletes.' }
    const { group_ids, athlete_ids, ...old } = row
    void athlete_ids
    res = await write({ ...old, group_id: group_ids[0] ?? null })
  }
  if (res.error) return { error: res.error.message }
  revalidatePath('/coach/forms')
  revalidatePath('/athlete/forms')
  return { id: res.data.id as string }
}

export async function deleteForm(id: string) {
  const supabase = createClient()
  const { error } = await supabase.from('forms').delete().eq('id', id)
  if (error) return { error: error.message }
  revalidatePath('/coach/forms')
  return { ok: true }
}

export async function setFormActive(id: string, active: boolean) {
  const supabase = createClient()
  const { error } = await supabase.from('forms').update({ active }).eq('id', id)
  if (error) return { error: error.message }
  revalidatePath('/coach/forms')
  return { ok: true }
}

/** Athlete submits (or updates) their answers for this period */
export async function submitFormResponse(formId: string, answers: Record<string, unknown>, forAthleteId?: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not signed in' }
  const { data: athlete } = forAthleteId
    ? await supabase.from('athletes').select('id').eq('id', forAthleteId).maybeSingle()
    : await supabase.from('athletes').select('id').match(await athleteMatch(supabase, user.id)).maybeSingle()
  const forms = athlete ? await myForms(supabase, athlete.id) : null
  const form = (forms ?? []).find(f => f.id === formId)
  if (!athlete || !form) return { error: 'This form is no longer available.' }

  for (const q of form.questions) {
    if (isMissing(q, answers[q.id])) return { error: `Please answer: ${q.label}` }
  }
  const { error } = await supabase.from('form_responses').upsert(
    { form_id: formId, athlete_id: athlete.id, period: currentPeriod(form.frequency), answers, submitted_at: new Date().toISOString() },
    { onConflict: 'form_id,athlete_id,period' }
  )
  if (error) return { error: error.message }
  revalidatePath('/athlete/forms')
  revalidatePath('/athlete/dashboard')
  revalidatePath(`/coach/forms/${formId}`)
  if (athlete) revalidatePath(`/coach/athletes/${athlete.id}`)
  return { ok: true }
}
