// No cached authorization and no automatic mutation retries.
export function deadline<T>(work: PromiseLike<T>, ms = 15000, onTimeout?: () => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Connection took too long. Please try again.'))
      onTimeout?.()
    }, ms)
    Promise.resolve(work).then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

export function readWithSignal<T>(query: PromiseLike<T> & { abortSignal?: (signal: AbortSignal) => PromiseLike<T> }, signal: AbortSignal) {
  if (signal.aborted) return Promise.reject(new DOMException('Read cancelled', 'AbortError'))
  return query.abortSignal ? query.abortSignal(signal) : query
}

export class SingleRead {
  private pending: Promise<unknown> | null = null
  private controller: AbortController | null = null
  run<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.pending) return this.pending as Promise<T>
    const controller = new AbortController()
    this.controller = controller
    let abort=()=>{}
    const cancelled=new Promise<never>((_,reject)=>{
      abort=()=>reject(new DOMException('Read cancelled','AbortError'))
      controller.signal.addEventListener('abort',abort,{once:true})
    })
    const pending = deadline(Promise.race([work(controller.signal),cancelled]), 15000, () => controller.abort()).then(value => {
      if (controller.signal.aborted) throw new DOMException('Read cancelled', 'AbortError')
      return value
    }).finally(() => {controller.signal.removeEventListener('abort',abort);if (this.pending === pending) { this.pending = null; this.controller = null } })
    this.pending = pending
    return pending
  }
  cancel() { this.controller?.abort(); this.pending = null; this.controller = null }
}

// One read at a time; wake coalesces foreground/connectivity events. Connectivity
// is only a hint: a reported online state never substitutes for a server reply.
export function pollReads(run: (signal: AbortSignal) => Promise<void>, delay: number | (() => number), backoff = true) {
  const request = new SingleRead()
  let stopped = false, running = false, again = false, failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const wake = () => {
    if (stopped) return
    clearTimeout(timer)
    if (running) { again = true; return }
    void tick()
  }
  const tick = async () => {
    if (stopped) return
    running = true
    try {
      if (document.visibilityState === 'visible') { await request.run(run); failures = 0 }
    } catch { failures++ }
    finally {
      running = false
      if (!stopped) {
        const base = typeof delay === 'function' ? delay() : delay
        timer = setTimeout(wake, again ? 0 : backoff ? Math.min(60000, base * 2 ** Math.min(failures, 3)) : base)
        again = false
      }
    }
  }
  const visible = () => { if (document.visibilityState === 'visible') wake() }
  window.addEventListener('upcatch:native-resume', wake)
  window.addEventListener('online', wake)
  document.addEventListener('visibilitychange', visible)
  wake()
  return { wake, stop() {
    stopped = true; clearTimeout(timer); request.cancel()
    window.removeEventListener('upcatch:native-resume', wake)
    window.removeEventListener('online', wake)
    document.removeEventListener('visibilitychange', visible)
  } }
}

// Bound native Supabase requests (including JSON body download). Mutations are
// attempted once. An interrupted response is ambiguous and must be reconciled.
export const nativeNetworkFetch: typeof fetch = async (input, init) => {
  const controller = new AbortController()
  const source = init?.signal ?? (input instanceof Request ? input.signal : undefined)
  const abort = () => controller.abort()
  if (source?.aborted) abort()
  else source?.addEventListener('abort', abort, { once: true })
  try {
    return await deadline((async () => {
      const response = await fetch(input, { ...init, signal: controller.signal })
      if (!response.headers.get('content-type')?.includes('json')) return response
      const bytes = await response.arrayBuffer()
      return new Response(response.status === 204 ? null : bytes, { status: response.status, statusText: response.statusText, headers: response.headers })
    })(), 15000, abort)
  } finally { source?.removeEventListener('abort', abort) }
}
