import { parseUpCatchAppLink } from '../app-links'

export function nativePushLink(route: string, chat?: string, post?: string, peer?: string): string | null {
  if (['discover', 'wall', 'nudges', 'notifications', 'meetups'].includes(route)) return `uk.co.upcatch.app://app/${route}`
  if (route !== 'messages') return null
  const url = new URL('uk.co.upcatch.app://app/messages')
  if (chat === 'friend') {
    if (!peer) return null
    url.searchParams.set('chat', 'friend'); url.searchParams.set('peer', peer)
  } else if (chat === 'scheduled') {
    if (!post) return null
    url.searchParams.set('chat', 'scheduled'); url.searchParams.set('post', post)
  } else if (chat === 'live') url.searchParams.set('chat', 'live')
  else if (chat) return null
  return parseUpCatchAppLink(url.href) ? url.href : null
}
