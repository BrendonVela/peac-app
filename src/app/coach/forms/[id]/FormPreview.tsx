'use client'

import { useState } from 'react'
import { Eye } from 'lucide-react'
import { isAnswerable, sectionNumber, type FormRow } from '@/lib/forms'
import { QuestionInput, SectionHeading, sameAsBoxes } from '@/components/form/QuestionInput'

/** The form the way athletes see it. You can click and type to try it — nothing is saved. */
export function FormPreview({ form }: { form: FormRow }) {
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/5 px-4 py-2.5 text-sm text-blue-100">
        <Eye className="w-4 h-4 text-blue-400" />
        This is what athletes see. Try it out — nothing you type here is saved.
        {Object.keys(answers).length > 0 && (
          <button onClick={() => setAnswers({})} className="ml-auto text-xs text-blue-300 hover:text-white">Clear</button>
        )}
      </div>
      {form.description && <p className="text-sm text-zinc-400">{form.description}</p>}
      {form.questions.map((q, i) => {
        if (!isAnswerable(q)) return <SectionHeading key={q.id} q={q} n={sectionNumber(form.questions, i)} />
        return (
          <div key={q.id} className="rounded-xl border border-zinc-800 bg-zinc-900 p-4 space-y-3">
            <div>
              {!sameAsBoxes(q) && <p className="text-sm font-medium text-white">{q.label}{q.required && q.type !== 'fields' && <span className="text-red-400"> *</span>}</p>}
              {q.help && <p className="mt-0.5 text-xs text-zinc-500">{q.help}</p>}
            </div>
            <QuestionInput q={q} value={answers[q.id]} onChange={v => setAnswers(a => ({ ...a, [q.id]: v }))} />
          </div>
        )
      })}
      <button disabled className="w-full rounded-xl bg-blue-600/40 py-3 text-sm font-semibold text-white/70 cursor-not-allowed">Submit (turned off in preview)</button>
    </div>
  )
}
