// Owned by one authenticated image bridge. No disk cache or cross-account reuse.
export class ImageRequests<T> {
  private cache = new Map<string, { value: T; at: number }>()
  private pending = new Map<string, Promise<T>>()
  private queue: Array<() => void> = []
  private active = true
  private running = 0
  constructor(private load: (key: string) => Promise<T>, private concurrency = 3, private capacity = 24) {}
  get(key: string): Promise<T> {
    if (!this.active) return Promise.reject(new Error('Account changed'))
    const cached = this.cache.get(key)
    if (cached && Date.now() - cached.at < 300000) return Promise.resolve(cached.value)
    const existing = this.pending.get(key)
    if (existing) return existing
    const promise = new Promise<T>((resolve, reject) => {
      this.queue.push(() => {
        if (!this.active) { reject(new Error('Account changed')); return }
        this.running++
        void this.load(key).then(value => {
          if (!this.active) { reject(new Error('Account changed')); return }
          this.cache.delete(key); this.cache.set(key, { value, at: Date.now() })
          while (this.cache.size > this.capacity) this.cache.delete(this.cache.keys().next().value!)
          resolve(value)
        }, reject).finally(() => { this.running--; this.pump() })
      })
    }).finally(() => { if (this.pending.get(key) === promise) this.pending.delete(key) })
    this.pending.set(key, promise);this.pump()
    return promise
  }
  private pump() { while (this.running < this.concurrency && this.queue.length) this.queue.shift()!() }
  clear() { this.active = false; this.cache.clear(); this.pump() }
}
