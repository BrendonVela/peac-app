import Link from 'next/link'
import { redirect, notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { createClient } from '@/lib/supabase/server'
import { currentPeriod, FREQ_LABEL } from '@/lib/forms'
import { myForms } from '@/lib/dueForms'
import { FillForm } from '@/app/athlete/forms/[id]/FillForm'

export const dynamic = 'force-dynamic'

/** Coach opens (or fills in) a form for one athlete */
export default async function CoachFillFormPage({ params }: { params: { id: string; formId: string } }) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: athlete } = await supabase.from('athletes').select('id, name').eq('id', params.id).maybeSingle()
  if (!athlete) notFound()
  const form = ((await myForms(supabase, athlete.id)) ?? []).find(f => f.id === params.formId)
  if (!form) notFound()
  const { data: existing } = await supabase
    .from('form_responses')
    .select('answers')
    .eq('form_id', form.id)
    .eq('athlete_id', athlete.id)
    .eq('period', currentPeriod(form.frequency))
    .maybeSingle()
  const back = `/coach/athletes/${athlete.id}`

  return (
    <div className="space-y-6 max-w-xl">
      <div className="flex items-center gap-3">
        <Link href={back} className="text-zinc-400 hover:text-white"><ArrowLeft className="w-5 h-5" /></Link>
        <div>
          <h1 className="text-2xl font-bold">{form.title}</h1>
          <p className="text-sm text-zinc-400">For {athlete.name} · {form.description || FREQ_LABEL[form.frequency]}</p>
        </div>
      </div>
      <FillForm form={form} initial={(existing?.answers as Record<string, unknown>) ?? {}} athleteId={athlete.id} backHref={back} />
    </div>
  )
}
