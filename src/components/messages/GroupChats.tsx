'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, Send, Trash2, Users } from 'lucide-react'
import { listMyChats, loadChat, sendChatMessage, deleteChat, type ChatSummary, type ChatMessage } from '@/app/actions/chats'
import { cn, initials } from '@/lib/utils'

/** Your group chats, refreshed every 15 seconds */
export function useGroupChats() {
  const [chats, setChats] = useState<ChatSummary[]>([])
  const refresh = useCallback(() => { listMyChats().then(setChats).catch(() => {}) }, [])
  useEffect(() => {
    refresh()
    const t = setInterval(refresh, 15000)
    return () => clearInterval(t)
  }, [refresh])
  return { chats, refresh }
}

/** "Group chats" section for the left-hand list */
export function ChatListSection({ chats, selectedId, onSelect }: { chats: ChatSummary[]; selectedId: string | null; onSelect: (c: ChatSummary) => void }) {
  if (!chats.length) return null
  return (
    <div>
      <p className="sticky top-0 z-10 bg-zinc-900 px-4 pt-4 pb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 border-b border-zinc-800">Group chats</p>
      <div className="divide-y divide-zinc-800">
        {chats.map(c => (
          <button
            key={c.id}
            onClick={() => onSelect(c)}
            className={cn('w-full text-left px-4 py-3 hover:bg-zinc-800/50 transition-colors', selectedId === c.id && 'bg-zinc-800/50')}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-purple-600/20 text-purple-300"><Users className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{c.name}</p>
                  <p className="text-xs text-zinc-500 truncate">{c.lastMessage || `${c.members} people`}</p>
                </div>
              </div>
              {c.unread > 0 && (
                <span className="bg-blue-600 text-white text-xs rounded-full min-w-5 h-5 px-1.5 flex items-center justify-center shrink-0">{c.unread}</span>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  )
}

/** One group chat: everyone's messages with their names, and a box to reply */
export function GroupChatPanel({ chatId, onBack, onChanged }: { chatId: string; onBack: () => void; onChanged?: () => void }) {
  const [data, setData] = useState<{ me: string; name: string; mine: boolean; people: { user_id: string; name: string; kind: string }[]; messages: ChatMessage[] } | null>(null)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [showPeople, setShowPeople] = useState(false)
  const bottom = useRef<HTMLDivElement>(null)
  const count = useRef(0)

  const load = useCallback(async () => {
    const res = await loadChat(chatId)
    if ('error' in res) { setError(res.error ?? 'Could not load the chat'); return }
    setData(res)
  }, [chatId])

  useEffect(() => {
    setData(null); setError('')
    load().then(() => onChanged?.())
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [load]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const n = data?.messages.length ?? 0
    if (n !== count.current) { count.current = n; bottom.current?.scrollIntoView({ behavior: 'smooth' }) }
  }, [data])

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true)
    const res = await sendChatMessage(chatId, text)
    setBusy(false)
    if ('error' in res && res.error) { setError(res.error); return }
    setText('')
    if ('message' in res && res.message) setData(d => (d ? { ...d, messages: [...d.messages, res.message!] } : d))
    onChanged?.()
  }

  async function remove() {
    if (!confirm('Delete this group chat for everyone?')) return
    const res = await deleteChat(chatId)
    if ('error' in res && res.error) { setError(res.error); return }
    onChanged?.()
    onBack()
  }

  const nameOf = (uid: string) => data?.people.find(p => p.user_id === uid)
  return (
    <>
      <div className="shrink-0 flex items-center gap-3 border-b border-zinc-800 px-4 py-3">
        <button type="button" onClick={onBack} className="md:hidden -ml-2 p-1 text-zinc-400 hover:text-white" aria-label="Back"><ChevronLeft className="w-5 h-5" /></button>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-purple-600/20 text-purple-300"><Users className="h-4 w-4" /></span>
        <button type="button" onClick={() => setShowPeople(s => !s)} className="min-w-0 flex-1 text-left">
          <p className="text-sm font-semibold text-white truncate">{data?.name ?? 'Group chat'}</p>
          <p className="text-xs text-zinc-500 truncate">{data ? `${data.people.length} people · tap to ${showPeople ? 'hide' : 'see'} who` : 'Loading…'}</p>
        </button>
        {data?.mine && (
          <button onClick={remove} className="p-1.5 text-zinc-500 hover:text-red-400" title="Delete chat"><Trash2 className="h-4 w-4" /></button>
        )}
      </div>
      {showPeople && data && (
        <div className="shrink-0 flex flex-wrap gap-1.5 border-b border-zinc-800 px-4 py-2">
          {data.people.map(p => (
            <span key={p.user_id} className={cn('rounded-full px-2 py-0.5 text-[11px]', p.kind === 'athlete' ? 'bg-zinc-800 text-zinc-300' : 'bg-blue-600/20 text-blue-200')}>
              {p.kind === 'coach' ? 'Coach ' : ''}{p.name}
            </span>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {error && <p className="text-sm text-red-400">{error}</p>}
        {data && data.messages.length === 0 && <p className="text-center text-sm text-zinc-500 py-8">No messages yet. Say hi to the group.</p>}
        {data?.messages.map((m, i) => {
          const mine = m.sender_id === data.me
          const who = nameOf(m.sender_id)
          const showName = !mine && data.messages[i - 1]?.sender_id !== m.sender_id
          return (
            <div key={m.id} className={cn('flex gap-2', mine ? 'justify-end' : 'justify-start')}>
              {!mine && (
                <span className={cn('mt-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold', who?.kind === 'athlete' ? 'bg-zinc-800 text-zinc-300' : 'bg-blue-600/30 text-blue-200', !showName && 'invisible')}>
                  {initials(who?.name ?? '?')}
                </span>
              )}
              <div className={cn('max-w-[75%]', mine && 'text-right')}>
                {showName && <p className="mb-0.5 text-[11px] text-zinc-500">{who?.kind === 'coach' ? 'Coach ' : ''}{who?.name ?? 'Someone'}</p>}
                <div className={cn('inline-block rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words text-left', mine ? 'bg-blue-600 text-white rounded-br-md' : 'bg-zinc-800 text-zinc-100 rounded-bl-md')}>
                  {m.content}
                </div>
                <p className="mt-0.5 text-[10px] text-zinc-600">{new Date(m.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
              </div>
            </div>
          )
        })}
        <div ref={bottom} />
      </div>
      <form onSubmit={send} className="shrink-0 flex gap-2 border-t border-zinc-800 px-4 py-3">
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="Message the group..."
          className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button type="submit" disabled={busy || !text.trim()} className="flex items-center justify-center rounded-lg bg-blue-600 px-3 text-white disabled:opacity-50" aria-label="Send">
          <Send className="h-4 w-4" />
        </button>
      </form>
    </>
  )
}
