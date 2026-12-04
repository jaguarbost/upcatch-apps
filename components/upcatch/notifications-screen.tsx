'use client'

import { ArrowLeft, Bell, CheckCheck, ChevronRight, Inbox } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { SingleRead, pollReads, readWithSignal } from '@/lib/network-work'
import { createClient } from '@/lib/supabase/client'
import { useUpCatch, type Tab } from './app-provider'
import { useNudgeClock } from './use-nudge-clock'
import { nudgeTimeLeft, nudgeTimerLabel } from '@/lib/nudge-expiry'

type Notification = {
  id: string
  title: string
  body: string
  destination: 'map' | 'wall' | 'messages' | 'meetups' | 'nudges'
  chat: 'live' | 'scheduled' | 'friend' | null
  post_id: string | null
  peer_id: string | null
  created_at: string
  read_at: string | null
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function NotificationsScreen() {
  const { state, actions } = useUpCatch()
  const [items, setItems] = useState<Notification[]>([])
  const [loading, setLoading] = useState(Boolean(state.live))
  const [error, setError] = useState('')
  const [markingAll,setMarkingAll] = useState(false)
  const request=useRef(new SingleRead())
  const now = useNudgeClock()
  const visibleItems = items.filter(item => item.destination !== 'nudges' || nudgeTimeLeft(item.created_at, now) > 0)

  const refresh = useCallback(() => request.current.run(async signal => {
    if (!state.live) { setLoading(false); return }
    try {
    const { data, error: queryError } = await readWithSignal(createClient().from('member_notifications')
      .select('id,title,body,destination,chat,post_id,peer_id,created_at,read_at')
      .order('created_at', { ascending: false }).limit(50),signal)
    if(signal.aborted)return
    if (queryError) {setError('Notifications could not be loaded. Please try again.');throw queryError}
    else { setItems((data ?? []) as Notification[]); setError('') }
    } finally{if(!signal.aborted)setLoading(false)}
  }), [state.live])

  useEffect(() => {
    const loop=pollReads(async()=>{await refresh()},10000)
    const onFocus = () => loop.wake()
    window.addEventListener('focus', onFocus)
    return () => { loop.stop();request.current.cancel();window.removeEventListener('focus', onFocus) }
  }, [refresh])

  const markAllRead=async()=>{
    if(!state.live||markingAll)return
    setMarkingAll(true);setError('')
    try {
      const readAt=new Date().toISOString()
      const {error:updateError}=await createClient().from('member_notifications')
        .update({read_at:readAt}).eq('user_id',state.live.memberId).is('read_at',null)
      if(updateError){setError('Notifications could not be marked as read. Please retry.');return}
      setItems(current=>current.map(item=>item.read_at?item:{...item,read_at:readAt}))
      window.dispatchEvent(new Event('upcatch:notifications-updated'))
      actions.showToast('All notifications marked as read.')
      void refresh().catch(()=>undefined)
    } catch {setError('Connection lost. Please try again.')}
    finally {setMarkingAll(false)}
  }

  const open = async (item: Notification) => {
    if (item.destination === 'nudges' && nudgeTimeLeft(item.created_at, Date.now()) <= 0) return
    if (!item.read_at && state.live) {
      const { error: updateError } = await createClient().from('member_notifications')
        .update({ read_at: new Date().toISOString() }).eq('id', item.id)
      if (updateError) { setError('This notification could not be marked as read. Please retry.'); return }
      setItems(current => current.map(row => row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row))
      window.dispatchEvent(new Event('upcatch:notifications-updated'))
    }
    if (item.destination === 'nudges' && item.peer_id && uuid.test(item.peer_id)) actions.openFriendChat(item.peer_id)
    else if (item.destination === 'messages') {
      if (item.chat === 'scheduled' && item.post_id && uuid.test(item.post_id)) actions.openMessages('scheduled', item.post_id)
      else if (item.chat === 'friend' && item.peer_id && uuid.test(item.peer_id)) actions.openFriendChat(item.peer_id)
      else if (item.chat === 'live') actions.openMessages('live')
      else actions.setTab('messages')
    } else actions.setTab(item.destination as Tab)
  }

  return <main className="absolute inset-0 z-20 flex flex-col bg-background animate-in fade-in duration-200">
    <header className="flex items-center gap-3 px-5 pt-[max(env(safe-area-inset-top),1.25rem)] pb-4">
      <button type="button" onClick={() => actions.setTab('map')} aria-label="Back to map" className="press grid size-11 place-items-center rounded-full bg-card"><ArrowLeft className="size-5" aria-hidden="true" /></button>
      <div className="flex-1"><h1 className="font-display text-3xl font-extrabold">Notifications</h1><p className="text-sm text-muted-foreground">See what brought you back to UpCatch.</p></div>
      <Bell className="size-6 text-primary" aria-hidden="true" />
    </header>
    <div className="flex justify-end px-4 pb-3"><button type="button" onClick={()=>{void markAllRead()}} disabled={!state.live||loading||markingAll} aria-busy={markingAll} className="press inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary/10 px-3 text-sm font-bold text-primary disabled:opacity-50"><CheckCheck className="size-4" aria-hidden="true" />{markingAll?'Marking as read...':'Mark all read'}</button></div>
    <div className="flex-1 overflow-y-auto px-4 pb-28">
      {error && <p role="alert" className="mb-3 rounded-2xl bg-primary/10 px-4 py-3 text-sm font-semibold text-primary">{error}</p>}
      {loading ? <p className="py-8 text-center text-sm text-muted-foreground">Loading notifications…</p>
        : visibleItems.length ? <ul className="space-y-2">{visibleItems.map(item => <li key={item.id} className="rounded-3xl bg-card">
          <button type="button" onClick={() => { void open(item) }} className="press flex w-full items-center gap-3 rounded-3xl p-4 text-left">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><Bell className="size-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 font-display font-extrabold">{item.title}{!item.read_at && <span className="size-2 shrink-0 rounded-full bg-live" aria-label="Unread" />}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{item.body}</span>
              <span className="mt-2 block text-xs text-muted-foreground">{item.destination === 'nudges' ? `Tap to chat · ${nudgeTimerLabel(nudgeTimeLeft(item.created_at, now))} remaining` : new Date(item.created_at).toLocaleString('en-GB')}</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        </li>)}</ul> : <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <span className="grid size-20 place-items-center rounded-full bg-muted"><Inbox className="size-8 text-muted-foreground" aria-hidden="true" /></span>
          <h2 className="font-display text-xl font-extrabold">Nothing new yet</h2>
          <p className="text-sm text-muted-foreground">Meetup updates, messages and friend nudges will appear here.</p>
        </div>}
    </div>
  </main>
}
