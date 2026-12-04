import type { createNativeRuntime } from '@/lib/native/runtime'

const pending = new WeakMap<object, Promise<NativeMemberResult>>()
type Runtime = Awaited<ReturnType<typeof createNativeRuntime>>
type NativeMemberResult = Awaited<ReturnType<typeof verifyMember>>
export function invalidateNativeMember(active:Runtime) { pending.delete(active) }

// Share only in-flight work, never a cached authentication decision.
export function loadNativeMember(active: Runtime): Promise<NativeMemberResult> {
  const existing = pending.get(active)
  if (existing) return existing
  let timer: ReturnType<typeof setTimeout> | undefined
  const result = Promise.race([verifyMember(active), new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Checking your account took too long. Please check your connection and try again.')), 18000)
  })]).finally(() => { clearTimeout(timer); if (pending.get(active) === result) pending.delete(active) })
  pending.set(active, result)
  return result
}

async function verifyMember(active: Runtime) {
  const checks = Promise.all([active.session.restore(), active.supabase.auth.getUser()])
  // Start the independent, bearer-verified bootstrap alongside identity checks.
  // Its content is never displayed unless every mandatory gate passes.
  const bootstrap = Promise.resolve().then(() => active.api.bootstrap()).then(initial => ({ initial }), error => ({ error }))
  let timer: ReturnType<typeof setTimeout> | undefined
  let verified: Awaited<typeof checks>
  try {
    verified = await Promise.race([checks, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Checking your account took too long. Please check your connection and try again.')), 15000)
    })])
  } finally { clearTimeout(timer) }
  const [member, { data: { user }, error }] = verified
  if (!member) return { kind: 'anonymous' as const }
  if (error || !user || user.id !== member.memberId) throw new Error('Your sign-in could not be checked. Please retry.')
  if (!user.user_metadata?.terms_version) return { kind: 'terms' as const }
  const result = await bootstrap
  if ('error' in result) throw result.error
  const initial = result.initial
  if (initial.memberId !== member.memberId) throw new Error('Your account changed. Please retry.')
  const { data: { session } } = await active.supabase.auth.getSession()
  if (!session || session.user.id !== member.memberId) throw new Error('Your account changed. Please retry.')
  return { kind: 'ready' as const, initial: initial.photoSaved && initial.aboutPending ? { ...initial, completed: false } : initial }
}
