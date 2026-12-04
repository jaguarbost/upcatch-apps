'use client'

import { ChevronDown, MapPin, Navigation, RefreshCw, Store } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { openNativeExternalLink } from '@/lib/native/external-links'
import { SingleRead, readWithSignal } from '@/lib/network-work'
import { randomVenueOrder, safeVenueUrl, venueCategory, venueDirections, venueSuggestionsActive, type SuggestedVenue, type VenueContext } from '@/lib/venue-suggestions'

type Props = { meetupId?: string; postId?: string; endsAt: string; collapsible?: boolean; onSuggest: (venue: SuggestedVenue) => void }
const fields='id,name,city_slug,category,description,address,thumbnail_url,thumbnail_alt,image_source_url,website_url,sort_order'

export function VenueSuggestions({meetupId,postId,endsAt,collapsible=false,onSuggest}:Props) {
  const [venues,setVenues]=useState<SuggestedVenue[]>([])
  const [status,setStatus]=useState<'loading'|'ready'|'hidden'|'error'>('loading')
  const [ended,setEnded]=useState(()=>!venueSuggestionsActive(endsAt))
  const [expanded,setExpanded]=useState(!collapsible)
  const panelId=useId()
  const version=useRef(0)
  const order=useRef<string[]>([])
  const read=useRef(new SingleRead())
  const load=useCallback(()=>read.current.run(async signal=>{
    const request=++version.current
    if((!meetupId&&!postId)||(meetupId&&postId)||!venueSuggestionsActive(endsAt)){setStatus('hidden');return}
    setStatus(current=>current==='ready'?'ready':'loading')
    try {
      const client=createClient()
      const {data:contexts,error:contextError}=await readWithSignal(client.rpc('my_venue_suggestion_context',{p_meetup:meetupId??null,p_post:postId??null}),signal)
      if(signal.aborted||request!==version.current)return
      if(contextError)throw contextError
      const context=(contexts as VenueContext[]|null)?.[0]
      if(!context){setVenues([]);setStatus('hidden');return}
      const category=venueCategory(context.intent)
      if(!category){setVenues([]);setStatus('hidden');return}
      const {data,error}=await readWithSignal(client.from('admin_venues').select(fields).eq('city_slug',context.city_slug).eq('category',category).eq('is_active',true).order('sort_order').order('name').limit(1000),signal)
      if(signal.aborted||request!==version.current)return
      if(error)throw error
      const eligible=((data??[]) as SuggestedVenue[]).filter(venue=>venue.city_slug===context.city_slug&&venue.category===category)
      const shuffled=randomVenueOrder(eligible)
      const previous=new Map(order.current.map((id,index)=>[id,index]))
      // Keep order steady on focus/refetch; a new paired/chat view starts afresh.
      if(previous.size)shuffled.sort((a,b)=>(previous.get(a.id)??Infinity)-(previous.get(b.id)??Infinity))
      order.current=shuffled.map(venue=>venue.id)
      setVenues(shuffled);setStatus('ready')
    } catch {if(!signal.aborted&&request===version.current)setStatus(current=>current==='ready'?'ready':'error')}
  }),[meetupId,postId,endsAt])
  useEffect(()=>{
    const tick=()=>setEnded(!venueSuggestionsActive(endsAt))
    tick()
    const timer=window.setInterval(tick,1000)
    window.addEventListener('focus',tick)
    window.addEventListener('upcatch:native-resume',tick)
    document.addEventListener('visibilitychange',tick)
    return()=>{window.clearInterval(timer);window.removeEventListener('focus',tick);window.removeEventListener('upcatch:native-resume',tick);document.removeEventListener('visibilitychange',tick)}
  },[endsAt])
  useEffect(()=>{
    if(collapsible&&!expanded)return
    order.current=[];void load().catch(()=>undefined)
    const focus=()=>{void load().catch(()=>undefined)}
    const visible=()=>{if(document.visibilityState==='visible')focus()}
    window.addEventListener('focus',focus);window.addEventListener('upcatch:native-resume',focus);document.addEventListener('visibilitychange',visible)
    return()=>{version.current++;read.current.cancel();window.removeEventListener('focus',focus);window.removeEventListener('upcatch:native-resume',focus);document.removeEventListener('visibilitychange',visible)}
  },[load,collapsible,expanded])

  if(ended||status==='hidden')return null
  return <section aria-label="Suggested meeting places" className="min-w-0 rounded-2xl border border-primary/15 bg-primary/5 p-2.5">
    <div className="flex items-center justify-between gap-2">
      {collapsible?<button type="button" aria-expanded={expanded} aria-controls={panelId} onClick={()=>{setExpanded(!expanded);if(!expanded)void load().catch(()=>undefined)}} className="press flex min-h-10 min-w-0 flex-1 items-center justify-between gap-2 text-sm font-bold text-primary"><span className="flex items-center gap-1.5"><MapPin className="size-4" aria-hidden="true" />Suggest a location</span><ChevronDown className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${expanded?'rotate-180':''}`} aria-hidden="true" /></button>:<p className="flex items-center gap-1.5 text-xs font-bold text-primary"><MapPin className="size-3.5" aria-hidden="true" />Meet here?</p>}
      {(!collapsible||expanded)&&<button type="button" onClick={()=>{order.current=[];void load().catch(()=>undefined)}} disabled={status==='loading'} aria-label="Refresh venue suggestions" className="press grid size-8 place-items-center rounded-full text-primary disabled:opacity-50"><RefreshCw className="size-3.5" aria-hidden="true" /></button>}
    </div>
    <div id={panelId} hidden={collapsible&&!expanded} className="pt-2">
    {status==='loading'&&<p role="status" className="py-2 text-xs text-muted-foreground">Finding places for your catch-up...</p>}
    {status==='error'&&<p role="status" className="text-xs text-muted-foreground">Venue suggestions are unavailable. Keep chatting or tap refresh to retry.</p>}
    {status==='ready'&&!venues.length&&<p className="py-2 text-xs text-muted-foreground">No venue suggestions for this catch-up yet. Choose a public place together.</p>}
    {status==='ready'&&venues.length>0&&<div className="flex snap-x gap-2 overflow-x-auto pb-1">{venues.map(venue=><VenueCard key={venue.id} venue={venue} onSuggest={()=>{if(venueSuggestionsActive(endsAt))onSuggest(venue)}} />)}</div>}
    </div>
  </section>
}

function VenueCard({venue,onSuggest}:{venue:SuggestedVenue;onSuggest:()=>void}) {
  const [failed,setFailed]=useState(false)
  const [linkError,setLinkError]=useState(false)
  const thumbnail=safeVenueUrl(venue.thumbnail_url)
  const website=safeVenueUrl(venue.website_url)
  return <article className="w-72 max-w-[85vw] shrink-0 snap-start rounded-xl bg-card p-2.5">
    <div className="flex items-center gap-2.5">
      {thumbnail&&!failed?<img src={thumbnail} alt={venue.thumbnail_alt} width="56" height="56" loading="lazy" referrerPolicy="no-referrer" onError={()=>setFailed(true)} className="size-14 shrink-0 rounded-xl object-cover" />:<span className="grid size-14 shrink-0 place-items-center rounded-xl bg-muted" aria-label="Venue image unavailable"><Store className="size-5 text-muted-foreground" aria-hidden="true" /></span>}
      <div className="min-w-0 flex-1"><h3 className="truncate font-display text-sm font-bold" title={venue.name}>{venue.name}</h3><p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{venue.address}</p></div>
    </div>
    <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer py-1 font-semibold">{venue.category==='cafe'?'Café':venue.category==='drinks'?'Drinks':'Restaurant'} · Venue details</summary><p className="mt-1">{venue.description}</p><div className="mt-1 flex flex-wrap gap-x-3"><a className="min-h-9 content-center font-semibold text-primary underline" onClick={event=>openNativeExternalLink(event,venueDirections(venue),()=>setLinkError(true))} href={venueDirections(venue)} target="_blank" rel="noopener noreferrer"><Navigation className="mr-1 inline size-3" aria-hidden="true" />Directions</a>{website&&<a className="min-h-9 content-center font-semibold text-primary underline" onClick={event=>openNativeExternalLink(event,website,()=>setLinkError(true))} href={website} target="_blank" rel="noopener noreferrer">Venue website</a>}{safeVenueUrl(venue.image_source_url)&&<a className="min-h-9 content-center underline" onClick={event=>openNativeExternalLink(event,safeVenueUrl(venue.image_source_url)!,()=>setLinkError(true))} href={safeVenueUrl(venue.image_source_url)!} target="_blank" rel="noopener noreferrer">Photo source</a>}</div></details>
    {linkError&&<p role="alert" className="mt-1 text-xs text-destructive">This link could not be opened. Please try again.</p>}
    <button type="button" onClick={onSuggest} className="press mt-1 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-live text-xs font-bold text-live-foreground"><MapPin className="size-3.5" aria-hidden="true" />Suggest location</button>
  </article>
}
