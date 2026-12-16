'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Pencil, Check, X } from 'lucide-react'
import { renameProgram } from '@/app/actions/programs'

/** Program name + description, editable in edit mode */
export function RenameProgram({ programId, title, description, canEdit }: { programId: string; title: string; description: string | null; canEdit: boolean }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [t, setT] = useState(title)
  const [d, setD] = useState(description ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save() {
    setBusy(true); setError('')
    const res = await renameProgram(programId, t, d)
    setBusy(false)
    if (res && 'error' in res && res.error) { setError(res.error); return }
    setEditing(false)
    router.refresh()
  }

  if (!editing) {
    return (
      <div className="min-w-0">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <span className="min-w-0 break-words">{title}</span>
          {canEdit && (
            <button onClick={() => { setT(title); setD(description ?? ''); setEditing(true) }} className="shrink-0 rounded-md p-1 text-zinc-500 hover:text-white" title="Rename program" aria-label="Rename program">
              <Pencil className="w-4 h-4" />
            </button>
          )}
        </h1>
        {description && <p className="text-sm text-zinc-400 mt-1">{description}</p>}
      </div>
    )
  }

  return (
    <div className="space-y-2 w-full max-w-xl">
      <input
        value={t}
        onChange={e => setT(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false) }}
        autoFocus
        placeholder="Program name"
        className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-lg font-semibold text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <input
        value={d}
        onChange={e => setD(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false) }}
        placeholder="Short description (optional)"
        className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <div className="flex items-center gap-2">
        <button onClick={save} disabled={busy || !t.trim()} className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
          <Check className="w-4 h-4" /> {busy ? 'Saving…' : 'Save name'}
        </button>
        <button onClick={() => setEditing(false)} className="flex items-center gap-1 px-2 py-1.5 text-sm text-zinc-400 hover:text-white">
          <X className="w-4 h-4" /> Cancel
        </button>
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>
    </div>
  )
}
