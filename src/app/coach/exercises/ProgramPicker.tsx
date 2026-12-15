'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Search, X, BookOpen } from 'lucide-react'

export type ProgramOption = { id: string; title: string }

/** Drop-down with a search box: pick a program to see only the exercises in it */
export function ProgramPicker({ programs, value, onChange }: {
  programs: ProgramOption[]
  value: string | null
  onChange: (id: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const chosen = programs.find(p => p.id === value) ?? null

  // Close when clicking outside
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const shown = programs.filter(p => p.title.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <div ref={box} className="relative min-w-56 flex-1 sm:flex-none sm:w-72">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm text-left ${chosen ? 'border-blue-600 bg-blue-600/10 text-white' : 'border-zinc-800 bg-zinc-900 text-zinc-400'}`}
      >
        <BookOpen className="w-4 h-4 shrink-0" />
        <span className="flex-1 truncate">{chosen ? chosen.title : 'All programs'}</span>
        {chosen ? (
          <span role="button" aria-label="Clear program" onClick={e => { e.stopPropagation(); onChange(null) }} className="p-0.5 text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </span>
        ) : (
          <ChevronDown className="w-4 h-4" />
        )}
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl">
          <div className="relative p-2 border-b border-zinc-800">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-500" />
            <input
              autoFocus
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Search programs..."
              className="w-full bg-zinc-800 border border-zinc-700 rounded-md pl-7 pr-2 py-1.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            <button type="button" onClick={() => { onChange(null); setOpen(false); setQ('') }}
              className={`w-full text-left px-3 py-2 text-sm hover:bg-zinc-800 ${!value ? 'text-blue-400' : 'text-zinc-300'}`}>
              All programs
            </button>
            {shown.map(p => (
              <button key={p.id} type="button" onClick={() => { onChange(p.id); setOpen(false); setQ('') }}
                className={`w-full text-left px-3 py-2 text-sm hover:bg-zinc-800 truncate ${p.id === value ? 'text-blue-400' : 'text-white'}`}>
                {p.title}
              </button>
            ))}
            {shown.length === 0 && <p className="px-3 py-2 text-sm text-zinc-500">No programs match.</p>}
          </div>
        </div>
      )}
    </div>
  )
}
