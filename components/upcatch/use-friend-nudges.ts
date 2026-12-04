'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { SingleRead, pollReads, readWithSignal } from '@/lib/network-work'
import { createClient } from '@/lib/supabase/client'

export type FriendNudge = { id: string; sender_id: string; sender_name: string; created_at: string }
export type SentFriendNudge = { id: string; recipient_id: string; created_at: string }

export function useFriendNudges(live: boolean) {
  const [nudges, setNudges] = useState<FriendNudge[]>([])
  const [sent, setSent] = useState<SentFriendNudge[]>([])
  const [sentError, setSentError] = useState(false)
  const [loading, setLoading] = useState(live)
  const [error, setError] = useState(false)
  const request=useRef(new SingleRead())
  const refresh = useCallback(() => request.current.run(async signal => {
    if (!live) { setNudges([]); setSent([]); setLoading(false); return }
    try{
    const [received, outgoing] = await Promise.all([
      readWithSignal(createClient().rpc('my_friend_nudges'),signal),
      readWithSignal(createClient().rpc('my_sent_friend_nudges'),signal),
    ])
    if(signal.aborted)return
    const { data, error: requestError } = received
    if (requestError) setError(true)
    else { setNudges((data ?? []) as FriendNudge[]); setError(false) }
    if (outgoing.error) setSentError(true)
    else { setSent((outgoing.data ?? []) as SentFriendNudge[]); setSentError(false) }
    if(requestError||outgoing.error)throw requestError??outgoing.error
    }finally{if(!signal.aborted)setLoading(false)}
  }), [live])

  useEffect(() => {
    const loop=pollReads(async()=>{await refresh()},30000)
    const onUpdate = () => loop.wake()
    window.addEventListener('focus', onUpdate)
    window.addEventListener('upcatch:nudges-changed', onUpdate)
    return () => {
      loop.stop();request.current.cancel()
      window.removeEventListener('focus', onUpdate)
      window.removeEventListener('upcatch:nudges-changed', onUpdate)
    }
  }, [refresh])

  const dismiss = async (id: string) => {
    const { error: requestError } = await createClient().rpc('dismiss_friend_nudge', { p_nudge: id })
    if (requestError) return false
    setNudges(current => current.filter(nudge => nudge.id !== id))
    window.dispatchEvent(new Event('upcatch:nudges-changed'))
    return true
  }

  return { nudges, sent, sentError, loading, error, refresh, dismiss }
}
