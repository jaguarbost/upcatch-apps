export type DiscoveryEvent = {
  id: string; title: string; starts_at: string; ends_at: string; venue_name: string
  date_label?: string | null; image_url?: string | null
}
export function discoveryCover(event: DiscoveryEvent) {
  if (event.image_url) {
    try {
      const url = new URL(event.image_url)
      if (url.protocol === 'https:' && !url.username && !url.password) return url.href
    } catch {}
  }
  return '/placeholder.svg'
}
