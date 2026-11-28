import type { SupabaseClient } from '@supabase/supabase-js'
import { FRIEND_INVITE_METADATA, FRIEND_INVITE_STORAGE, friendInviteToken, type FriendInviteResult } from '../friend-invites'

type Store = {
  get(options: { key: string }): Promise<{ value: string | null }>
  set(options: { key: string; value: string }): Promise<void>
  remove(options: { key: string }): Promise<void>
}
const OWNER = FRIEND_INVITE_STORAGE + ':owner'
const CLEANUP = FRIEND_INVITE_STORAGE + ':cleanup'
const STATUSES = new Set(['none', 'pending', 'consumed', 'already_friends', 'needs_onboarding', 'unavailable', 'invalid', 'self'])

export class NativeFriendInvites {
  private version = 0
  private writes: Promise<unknown> = Promise.resolve()
  private running?: Promise<FriendInviteResult | null>
  constructor(private readonly store: Store, private readonly client: SupabaseClient) {}

  private write(work: () => Promise<void>) {
    const result = this.writes.then(work)
    this.writes = result.catch(() => undefined)
    return result
  }
  async tokenForSignup() {
    await this.writes
    if ((await this.store.get({ key: OWNER })).value) return null
    return friendInviteToken((await this.store.get({ key: FRIEND_INVITE_STORAGE })).value)
  }
  capture(value: unknown, memberId: string | null) {
    const token = friendInviteToken(value)
    if (!token) return Promise.reject(new Error('This invitation link is invalid.'))
    ++this.version
    return this.write(async () => {
      await this.store.set({ key: FRIEND_INVITE_STORAGE, value: token })
      if (memberId) await this.store.set({ key: OWNER, value: memberId })
      else await this.store.remove({ key: OWNER })
    })
  }
  clear() {
    ++this.version
    return this.write(async () => {
      await this.store.remove({ key: FRIEND_INVITE_STORAGE })
      await this.store.remove({ key: OWNER })
    })
  }
  private async sameAccount(id: string, version: number) {
    const { data, error } = await this.client.auth.getSession()
    return !error && data.session?.user.id === id && this.version === version
  }
  async redeem(completed: boolean): Promise<FriendInviteResult | null> {
    if (!completed) return null
    if (this.running) { await this.running; return this.redeem(completed) }
    const task = this.claim()
    this.running = task
    try { return await task } finally { if (this.running === task) this.running = undefined }
  }
  private async claim(): Promise<FriendInviteResult | null> {
    await this.writes
    const version = this.version
    const { data: { user }, error } = await this.client.auth.getUser()
    if (error) throw new Error('Could not check your invitation. It is saved for retry.')
    if (!user || !user.email_confirmed_at || !await this.sameAccount(user.id, version)) return null
    const metadata = friendInviteToken(user.user_metadata?.[FRIEND_INVITE_METADATA])
    let cleanup: { memberId?: string; token?: string } = {}
    try { cleanup = JSON.parse((await this.store.get({ key: CLEANUP })).value ?? '{}') } catch {}
    const alreadyHandled = cleanup.memberId === user.id && cleanup.token === metadata
    if (alreadyHandled) await this.cleanMetadata(user.id, metadata!, version)

    let token = friendInviteToken((await this.store.get({ key: FRIEND_INVITE_STORAGE })).value)
    const owner = (await this.store.get({ key: OWNER })).value
    if (!await this.sameAccount(user.id, version)) return null
    if (owner && owner !== user.id) { await this.clear(); return null }
    if (!token && metadata && !alreadyHandled) {
      token = metadata
      await this.write(async () => {
        if (this.version !== version) return
        await this.store.set({ key: FRIEND_INVITE_STORAGE, value: metadata })
        await this.store.set({ key: OWNER, value: user.id })
      })
    }
    if (!token || !await this.sameAccount(user.id, version)) return null
    await this.write(async () => { if (this.version === version) await this.store.set({ key: OWNER, value: user.id }) })
    if (!await this.sameAccount(user.id, version)) return null
    const { data, error: rpcError } = await this.client.rpc('redeem_friend_invite', { p_token: token })
    if (!await this.sameAccount(user.id, version)) return null
    if (rpcError) throw new Error('Could not claim your invitation. It is saved; try again when online.')
    const result = data as FriendInviteResult | null
    if (!result || !STATUSES.has(result.status) || (result.status === 'pending' && !friendInviteToken(result.request_id)))
      throw new Error('The invitation response was not confirmed. Please try again.')
    if (result.status === 'needs_onboarding') return result
    await this.write(async () => {
      if (this.version !== version) return
      // A tombstone prevents metadata recovery from replaying a terminal result
      // if metadata cleanup is interrupted. Retry cleanup on the next foreground.
      await this.store.set({ key: CLEANUP, value: JSON.stringify({ memberId: user.id, token: metadata ?? token }) })
      await this.store.remove({ key: FRIEND_INVITE_STORAGE })
      await this.store.remove({ key: OWNER })
    })
    if (!await this.sameAccount(user.id, version)) return null
    if (metadata) await this.cleanMetadata(user.id, metadata, version)
    return await this.sameAccount(user.id, version) ? result : null
  }
  private async cleanMetadata(memberId: string, token: string, version: number) {
    if (!await this.sameAccount(memberId, version)) return
    try {
      const { error } = await this.client.auth.updateUser({ data: { [FRIEND_INVITE_METADATA]: null } })
      if (!error && await this.sameAccount(memberId, version)) await this.write(async () => {
        if (this.version !== version) return
        const saved = (await this.store.get({ key: CLEANUP })).value
        if (saved && JSON.parse(saved).token === token) await this.store.remove({ key: CLEANUP })
      })
    } catch { /* The terminal tombstone retains cleanup intent, not a pending invite. */ }
  }
}
