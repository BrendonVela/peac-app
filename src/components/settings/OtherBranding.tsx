'use client'

import { useState } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card'
import { BrandingSettings } from './BrandingSettings'

export type BrandOption = {
  kind: 'group' | 'athlete'
  id: string
  label: string
  name: string
  color: string | null
  logoUrl: string | null
}

/** Logos for one team (group) or one athlete, on top of the main team branding */
export function OtherBranding({ options }: { options: BrandOption[] }) {
  const [pick, setPick] = useState('')
  const chosen = options.find(o => `${o.kind}:${o.id}` === pick)
  const teams = options.filter(o => o.kind === 'group')
  const athletes = options.filter(o => o.kind === 'athlete')
  const has = (o: BrandOption) => (o.logoUrl || o.name || o.color ? ' ✓' : '')

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ImageIcon className="w-4 h-4 text-blue-400" /> Team &amp; athlete logos</CardTitle>
        <p className="text-xs text-zinc-500 mt-1">
          Give a team or a single athlete their own logo, name and color. It shows next to the PEAC logo for them only.
          An athlete&apos;s own logo comes first, then their team&apos;s, then your main team branding above.
        </p>
      </CardHeader>
      <CardContent className="pt-0 space-y-4">
        <select
          value={pick}
          onChange={e => setPick(e.target.value)}
          className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="">Choose a team or athlete…</option>
          {teams.length > 0 && (
            <optgroup label="Teams">
              {teams.map(o => <option key={o.id} value={`group:${o.id}`}>{o.label}{has(o)}</option>)}
            </optgroup>
          )}
          {athletes.length > 0 && (
            <optgroup label="Athletes">
              {athletes.map(o => <option key={o.id} value={`athlete:${o.id}`}>{o.label}{has(o)}</option>)}
            </optgroup>
          )}
        </select>
        {options.length === 0 && <p className="text-sm text-zinc-500">No teams or athletes yet.</p>}
        {chosen && (
          <BrandingSettings
            key={pick}
            bare
            target={{ kind: chosen.kind, id: chosen.id }}
            initial={{ name: chosen.name, color: chosen.color, logoUrl: chosen.logoUrl }}
          />
        )}
      </CardContent>
    </Card>
  )
}
