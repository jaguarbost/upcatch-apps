import { MobileApi, MobileApiError } from '@/lib/native/api-client'
import { deadline } from '@/lib/network-work'
import { ImageRequests } from '@/lib/image-requests'

// The approved components call the existing web route names. Resolve those
// names through the bearer-authenticated mobile API without changing screens.
export function installNativeApiBridge(api: MobileApi) {
  const original = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input !== 'string' || !input.startsWith('/api/')) return original(input, init)
    try {
      const method = init?.method?.toUpperCase() || 'GET'
      let data: unknown
      if (input === '/api/notifications' && method === 'POST') data = await api.dispatchNotifications()
      else if (input === '/api/account-deletion-request' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { reason?: unknown }
        if (typeof body.reason !== 'string' || !body.reason.trim() || body.reason.trim().length > 1000)
          return Response.json({ error: 'Enter a reason in up to 1,000 characters.' }, { status: 400 })
        data = await api.requestAccountDeletion(body.reason.trim())
      }
      else if (input === '/api/push' && method === 'GET') data = await api.push()
      else if (input === '/api/push' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as { enabled?: unknown }
        if (typeof body.enabled !== 'boolean') return Response.json({ error: 'Invalid preference.' }, { status: 400 })
        data = await api.setPushEnabled(body.enabled)
      } else return Response.json({ error: 'Unavailable.' }, { status: 404 })
      return Response.json(data, { headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : 'Request failed.' }, {
        status: error instanceof MobileApiError && error.status >= 400 ? error.status : 503,
      })
    }
  }
  return () => { window.fetch = original }
}

export function installPrivateImageBridge(api: MobileApi) {
  let active=true
  const images=new ImageRequests<Blob>(source=>{
    const url=new URL(source,window.location.origin)
    return deadline(url.pathname.endsWith('/member-photo')
      ? api.memberPhoto(url.searchParams.get('meetup') || '')
      : url.pathname.endsWith('/wall-photo') ? api.wallPhoto(url.searchParams.get('post') || '')
      : api.friendPhoto(url.searchParams.get('id') || '',url.searchParams.get('token') || undefined))
  })
  const objectUrls = new Map<HTMLImageElement, string>()
  const inFlight = new WeakMap<HTMLImageElement, string>()
  const release = (img: HTMLImageElement) => {
    const previous = objectUrls.get(img)
    if (previous) URL.revokeObjectURL(previous)
    objectUrls.delete(img)
  }
  const update = (img: HTMLImageElement) => {
    const source = img.getAttribute('src') || ''
    if (!source.startsWith('/api/member-photo?') && !source.startsWith('/api/friend-photo?') && !source.startsWith('/api/wall-photo?')) return
    if (inFlight.get(img) === source) return
    inFlight.set(img, source)
    const photo=images.get(source)
    void photo.then(blob => {
      inFlight.delete(img)
      if (!active || !img.isConnected || img.getAttribute('src') !== source) return
      release(img)
      const objectUrl = URL.createObjectURL(blob)
      objectUrls.set(img, objectUrl)
      img.src = objectUrl
    }).catch(() => {
      inFlight.delete(img)
      if (active && img.isConnected && img.getAttribute('src') === source) img.src = '/placeholder-user.jpg'
    })
  }
  const visible=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(entries=>{
    for(const entry of entries)if(entry.isIntersecting)update(entry.target as HTMLImageElement)
  },{rootMargin:'150px'})
  const prepare=(img:HTMLImageElement)=>{if(visible){visible.unobserve(img);visible.observe(img)}else update(img)}
  const scan = (node: Node) => {
    if (node instanceof HTMLImageElement) prepare(node)
    if (node instanceof Element) node.querySelectorAll('img').forEach(prepare)
  }
  scan(document.body)
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') scan(record.target)
      for (const node of record.addedNodes) scan(node)
      for (const node of record.removedNodes) {
        if (node instanceof HTMLImageElement) {visible?.unobserve(node);release(node)}
        if (node instanceof Element) node.querySelectorAll('img').forEach(img=>{visible?.unobserve(img);release(img)})
      }
    }
  })
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] })
  return () => { active=false;images.clear();visible?.disconnect();observer.disconnect();for (const image of objectUrls.keys()) release(image) }
}
