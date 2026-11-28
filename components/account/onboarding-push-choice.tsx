'use client'

import { useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { PrimaryButton } from '@/components/upcatch/primitives'
import { setPushEnabled, SIGNUP_PUSH_CHOICE_KEY } from '@/lib/push-client'

export function OnboardingPushChoice({ onContinue }: { onContinue: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  function remember(choice: 'yes' | 'no') {
    try { window.localStorage.setItem(SIGNUP_PUSH_CHOICE_KEY, choice) } catch {}
  }
  async function enable() {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setError('')
    try {
      await setPushEnabled(true)
      remember('yes')
      onContinue()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notifications could not be enabled. Please retry or continue for now.')
    } finally { inFlight.current = false; setBusy(false) }
  }
  return <div className="space-y-5">
    <span className="grid size-16 place-items-center rounded-2xl bg-live text-live-foreground"><Bell className="size-8" aria-hidden="true" /></span>
    <h2 className="font-display text-2xl font-extrabold">Don’t miss your catch-up</h2>
    <p className="text-sm leading-relaxed text-muted-foreground">Push notifications are needed to alert you to time-sensitive pairing offers when UpCatch is closed. Turn them on for meetup updates, messages and friend nudges too.</p>
    <PrimaryButton onClick={() => void enable()} disabled={busy} className="w-full">{busy ? 'Enabling notifications…' : 'Enable push notifications'}</PrimaryButton>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <button type="button" disabled={busy} onClick={() => { remember('no'); onContinue() }} className="press min-h-11 w-full rounded-2xl text-sm font-semibold text-muted-foreground disabled:opacity-50">Not now</button>
  </div>
}
