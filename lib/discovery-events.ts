import catalogue from './manchester-events.json' with { type: 'json' }

export const EVENT_CATEGORIES = ['All', 'Music', 'Food & drink', 'Outdoors', 'Arts & culture', 'Social'] as const
export type EventCategory = Exclude<typeof EVENT_CATEGORIES[number], 'All'>
export type ScheduledDiscoveryPost = {
  post_id: string; author_name: string; intent: string; starts_at: string; note: string; duration_min: number
  is_mine: boolean; request_status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | null
  post_status: 'open' | 'matched'
}
export type DiscoveryEvent = {
  id: string; title: string; description: string; category: EventCategory; venue_name: string; address: string
  starts_at: string; ends_at: string; price_label: string; ticket_url?: string | null
  source_url?: string | null; source_name?: string | null; verified_at?: string | null
  image_url?: string | null; date_label?: string | null; latitude?: number; longitude?: number
  member_plan?: ScheduledDiscoveryPost
}
export type DiscoveryReceivedInvite = { id: string; event_id: string; sender_name: string; status: 'pending' | 'accepted'; event_data: DiscoveryEvent }

export function discoveryExternalUrl(raw?: string | null): string | null {
  try {
    const url = new URL(raw ?? '')
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch { return null }
}

export function discoveryEventPhoto(category: EventCategory) {
  return ({ Music: '/events/music.webp', 'Food & drink': '/landing/revived/friends-coffee.jpg', Outdoors: '/venues/park.png', 'Arts & culture': '/events/arts.webp', Social: '/events/social.webp' })[category]
}
export function discoveryCover(event: DiscoveryEvent) {
  // Correct older catalogue artwork immediately in local previews. Later imports
  // with a newer verification date take precedence over this bundled catalogue.
  const curated = (catalogue as DiscoveryEvent[]).find(item => item.id === event.id)
  if (curated?.image_url && (!event.verified_at || (curated.verified_at ?? '') >= event.verified_at)) return curated.image_url
  return discoveryExternalUrl(event.image_url) || discoveryEventPhoto(event.category)
}
// Dates are organiser-published, never shifted forward. ends_at is the listing's
// expiry boundary when an organiser has not published a performance finish time.
export function manchesterDiscoveryEvents(now = new Date()): DiscoveryEvent[] {
  const horizon = new Date(now); horizon.setMonth(horizon.getMonth() + 3)
  return (catalogue as DiscoveryEvent[]).filter(event => Date.parse(event.ends_at)>now.getTime() && Date.parse(event.starts_at)<=horizon.getTime())
}
export function scheduledDiscoveryEvent(post: ScheduledDiscoveryPost): DiscoveryEvent {
  const category: EventCategory = ['coffee','lunch','drink'].includes(post.intent) ? 'Food & drink' : post.intent === 'walk' ? 'Outdoors' : 'Social'
  const activity = ({ coffee: 'Coffee', lunch: 'Lunch', drink: 'Drinks', walk: 'A walk', chat: 'A chat', networking: 'Networking', explore: 'Exploring' } as Record<string,string>)[post.intent] ?? 'A catch-up'
  return {
    id: 'plan-' + post.post_id, title: `${activity} with ${post.is_mine ? 'you' : post.author_name}`,
    description: post.note || `${post.author_name} has made a plan. Ask to join and agree on a public meeting place.`,
    category, venue_name: 'Agree on a public meeting place', address: '', starts_at: post.starts_at,
    ends_at: new Date(Date.parse(post.starts_at)+post.duration_min*60000).toISOString(),
    price_label: 'Member plan', member_plan: post,
  }
}
