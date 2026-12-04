type Row = { id: number; body: string; sender_is_me: boolean }
type Result = { error?: { code?: string; message?: string } | null }
const pending = new Map<string, { text: string; after: number; running: boolean }>()
export const pendingEventInvites = new Map<string,string[]>()
export function clearMessageDelivery() { pending.clear();pendingEventInvites.clear() }

// A timed-out mutation is not retried. The next explicit attempt first reads
// the conversation; it either confirms delivery or asks for a separate retry.
export async function deliverMessage(owner: string, channel: string, text: string, after: number,
  write: () => PromiseLike<Result>, read: () => Promise<Row[]>, onFailure?:(message:string)=>void): Promise<'saved' | 'failed' | 'uncertain' | 'retry'> {
  const key = owner + ':' + channel
  const previous = pending.get(key)
  if (previous) {
    if (previous.running) return 'uncertain'
    previous.running = true
    try {
      const rows = await read()
      if (pending.get(key) !== previous) return 'uncertain'
      pending.delete(key)
      return rows.some(row => row.sender_is_me && row.id > previous.after && row.body === previous.text) && previous.text === text ? 'saved' : 'retry'
    } catch { return 'uncertain' }
    finally { previous.running = false }
  }
  const entry = { text, after, running: true }
  pending.set(key, entry)
  try {
    const { error } = await write()
    if (pending.get(key) !== entry) return 'uncertain'
    if (!error) { pending.delete(key); return 'saved' }
    if (error.code && /^[0-9A-Z]{5}$/.test(error.code)) { pending.delete(key);if(error.code==='P0001'&&error.message)onFailure?.(error.message);return 'failed' }
    return 'uncertain'
  } catch { return 'uncertain' }
  finally { entry.running = false }
}
