'use client'

import { useEffect, useMemo, useState } from 'react'
import { Users, Send, Search, CornerDownRight, Check } from 'lucide-react'
import { Modal } from '@/components/ui/Modal'
import { Button } from '@/components/ui/Button'
import { listGroups, listMyAthletes, type Group } from '@/app/actions/groups'
import { messageAthletes } from '@/app/actions/messages'
import { createGroupChat } from '@/app/actions/chats'
import { cn } from '@/lib/utils'

/** Message a whole team, sub-groups, or hand-picked athletes. Each athlete gets it in their own thread. */
export function GroupMessage({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent?: (chatId?: string) => void }) {
  // 'each' = everyone gets a private copy; 'chat' = one group chat where everyone sees replies
  const [mode, setMode] = useState<'each' | 'chat'>('chat')
  const [chatName, setChatName] = useState('')
  const [groups, setGroups] = useState<Group[]>([])
  const [roster, setRoster] = useState<{ id: string; name: string }[]>([])
  const [groupIds, setGroupIds] = useState<string[]>([])
  const [athleteIds, setAthleteIds] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null)

  useEffect(() => {
    if (!open) return
    listGroups().then(setGroups).catch(() => {})
    listMyAthletes().then(setRoster).catch(() => {})
  }, [open])

  // Everyone who'll get it (from picked groups + picked athletes)
  const picked = useMemo(() => {
    const s = new Set(athleteIds)
    groups.filter(g => groupIds.includes(g.id)).forEach(g => g.athleteIds.forEach(id => s.add(id)))
    return roster.filter(a => s.has(a.id))
  }, [groupIds, athleteIds, groups, roster])

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter(x => x !== id) : [...list, id])

  const autoName = groups.filter(g => groupIds.includes(g.id)).map(g => g.name).join(' + ') || (picked.length ? `${picked.length} athletes` : '')

  async function send() {
    setBusy(true); setMsg(null)
    if (mode === 'chat') {
      const res = await createGroupChat({ groupIds, athleteIds }, chatName.trim() || autoName, text)
      setBusy(false)
      if ('error' in res && res.error) { setMsg({ t: res.error, ok: false }); return }
      const r = res as { chatId: string; count: number; skipped: number }
      setText(''); setChatName('')
      onSent?.(r.chatId)
      onClose()
      return
    }
    const res = await messageAthletes({ groupIds, athleteIds }, text)
    setBusy(false)
    if ('error' in res && res.error) { setMsg({ t: res.error, ok: false }); return }
    const r = res as { count: number; skipped: number }
    setMsg({ t: `Sent to ${r.count} athlete${r.count === 1 ? '' : 's'}.${r.skipped > 0 ? ` ${r.skipped} haven't signed up yet.` : ''}`, ok: true })
    setText('')
    onSent?.()
  }

  const shown = roster.filter(a => a.name.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <Modal open={open} onClose={onClose} title="Group message">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {([
            ['chat', 'Group chat', 'Everyone sees all replies'],
            ['each', 'Separate messages', 'Each gets a private copy'],
          ] as const).map(([v, label, sub]) => (
            <button
              key={v}
              type="button"
              onClick={() => setMode(v)}
              className={cn('rounded-lg border px-3 py-2 text-left', mode === v ? 'border-blue-500 bg-blue-600/20' : 'border-zinc-700 hover:border-zinc-500')}
            >
              <span className="block text-sm font-medium text-white">{label}</span>
              <span className="block text-[11px] text-zinc-400">{sub}</span>
            </button>
          ))}
        </div>
        {groups.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Teams &amp; groups</p>
            <div className="flex flex-wrap gap-2">
              {groups.map(g => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => toggle(groupIds, setGroupIds, g.id)}
                  className={cn(
                    'flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium',
                    groupIds.includes(g.id) ? 'border-blue-500 bg-blue-600/20 text-white' : 'border-zinc-700 text-zinc-300 hover:text-white'
                  )}
                >
                  {g.parentId && <CornerDownRight className="h-3 w-3 text-zinc-500" />}
                  {g.parentId ? `${groups.find(p => p.id === g.parentId)?.name ?? ''} › ${g.name}` : g.name}
                  <span className="opacity-60">{g.athleteIds.length}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Or pick athletes</p>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search athletes" className="w-full rounded-lg border border-zinc-700 bg-zinc-800 py-2 pl-9 pr-3 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500" />
          </div>
          <div className="max-h-44 overflow-y-auto rounded-lg border border-zinc-800 divide-y divide-zinc-800">
            {shown.map(a => {
              const on = athleteIds.includes(a.id)
              const viaGroup = !on && picked.some(p => p.id === a.id)
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => { if (!viaGroup) toggle(athleteIds, setAthleteIds, a.id) }}
                  className={cn('flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-zinc-800/50', viaGroup && 'cursor-default')}
                >
                  {/* Team color check box (blue, or the coach's branding color) */}
                  <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on || viaGroup ? 'border-blue-600 bg-blue-600 text-white' : 'border-zinc-500')}>
                    {(on || viaGroup) && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                  <span className="flex-1 truncate text-white">{a.name}</span>
                  {viaGroup && <span className="text-[11px] text-zinc-500">in a picked group</span>}
                </button>
              )
            })}
            {shown.length === 0 && <p className="px-3 py-3 text-xs text-zinc-500">No athletes.</p>}
          </div>
        </div>

        <div className="flex items-center gap-2 text-sm text-zinc-300">
          <Users className="h-4 w-4 text-blue-400" />
          {picked.length ? <>Going to <b className="text-white">{picked.length}</b> athlete{picked.length === 1 ? '' : 's'}</> : <span className="text-zinc-500">Pick who gets it</span>}
        </div>

        {mode === 'chat' && (
          <input
            value={chatName}
            onChange={e => setChatName(e.target.value)}
            placeholder={autoName ? `Chat name (${autoName})` : 'Chat name, e.g. Pitchers'}
            maxLength={80}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        )}
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          rows={4}
          placeholder="Write your message..."
          className="w-full resize-none rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <p className="text-xs text-zinc-500">
          {mode === 'chat'
            ? 'Starts a group chat. Everyone in it sees every message and reply, and gets a phone notification if they turned them on.'
            : 'Each athlete gets it as a private message from you. Replies come back to you one by one.'}
        </p>
        {msg && <p className={cn('text-sm', msg.ok ? 'text-green-400' : 'text-red-400')}>{msg.t}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Close</Button>
          <Button size="sm" onClick={send} loading={busy} disabled={(mode === 'each' && !text.trim()) || !picked.length}>
            <Send className="h-4 w-4" /> {mode === 'chat' ? 'Start chat' : `Send to ${picked.length || ''}`}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
