'use client'

import { useEffect, useState } from 'react'
import { Users, Plus, Trash2, Check, Settings2, CornerDownRight } from 'lucide-react'
import { teamOf } from '@/lib/groups'
import { BrandingSettings } from '@/components/settings/BrandingSettings'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/utils'
import {
  listGroups, createGroup, renameGroup, deleteGroup, setGroupMembers, groupStaff, type Group,
} from '@/app/actions/groups'
import { setStaffAccess } from '@/app/actions/staff'

interface Props {
  athletes: { id: string; name: string }[]
  selected: string | null
  onSelect: (groupId: string | null) => void
  /** Called whenever groups load or change */
  onGroups?: (groups: Group[]) => void
  /** Hide the Manage button (e.g. on read-only pages) */
  readOnly?: boolean
}

export function GroupsBar({ athletes, selected, onSelect, onGroups, readOnly = false }: Props) {
  const [groups, setGroups] = useState<Group[]>([])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [members, setMembers] = useState<Set<string>>(new Set())
  const [newName, setNewName] = useState('')
  const [newSub, setNewSub] = useState('')
  // Assistant coaches assigned to the team being edited
  const [staffList, setStaffList] = useState<{ id: string; name: string; on: boolean }[]>([])
  useEffect(() => {
    if (!editing || readOnly) { setStaffList([]); return }
    let live = true
    groupStaff(editing).then(l => { if (live) setStaffList(l) }).catch(() => {})
    return () => { live = false }
  }, [editing, readOnly])
  async function toggleStaff(id: string) {
    if (!editing) return
    const cur = staffList.find(s => s.id === id)
    if (!cur) return
    setStaffList(l => l.map(s => (s.id === id ? { ...s, on: !s.on } : s)))
    const res = await setStaffAccess(id, 'group', editing, !cur.on)
    if ('error' in res && res.error) { setError(res.error); setStaffList(l => l.map(s => (s.id === id ? { ...s, on: cur.on } : s))) }
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function reload() {
    const g = await listGroups()
    setGroups(g)
    onGroups?.(g)
    return g
  }

  useEffect(() => { reload() // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function startEdit(g: Group) {
    setEditing(g.id)
    setDraftName(g.name)
    setMembers(new Set(g.athleteIds))
    setError('')
  }

  async function add(parentId?: string) {
    const name = parentId ? newSub : newName
    if (!name.trim()) return
    setBusy(true); setError('')
    const res = await createGroup(name, parentId)
    setBusy(false)
    if ('error' in res && res.error) { setError(/parent_id/.test(res.error) ? 'Run sub_groups.sql in Supabase first.' : res.error); return }
    if (parentId) setNewSub(''); else setNewName('')
    const g = await reload()
    const created = g.find(x => 'id' in res && x.id === res.id)
    if (created) startEdit(created)
  }

  async function save() {
    if (!editing) return
    setBusy(true); setError('')
    const g = groups.find(x => x.id === editing)
    if (g && draftName.trim() && draftName.trim() !== g.name) {
      const r = await renameGroup(editing, draftName)
      if ('error' in r && r.error) { setError(r.error); setBusy(false); return }
    }
    const r = await setGroupMembers(editing, Array.from(members))
    setBusy(false)
    if ('error' in r && r.error) { setError(r.error); return }
    setEditing(null)
    await reload()
  }

  async function remove(id: string) {
    const subs = groups.filter(x => x.parentId === id).length
    if (!confirm(`Delete this group${subs ? ` and its ${subs} sub-group${subs === 1 ? '' : 's'}` : ''}? The athletes stay on your roster.`)) return
    setBusy(true)
    await deleteGroup(id)
    setBusy(false)
    if (selected === id) onSelect(null)
    setEditing(null)
    await reload()
  }

  function toggle(id: string) {
    setMembers(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const teams = groups.filter(g => !g.parentId)
  const team = teamOf(selected, groups)
  const subsOfTeam = team ? groups.filter(g => g.parentId === team.id) : []
  const editGroup = editing ? groups.find(g => g.id === editing) : null
  const editParent = editGroup?.parentId ? groups.find(g => g.id === editGroup.parentId) ?? null : null
  const pickFrom = editParent ? athletes.filter(a => editParent.athleteIds.includes(a.id)) : athletes

  const chip = (active: boolean) =>
    cn(
      'shrink-0 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
      active ? 'border-blue-500 bg-blue-600/20 text-white' : 'border-zinc-700 text-zinc-400 hover:text-white'
    )

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2 flex-wrap">
        <Users className="w-4 h-4 text-zinc-500 shrink-0" />
        <button className={chip(selected === null)} onClick={() => onSelect(null)}>All</button>
        {teams.map(g => (
          <button key={g.id} className={chip(team?.id === g.id)} onClick={() => onSelect(g.id)}>
            {g.name} <span className="opacity-60">{g.athleteIds.length}</span>
          </button>
        ))}
        {!readOnly && (
          <button
            onClick={() => { setOpen(true); setEditing(null); setError('') }}
            className="shrink-0 flex items-center gap-1 rounded-full border border-dashed border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:text-white"
          >
            {groups.length === 0 ? <><Plus className="w-3.5 h-3.5" /> Make groups</> : <><Settings2 className="w-3.5 h-3.5" /> Manage</>}
          </button>
        )}
      </div>
      {team && (subsOfTeam.length > 0 || !readOnly) && (
        <div className="flex items-center gap-2 flex-wrap pl-6">
          <CornerDownRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
          <button className={chip(selected === team.id)} onClick={() => onSelect(team.id)}>
            Whole team <span className="opacity-60">{team.athleteIds.length}</span>
          </button>
          {subsOfTeam.map(g => (
            <button key={g.id} className={chip(selected === g.id)} onClick={() => onSelect(g.id)}>
              {g.name} <span className="opacity-60">{g.athleteIds.length}</span>
            </button>
          ))}
          {!readOnly && (
            <button
              onClick={() => { setOpen(true); startEdit(team); setError('') }}
              className="shrink-0 flex items-center gap-1 rounded-full border border-dashed border-zinc-700 px-3 py-1.5 text-xs text-zinc-400 hover:text-white"
            >
              <Plus className="w-3.5 h-3.5" /> Sub-group
            </button>
          )}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? (editParent ? `Sub-group of ${editParent.name}` : 'Edit team / group') : 'Groups'}>
        {editing ? (
          <div className="space-y-4">
            <input
              value={draftName}
              onChange={e => setDraftName(e.target.value)}
              className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{members.size} selected</span>
              <span className="space-x-3">
                <button className="hover:text-white" onClick={() => setMembers(new Set(pickFrom.map(a => a.id)))}>Select all</button>
                <button className="hover:text-white" onClick={() => setMembers(new Set())}>Clear</button>
              </span>
            </div>
            <div className="max-h-72 overflow-y-auto rounded-lg border border-zinc-800 divide-y divide-zinc-800">
              {pickFrom.map(a => (
                <button
                  key={a.id}
                  onClick={() => toggle(a.id)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-zinc-800/50"
                >
                  <span className={cn(
                    'w-5 h-5 rounded border flex items-center justify-center shrink-0',
                    members.has(a.id) ? 'bg-blue-600 border-blue-600 text-white' : 'border-zinc-600'
                  )}>
                    {members.has(a.id) && <Check className="w-3.5 h-3.5" />}
                  </span>
                  <span className="text-white truncate">{a.name}</span>
                </button>
              ))}
              {pickFrom.length === 0 && <p className="px-3 py-4 text-sm text-zinc-500">{editParent ? `No athletes on ${editParent.name} yet. Add them to the team first.` : 'No athletes yet.'}</p>}
            </div>
            {editParent && <p className="text-xs text-zinc-500">Only athletes on {editParent.name} are listed.</p>}
            {staffList.length > 0 && editGroup && (
              <div className="rounded-lg border border-zinc-800 p-3 space-y-2">
                <div>
                  <p className="text-sm font-medium text-white">Coaches</p>
                  <p className="text-xs text-zinc-500">Assistant coaches on {editGroup.name}. They see these athletes and their programs, and get this team&apos;s logo. Saves right away.</p>
                </div>
                <div className="divide-y divide-zinc-800">
                  {staffList.map(s => (
                    <button key={s.id} onClick={() => toggleStaff(s.id)} className="w-full flex items-center gap-3 py-2 text-left text-sm">
                      <span className={cn('w-5 h-5 rounded border flex items-center justify-center shrink-0', s.on ? 'bg-green-600 border-green-600 text-white' : 'border-zinc-600')}>
                        {s.on && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span className="text-white truncate">{s.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {editGroup && (
              <details className="rounded-lg border border-zinc-800 p-3 group/brand">
                <summary className="flex cursor-pointer list-none items-center gap-3 text-sm text-white">
                  {editGroup.brand?.logoUrl
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={editGroup.brand.logoUrl} alt="" className="h-8 w-8 rounded object-contain bg-zinc-800" />
                    : <span className="flex h-8 w-8 items-center justify-center rounded bg-zinc-800 text-xs text-zinc-500">Logo</span>}
                  <span className="flex-1">
                    <span className="block font-medium">Team logo &amp; name</span>
                    <span className="block text-xs text-zinc-500">{editGroup.brand?.logoUrl || editGroup.brand?.name ? `Showing to ${editGroup.name} athletes` : `Shows at the top of the app for ${editGroup.name} athletes`}</span>
                  </span>
                  <span className="text-xs text-blue-400 group-open/brand:hidden">Set up</span>
                  <span className="hidden text-xs text-zinc-500 group-open/brand:inline">Close</span>
                </summary>
                <div className="mt-3">
                  <BrandingSettings
                    key={editGroup.id}
                    bare
                    target={{ kind: 'group', id: editGroup.id }}
                    initial={{ name: editGroup.brand?.name || '', color: editGroup.brand?.color ?? null, logoUrl: editGroup.brand?.logoUrl ?? null }}
                  />
                </div>
              </details>
            )}
            {!editParent && (
              <div className="space-y-2 rounded-lg border border-zinc-800 p-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Sub-groups</p>
                <p className="text-xs text-zinc-500">Split this team up, like Pitchers, Catchers, Infield. Save the team first if you just changed who&apos;s on it.</p>
                {groups.filter(x => x.parentId === editing).map(sg => (
                  <button key={sg.id} onClick={() => startEdit(sg)} className="w-full flex items-center justify-between rounded-md px-2 py-2 text-left hover:bg-zinc-800/50">
                    <span className="text-sm text-white">{sg.name}</span>
                    <span className="text-xs text-zinc-500">{sg.athleteIds.length} athletes · Edit</span>
                  </button>
                ))}
                <div className="flex gap-2">
                  <input
                    value={newSub}
                    onChange={e => setNewSub(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') add(editing) }}
                    placeholder="e.g. Pitchers"
                    className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <Button size="sm" variant="secondary" onClick={() => add(editing)} loading={busy} disabled={!newSub.trim()}>
                    <Plus className="w-4 h-4" /> Add
                  </Button>
                </div>
              </div>
            )}
            {error && <p className="text-sm text-red-400">{error}</p>}
            <div className="flex items-center gap-2">
              <button onClick={() => remove(editing)} className="p-2 text-zinc-500 hover:text-red-400" title="Delete group">
                <Trash2 className="w-4 h-4" />
              </button>
              <div className="flex-1" />
              <Button variant="ghost" size="sm" onClick={() => { const par = editParent; setEditing(null); if (par) startEdit(par) }}>Back</Button>
              <Button size="sm" onClick={save} loading={busy}>Save group</Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-zinc-400">
              Teams or groups like &ldquo;FRC Baseball&rdquo; or &ldquo;Morning lift&rdquo;. Open a team to add sub-groups like &ldquo;Pitchers&rdquo; and &ldquo;Catchers&rdquo;. An athlete can be in more than one.
            </p>
            {groups.length > 0 && (
              <div className="rounded-lg border border-zinc-800 divide-y divide-zinc-800">
                {groups.map(g => (
                  <button key={g.id} onClick={() => startEdit(g)} className={cn('w-full flex items-center justify-between px-3 text-left hover:bg-zinc-800/50', g.parentId ? 'py-2 pl-8' : 'py-3')}>
                    <span className={cn('flex items-center gap-1.5', g.parentId ? 'text-sm text-zinc-300' : 'text-sm text-white')}>
                      {g.parentId && <CornerDownRight className="w-3.5 h-3.5 text-zinc-600" />}{g.name}
                    </span>
                    <span className="text-xs text-zinc-500">{g.athleteIds.length} athletes · Edit</span>
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={newName}
                onChange={e => setNewName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') add() }}
                placeholder="New team or group name"
                className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <Button size="sm" onClick={() => add()} loading={busy} disabled={!newName.trim()}>
                <Plus className="w-4 h-4" /> Add
              </Button>
            </div>
            {error && <p className="text-sm text-red-400">{error}</p>}
          </div>
        )}
      </Modal>
    </div>
  )
}
