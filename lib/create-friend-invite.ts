import type { SupabaseClient } from '@supabase/supabase-js'
import { friendInviteToken, friendInviteUrl } from './friend-invites'

export async function prepareFriendInvite(client: SupabaseClient, memberId: string) {
  const before = await client.auth.getSession()
  if (before.error || before.data.session?.user.id !== memberId) throw new Error('Sign in again to invite friends.')
  const { data, error } = await client.rpc('create_friend_invite')
  const after = await client.auth.getSession()
  if (after.error || after.data.session?.user.id !== memberId) throw new Error('Your account changed. Please retry.')
  const token = friendInviteToken(data?.token)
  const expiresAt = Date.parse(data?.expires_at)
  if (error || !token || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) throw new Error('Your invitation could not be prepared. Please retry.')
  return { url: friendInviteUrl(token), expiresAt, memberId }
}
