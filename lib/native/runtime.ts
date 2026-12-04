import { SecureStorage } from '@aparajita/capacitor-secure-storage'
import { detachPush } from '@/lib/push-client'
import { MobileApi } from './api-client'
import { createNativeAuthClient, type NativeAuthConfig } from './auth-client'
import { NativeAuthFlow } from './auth-flow'
import { NativeSessionManager } from './session-manager'
import { Preferences } from '@capacitor/preferences'
import { NativeFriendInvites } from './friend-invites'
import { clearMessageDelivery } from '../message-delivery'

export type NativeRuntimeConfig = NativeAuthConfig & { apiBaseUrl: string }

export async function createNativeRuntime(config: NativeRuntimeConfig, clearAccountState: () => void | Promise<void>) {
  const supabase = await createNativeAuthClient(config)
  const api = new MobileApi(config.apiBaseUrl, supabase.auth)
  const friendInvites = new NativeFriendInvites(Preferences, supabase)
  const clear = () => { clearMessageDelivery(); return clearAccountState() }
  const session = new NativeSessionManager(supabase.auth, api, SecureStorage, detachPush, clear, () => friendInvites.clear())
  const authFlow = new NativeAuthFlow(supabase.auth, session, SecureStorage, () => friendInvites.tokenForSignup())
  return { supabase, api, session, authFlow, friendInvites }
}
