'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { sendPushToUsers } from '@/lib/push'
import { actingCoach } from '@/lib/acting'

// Group chats: everyone in the chat sees every message and reply.

/** You, or the coach an admin is "viewing as" */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function me(supabase: any): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const c = await actingCoach(supabase, user.id)
  return c?.viewing && c.user_id ? c.user_id : user.id
}

const short = (t: string) => (t.length > 140 ? t.slice(0, 137) + '…' : t)

export type ChatSummary = { id: string; name: string; lastMessage: string; lastAt: string; unread: number; members: number; mine: boolean }

export async function listMyChats(): Promise<ChatSummary[]> {
  const supabase = createClient()
  const uid = await me(supabase)
  if (!uid) return []
  const { data: mem, error } = await supabase.from('chat_members').select('chat_id, last_read_at').eq('user_id', uid)
  if (error || !mem?.length) return []
  const ids = mem.map((m: { chat_id: string }) => m.chat_id)
  const [{ data: chats }, { data: msgs }, { data: counts }] = await Promise.all([
    supabase.from('chat_groups').select('id, name, created_by, created_at').in('id', ids),
    supabase.from('chat_messages').select('chat_id, sender_id, content, created_at').in('chat_id', ids).order('created_at', { ascending: false }).limit(1000),
    supabase.from('chat_members').select('chat_id').in('chat_id', ids),
  ])
  const readAt = new Map(mem.map((m: { chat_id: string; last_read_at: string }) => [m.chat_id, m.last_read_at]))
  return ((chats ?? []) as { id: string; name: string; created_by: string | null; created_at: string }[]).map(c => {
    const list = ((msgs ?? []) as { chat_id: string; sender_id: string; content: string; created_at: string }[]).filter(m => m.chat_id === c.id)
    const last = list[0]
    const seen = readAt.get(c.id) ?? ''
    return {
      id: c.id,
      name: c.name,
      lastMessage: last?.content ?? '',
      lastAt: last?.created_at ?? c.created_at,
      unread: list.filter(m => m.sender_id !== uid && m.created_at > seen).length,
      members: ((counts ?? []) as { chat_id: string }[]).filter(x => x.chat_id === c.id).length,
      mine: c.created_by === uid,
    }
  }).sort((a, b) => b.lastAt.localeCompare(a.lastAt))
}

export type ChatMessage = { id: string; sender_id: string; content: string; created_at: string }

export async function loadChat(chatId: string) {
  const supabase = createClient()
  const uid = await me(supabase)
  if (!uid) return { error: 'Not signed in' }
  const [{ data: people }, { data: msgs }, { data: chat }] = await Promise.all([
    supabase.rpc('chat_people', { cid: chatId }),
    supabase.from('chat_messages').select('id, sender_id, content, created_at').eq('chat_id', chatId).order('created_at', { ascending: false }).limit(300),
    supabase.from('chat_groups').select('name, created_by').eq('id', chatId).maybeSingle(),
  ])
  if (!chat) return { error: 'Chat not found' }
  await supabase.from('chat_members').update({ last_read_at: new Date().toISOString() }).eq('chat_id', chatId).eq('user_id', uid)
  return {
    me: uid,
    name: chat.name as string,
    mine: chat.created_by === uid,
    people: (people ?? []) as { user_id: string; name: string; kind: string }[],
    messages: ((msgs ?? []) as ChatMessage[]).reverse(),
  }
}

export async function sendChatMessage(chatId: string, content: string) {
  const supabase = createClient()
  const uid = await me(supabase)
  if (!uid) return { error: 'Not signed in' }
  const text = content.trim()
  if (!text) return { error: 'Write a message first.' }
  const { data: row, error } = await supabase.from('chat_messages').insert({ chat_id: chatId, sender_id: uid, content: text.slice(0, 4000) }).select('id, sender_id, content, created_at').single()
  if (error) return { error: error.message }
  await supabase.from('chat_members').update({ last_read_at: new Date().toISOString() }).eq('chat_id', chatId).eq('user_id', uid)
  try {
    const [{ data: people }, { data: chat }] = await Promise.all([
      supabase.rpc('chat_people', { cid: chatId }),
      supabase.from('chat_groups').select('name').eq('id', chatId).maybeSingle(),
    ])
    const list = (people ?? []) as { user_id: string; name: string; kind: string }[]
    const from = list.find(p => p.user_id === uid)
    const others = list.filter(p => p.user_id !== uid)
    const body = `${from?.kind === 'coach' ? 'Coach ' : ''}${from?.name ?? 'Someone'}: ${short(text)}`
    await Promise.all([
      sendPushToUsers(others.filter(p => p.kind === 'athlete').map(p => p.user_id), { title: chat?.name ?? 'Group chat', body, url: '/athlete/messages' }),
      sendPushToUsers(others.filter(p => p.kind !== 'athlete').map(p => p.user_id), { title: chat?.name ?? 'Group chat', body, url: '/coach/messages' }),
    ])
  } catch (e) {
    console.error('chat push failed', e)
  }
  return { ok: true, message: row as ChatMessage }
}

/** Start a group chat with picked teams / sub-groups / athletes and post the first message */
export async function createGroupChat(target: { groupIds: string[]; athleteIds: string[] }, name: string, firstMessage: string) {
  const supabase = createClient()
  const uid = await me(supabase)
  if (!uid) return { error: 'Not signed in' }
  if (!name.trim()) return { error: 'Give the chat a name.' }
  const ids = new Set<string>(target.athleteIds)
  if (target.groupIds.length) {
    const { data: members } = await supabase.from('athlete_group_members').select('athlete_id').in('group_id', target.groupIds)
    ;(members ?? []).forEach((m: { athlete_id: string }) => ids.add(m.athlete_id))
  }
  if (!ids.size) return { error: 'Pick a team, group or athletes.' }
  const { data: rows } = await supabase.from('athletes').select('user_id').in('id', Array.from(ids)).not('user_id', 'is', null)
  const users = Array.from(new Set((rows ?? []).map((r: { user_id: string }) => r.user_id)))
  if (!users.length) return { error: 'None of these athletes have signed up yet.' }
  const { data: chatId, error } = await supabase.rpc('create_group_chat', { p_name: name, p_members: users })
  if (error) return { error: /create_group_chat/.test(error.message) ? 'Run group_chats.sql in Supabase first.' : error.message }
  if (firstMessage.trim()) {
    const res = await sendChatMessage(chatId as string, firstMessage)
    if ('error' in res && res.error) return { error: res.error }
  }
  revalidatePath('/coach/messages')
  return { ok: true, chatId: chatId as string, count: users.length, skipped: ids.size - users.length }
}

export async function deleteChat(chatId: string) {
  const supabase = createClient()
  const { data, error } = await supabase.from('chat_groups').delete().eq('id', chatId).select('id')
  if (error) return { error: error.message }
  if (!data?.length) return { error: 'Only the person who started the chat can delete it.' }
  return { ok: true }
}
