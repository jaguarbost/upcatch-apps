'use client'

import { Check, Search, Send, Users, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { discoveryCover, type DiscoveryEvent } from '@/lib/discovery-events'
import { useUpCatch } from './app-provider'
import { PersonAvatar, PrimaryButton } from './primitives'
import { pendingEventInvites } from '@/lib/message-delivery'
import { readWithSignal } from '@/lib/network-work'

type InviteFriend = { id: string; name: string; photo: string; initials: string; invited: boolean }

export function EventInviteSheet({ event, invited, onClose, onSent }: {
  event: DiscoveryEvent; invited: string[]; onClose: () => void; onSent: (ids: string[]) => void
}) {
  const { state } = useUpCatch()
  const signedIn = Boolean(state.live)
  const dialog = useRef<HTMLDialogElement>(null)
  const working = useRef(false)
  const [friends, setFriends] = useState<InviteFriend[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    let active = true
    const controller=new AbortController()
    if (!signedIn) { setLoading(false); setError('Sign in to invite your friends.'); return }
    void (async () => {
      try {
      const { data, error } = await readWithSignal(createClient().rpc('list_discovery_friends', { p_event: event.id }),controller.signal)
      if (!active) return
      if (error) setError('Friends could not be loaded. Close this window and try again.')
      else setFriends((data ?? []).map((friend: { id: string; name: string; invited: boolean }) => ({ ...friend, photo: '/api/friend-photo?id=' + encodeURIComponent(friend.id), initials: friend.name.slice(0, 2).toUpperCase(), invited: friend.invited || invited.includes(friend.id) })))
      setLoading(false)
      } catch { if (active) { setError('Friends could not be loaded. Please close and try again.'); setLoading(false) } }
    })()
    return () => { active = false;controller.abort() }
  }, [event.id, signedIn, invited])
  const visible = friends.filter(friend => friend.name.toLowerCase().includes(query.trim().toLowerCase()))
  async function send() {
    if (working.current || !selected.length || !signedIn) return
    working.current = true; setBusy(true); setError('')
    const key=state.live!.memberId+':'+event.id
    try {
        const previous=pendingEventInvites.get(key)
        if(previous){
          const {data,error}=await createClient().rpc('list_discovery_friends',{p_event:event.id})
          if(error)throw Error('Previous invitations could not be checked. Reconnect before retrying.')
          const invitedIds=new Set<string>((data??[]).filter((friend:{invited:boolean})=>friend.invited).map((friend:{id:string})=>friend.id))
          pendingEventInvites.delete(key)
          if(previous.every(id=>invitedIds.has(id))){onSent(previous);return}
          setFriends(current=>current.map(friend=>({...friend,invited:friend.invited||invitedIds.has(friend.id)})))
          setSelected(current=>current.filter(id=>!invitedIds.has(id)))
          setError('Previous invitations checked. Tap Send again to retry the remaining friends.');return
        }
        pendingEventInvites.set(key,[...selected])
        const { error } = await createClient().rpc('invite_discovery_friends', { p_event: event.id, p_friends: selected })
        if (error) {if(error.code&&/^[0-9A-Z]{5}$/.test(error.code))pendingEventInvites.delete(key);throw new Error(error.code === 'P0001' ? error.message : 'Invites could not be sent. Please try again.')}
      pendingEventInvites.delete(key)
      void fetch('/api/notifications', { method: 'POST' }).catch(() => undefined)
      onSent(selected)
    } catch (error) { setError(error instanceof Error ? error.message : 'Invites could not be sent. Please try again.') }
    finally { working.current = false; setBusy(false) }
  }
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); if (!working.current) onClose() }} aria-labelledby="event-invite-title"
    className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_1.5rem)] max-w-md overflow-y-auto rounded-[1.75rem] border border-border bg-card p-5 text-foreground shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm">
    <div className="flex items-center justify-between gap-3"><h2 id="event-invite-title" className="font-display text-2xl font-extrabold">Who’s coming with you?</h2><button type="button" onClick={onClose} disabled={busy} aria-label="Close friend picker" className="press grid size-10 shrink-0 place-items-center rounded-full bg-muted"><X className="size-4" aria-hidden="true" /></button></div>
    <div className="mt-4 flex items-center gap-3 rounded-2xl bg-muted/70 p-3"><img src={discoveryCover(event)} alt="" className="size-14 shrink-0 rounded-full object-cover" /><div><p className="text-[10px] font-extrabold uppercase tracking-wide text-primary">{event.category}</p><p className="mt-0.5 font-display text-sm font-extrabold">{event.title}</p></div></div>
    <p className="mt-3 text-sm text-muted-foreground">Pick your friends. Their invitation will appear inside UpCatch.</p>
    <label className="mt-4 flex items-center gap-2 rounded-xl border border-border px-3 py-3"><Search className="size-4 text-muted-foreground" aria-hidden="true" /><input aria-label="Search friends" placeholder="Find a friend" value={query} onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
    <div className="mt-3 flex items-center justify-between"><span className="text-xs font-semibold text-muted-foreground">{selected.length} selected · Up to 10 at a time</span><button type="button" disabled={busy || loading} onClick={() => setSelected(visible.filter(friend => !friend.invited).slice(0, 10).map(friend => friend.id))} className="press min-h-10 text-xs font-bold text-primary">Select all</button></div>
    <div className="max-h-[35dvh] space-y-1 overflow-y-auto pb-1">
      {loading ? <p role="status" className="py-6 text-center text-sm text-muted-foreground">Loading friends…</p> : visible.length === 0 ? <div className="py-7 text-center text-sm text-muted-foreground"><Users className="mx-auto mb-2 size-7 text-primary" aria-hidden="true" />{query ? 'No friends match your search.' : 'Your friends in this city will appear here.'}</div> : visible.map(friend => <label key={friend.id} className={`flex min-h-16 cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 transition-colors ${selected.includes(friend.id) ? 'bg-primary/5' : 'hover:bg-muted/60'} ${friend.invited ? 'opacity-60' : ''}`}>
        <PersonAvatar photo={friend.photo} initials={friend.initials} size={42} />
        <span className="min-w-0 flex-1 truncate text-sm font-bold">{friend.name}{friend.invited && <span className="mt-0.5 block text-xs font-normal text-primary">Already invited</span>}</span>
        <input type="checkbox" aria-label={`Invite ${friend.name}`} checked={friend.invited || selected.includes(friend.id)} disabled={busy || friend.invited || selected.length >= 10 && !selected.includes(friend.id)} onChange={event => setSelected(current => event.target.checked ? [...current, friend.id] : current.filter(id => id !== friend.id))} className="size-5 shrink-0 accent-primary" />
        {friend.invited && <Check className="size-4 text-primary" aria-hidden="true" />}
      </label>)}
    </div>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    <PrimaryButton onClick={() => void send()} disabled={busy || loading || selected.length === 0} className="mt-4 h-12 w-full text-base"><Send className="size-4" aria-hidden="true" />{busy ? 'Sending invitations…' : `Send ${selected.length === 1 ? 'invite' : 'invites'}${selected.length ? ` (${selected.length})` : ''}`}</PrimaryButton>
    <p className="mt-2 text-center text-[11px] text-muted-foreground">Invites go only to the friends you select.</p>
  </dialog>
}
