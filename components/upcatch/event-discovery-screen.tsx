'use client'

import { ArrowDown, ArrowUp, CalendarDays, Compass, MapPin, Plus, Search, SlidersHorizontal, Ticket, UserPlus, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { EVENT_CATEGORIES, discoveryCover, discoveryExternalUrl, manchesterDiscoveryEvents, scheduledDiscoveryEvent, type DiscoveryEvent, type EventCategory, type ScheduledDiscoveryPost } from '@/lib/discovery-events'
import { useUpCatch } from './app-provider'
import { Chip, PrimaryButton } from './primitives'
import { EventInviteSheet } from './event-invite-sheet'
import { AlertsButton, MessagesButton } from './alerts-button'
import styles from './event-discovery.module.css'
import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'
import { openNativeExternalLink } from '@/lib/native/external-links'
import { deadline, pollReads, readWithSignal } from '@/lib/network-work'

type ReceivedInvite = { id: string; event_id: string; sender_name: string; status: 'pending' | 'accepted'; event_data: DiscoveryEvent }
const NO_INVITES: string[] = []

export function EventDiscoveryScreen() {
  const { state, actions } = useUpCatch()
  const signedIn = Boolean(state.live)
  const [events, setEvents] = useState<DiscoveryEvent[]>([])
  const [category, setCategory] = useState<EventCategory | 'All'>('All')
  const [query, setQuery] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [offset, setOffset] = useState(0)
  const [deckHeight, setDeckHeight] = useState(0)
  const [transitioning, setTransitioning] = useState(false)
  const [inviteEvent, setInviteEvent] = useState<DiscoveryEvent | null>(null)
  const [sentInvites, setSentInvites] = useState<Record<string, string[]>>({})
  const [received, setReceived] = useState<ReceivedInvite[]>([])
  const [responding, setResponding] = useState(false)
  const [requestingPost, setRequestingPost] = useState<string | null>(null)
  const [plansNotice, setPlansNotice] = useState('')
  const [selectedCity, setSelectedCity] = useState<{ id: string; name: string; timezone: string } | null>(null)
  const [cities, setCities] = useState<Array<{ id: string; name: string; timezone: string }>>([])
  const feed = useRef<HTMLDivElement>(null)
  const linkedEvent = useRef(false)
  const moving = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pointer = useRef<{ id: number; x: number; y: number; time: number; delta: number } | null>(null)
  const navigateRef = useRef<(direction: 1 | -1) => void>(() => {})
  const wheelUntil = useRef(0)
  const catalogueCache=useRef(new Map<string,DiscoveryEvent[]>())
  const [refreshVersion,setRefreshVersion]=useState(0)
  const city = selectedCity?.name ?? state.live?.cityName ?? 'Manchester'
  const cityId = selectedCity?.id ?? state.live?.cityId
  const homeCity = !selectedCity || selectedCity.id === state.live?.cityId
  const timezone = selectedCity?.timezone ?? state.live?.timezone ?? 'Europe/London'
  const formatDate = (value: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: timezone }).format(new Date(value))

  useEffect(() => {
    if (!signedIn) return
    let active = true
    const controller=new AbortController()
    void Promise.resolve(readWithSignal(createClient().rpc('list_discovery_cities'),controller.signal)).then(({ data,error }) => {
      if(error)throw error
      if (active) setCities((data ?? []).map((item: { id: string; name: string; timezone: string; country_code: string }) => ({ ...item, name: item.name, country_code: item.country_code })))
    }).catch(() => { if (active) actions.showToast('Cities could not be loaded. Please try again.') })
    return () => { active = false;controller.abort() }
  }, [signedIn, state.live?.cityId])

  useEffect(() => {
    let active = true
    const controller=new AbortController()
    const key=cityId??city
    setError(''); setPlansNotice('')
    const verified = city === 'Manchester' ? manchesterDiscoveryEvents() : []
    const cached=catalogueCache.current.get(key)??verified
    let published=cached.filter(event=>!event.member_plan)
    let custom=cached.filter(event=>event.member_plan)
    setEvents(cached);setLoading(cached.length===0)
    const publish=()=>{
      if(!active||controller.signal.aborted)return
      const merged=[...new Map([...published,...custom].map(event=>[event.id,event])).values()].sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at))
      catalogueCache.current.set(key,merged);setEvents(merged);setLoading(false)
    }
    if (!signedIn) { setLoading(false); return }
    void (async () => {
      try {
        const client = createClient()
        const plans = async () => {
          if (!homeCity) return []
          const all: ScheduledDiscoveryPost[] = []
          let after: ScheduledDiscoveryPost | undefined
          for (let page = 0; page < 7; page++) {
            const { data, error } = await deadline(readWithSignal(client.rpc('list_scheduled_posts', { p_after_starts: after?.starts_at ?? null, p_after_id: after?.post_id ?? null, p_limit: 30, p_intent: null }),controller.signal),15000,()=>controller.abort())
            if(!active||controller.signal.aborted)return
            if (error) throw error
            const rows = (data ?? []) as ScheduledDiscoveryPost[]
            all.push(...rows)
            custom=all.map(scheduledDiscoveryEvent);publish()
            if (rows.length < 30) break
            after = rows.at(-1)
          }
        }
        const catalogueQuery = homeCity
          ? client.from('discovery_events').select('id,title,description,category,venue_name,address,starts_at,ends_at,price_label,ticket_url,source_url,source_name,verified_at,image_url,date_label')
            .eq('city_id', cityId).eq('status', 'published').gte('ends_at', new Date().toISOString()).order('starts_at').limit(200)
          : client.rpc('list_discovery_city_events', { p_city: cityId })
        const [catalogue, memberPlans] = await Promise.allSettled([
          Promise.resolve(deadline(readWithSignal(catalogueQuery,controller.signal),15000)).then(result=>{
            if(result.error)throw result.error
            published=[...new Map([...verified,...(result.data??[]) as DiscoveryEvent[]].map(event=>[event.id,event])).values()]
            publish()
          }),
          plans(),
        ])
        if (!active) return
        if (catalogue.status==='rejected' && !published.length && !custom.length) setError('Events could not be loaded. Please try again later.')
        if (memberPlans.status === 'rejected') setPlansNotice('Member plans could not be loaded. Please refresh to try again.')
      } catch { if (active) setError('Events could not be loaded. Please try again later.') }
      finally { if (active) setLoading(false) }
    })()
    return () => { active = false;controller.abort() }
  }, [cityId, city, signedIn, homeCity,refreshVersion])

  useEffect(()=>{
    const refresh=()=>setRefreshVersion(value=>value+1)
    window.addEventListener('online',refresh);window.addEventListener('upcatch:native-resume',refresh)
    return()=>{window.removeEventListener('online',refresh);window.removeEventListener('upcatch:native-resume',refresh)}
  },[])

  useEffect(() => {
    if (!signedIn) return
    const loop=pollReads(async signal=>{
        const { data, error } = await readWithSignal(createClient().rpc('my_discovery_invites'),signal)
        if(signal.aborted)return
        if(error)throw error
        {
          const next = (data ?? []) as ReceivedInvite[]
          setReceived(current => JSON.stringify(current) === JSON.stringify(next) ? current : next)
        }
    },15000)
    const refresh=()=>loop.wake()
    window.addEventListener('upcatch:discovery-plans-updated',refresh)
    return()=>{loop.stop();window.removeEventListener('upcatch:discovery-plans-updated',refresh)}
  }, [signedIn])

  const visible = useMemo(() => {
    const catalogue = [...events, ...(homeCity ? received : []).map(invite => invite.event_data).filter(event => !events.some(item => item.id === event.id))]
    return catalogue.filter(event => (category === 'All' || event.category === category) && `${event.title} ${event.venue_name} ${event.address} ${event.category} ${event.description}`.toLowerCase().includes(query.trim().toLowerCase()))
  }, [events, received, category, query, homeCity])

  const currentIndex = visible.length ? activeIndex % visible.length : 0
  function navigate(direction: 1 | -1) {
    if (moving.current || visible.length < 2 || !deckHeight) return
    moving.current = true
    pointer.current = null
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 300
    setTransitioning(duration > 0)
    setOffset(direction === 1 ? -deckHeight : deckHeight)
    timer.current = setTimeout(() => {
      setTransitioning(false); setOffset(0)
      setActiveIndex(index => (index + direction + visible.length) % visible.length)
      moving.current = false
    }, duration + 20)
  }
  navigateRef.current = navigate
  function resetDrag() {
    pointer.current = null
    setTransitioning(true); setOffset(0)
    moving.current = true
    timer.current = setTimeout(() => { setTransitioning(false); moving.current = false }, 250)
  }
  useEffect(() => {
    const root = feed.current
    if (!root) return
    setDeckHeight(root.clientHeight)
    const observer = new ResizeObserver(() => setDeckHeight(root.clientHeight))
    observer.observe(root)
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (performance.now() < wheelUntil.current || moving.current || pointer.current || Math.abs(event.deltaY) < 12) return
      wheelUntil.current = performance.now() + 650
      navigateRef.current(event.deltaY > 0 ? 1 : -1)
    }
    root.addEventListener('wheel', wheel, { passive: false })
    return () => { observer.disconnect(); root.removeEventListener('wheel', wheel) }
  }, [visible.length, loading, error])
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current)
    moving.current = false; pointer.current = null
    setTransitioning(false); setOffset(0); setActiveIndex(0)
    return () => { if (timer.current) clearTimeout(timer.current) }
  }, [category, query, cityId])
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  useEffect(() => {
    if (!visible.length || linkedEvent.current) return
    linkedEvent.current = true
    const index = visible.findIndex(event => event.id === new URLSearchParams(window.location.search).get('event'))
    if (index >= 0) setActiveIndex(index)
  }, [visible])
  function getTickets(event: DiscoveryEvent) {
    const target = event.ticket_url || event.source_url
    if (!target) return
    try {
      const url = new URL(target)
      if (url.protocol !== 'https:') throw new Error('Invalid ticket link')
      if (url.username || url.password) throw new Error('Invalid ticket link')
      if (Capacitor.isNativePlatform()) void Browser.open({ url: url.href }).catch(() => actions.showToast('The ticket link could not be opened. Please retry.'))
      else window.open(url.href, '_blank', 'noopener,noreferrer')
    } catch { actions.showToast('The ticket link is unavailable. Please try again later.') }
  }
  async function requestJoin(event: DiscoveryEvent) {
    const plan = event.member_plan
    if (!plan || requestingPost) return
    if (plan.is_mine) { actions.setTab('wall'); return }
    if (plan.request_status === 'accepted') { actions.openMessages('scheduled', plan.post_id); return }
    if (plan.request_status || plan.post_status !== 'open') return
    setRequestingPost(plan.post_id)
    try {
      const { error } = await createClient().rpc('request_scheduled_post', { p_post: plan.post_id })
      if (error) { actions.showToast(error.code === 'P0001' ? error.message : 'Your join request could not be sent.'); return }
      setEvents(current => current.map(item => item.id === event.id ? { ...item, member_plan: { ...plan, request_status: 'pending' } } : item))
      actions.showToast('Request sent. The person who posted the plan can accept it.')
      void fetch('/api/notifications', { method: 'POST' }).catch(() => undefined)
    } catch { actions.showToast('Your join request could not be sent. Please try again.') }
    finally { setRequestingPost(null) }
  }
  async function respond(invite: ReceivedInvite, accept: boolean) {
    if (responding) return
    setResponding(true)
    try {
      const { error } = await createClient().rpc('respond_discovery_invite', { p_invite: invite.id, p_accept: accept })
      if (error) { actions.showToast('Your response could not be saved. Please try again.'); return }
      setReceived(current => accept ? current.map(item => item.id === invite.id ? { ...item, status: 'accepted' } : item) : current.filter(item => item.id !== invite.id))
      actions.showToast(accept ? "It's on! Your event is in My meetups." : 'Invitation declined.')
      window.dispatchEvent(new Event('upcatch:discovery-plans-updated'))
      void fetch('/api/notifications', { method: 'POST' }).catch(() => undefined)
    } catch { actions.showToast('Your response could not be saved. Please try again.') }
    finally { setResponding(false) }
  }

  return <main className={`${styles.screen} absolute inset-0 z-20 flex flex-col bg-background`}>
    <header className="relative shrink-0 px-4 pb-3 pt-[max(env(safe-area-inset-top),1rem)]">
      <div className="flex items-center justify-between gap-2"><h1 className="min-w-0 font-display text-2xl leading-tight font-extrabold min-[375px]:text-[28px]">Discover<span className="text-primary">.</span></h1><div className="flex shrink-0 items-center gap-1">
      <button type="button" aria-label="Schedule an event" onClick={() => signedIn ? actions.openCreate('scheduled') : window.location.assign('/auth/login')} className="press grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground min-[375px]:size-10"><Plus className="size-5" aria-hidden="true" /></button>
      <button type="button" aria-label="Filter events" aria-expanded={filtersOpen} aria-controls="discover-filters" onClick={() => setFiltersOpen(open => !open)} className={`press grid size-9 shrink-0 place-items-center rounded-full min-[375px]:size-10 ${category !== 'All' || query ? 'bg-live text-live-foreground' : 'bg-card text-primary shadow-sm'}`}><SlidersHorizontal className="size-5" aria-hidden="true" /></button>
      <MessagesButton compact /><AlertsButton compact />
      </div></div>
      <p className="mt-2 flex min-w-0 items-center gap-1 text-[11px] font-semibold text-muted-foreground"><MapPin className="size-3 shrink-0 text-primary" aria-hidden="true" /><span className="truncate">{city}</span></p>
    </header>
    {plansNotice && <p role="status" className="px-5 pb-2 text-xs text-muted-foreground">{plansNotice}</p>}
    <div className={styles.viewport}>
      {loading ? <p role="status" className="p-8 text-center text-sm text-muted-foreground">Finding your next plan…</p> : error ? <p role="alert" className="m-5 rounded-2xl bg-card p-5 text-sm text-muted-foreground">{error}</p> : !visible.length ? <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center"><Compass className="size-10 text-primary" aria-hidden="true" /><h2 className="font-display text-xl font-bold">{query || category !== 'All' ? 'No events match just yet' : 'Something good is on its way'}</h2><p className="text-sm text-muted-foreground">Try another category or come back soon.</p><PrimaryButton variant="soft" className="mt-2 h-11 text-sm" onClick={() => { setCategory('All'); setQuery('') }}>Clear filters</PrimaryButton></div> : <div ref={feed} role="region" aria-label="Swipe-up event feed" tabIndex={0} className={styles.feed}
        data-active-event={visible[currentIndex]?.id}
        onPointerDown={event => {
          if (moving.current || (event.target as HTMLElement).closest('button,input,a,select')) return
          pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, delta: 0 }
          event.currentTarget.setPointerCapture(event.pointerId)
          setTransitioning(false)
        }}
        onPointerMove={event => {
          const gesture = pointer.current
          if (!gesture || gesture.id !== event.pointerId) return
          const dy = event.clientY - gesture.y
          if (Math.abs(event.clientX - gesture.x) > Math.abs(dy) + 12) { pointer.current = null; setOffset(0); return }
          gesture.delta = dy
          setOffset(Math.max(-deckHeight * 0.95, Math.min(deckHeight * 0.95, dy)))
        }}
        onPointerUp={event => {
          const gesture = pointer.current
          if (!gesture || gesture.id !== event.pointerId) return
          const distance = Math.abs(gesture.delta)
          const velocity = distance / Math.max(1, event.timeStamp - gesture.time)
          if (visible.length > 1 && (distance > Math.min(85, deckHeight * 0.16) || distance > 25 && velocity > 0.45)) navigate(gesture.delta < 0 ? 1 : -1)
          else resetDrag()
        }}
        onPointerCancel={() => { if (pointer.current) resetDrag() }}
        onKeyDown={event => {
          if ((event.target as HTMLElement).closest('button,input,textarea,a,select')) return
          if (['ArrowDown', 'PageDown', ' '].includes(event.key)) { event.preventDefault(); navigate(1) }
          if (['ArrowUp', 'PageUp'].includes(event.key)) { event.preventDefault(); navigate(-1) }
        }}>
        {([-1, 0, 1] as const).map(slot => {
          const event = visible[(currentIndex + slot + visible.length) % visible.length]
          const invitation = received.find(invite => invite.event_id === event.id)
          return <article key={slot} data-slot={slot} data-event-id={event.id} inert={slot !== 0} aria-hidden={slot !== 0} aria-label={event.title} className={styles.slide}
            style={{ transform: `translate3d(0, ${slot * deckHeight + offset}px, 0)`, transition: transitioning ? 'transform 300ms cubic-bezier(.22,.8,.25,1)' : 'none', zIndex: slot === 0 ? 2 : 1 }}>
            <div className={styles.story}>
              <div className={styles.photo}>
                <img src={discoveryCover(event)} alt={event.image_url ? event.title : `${event.category} illustration`} loading={slot===0?'eager':'lazy'} decoding="async" fetchPriority={slot===0?'high':'low'} draggable={false} className="size-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent" />
                <span className="absolute left-4 top-4 rounded-full bg-card/95 px-3 py-1.5 text-[11px] font-extrabold text-primary shadow-sm">{event.category}</span>
                {event.member_plan ? <div className="absolute bottom-4 left-4 right-4 flex items-center gap-2 rounded-2xl bg-card/95 p-2.5 text-foreground shadow-sm"><img src={`/api/wall-photo?post=${encodeURIComponent(event.member_plan.post_id)}`} alt="" className="size-9 rounded-full object-cover" /><div><p className="text-[10px] text-muted-foreground">Posted by</p><p className="text-sm font-extrabold">{event.member_plan.author_name}{event.member_plan.is_mine ? ' (you)' : ''}</p></div></div> : <span className="absolute bottom-4 left-4 rounded-full bg-live px-3 py-1.5 text-xs font-extrabold text-live-foreground">{event.price_label}</span>}
              </div>
              <div className={styles.body}>
                <h2 className={styles.title}>{event.title}</h2>
                <div className={styles.metadata}><p><CalendarDays className="size-4 text-primary" aria-hidden="true" /><span>{event.date_label || formatDate(event.starts_at)}</span></p><p><MapPin className="size-4 text-primary" aria-hidden="true" /><span>{event.venue_name}{event.member_plan ? '' : `, ${city}`}</span></p></div>
                <p className={styles.description}>{event.description}</p>
                {discoveryExternalUrl(event.source_url) && <a href={discoveryExternalUrl(event.source_url)!} target="_blank" rel="noopener noreferrer" onClick={click => openNativeExternalLink(click, event.source_url!, () => actions.showToast('The event link could not be opened. Please retry.'))} className="text-[10px] font-semibold text-primary underline underline-offset-2">Listed by {event.source_name || 'the organiser'}</a>}
                {invitation && <p className="text-xs font-semibold text-primary">{invitation.status === 'accepted' ? `You accepted ${invitation.sender_name}’s invite` : `${invitation.sender_name} invited you to join`}</p>}
                <div className={styles.actions}>
                  {invitation?.status === 'pending' && <div className="mb-2 flex gap-2"><PrimaryButton variant="live" onClick={() => void respond(invitation, true)} disabled={responding} className="h-10 flex-1 px-3 text-sm">Accept invite</PrimaryButton><PrimaryButton variant="soft" onClick={() => void respond(invitation, false)} disabled={responding} className="h-10 flex-1 px-3 text-sm">Not this time</PrimaryButton></div>}
                  {event.member_plan ? <button type="button" onClick={() => void requestJoin(event)} disabled={requestingPost === event.member_plan.post_id || !event.member_plan.is_mine && (event.member_plan.request_status === 'pending' || event.member_plan.request_status === 'rejected' || event.member_plan.request_status === 'cancelled' || event.member_plan.post_status === 'matched' && event.member_plan.request_status !== 'accepted')} className={`${styles.inviteButton} press flex w-full items-center justify-center rounded-2xl bg-primary px-3 font-display font-bold text-primary-foreground disabled:opacity-50`}>{event.member_plan.is_mine ? 'Manage your plan' : event.member_plan.request_status === 'accepted' ? 'View your meetup' : event.member_plan.request_status === 'pending' ? 'Request sent' : event.member_plan.request_status ? 'Request declined' : event.member_plan.post_status === 'matched' ? 'Plan filled' : requestingPost ? 'Sending request…' : 'Ask to join'}</button> : <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => getTickets(event)} disabled={!event.ticket_url && !event.source_url} className={`${styles.inviteButton} press flex items-center justify-center gap-1.5 rounded-2xl bg-live px-2 font-display font-bold text-live-foreground disabled:opacity-40`}><Ticket className="size-4 shrink-0" aria-hidden="true" />{event.ticket_url ? 'Get tickets' : 'Event details'}</button>
                    <button type="button" aria-label="Invite friends to join" onClick={() => signedIn ? setInviteEvent(event) : window.location.assign('/auth/login')} className={`${styles.inviteButton} press flex items-center justify-center gap-1.5 rounded-2xl bg-primary px-2 font-display font-bold text-primary-foreground shadow-lg shadow-primary/20`}><UserPlus className="size-4 shrink-0" aria-hidden="true" />Invite friends</button>
                  </div>}
                  {!!sentInvites[event.id]?.length && <p role="status" className="mt-2 text-center text-[11px] font-semibold text-primary">{sentInvites[event.id].length} {sentInvites[event.id].length === 1 ? 'friend' : 'friends'} invited</p>}
                </div>
              </div>
            </div>
          </article>
        })}
      </div>}
    </div>
    {!!visible.length && !loading && !error && <footer className={styles.pagination}>
      <button type="button" aria-label="Previous event" disabled={transitioning || visible.length < 2} onClick={() => navigate(-1)} className="press grid size-9 place-items-center rounded-full bg-card text-primary disabled:opacity-25"><ArrowUp className="size-4" aria-hidden="true" /></button>
      <p className="text-[11px] text-muted-foreground">Swipe up for your next plan</p>
      <button type="button" aria-label="Next event" disabled={transitioning || visible.length < 2} onClick={() => navigate(1)} className="press grid size-9 place-items-center rounded-full bg-card text-primary disabled:opacity-25"><ArrowDown className="size-4" aria-hidden="true" /></button>
    </footer>}
    {filtersOpen && <>
      <button type="button" aria-label="Close event filters" onClick={() => setFiltersOpen(false)} className="absolute inset-0 z-40 bg-foreground/25 backdrop-blur-sm" />
      <section id="discover-filters" aria-label="Event filters" onKeyDown={event => { if (event.key === 'Escape') setFiltersOpen(false) }} className="absolute inset-x-4 top-20 z-50 mx-auto max-w-md rounded-3xl border border-border bg-card p-5 shadow-xl">
        <div className="flex items-center justify-between"><h2 className="font-display text-xl font-extrabold">Find your kind of plan</h2><button type="button" aria-label="Close filters" onClick={() => setFiltersOpen(false)} className="grid size-9 place-items-center rounded-full bg-muted"><X className="size-4" /></button></div>
        <label className="mt-4 flex items-center gap-2 rounded-xl border border-border p-3"><Search className="size-4 text-muted-foreground" aria-hidden="true" /><input aria-label="Search events" placeholder="Search events or neighbourhoods" value={query} onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
        {signedIn && <label className="mt-4 block text-sm font-bold">City<select aria-label="Event city" value={cityId ?? ''} onChange={event => { const next = cities.find(item => item.id === event.target.value); if (next) setSelectedCity(next); setQuery(''); setCategory('All') }} className="mt-2 min-h-11 w-full rounded-xl border border-border bg-card px-3 text-sm">{!cities.some(item => item.id === cityId) && <option value={cityId}>{city}</option>}{cities.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><span className="mt-2 block text-xs font-normal text-muted-foreground">Browse another city. Member plans and friend invitations use your profile city.</span></label>}
        <div className="mt-4 flex flex-wrap gap-2" aria-label="Event categories">{EVENT_CATEGORIES.map(item => <Chip key={item} active={category === item} className={category === item ? 'bg-live text-live-foreground' : undefined} onClick={() => setCategory(item)}>{item}</Chip>)}</div>
        <PrimaryButton className="mt-5 h-12 w-full text-base" onClick={() => setFiltersOpen(false)}>Apply filters</PrimaryButton>
      </section>
    </>}
    {inviteEvent && <EventInviteSheet key={inviteEvent.id} event={inviteEvent} invited={sentInvites[inviteEvent.id] ?? NO_INVITES} onClose={() => setInviteEvent(null)} onSent={ids => {
      setSentInvites(current => ({ ...current, [inviteEvent.id]: [...new Set([...(current[inviteEvent.id] ?? []), ...ids])] }))
      setInviteEvent(null)
      actions.showToast(`Invitation${ids.length === 1 ? '' : 's'} sent to ${ids.length} friend${ids.length === 1 ? '' : 's'}.`)
    }} />}
  </main>
}
