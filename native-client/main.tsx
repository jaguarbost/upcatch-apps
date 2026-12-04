import { StrictMode, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AccountShell } from '@/components/account/shell'
import { PrimaryButton } from '@/components/upcatch/primitives'
import { createNativeRuntime } from '@/lib/native/runtime'
import type { NativeAuthReturn } from '@/lib/native/return-links'
import { parseUpCatchAppLink } from '@/lib/app-links'
import { parseFriendInviteLink } from '@/lib/friend-invites'
import { nativePushLink } from '@/lib/native/push-links'
import type { LiveBootstrap } from '@/lib/live-model'
import { listenForNativePushTaps } from '@/lib/push-client'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { SplashScreen } from '@capacitor/splash-screen'
import { deadline, pollReads } from '@/lib/network-work'
import { nativePublicConfig } from './config'
import { installNativeApiBridge, installPrivateImageBridge } from './api-bridge'
import { setNativeSupabaseClient } from './supabase-client'
import { setNativeRuntime } from './runtime-store'
import { loadNativeMember, invalidateNativeMember } from './load-member'
import {
  AcceptTermsScreen, CheckEmailScreen, ConfirmScreen, ForgotScreen, LoginScreen,
  PrivacyRequestsScreen, PrivacyScreen, ResetScreen, SignUpScreen,
} from './screens'
import './fonts.css'
import './styles.css'

type Runtime = Awaited<ReturnType<typeof createNativeRuntime>>
type Confirmation = Extract<NativeAuthReturn, { kind: 'confirmation' }>
const UpCatchApp=lazy(()=>import('@/components/upcatch/upcatch-app').then(module=>({default:module.UpCatchApp})))

function navigate(path: string, replace = false) {
  if (window.location.pathname + window.location.search + window.location.hash === path) return
  if (replace) window.history.replaceState(null, '', path)
  else window.history.pushState(null, '', path)
  window.dispatchEvent(new Event('upcatch:navigate'))
}

function StartupScreen() {
  return <div className="native-login-background">
    <main className="grid min-h-dvh place-items-center" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-4">
        <img src="/native-app-icon.webp" alt="" width={96} height={96} className="size-24 rounded-3xl" />
        <span className="rounded-2xl bg-white px-5 py-2 font-display text-4xl font-extrabold tracking-tight" aria-label="UpCatch">
          <span className="text-live">Up</span><span className="text-primary">Catch</span><span className="text-[#0e1726]">.</span>
        </span>
        <p className="rounded-full bg-[#0e1726]/80 px-4 py-2 font-semibold text-white">Never go alone</p>
      </div>
      <span className="sr-only">Opening UpCatch</span>
    </main>
  </div>
}

export function NativeClient() {
  const [path, setPath] = useState(window.location.pathname)
  const [runtime, setRuntime] = useState<Runtime | null>(null)
  const [bootstrap, setBootstrap] = useState<LiveBootstrap | null>(null)
  const [pendingConfirmation, setPendingConfirmation] = useState<Confirmation | null>(null)
  const [notice, setNotice] = useState('')
  const [restoreFailed, setRestoreFailed] = useState(false)
  const [startupChecked, setStartupChecked] = useState(false)
  const [epoch, setEpoch] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const renderedMember = useRef<string | null>(null)
  const pendingAppPath = useRef<string | null>(null)
  const memberLoad = useRef(0)

  useEffect(() => {
    // The first rendered frame is local. Network/auth checks must not hold the
    // OS splash; auto-hide is also configured as a fallback.
    const frame = requestAnimationFrame(() => { void SplashScreen.hide({ fadeOutDuration: 100 }).catch(() => undefined) })
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    const update = () => setPath(window.location.pathname)
    window.addEventListener('popstate', update)
    window.addEventListener('upcatch:navigate', update)
    return () => { window.removeEventListener('popstate', update); window.removeEventListener('upcatch:navigate', update) }
  }, [])

  const loadMember = useCallback(async (active: Runtime) => {
    const request = ++memberLoad.current
    let result: Awaited<ReturnType<typeof loadNativeMember>>
    try { result = await loadNativeMember(active) }
    catch (error) { if (request === memberLoad.current) throw error; return }
    if (request !== memberLoad.current) return
    if (result.kind === 'anonymous') { renderedMember.current = null; setBootstrap(null); setRestoreFailed(false); navigate('/auth/login', true); return }
    if (result.kind === 'terms') { setBootstrap(null); setRestoreFailed(false); navigate('/auth/accept-terms', true); return }
    const initial = result.initial
    setNotice('')
    setRestoreFailed(false)
    setBootstrap(previous => previous && JSON.stringify(previous) === JSON.stringify(initial) ? previous : initial)
    if (renderedMember.current !== initial.memberId) {
      renderedMember.current = initial.memberId
      setEpoch(value => value + 1)
    }
    const destination = initial.completed ? pendingAppPath.current ?? (window.location.pathname === '/app' ? window.location.pathname + window.location.search : '/app') : '/onboarding'
    if (initial.completed) pendingAppPath.current = null
    navigate(destination, true)
  }, [])

  const showLoadError = useCallback(async (active: Runtime | null, error: unknown) => {
    setNotice(error instanceof Error ? error.message : 'UpCatch could not connect. Please try again.')
    const lookup = active ? await deadline(active.supabase.auth.getSession(), 1500).catch(() => null) : null
    const current=lookup?.error?null:lookup
    // A temporary outage does not tear down an already verified account UI.
    // Explicit signout/account-switch callbacks clear renderedMember separately.
    const status=(error as {status?:number})?.status
    if (status!==401 && status!==403 && renderedMember.current && (!current || current.data.session?.user.id === renderedMember.current)) {
      setRestoreFailed(false)
      window.dispatchEvent(new Event('upcatch:connection-error'))
      return
    }
    const hasSession = current ? Boolean(current.data.session) : Boolean(active)
    if (!hasSession) { renderedMember.current = null; setBootstrap(null) }
    setRestoreFailed(hasSession)
    navigate(hasSession ? '/auth/reconnect' : '/auth/login', true)
  }, [])

  useEffect(() => {
    let mounted = true
    setStartupChecked(false)
    const startupTimer = setTimeout(() => {
      if (!mounted) return
      setNotice('UpCatch is taking longer to connect. Check your connection and try again.')
      setRestoreFailed(true); setStartupChecked(true)
    }, 20000)
    let releaseApi: () => void = () => undefined
    let releaseImages: () => void = () => undefined
    let releaseLinks: () => Promise<void> = () => Promise.resolve()
    let releasePush: () => void = () => undefined
    let releaseResume: () => Promise<void> = () => Promise.resolve()
    let releaseAppLinks: () => Promise<void> = () => Promise.resolve()
    let active: Runtime | null = null
    const refresh = (active: Runtime) => {
      void loadMember(active).catch(error => { void showLoadError(active, error) })
    }
    void (async () => {
      try {
        const current = await deadline(createNativeRuntime(nativePublicConfig, () => {
          releaseImages()
          if (active) releaseImages = installPrivateImageBridge(active.api)
          if (mounted) { renderedMember.current = null; setBootstrap(null); setEpoch(value => value + 1) }
        }), 10000)
        active = current
        if (!mounted) return
        setNativeRuntime(current)
        setNativeSupabaseClient(current.supabase)
        setRuntime(current)
        releaseApi = installNativeApiBridge(current.api)
        releaseImages = installPrivateImageBridge(current.api)
        void (async () => {
        releaseLinks = await current.authFlow.listen(async result => {
          if (!mounted) return
          ++memberLoad.current
          await Browser.close().catch(() => undefined)
          if (result.kind === 'error') {
            setNotice(result.recovery ? 'That reset link has expired or was already used. Request a new link.' : 'Sign-in was not completed. Please try again.')
            navigate(result.recovery ? '/auth/forgot-password?expired=1' : '/auth/login')
            return
          }
          if (result.kind === 'confirmation') { setPendingConfirmation(result); navigate('/auth/confirm'); return }
          const completed = await current.authFlow.finishCode(result)
          invalidateNativeMember(current)
          if (completed.kind === 'needs-terms') navigate('/auth/accept-terms')
          else if (completed.path === '/auth/reset-password') navigate(completed.path)
          else await loadMember(current)
        }, error => {
          if (!mounted) return
          void showLoadError(current, error)
        })
        if (!mounted) void releaseLinks()
        })().catch(() => undefined)
        const openAppLink = (raw: string) => {
          const destination = parseUpCatchAppLink(raw)
          if (!destination || !mounted) return
          const invite = parseFriendInviteLink(raw)
          if (invite) {
            void current.friendInvites.capture(invite, renderedMember.current).then(() => {
              if (mounted) window.dispatchEvent(new Event('upcatch:friend-invite'))
            }).catch(() => { if (mounted) setNotice('Your invitation could not be saved. Reopen the link to retry.') })
            return
          }
          pendingAppPath.current = destination
          if (renderedMember.current) {
            navigate(destination, true)
            setEpoch(value => value + 1)
          }
        }
        void (async () => {
        const appLinkListener = await App.addListener('appUrlOpen', event => openAppLink(event.url))
        if (!mounted) { void appLinkListener.remove(); return }
        releaseAppLinks = () => appLinkListener.remove()
        const launchLink = await App.getLaunchUrl()
        if (launchLink?.url) openAppLink(launchLink.url)
        })().catch(() => undefined)
        const reload = () => refresh(current)
        window.addEventListener('upcatch:native-reload', reload)
        window.addEventListener('upcatch:native-signout', reload)
        window.addEventListener('online', reload)
        let removeResume = () => Promise.resolve()
        releaseResume = async () => {
          window.removeEventListener('upcatch:native-reload', reload)
          window.removeEventListener('upcatch:native-signout', reload)
          window.removeEventListener('online', reload)
          await removeResume()
        }
        void App.addListener('appStateChange', event => {
          if (event.isActive) window.dispatchEvent(new Event('upcatch:appearance-resume'))
          if (event.isActive) window.dispatchEvent(new Event('upcatch:native-resume'))
          if (event.isActive && ['/app', '/onboarding', '/auth/reconnect'].includes(window.location.pathname)) refresh(current)
        }).then(resume => { if (!mounted) void resume.remove(); else removeResume = () => resume.remove() }).catch(() => undefined)
        // A stalled notification SDK must not hold up account restoration.
        void listenForNativePushTaps((route, chat, post, peer) => {
          const link = nativePushLink(route, chat, post, peer)
          if (link) openAppLink(link)
          void refresh(current)
        }).then(release => {
          if (mounted) releasePush = release
          else release()
        }).catch(() => undefined)
        if (!['/auth/confirm', '/auth/reset-password', '/auth/accept-terms'].includes(window.location.pathname)) {
          await loadMember(current)
        }
      } catch (error) {
        if (mounted) {
          await showLoadError(active, error)
        }
      } finally {
        clearTimeout(startupTimer)
        if (mounted) setStartupChecked(true)
      }
    })()
    return () => {
      mounted = false
      clearTimeout(startupTimer)
      releasePush(); void releaseResume(); void releaseAppLinks(); void releaseLinks(); releaseImages(); releaseApi()
      setNativeRuntime(null); setNativeSupabaseClient(null)
    }
  }, [loadMember, showLoadError, attempt])

  useEffect(()=>{
    if(!runtime||!restoreFailed||bootstrap)return
    let loop:ReturnType<typeof pollReads>|undefined
    const timer=setTimeout(()=>{loop=pollReads(async()=>{await loadMember(runtime)},10000)},5000)
    return()=>{clearTimeout(timer);loop?.stop()}
  },[runtime,restoreFailed,bootstrap,loadMember])

  if (!startupChecked) return <StartupScreen />
  if (!runtime) return <AccountShell title="UpCatch" description="Your account is getting ready.">{notice && <p role="status" className="rounded-xl bg-card p-4 text-sm">{notice}</p>}<PrimaryButton onClick={() => setAttempt(value => value + 1)} className="w-full">Try again</PrimaryButton></AccountShell>
  const ready = () => loadMember(runtime).catch(async error => { await showLoadError(runtime, error); throw error })
  if (restoreFailed) return <AccountShell title="You're signed in" description="UpCatch couldn't load your account yet.">
    <p role="status" className="rounded-xl bg-primary/10 p-3 text-sm">{notice}</p>
    <PrimaryButton onClick={() => { void ready().catch(() => undefined) }} className="w-full">Try again</PrimaryButton>
    <button className="text-sm font-bold text-primary" onClick={() => { void runtime.session.signOut().then(() => { setRestoreFailed(false); setNotice(''); navigate('/auth/login') }).catch(error => setNotice(error instanceof Error ? error.message : 'Sign out could not be completed.')) }}>Use another account</button>
  </AccountShell>
  if (path === '/auth/signup') return <SignUpScreen runtime={runtime} navigate={navigate} />
  if (path === '/auth/check-email') return <CheckEmailScreen runtime={runtime} navigate={navigate} reset={new URLSearchParams(window.location.search).has('reset')} />
  if (path === '/auth/forgot-password') return <ForgotScreen runtime={runtime} navigate={navigate} expired={new URLSearchParams(window.location.search).has('expired')} />
  if (path === '/auth/confirm') return <ConfirmScreen runtime={runtime} pending={pendingConfirmation} ready={ready} navigate={navigate} />
  if (path === '/auth/reset-password') return <ResetScreen ready={ready} />
  if (path === '/auth/accept-terms') return <AcceptTermsScreen runtime={runtime} ready={ready} />
  if (path === '/privacy' || path === '/terms') return <PrivacyScreen path={path} />
  if (path === '/privacy/requests' && bootstrap) return <PrivacyRequestsScreen />
  if (bootstrap) return <Suspense fallback={<StartupScreen />}><UpCatchApp key={`${bootstrap.memberId}:${epoch}`} initial={bootstrap} /></Suspense>
  return <LoginScreen runtime={runtime} navigate={navigate} ready={ready} notice={notice} />
}

createRoot(document.getElementById('root')!).render(<StrictMode><NativeClient /></StrictMode>)
