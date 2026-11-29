'use client'

import { useEffect, useState } from 'react'
import { CalendarDays, MessageCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { discoveryCover, type DiscoveryEvent } from '@/lib/discovery-events'
import { useUpCatch } from './app-provider'

type EventPlan = { id: string; event_id: string; friend_id: string; friend_name: string; status: 'pending' | 'accepted'; sender_is_me: boolean; event_data: DiscoveryEvent }

export function DiscoveryPlans({ friendId, onCount }: { friendId?: string; onCount?: (count: number) => void }) {
  const { state, actions } = useUpCatch()
  const [plans, setPlans] = useState<EventPlan[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!state.live) return
    let active = true
    const load = async () => {
      try {
        const { data, error } = await createClient().rpc('my_discovery_plans', { p_friend: friendId ?? null })
        if (!active || error) return
        const next = ((data ?? []) as EventPlan[]).filter(plan => friendId || plan.status === 'accepted')
        setPlans(next); onCount?.(next.length)
      } catch { /* Preserve the last known plans during reconnects. */ }
    }
    void load()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, 10000)
    const refresh = () => { if (document.visibilityState === 'visible') void load() }
    window.addEventListener('upcatch:native-resume', refresh)
    window.addEventListener('upcatch:discovery-plans-updated', refresh)
    return () => {
      active = false; window.clearInterval(timer)
      window.removeEventListener('upcatch:native-resume', refresh)
      window.removeEventListener('upcatch:discovery-plans-updated', refresh)
    }
  }, [state.live, friendId, onCount])

  async function respond(plan: EventPlan, accept: boolean) {
    if (busy) return
    setBusy(plan.id); setError('')
    try {
      const { error } = await createClient().rpc('respond_discovery_invite', { p_invite: plan.id, p_accept: accept })
      if (error) { setError(error.code === 'P0001' ? error.message : 'Could not save your response. Please retry.'); return }
      setPlans(current => accept ? current.map(item => item.id === plan.id ? { ...item, status: 'accepted' } : item) : current.filter(item => item.id !== plan.id))
      actions.showToast(accept ? "It's on! Your event is in My meetups." : 'Invitation declined.')
      window.dispatchEvent(new Event('upcatch:discovery-plans-updated'))
      void fetch('/api/notifications', { method: 'POST' }).catch(() => undefined)
    } catch { setError('Could not save your response. Please retry.') }
    finally { setBusy(null) }
  }
  if (!plans.length) return null
  return <section aria-label={friendId ? 'Event invitations in this chat' : 'Scheduled event invites'} className="space-y-3">
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {plans.map(plan => <article key={plan.id} className="rounded-3xl border border-border bg-card p-4">
      <div className="flex items-center gap-3"><img src={discoveryCover(plan.event_data)} alt="" className="size-14 rounded-full object-cover" /><div className="min-w-0"><p className="text-xs font-extrabold text-primary">{plan.status === 'accepted' ? "It's on! · Scheduled invite" : plan.sender_is_me ? 'Invitation sent · Awaiting reply' : `${plan.friend_name} invited you`}</p><h2 className="mt-1 font-display font-extrabold">{plan.event_data.title}</h2></div></div>
      <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><CalendarDays className="size-4 shrink-0" />{plan.event_data.date_label || new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: state.live?.timezone ?? 'Europe/London' }).format(new Date(plan.event_data.starts_at))}</p>
      <p className="mt-1 text-sm text-muted-foreground">{plan.event_data.venue_name} · With {plan.friend_name}</p>
      {plan.status === 'pending' && !plan.sender_is_me && <div className="mt-3 flex gap-2"><button type="button" disabled={!!busy} onClick={() => void respond(plan, true)} className="press min-h-11 flex-1 rounded-xl bg-live px-3 text-sm font-bold text-live-foreground">Accept invite</button><button type="button" disabled={!!busy} onClick={() => void respond(plan, false)} className="press min-h-11 flex-1 rounded-xl bg-muted px-3 text-sm font-bold">Not this time</button></div>}
      {!friendId && <button type="button" onClick={() => actions.openFriendChat(plan.friend_id)} className="press mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground"><MessageCircle className="size-4" />Message {plan.friend_name}</button>}
      {plan.status === 'accepted' && <p className="mt-2 text-xs text-muted-foreground">Arrange any tickets separately with your friend.</p>}
    </article>)}
  </section>
}
