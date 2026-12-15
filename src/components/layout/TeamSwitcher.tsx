'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Users } from 'lucide-react'
import { switchTeam } from '@/app/actions/staff'

/** For assistant coaches who work for more than one head coach */
export function TeamSwitcher({ current, teams }: { current: string; teams: { id: string; name: string }[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 rounded-xl border border-blue-500/30 bg-blue-500/5 px-4 py-2.5 text-sm">
      <Users className="w-4 h-4 text-blue-400" />
      <span className="text-zinc-300">Working with</span>
      <select
        value={current}
        disabled={busy}
        onChange={async e => {
          setBusy(true); setError('')
          const res = await switchTeam(e.target.value)
          setBusy(false)
          if ('error' in res && res.error) setError(res.error)
          else router.refresh()
        }}
        className="bg-zinc-800 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
      >
        {teams.map(t => <option key={t.id} value={t.id}>Coach {t.name}&apos;s team</option>)}
      </select>
      {busy && <span className="text-xs text-zinc-500">Switching…</span>}
      {error && <span className="text-xs text-red-400">{error}</span>}
    </div>
  )
}
