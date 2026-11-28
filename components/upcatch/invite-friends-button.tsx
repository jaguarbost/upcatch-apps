'use client'

import { Share2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Share } from '@capacitor/share'
import { createClient } from '@/lib/supabase/client'
import { prepareFriendInvite } from '@/lib/create-friend-invite'
import { useUpCatch } from './app-provider'
import { PrimaryButton } from './primitives'

const inviteText = 'Join me on UpCatch! Meet new people for coffee, walks and more.'
export function InviteFriendsButton({ className }: { className?: string }) {
  const { state, actions } = useUpCatch()
  const memberId = state.live?.memberId
  const [ready, setReady] = useState<Awaited<ReturnType<typeof prepareFriendInvite>> | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const version = useRef(0)
  const sharing = useRef(false)
  const prepare = useCallback(async () => {
    if (!memberId) return
    const request = ++version.current
    setPreparing(true); setError(''); setReady(null)
    try {
      const result = await prepareFriendInvite(createClient(), memberId)
      if (request === version.current) setReady(result)
    } catch { if (request === version.current) setError('Your invite could not be prepared. Tap to retry.') }
    finally { if (request === version.current) setPreparing(false) }
  }, [memberId])
  useEffect(() => { void prepare(); return () => { ++version.current } }, [prepare])
  async function invite() {
    if (sharing.current || preparing) return
    if (!ready || ready.memberId !== memberId || ready.expiresAt <= Date.now()) { await prepare(); return }
    sharing.current = true; setBusy(true); setError('')
    try {
      const data = { title: 'UpCatch', text: inviteText, url: ready.url }
      if (Capacitor.isNativePlatform()) await Share.share(data)
      else if (navigator.share) await navigator.share(data)
      else {
        await navigator.clipboard.writeText(`${inviteText} ${ready.url}`)
        actions.showToast('Personal invite link copied. Share it with your friends!')
      }
    } catch (cause) {
      if (!(cause instanceof Error && (cause.name === 'AbortError' || /cancel|abort/i.test(cause.message)))) setError('Could not share your invite. Please try again.')
    } finally { sharing.current = false; setBusy(false) }
  }
  return <>
    <PrimaryButton variant="soft" onClick={() => void invite()} disabled={busy || preparing || !memberId} className={className}>
      <Share2 className="size-5 shrink-0" aria-hidden="true" />
      {preparing ? 'Preparing invite…' : !ready && error ? 'Retry invite' : 'Invite friends to UpCatch'}
    </PrimaryButton>
    {error && <p role="status" className="max-w-xs text-center text-xs text-muted-foreground">{error}</p>}
  </>
}
