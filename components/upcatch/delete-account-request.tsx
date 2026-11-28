'use client'

import { Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { PrimaryButton } from './primitives'

export function DeleteAccountRequest() {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const saving = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (open) dialog.current?.showModal() }, [open])
  function close() {
    if (saving.current) return
    setOpen(false); setReason(''); setError(''); setSent(false)
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving.current || sent) return
    const trimmed = reason.trim()
    if (!trimmed || trimmed.length > 1000) { setError('Please tell us your reason in up to 1,000 characters.'); return }
    saving.current = true; setBusy(true); setError('')
    try {
      const response = await fetch('/api/account-deletion-request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: trimmed }),
      })
      if (!response.ok) throw new Error('Your deletion request could not be sent. Please try again.')
      const result = await response.json()
      if (result.ok !== true || result.emailQueued !== true || typeof result.requestId !== 'string' || !result.requestId)
        throw new Error('We could not confirm your request was received. Please try again.')
      setSent(true); setReason('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Your deletion request could not be sent. Please try again.')
    } finally { saving.current = false; setBusy(false) }
  }
  return <>
    <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="press mb-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-destructive/10 text-sm font-bold text-destructive"><Trash2 className="size-4" aria-hidden="true" />Delete my account</button>
    {open && <dialog ref={dialog} aria-labelledby="delete-request-title" aria-describedby="delete-request-description" onCancel={event => { event.preventDefault(); close() }} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%_-_2rem)] max-w-sm overflow-y-auto rounded-3xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-black/60">
      <h2 id="delete-request-title" className="font-display text-xl font-extrabold">Request account deletion</h2>
      {sent ? <>
        <p id="delete-request-description" role="status" className="mt-3 text-sm leading-relaxed text-muted-foreground">Your request has been received. We’ll follow up by email. Your account has not been deleted.</p>
        <PrimaryButton onClick={close} className="mt-5 h-12 w-full text-sm">Done</PrimaryButton>
      </> : <form onSubmit={submit} className="mt-3 space-y-4">
        <p id="delete-request-description" className="text-sm leading-relaxed text-muted-foreground">Tell us why you would like to leave. We’ll email your request to our team for review. This does not delete your account immediately.</p>
        <label className="block text-sm font-semibold" htmlFor="delete-request-reason">Reason
          <textarea id="delete-request-reason" required maxLength={1000} rows={4} autoFocus value={reason} disabled={busy} aria-invalid={Boolean(error)} aria-describedby={error ? 'delete-request-error' : undefined} onChange={event => { setReason(event.target.value); setError('') }} className="mt-2 w-full resize-y rounded-2xl border border-border bg-background p-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
        </label>
        {error && <p id="delete-request-error" role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex gap-3"><PrimaryButton variant="soft" disabled={busy} onClick={close} className="h-12 flex-1 text-sm">Cancel</PrimaryButton><PrimaryButton type="submit" disabled={busy || !reason.trim()} className="h-12 flex-1 text-sm">{busy ? 'Sending…' : 'Send request'}</PrimaryButton></div>
      </form>}
    </dialog>}
  </>
}
