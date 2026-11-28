import type { IntentId } from './upcatch-data'

export type VenueCategory = 'cafe' | 'restaurant' | 'drinks'
export type SuggestedVenue = {
  id: string; name: string; city_slug: string; category: VenueCategory; description: string;
  address: string; thumbnail_url: string; thumbnail_alt: string; image_source_url: string;
  website_url: string; sort_order: number;
}
export type VenueContext = { city_slug: string; intent: IntentId }

export function venueSuggestionsActive(endsAt: string, now = Date.now()) {
  const deadline=Date.parse(endsAt)
  return Number.isFinite(deadline) && now<deadline
}

export function venueCategory(intent: IntentId): VenueCategory | null {
  return intent === 'coffee' ? 'cafe' : intent === 'lunch' ? 'restaurant' : intent === 'drink' ? 'drinks' : null
}

export function safeVenueUrl(value: string): string | null {
  try { const url=new URL(value); return url.protocol==='https:' && !url.username && !url.password ? url.href : null } catch { return null }
}

// Fisher-Yates: shuffle the full eligible catalogue before taking the visible set.
export function randomVenueOrder<T>(venues: readonly T[], random: () => number = Math.random): T[] {
  const result=[...venues]
  for(let index=result.length-1;index>0;index--){
    const other=Math.floor(random()*(index+1))
    ;[result[index],result[other]]=[result[other],result[index]]
  }
  return result
}

export function venueDirections(venue: Pick<SuggestedVenue,'name'|'address'>) {
  return 'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',destination:`${venue.name}, ${venue.address}`})
}

export function venueSuggestionMessage(venue: Pick<SuggestedVenue,'name'|'address'>) {
  const full=`How about ${venue.name}, ${venue.address}?`
  if(full.length<=80)return full
  const name=`How about ${venue.name}?`
  return name.length<=80 ? name : name.slice(0,78).replace(/[\uD800-\uDBFF]$/,'')+'…?'
}
