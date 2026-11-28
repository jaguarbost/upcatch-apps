'use client'

import { useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'
import { getNativeRuntime } from '@/native-client/runtime-store'
import { useUpCatch } from './app-provider'

export function NativeFriendInviteClaim() {
  const { state, actions } = useUpCatch()
  const latest = useRef({ state, actions })
  latest.current = { state, actions }
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !state.live || !state.onboarded) return
    const runtime = getNativeRuntime()
    const memberId = state.live.memberId
    let mounted = true
    const retry = async () => {
      try {
        const result = await runtime.friendInvites.redeem(latest.current.state.onboarded)
        const session = await runtime.supabase.auth.getSession()
        if (!mounted || session.data.session?.user.id !== memberId || latest.current.state.live?.memberId !== memberId) return
        if (result?.status === 'pending') {
          latest.current.actions.openFriendRequests()
          void runtime.supabase.rpc('friend_command', { p_command: 'state', p_value: null }).then(() => undefined, () => undefined)
        } else if (result && result.status !== 'none' && result.status !== 'needs_onboarding') {
          latest.current.actions.showToast(result.status === 'already_friends' ? 'You are already friends.' : result.status === 'self' ? 'This is your own invitation.' : 'This invitation has already been used or is no longer available.')
        }
      } catch {
        if (mounted) latest.current.actions.showToast('Your invitation is saved. Reopen the app when online to retry.')
      }
    }
    const foreground = () => { if (document.visibilityState === 'visible') void retry() }
    void retry()
    window.addEventListener('upcatch:friend-invite', foreground)
    window.addEventListener('upcatch:native-resume', foreground)
    document.addEventListener('visibilitychange', foreground)
    return () => {
      mounted = false
      window.removeEventListener('upcatch:friend-invite', foreground)
      window.removeEventListener('upcatch:native-resume', foreground)
      document.removeEventListener('visibilitychange', foreground)
    }
  }, [state.live?.memberId, state.onboarded])
  return null
}
