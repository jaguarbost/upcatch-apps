import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { networkWork, messageDelivery } from './client-test-modules.mjs'

const nudgeExpiry = {}
new Function('exports', ts.transpileModule(await readFile('lib/nudge-expiry.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(nudgeExpiry)
const venueSuggestions = {}
new Function('exports', ts.transpileModule(await readFile('lib/venue-suggestions.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(venueSuggestions)

// Exercise component events and effects without claiming an installed-device test.
export async function fixture(path, imports = {}) {
  let cursor = 0
  const slots = [], pending = []
  const react = {
    StrictMode:'StrictMode',Suspense:'Suspense',lazy:()=> 'UpCatchApp',
    createContext: () => ({ Provider: 'ContextProvider' }),
    useMemo: fn => fn(),
    useId: () => 'test-panel',
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value }]
    },
    useRef(initial) {
      const index = cursor++
      return slots[index] ??= { current: initial }
    },
    useEffect(effect, deps) {
      const index = cursor++, previous = slots[index]
      if (!previous || !deps || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        pending.push(() => { previous?.cleanup?.(); slots[index] = { deps, cleanup: effect() } })
      }
    },
    useCallback(callback,deps) {
      const index=cursor++,previous=slots[index]
      if(!previous||deps?.some((value,i)=>!Object.is(value,previous.deps[i])))slots[index]={deps,value:callback}
      return slots[index].value
    },
  }
  const jsx = (type, props) => ({ type, props })
  const mocks = {
    react, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'lucide-react': new Proxy({}, { get: (_, name) => String(name) }),
    '@/lib/utils': { cn: (...args) => args.filter(Boolean).join(' ') },
    './primitives': Object.fromEntries(['BottomSheet', 'PersonAvatar', 'PrimaryButton', 'Chip', 'CountdownRing', 'Verified'].map(name => [name, name])),
    './request-profile': { RequestProfile: 'RequestProfile' },
    './safety-sheet': { SafetySheet: 'SafetySheet' },
    './invite-friends-button': { InviteFriendsButton: 'InviteFriendsButton' },
    './live-meetup.module.css': { default: { becomeFriends: 'becomeFriends' } },
    '@/components/account/photo-crop': { PhotoCrop: 'PhotoCrop' },
    './onboarding-push-choice': { OnboardingPushChoice: 'OnboardingPushChoice' },
    '@/lib/nudge-expiry': nudgeExpiry,
    './use-nudge-clock': { useNudgeClock: () => Date.now() },
    './venue-suggestions': { VenueSuggestions: 'VenueSuggestions' },
    './discovery-plans': { DiscoveryPlans: 'DiscoveryPlans' },
    '@/lib/venue-suggestions': venueSuggestions,
    '@/lib/network-work': networkWork,
    '@/lib/message-delivery': messageDelivery,
    ...imports,
  }
  const compiled = ts.transpileModule(await readFile(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const exports = {}
  new Function('require', 'exports', compiled)(name => {
    if (!(name in mocks)) throw Error('Unexpected import: ' + name)
    return mocks[name]
  }, exports)
  return {
    render(name, props = {}) {
      for(const target of [global.window,global.document])if(target){target.addEventListener??=()=>{};target.removeEventListener??=()=>{}}
      cursor = 0; const tree = exports[name](props); for (const effect of pending.splice(0)) effect(); return tree
    },
    close() { for (const slot of slots) slot?.cleanup?.() },
  }
}
export function nodes(tree) {
  if (!tree || typeof tree !== 'object') return []
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  return [tree, ...nodes(tree.props?.children)]
}
export function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join('')
  if (tree && typeof tree === 'object') return text(tree.props?.children)
  return tree == null || tree === false ? '' : String(tree)
}
const person = { id: 'other-member', name: 'Sam', photo: '/api/member-photo?meetup=real', initials: 'SA', interests: ['Coffee'], walkMin: 2, distanceKm: 1 }
const venue = { walkMin: 2, name: 'Cafe', address: 'Public street' }
const data = { intentById: () => ({ label: 'Coffee', icon: 'Coffee' }), clockIn: () => '12:00', sharedInterests: () => [] }

test('Discover loads live plans, opens native tickets and browses another city without changing matching city', async t => {
  const before = { window: global.window, document: global.document }
  global.window = { location: { search: '' }, setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {} }
  global.document = { visibilityState: 'visible' }
  t.after(() => Object.assign(global, before))
  const calls = [], opened = []
  let finishPlans
  const event = { id: 'event-a', title: 'Music night', description: 'Live music', category: 'Music', venue_name: 'Concert hall', starts_at: '2099-01-01T19:00:00Z', ends_at: '2099-01-01T22:00:00Z', ticket_url: 'https://example.com/tickets' }
  const plan = { post_id: 'post-a', starts_at: '2099-01-02T19:00:00Z', is_mine: false, post_status: 'open', request_status: null }
  const query = { select() { return this }, eq() { return this }, gte() { return this }, order() { return this }, limit: async () => ({ data: [event] }) }
  const client = { from: () => query, rpc: async (name, args) => {
    calls.push([name, args])
    if(name==='list_scheduled_posts')return new Promise(resolve=>{finishPlans=resolve})
    return { data: name === 'list_discovery_cities' ? [{ id: 'home', name: 'Manchester', timezone: 'Europe/London' }, { id: 'other', name: 'London', timezone: 'Europe/London' }] : name === 'list_scheduled_posts' ? [plan] : name === 'list_discovery_city_events' ? [{ ...event, title: 'London night' }] : [] }
  } }
  const live = { cityId: 'home', cityName: 'Manchester', timezone: 'Europe/London' }
  const view = await fixture('components/upcatch/event-discovery-screen.tsx', {
    '@/lib/supabase/client': { createClient: () => client },
    '@/lib/discovery-events': { EVENT_CATEGORIES: ['All', 'Music'], manchesterDiscoveryEvents: () => [], discoveryCover: () => '/placeholder.svg', discoveryExternalUrl: value => value, scheduledDiscoveryEvent: member_plan => ({ ...event, id: 'plan-a', title: 'Member coffee', member_plan, starts_at: member_plan.starts_at }) },
    './app-provider': { useUpCatch: () => ({ state: { live }, actions: { showToast() {} } }) },
    './event-invite-sheet': { EventInviteSheet: 'EventInviteSheet' },
    './alerts-button': { AlertsButton: 'AlertsButton', MessagesButton: 'MessagesButton' },
    './event-discovery.module.css': { default: {} },
    '@capacitor/core': { Capacitor: { isNativePlatform: () => true } },
    '@capacitor/browser': { Browser: { open: async args => opened.push(args.url) } },
    '@/lib/native/external-links': { openNativeExternalLink() {} },
  })
  view.render('EventDiscoveryScreen'); await new Promise(setImmediate)
  let tree = view.render('EventDiscoveryScreen')
  assert.ok(text(tree).includes('Music night'))
  assert.equal(text(tree).includes('Member coffee'),false,'Catalogue renders while member-plan page is still stalled')
  finishPlans({data:[plan]});await new Promise(setImmediate)
  tree=view.render('EventDiscoveryScreen')
  assert.ok(text(tree).includes('Member coffee'))
  nodes(tree).find(node => node.type === 'button' && text(node).includes('Get tickets')).props.onClick()
  assert.deepEqual(opened, ['https://example.com/tickets'])
  nodes(tree).find(node => node.props?.['aria-label'] === 'Filter events').props.onClick()
  tree = view.render('EventDiscoveryScreen')
  nodes(tree).find(node => node.props?.['aria-label'] === 'Search events').props.onChange({ target: { value: 'no-match' } })
  tree = view.render('EventDiscoveryScreen')
  assert.ok(text(tree).includes('No events match just yet'))
  nodes(tree).find(node => node.props?.['aria-label'] === 'Event city').props.onChange({ target: { value: 'other' } })
  view.render('EventDiscoveryScreen'); await new Promise(setImmediate)
  tree = view.render('EventDiscoveryScreen')
  assert.ok(text(tree).includes('London night'))
  assert.equal(text(tree).includes('Member coffee'), false)
  assert.equal(live.cityId, 'home')
  assert.deepEqual(calls.find(([name]) => name === 'list_discovery_city_events')[1], { p_city: 'other' })
  assert.equal(calls.filter(([name]) => name === 'list_scheduled_posts').length, 1)
  view.close()
})

test('scheduled plan creation exposes supported interests with a seven-selection cap and retains the native date label', async () => {
  const interests = ['Coffee', 'Books', 'Music', 'Art', 'Food', 'Walking', 'Film', 'Games']
  const updates = [], notices = []
  const state = { createStep: 2, createMode: 'scheduled', live: {}, user: { interests: ['Coffee'] }, draft: { intent: 'coffee', prefs: interests.slice(0, 7), durationMin: 30, radiusKm: 1, note: '', scheduledAt: '' } }
  const view = await fixture('components/upcatch/create-flow.tsx', {
    '@/lib/haptics': { haptic() {} },
    '@/lib/upcatch-data': { ...data, INTENTS: [], INTERESTS: interests, VENUES: [] },
    './app-provider': { useUpCatch: () => ({ state, actions: { updateDraft: value => updates.push(value), showToast: value => notices.push(value) } }) },
  })
  const tree = view.render('CreateFlow')
  const chips = nodes(tree).filter(node => node.type === 'Chip')
  assert.equal(chips.some(node => text(node) === 'Verified ID only'), false)
  chips.find(node => text(node) === 'Games').props.onClick()
  assert.equal(updates.length, 0)
  assert.deepEqual(notices, ['Choose up to seven interests.'])
  chips.find(node => text(node) === 'Coffee').props.onClick()
  assert.equal(updates[0].prefs.length, 6)
  assert.ok(nodes(tree).some(node => node.type === 'label' && node.props.htmlFor === 'upcatch-scheduled-at'))
  view.close()
})

test('event friend picker caps selected recipients and preserves selection after failed delivery for retry', async t => {
  const before = { fetch: global.fetch }
  global.fetch = async () => ({ ok: true })
  t.after(() => Object.assign(global, before))
  const calls = [], sent = []
  let attempts = 0
  const view = await fixture('components/upcatch/event-invite-sheet.tsx', {
    '@/lib/supabase/client': { createClient: () => ({ rpc: async (name, args) => {
      calls.push([name, args])
      if (name === 'list_discovery_friends') return { data: Array.from({ length: 15 }, (_, i) => ({ id: 'friend-' + i, name: 'Friend ' + i, invited: i === 0 })) }
      return ++attempts === 1 ? { error: { code:'23514',message: 'Rejected' } } : { error: null }
    } }) },
    '@/lib/discovery-events': { discoveryCover: () => '/placeholder.svg' },
    './app-provider': { useUpCatch: () => ({ state: { live: { memberId: 'me' } } }) },
  })
  const props = { event: { id: 'event-a' }, invited: [], onClose() {}, onSent: ids => sent.push(ids) }
  view.render('EventInviteSheet', props); await new Promise(setImmediate)
  let tree = view.render('EventInviteSheet', props)
  nodes(tree).find(node => node.type === 'button' && text(node) === 'Select all').props.onClick()
  tree = view.render('EventInviteSheet', props)
  assert.ok(text(tree).includes('10 selected'))
  const send = () => nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  send(); await new Promise(setImmediate)
  tree = view.render('EventInviteSheet', props)
  assert.ok(text(tree).includes('Invites could not be sent. Please try again.'))
  assert.ok(text(tree).includes('10 selected'))
  assert.equal(sent.length, 0)
  send(); await new Promise(setImmediate)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].length, 10)
  assert.equal(sent[0].includes('friend-0'), false)
  assert.deepEqual(calls.filter(([name]) => name === 'invite_discovery_friends')[0][1].p_friends, sent[0])
  view.close()
})

test('lost event-invitation response is checked against saved recipients without sending duplicate invitations',async()=>{
  messageDelivery.clearMessageDelivery()
  let saved=false,writes=0,confirmed=[]
  const props={event:{id:'lost-event'},invited:[],onClose(){},onSent:ids=>{confirmed=ids}}
  const view=await fixture('components/upcatch/event-invite-sheet.tsx',{
    '@/lib/supabase/client':{createClient:()=>({rpc:async name=>{
      if(name==='list_discovery_friends')return {data:[{id:'b',name:'Sam',invited:saved}]}
      writes++;saved=true;throw TypeError('Reply lost after saving')
    }})},
    '@/lib/discovery-events':{discoveryCover:()=>'/placeholder.svg'},
    './app-provider':{useUpCatch:()=>({state:{live:{memberId:'isolated-simulation'}}})},
  })
  view.render('EventInviteSheet',props);await new Promise(setImmediate)
  let tree=view.render('EventInviteSheet',props)
  nodes(tree).find(node=>node.type==='input'&&node.props.type==='checkbox').props.onChange({target:{checked:true}})
  tree=view.render('EventInviteSheet',props)
  nodes(tree).find(node=>node.type==='PrimaryButton').props.onClick();await new Promise(setImmediate)
  tree=view.render('EventInviteSheet',props)
  nodes(tree).find(node=>node.type==='PrimaryButton').props.onClick();await new Promise(setImmediate)
  assert.deepEqual(confirmed,['b']);assert.equal(writes,1)
  view.close();messageDelivery.clearMessageDelivery()
})

test('native pending invite opens the incoming request list and refreshes state without confirming friendship', async t => {
  const previousWindow = global.window, previousDocument = global.document
  const calls = []
  global.window = { addEventListener() {}, removeEventListener() {} }
  global.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }
  t.after(() => { global.window = previousWindow; global.document = previousDocument })
  const runtime = {
    friendInvites: { redeem: async completed => { assert.equal(completed, true); return { status: 'pending' } } },
    supabase: { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) }, rpc: async (name, args) => { calls.push([name, args]); return {} } },
  }
  const view = await fixture('components/upcatch/native-friend-invite-claim.tsx', {
    '@capacitor/core': { Capacitor: { isNativePlatform: () => true } },
    '@/native-client/runtime-store': { getNativeRuntime: () => runtime },
    './app-provider': { useUpCatch: () => ({ state: { live: { memberId: 'a' }, onboarded: true }, actions: { openFriendRequests: () => calls.push(['openRequests']), showToast() {} } }) },
  })
  view.render('NativeFriendInviteClaim')
  await new Promise(setImmediate)
  assert.ok(calls.some(([name]) => name === 'openRequests'))
  assert.deepEqual(calls.find(([name]) => name === 'friend_command')[1], { p_command: 'state', p_value: null })
  assert.equal(calls.some(([, args]) => args?.p_command === 'confirm'), false)
  view.close()
})

test('event invitation stays pending in its friend chat until Accept, then shows It’s on and enters accepted plans', async t => {
  const previousWindow = global.window, previousDocument = global.document
  const calls = [], opens = []
  global.window = { setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() {} }
  global.document = { visibilityState: 'visible' }
  t.after(() => { global.window = previousWindow; global.document = previousDocument })
  const event = { id: 'event-a', title: 'Music night', venue_name: 'Public venue', starts_at: '2099-01-01T19:00:00Z' }
  let status = 'pending'
  const client = { rpc: async (name, args) => {
    calls.push([name, args])
    if (name === 'respond_discovery_invite') { status = args.p_accept ? 'accepted' : 'declined'; return { error: null } }
    return { data: [{ id: 'invite-a', friend_id: 'friend-a', friend_name: 'Sam', sender_is_me: false, status, event_data: event }] }
  } }
  const imports = {
    '@/lib/supabase/client': { createClient: () => client },
    '@/lib/discovery-events': { discoveryCover: () => '/placeholder.svg' },
    './app-provider': { useUpCatch: () => ({ state: { live: { timezone: 'Europe/London' } }, actions: { showToast() {}, openFriendChat: id => opens.push(id) } }) },
  }
  const view = await fixture('components/upcatch/discovery-plans.tsx', imports)
  view.render('DiscoveryPlans', { friendId: 'friend-a' })
  await new Promise(setImmediate)
  let tree = view.render('DiscoveryPlans', { friendId: 'friend-a' })
  assert.equal(calls.filter(([name]) => name === 'respond_discovery_invite').length, 0)
  nodes(tree).find(node => node.type === 'button' && text(node) === 'Accept invite').props.onClick()
  await new Promise(setImmediate)
  tree = view.render('DiscoveryPlans', { friendId: 'friend-a' })
  assert.ok(text(tree).includes("It's on!"))
  assert.deepEqual(calls.find(([name]) => name === 'respond_discovery_invite')[1], { p_invite: 'invite-a', p_accept: true })
  view.close()
  const counts = []
  const meetups = await fixture('components/upcatch/discovery-plans.tsx', imports)
  const onCount = count => counts.push(count)
  meetups.render('DiscoveryPlans', { onCount })
  await new Promise(setImmediate)
  tree = meetups.render('DiscoveryPlans', { onCount })
  assert.ok(text(tree).includes("It's on!"))
  nodes(tree).find(node => node.type === 'button' && text(node).includes('Message Sam')).props.onClick()
  assert.deepEqual(opens, ['friend-a'])
  assert.equal(counts.at(-1), 1)
  meetups.close()
})

async function onboardingFixture(live, transport = {}) {
  const shared = { INTERESTS: ['Coffee', 'Books', 'Music', 'Design'] }
  const flow = {}
  new Function('require', 'exports', ts.transpileModule(await readFile('lib/onboarding-flow.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(() => shared, flow)
  return fixture('components/upcatch/onboarding.tsx', {
    './app-provider': { useUpCatch: () => ({ state: { live }, actions: {} }) },
    'next/link': { default: 'Link' }, '@/components/account/onboarding-permissions': { OnboardingPermissions: 'OnboardingPermissions' },
    '@/app/onboarding/actions': { saveDetails: async () => ({ message: 'Saved' }) },
    '@/lib/onboarding-flow': flow, '@/lib/onboarding-transport': transport,
    '@/lib/prepare-profile-photo': { prepareProfilePhoto: async file => file }, '@/lib/haptics': { haptic() {} },
    '@/lib/upcatch-data': shared, './brand-badge': { LogoMark: 'LogoMark' }, './landing-story': { LandingStory: 'LandingStory' },
  })
}

test('photo failure preserves selected file; success advances to step four and bio retries never repeat photo upload', async t => {
  const previousWindow = global.window
  const redirects = [], uploaded = [], introductions = []
  global.window = { location: { assign: path => redirects.push(path) } }
  t.after(() => { global.window = previousWindow })
  const live = { memberId: 'member-a', name: 'Sam', detailsSaved: true, photoSaved: false, aboutPending: false }
  const view = await onboardingFixture(live, {
    saveOnboardingPhoto: async file => { uploaded.push(file); if (uploaded.length === 1) throw Error('Network lost'); return { photoSaved: true, nextStep: 'about' } },
    saveOnboardingAbout: async (bio, interests) => { introductions.push({ bio, interests }); if (introductions.length === 1) throw Error('Please retry your introduction') },
  })
  let tree = view.render('Onboarding')
  nodes(tree).find(node => node.type === 'OnboardingPermissions').props.onLocation()
  tree = view.render('Onboarding')
  const file = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' })
  nodes(tree).find(node => node.type === 'input' && node.props.type === 'file').props.onChange({ target: { files: [file], value: 'photo.jpg' } })
  await new Promise(setImmediate)
  tree = view.render('Onboarding'); tree = view.render('Onboarding')
  nodes(tree).find(node => node.type === 'PhotoCrop').props.onConfirm(file)
  tree = view.render('Onboarding'); tree = view.render('Onboarding')
  await nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  tree = view.render('Onboarding')
  assert.ok(text(tree).includes('Network lost'))
  assert.equal(nodes(tree).find(node => node.type === 'PrimaryButton').props.disabled, false)
  await nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  tree = view.render('Onboarding')
  assert.equal(nodes(tree).find(node => node.props?.role === 'progressbar').props['aria-valuenow'], 4)
  assert.equal(nodes(tree).find(node => node.props?.role === 'progressbar').props['aria-valuemax'], 4)
  assert.deepEqual(uploaded, [file, file])
  assert.deepEqual(redirects, [])
  nodes(tree).find(node => node.type === 'textarea').props.onChange({ target: { value: '  A little about Sam  ' } })
  for (const interest of ['Coffee', 'Books', 'Music']) nodes(tree).find(node => node.type === 'Chip' && text(node) === interest).props.onClick()
  tree = view.render('Onboarding')
  await nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  tree = view.render('Onboarding')
  assert.ok(text(tree).includes('Please retry your introduction'))
  assert.equal(nodes(tree).find(node => node.type === 'textarea').props.value, '  A little about Sam  ')
  assert.equal(nodes(tree).filter(node => node.type === 'Chip' && node.props.active).length, 3)
  assert.equal(uploaded.length, 2)
  assert.deepEqual(redirects, [])
  await nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  assert.deepEqual(introductions, [0, 1].map(() => ({ bio: 'A little about Sam', interests: ['Coffee', 'Books', 'Music'] })))
  assert.deepEqual(redirects, ['/'])
  assert.equal(uploaded.length, 2)
  view.close()
})

test('a relaunch with saved photo and pending introduction resumes step four with persisted fields', async () => {
  const view = await onboardingFixture({ memberId: 'member-a', detailsSaved: true, photoSaved: true, aboutPending: true, bio: 'Saved draft', interests: ['Coffee', 'Books', 'Music'] })
  const tree = view.render('Onboarding')
  assert.equal(nodes(tree).find(node => node.props?.role === 'progressbar').props['aria-valuenow'], 4)
  assert.equal(nodes(tree).find(node => node.type === 'textarea').props.value, 'Saved draft')
  assert.equal(nodes(tree).filter(node => node.type === 'Chip' && node.props.active).length, 3)
  assert.equal(nodes(tree).some(node => node.type === 'OnboardingPermissions'), false)
  view.close()
})

test('denied location stays on the permission step and allows retry without false progress', async () => {
  class LocationError extends Error { status = 'denied' }
  let attempts = 0, continued = 0
  const view = await fixture('components/account/onboarding-permissions.tsx', {
    '@/components/upcatch/primitives': { PrimaryButton: 'PrimaryButton' },
    '@/lib/browser-location': { LocationError, saveBrowserLocation: async () => { if (++attempts === 1) throw new LocationError('Location denied') } },
    '@/lib/browser-permissions': { observeLocationPermission: () => () => {} },
    './location-help': { LocationHelp: 'LocationHelp' }, './install-app': { InstallAppCard: 'InstallAppCard' },
  })
  let tree = view.render('OnboardingPermissions', { onLocation: () => continued++ })
  await nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  tree = view.render('OnboardingPermissions', { onLocation: () => continued++ })
  assert.equal(continued, 0)
  assert.ok(text(tree).includes('Location denied'))
  assert.equal(nodes(tree).find(node => node.type === 'PrimaryButton').props.disabled, false)
  await nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  tree = view.render('OnboardingPermissions', { onLocation: () => continued++ })
  assert.equal(continued, 0, 'location leads to a notification choice before the next onboarding step')
  nodes(tree).find(node => node.type === 'OnboardingPushChoice').props.onContinue()
  assert.equal(continued, 1)
  view.close()
})

test('image-only walkthrough navigates the three supplied screenshots and has no added visible copy', async () => {
  let closed = 0
  const view = await fixture('components/upcatch/quick-start-slides.tsx')
  const props = { onClose: () => closed++, onHelp() {} }
  let tree = view.render('QuickStartSlides', props)
  assert.equal(text(tree), '')
  assert.equal(nodes(tree).find(node => node.type === 'img').props.src, '/onboarding/how-it-works-1.webp')
  assert.equal(nodes(tree).find(node => node.props?.['aria-label'] === 'Previous step').props.disabled, true)
  nodes(tree).find(node => node.props?.['aria-label'] === 'Next step').props.onClick()
  tree = view.render('QuickStartSlides', props)
  assert.equal(nodes(tree).find(node => node.type === 'img').props.src, '/onboarding/how-it-works-2.webp')
  nodes(tree).find(node => node.props?.['aria-label'] === 'Go to step 3').props.onClick()
  tree = view.render('QuickStartSlides', props)
  assert.equal(nodes(tree).find(node => node.type === 'img').props.src, '/onboarding/how-it-works-3.webp')
  nodes(tree).find(node => node.props?.['aria-label'] === 'Finish how it works').props.onClick()
  assert.equal(closed, 1)
  view.close()
})

test('walkthrough waits for onboarding, preserves its seen choice and yields to active meetup requests', async t => {
  const previousStorage = global.localStorage, previousDocument = global.document
  const values = new Map()
  global.localStorage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  global.document = { activeElement: null }
  t.after(() => { global.localStorage = previousStorage; global.document = previousDocument })
  const state = { live: {}, onboarded: false, phase: 'idle' }
  const view = await fixture('components/upcatch/how-it-works.tsx', {
    './app-provider': { useUpCatch: () => ({ state }) }, './quick-start-slides': { QuickStartSlides: 'QuickStartSlides' },
  })
  assert.equal(nodes(view.render('HowItWorksProvider', {})).some(node => node.type === 'QuickStartSlides'), false)
  state.onboarded = true
  view.render('HowItWorksProvider', {})
  let tree = view.render('HowItWorksProvider', {})
  assert.ok(nodes(tree).some(node => node.type === 'QuickStartSlides'))
  state.phase = 'incoming'
  view.render('HowItWorksProvider', {})
  tree = view.render('HowItWorksProvider', {})
  assert.equal(nodes(tree).some(node => node.type === 'QuickStartSlides'), false)
  state.phase = 'idle'
  view.render('HowItWorksProvider', {})
  tree = view.render('HowItWorksProvider', {})
  nodes(tree).find(node => node.type === 'QuickStartSlides').props.onClose()
  assert.equal(values.get('upcatch:quick-start:v1'), '1')
  assert.equal(nodes(view.render('HowItWorksProvider', {})).some(node => node.type === 'QuickStartSlides'), false)
  view.close()
})

test('onboarding exits the photo flow when refreshed bootstrap confirms completion without remounting', async t => {
  const previousWindow = global.window, previousDocument = global.document
  global.window = { location: { pathname: '/onboarding', search: '' }, setTimeout, clearTimeout }
  global.document = { visibilityState: 'hidden' }
  t.after(() => { global.window = previousWindow; global.document = previousDocument })
  const sharedData = {}
  const compiledData = ts.transpileModule(await readFile('lib/upcatch-data.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  new Function('require', 'exports', compiledData)(() => new Proxy({}, { get: (_, name) => String(name) }), sharedData)
  const view = await fixture('components/upcatch/app-provider.tsx', {
    '@/lib/upcatch-data': sharedData,
    '@/lib/supabase/client': { createClient: () => ({ auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } }) },
    '@/lib/push-client': { restorePush: async () => true },
    '@/lib/browser-location': {},
    '@/lib/browser-permissions': { observeLocationPermission: () => () => {} },
    '@/lib/haptics': { haptic() {} },
  })
  let initial = { memberId: 'member-a', name: 'Sam', completed: false, photo: null, venues: [], center: [0, 0], pushEnabled: false }
  assert.equal(view.render('UpCatchProvider', { initial }).props.value.state.onboarded, false)
  initial = { ...initial, completed: true, photo: 'https://private.example/new-signed-photo', pushEnabled: true }
  view.render('UpCatchProvider', { initial })
  const state = view.render('UpCatchProvider', { initial }).props.value.state
  assert.equal(state.onboarded, true)
  assert.equal(state.user.photo, initial.photo)
  assert.equal(state.pushEnabled, true, 'onboarding push preference refreshes without another prompt')
  view.close()
})

test('paired actions open the live conversation and QR friendship flow with an invite below', async () => {
  const calls = []
  const state = { meetup: { person, intent: 'coffee', startLabel: '12:00', endLabel: '13:00' }, phase: 'arrived', live: {}, progress: { me: 1, them: 1 }, user: {}, messages: [{ id: 1 }, { id: 2 }] }
  const actions = { openMessages: target => calls.push(['messages', target]), openFriends: (...args) => calls.push(['friends', ...args]) }
  const view = await fixture('components/upcatch/live-meetup.tsx', { './app-provider': { useUpCatch: () => ({ state, actions }), useVenueLookup: () => () => venue }, '@/lib/upcatch-data': data })
  let tree = view.render('LiveMeetup')
  const messages = nodes(tree).find(node => node.type === 'PrimaryButton' && text(node).includes('MessageSam'))
  assert.equal(text(messages).trim(), 'MessageSam')
  messages.props.onClick()
  const footer = nodes(tree).find(node => node.type === 'PrimaryButton' && text(node).includes('Become friends'))
  assert.equal(footer.props.variant, 'live')
  footer.props.onClick()
  const row = nodes(tree).find(node => node.props?.children?.includes?.(messages) && node.props?.children?.includes?.(footer))
  assert.ok(row, 'Message and Become friends share a row')
  assert.ok(nodes(tree).some(node => node.type === 'InviteFriendsButton'))
  assert.deepEqual(calls, [['messages', 'live'], ['friends', 'show', person]])
  nodes(tree).find(node => node.props?.['aria-label'] === 'View Sam profile').props.onClick()
  tree = view.render('LiveMeetup')
  const profile = nodes(tree).find(node => node.type === 'RequestProfile')
  assert.equal(profile.props.person, person)
  assert.equal(profile.props.seconds, undefined, 'paired profile has no request countdown')
  assert.equal(nodes(tree).filter(node => node.type === 'input').length, 0, 'chat input lives in Messages')
})

test('incoming photo opens real profile while absolute offer deadline keeps running and closes on expiry', async t => {
  let now = 100000, tick
  t.mock.method(Date, 'now', () => now)
  const previousWindow = global.window
  global.window = { setInterval: fn => { tick = fn; return 1 }, clearInterval: () => {} }
  t.after(() => { global.window = previousWindow })
  const state = { live: {}, liveMatch: { id: 'offer-1', proposal_expires_at: new Date(now + 30000).toISOString() }, user: { interests: [] } }
  const view = await fixture('components/upcatch/incoming-card.tsx', { './app-provider': { useUpCatch: () => ({ state, actions: { refreshFriends: async () => {} } }), useVenueLookup: () => () => venue }, '@/lib/upcatch-data': data })
  const offer = { person, intent: 'coffee', startsInMin: 0 }
  let tree = view.render('IncomingCard', { offer })
  nodes(tree).find(node => node.props?.['aria-label'] === 'View Sam profile').props.onClick()
  now += 10000; tick()
  tree = view.render('IncomingCard', { offer })
  const profile = nodes(tree).find(node => node.type === 'RequestProfile')
  assert.equal(profile.props.person, person)
  assert.equal(profile.props.seconds, 20)
  now += 20001; tick()
  tree = view.render('IncomingCard', { offer })
  assert.equal(nodes(tree).some(node => node.type === 'RequestProfile'), false)
  view.close()
})

test('live Messages retains persisted timestamps and venue suggestions and sends quick replies to meetup', async () => {
  const sent = []
  const state = { messageTarget: 'live', meetup: { person }, scheduledPlans: [], scheduledMessageMap: {}, friends: [], history: [], messages: [{ id: 1, text: 'Hello', from: 'them', created_at: '2026-11-15T12:34:00Z' }] }
  const view = await fixture('components/upcatch/messages-screen.tsx', {
    './app-provider': { useUpCatch: () => ({ state, actions: { sendMessage: text => sent.push(text) } }) },
    '@/lib/supabase/client': { createClient: () => { throw Error('Unexpected friend RPC') } },
    './message-timestamp': { MessageTimestamp: 'MessageTimestamp' },
  })
  let tree = view.render('MessagesScreen')
  assert.equal(nodes(tree).find(node => node.type === 'MessageTimestamp').props.createdAt, state.messages[0].created_at)
  nodes(tree).find(node => node.type === 'button' && text(node) === 'Coffee').props.onClick()
  tree = view.render('MessagesScreen')
  assert.equal(nodes(tree).find(node => node.type === 'input').props.value, 'Costa or Pret?')
  nodes(tree).find(node => node.type === 'button' && text(node) === 'On my way').props.onClick()
  assert.deepEqual(sent, ['On my way'])
})

test('native profile photo prepares selected file, uploads photo field and refreshes native bootstrap on success', async t => {
  const events = [], uploads = [], prepared = new File(['prepared'], 'profile.jpg', { type: 'image/jpeg' })
  const previousWindow = global.window
  global.window = { dispatchEvent: event => events.push(event.type), setTimeout, clearTimeout }
  t.after(() => { global.window = previousWindow })
  const view = await fixture('native-client/profile-photo-upload.tsx', {
    '@/components/upcatch/primitives': { PrimaryButton: 'PrimaryButton' },
    '@/lib/prepare-profile-photo': { prepareProfilePhoto: async () => prepared },
    './onboarding-actions': { uploadPhoto: async (_, form) => { uploads.push(form.get('photo')); return { message: 'Saved' } } },
  })
  let tree = view.render('PhotoUpload')
  assert.equal(nodes(tree).find(node => node.props?.capture === 'user').type, 'input')
  nodes(tree).find(node => node.type === 'input' && !node.props.capture).props.onChange({ target: { files: [new File(['original'], 'photo.png')], value: 'photo.png' } })
  await new Promise(setImmediate)
  tree = view.render('PhotoUpload')
  assert.equal(uploads.length, 0, 'selection waits for crop confirmation')
  nodes(tree).find(node => node.type === 'PhotoCrop').props.onConfirm(prepared)
  tree = view.render('PhotoUpload')
  nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  await new Promise(setImmediate)
  tree = view.render('PhotoUpload')
  assert.equal(await uploads[0].text(), 'prepared')
  assert.deepEqual(events, ['upcatch:native-reload'])
  assert.ok(text(tree).includes('Photo saved.'))
  view.close()
})

test('native legal links use hosted browser pages without replacing signed-in app route', async () => {
  const opened = []
  const view = await fixture('native-client/link.tsx', {
    '@capacitor/browser': { Browser: { open: async args => opened.push(args.url) } },
    './config': { nativePublicConfig: { apiBaseUrl: 'https://www.upcatch.uk' } },
  })
  for (const href of ['/terms', '/privacy']) {
    const tree = view.render('default', { href, children: href })
    let prevented = false
    tree.props.onClick({ button: 0, preventDefault: () => { prevented = true } })
    assert.equal(prevented, true)
  }
  assert.deepEqual(opened, ['https://www.upcatch.uk/terms', 'https://www.upcatch.uk/privacy'])
})

test('onboarding asks for push explicitly, retries a denied permission and can continue without enabling', async t => {
  const previousWindow = global.window
  const choices = [], calls = []
  global.window = { localStorage: { setItem: (...args) => choices.push(args) } }
  t.after(() => { global.window = previousWindow })
  let continued = 0, deny = true
  const view = await fixture('components/account/onboarding-push-choice.tsx', {
    '@/components/upcatch/primitives': { PrimaryButton: 'PrimaryButton' },
    '@/lib/push-client': { SIGNUP_PUSH_CHOICE_KEY: 'choice', setPushEnabled: async enabled => { calls.push(enabled); if (deny) throw Error('Allow notifications in Settings.') } },
  })
  let tree = view.render('OnboardingPushChoice', { onContinue: () => continued++ })
  assert.deepEqual(calls, [], 'opening the screen does not request system permission')
  nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick(); await new Promise(setImmediate)
  tree = view.render('OnboardingPushChoice', { onContinue: () => continued++ })
  assert.ok(text(tree).includes('Allow notifications in Settings.'))
  assert.equal(continued, 0)
  nodes(tree).find(node => node.type === 'button' && text(node) === 'Not now').props.onClick()
  assert.equal(continued, 1)
  assert.deepEqual(choices, [['choice', 'no']])
  view.close()
  deny = false
  const enabled = await fixture('components/account/onboarding-push-choice.tsx', {
    '@/components/upcatch/primitives': { PrimaryButton: 'PrimaryButton' },
    '@/lib/push-client': { SIGNUP_PUSH_CHOICE_KEY: 'choice', setPushEnabled: async enabled => { calls.push(enabled) } },
  })
  enabled.render('OnboardingPushChoice', { onContinue: () => continued++ }).props.children.find(node => node?.type === 'PrimaryButton').props.onClick()
  await new Promise(setImmediate)
  assert.equal(continued, 2)
  assert.deepEqual(choices.at(-1), ['choice', 'yes'])
  enabled.close()
})

test('deletion popup requires a reason, preserves failure and acknowledges only a queued email', async t => {
  const previousFetch = global.fetch
  const calls = []
  let result = { ok: true, emailQueued: false, requestId: 'request-1' }
  global.fetch = async (url, init) => { calls.push([url, JSON.parse(init.body)]); return Response.json(result) }
  t.after(() => { global.fetch = previousFetch })
  const view = await fixture('components/upcatch/delete-account-request.tsx')
  let tree = view.render('DeleteAccountRequest')
  nodes(tree).find(node => node.type === 'button').props.onClick()
  tree = view.render('DeleteAccountRequest')
  assert.ok(text(tree).includes('does not delete your account immediately'))
  await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.equal(calls.length, 0)
  nodes(tree).find(node => node.type === 'textarea').props.onChange({ target: { value: '  Taking a break  ' } })
  tree = view.render('DeleteAccountRequest')
  await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  tree = view.render('DeleteAccountRequest')
  assert.ok(text(tree).includes('We could not confirm your request was received'))
  assert.equal(nodes(tree).find(node => node.type === 'textarea').props.value, '  Taking a break  ')
  result = { ...result, emailQueued: true }
  await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  tree = view.render('DeleteAccountRequest')
  assert.ok(text(tree).includes('Your account has not been deleted.'))
  assert.equal(nodes(tree).some(node => node.type === 'textarea'), false)
  assert.deepEqual(calls, [1, 2].map(() => ['/api/account-deletion-request', { reason: 'Taking a break' }]))
  nodes(tree).find(node => node.type === 'PrimaryButton' && text(node) === 'Done').props.onClick()
  assert.equal(nodes(view.render('DeleteAccountRequest')).some(node => node.type === 'dialog'), false)
  view.close()
})

test('venue suggestion prefills only the matching chat and waits for the member to send it', async () => {
  const sent = [], cleared = []
  const state = { live: {}, messageTarget: 'live', liveMatch: { id: 'pair-a', status: 'confirmed', ends_at: '2099-01-01T12:00:00Z' }, meetup: { person }, scheduledPlans: [], scheduledMessageMap: {}, friends: [], history: [], messages: [], venueSuggestion: { text: 'How about the cafe?', target: 'live', contextId: 'pair-a' } }
  const view = await fixture('components/upcatch/messages-screen.tsx', {
    './app-provider': { useUpCatch: () => ({ state, actions: { clearVenueSuggestion: () => { cleared.push(true); state.venueSuggestion = null }, sendMessage: text => sent.push(text) } }) },
    '@/lib/supabase/client': { createClient: () => { throw Error('Unexpected friend RPC') } },
    './message-timestamp': { MessageTimestamp: 'MessageTimestamp' },
  })
  view.render('MessagesScreen')
  const tree = view.render('MessagesScreen')
  const suggestions = nodes(tree).find(node => node.type === 'VenueSuggestions')
  assert.equal(suggestions.props.collapsible, true)
  assert.equal(suggestions.props.meetupId, 'pair-a')
  assert.equal(nodes(tree).find(node => node.type === 'input').props.value, 'How about the cafe?')
  assert.deepEqual(cleared, [true])
  assert.deepEqual(sent, [])
  nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  assert.deepEqual(sent, ['How about the cafe?'])
  view.close()
})

test('native venue links open HTTPS externally and reject credentials or unsafe protocols', async t => {
  const calls = [], errors = []
  const exports = {}
  const code = ts.transpileModule(await readFile('lib/native/external-links.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  new Function('require', 'exports', code)(name => name === '@capacitor/core'
    ? { Capacitor: { isNativePlatform: () => true } }
    : { Browser: { open: async args => calls.push(args.url) } }, exports)
  const event = { button: 0, preventDefault() {} }
  exports.openNativeExternalLink(event, 'https://www.google.com/maps/dir/?api=1', () => errors.push(true))
  exports.openNativeExternalLink(event, 'javascript:alert(1)', () => errors.push(true))
  exports.openNativeExternalLink(event, 'https://user:secret@example.com/', () => errors.push(true))
  await new Promise(setImmediate)
  assert.deepEqual(calls, ['https://www.google.com/maps/dir/?api=1'])
  assert.equal(errors.length, 2)
})

test('compact native photo waits for cropping, preserves a failed upload and retries without reopening selection', async t => {
  const previousWindow = global.window
  const events = [], uploads = []
  global.window = { dispatchEvent: event => events.push(event.type), setTimeout, clearTimeout }
  t.after(() => { global.window = previousWindow })
  const file = new File(['cropped'], 'profile.jpg', { type: 'image/jpeg' })
  const view = await fixture('native-client/profile-photo-upload.tsx', {
    '@/components/upcatch/primitives': { PrimaryButton: 'PrimaryButton' },
    '@/lib/prepare-profile-photo': { prepareProfilePhoto: async () => file },
    './onboarding-actions': { uploadPhoto: async (_, form) => {
      uploads.push(form.get('photo'))
      return uploads.length === 1 ? { error: 'Connection lost' } : { message: 'Saved' }
    } },
  })
  let tree = view.render('PhotoUpload', { compact: true })
  assert.ok(nodes(tree).some(node => node.props?.['aria-label'] === 'Change profile photo'))
  nodes(tree).find(node => node.type === 'input' && !node.props.capture).props.onChange({ target: { files: [file] } })
  await new Promise(setImmediate)
  tree = view.render('PhotoUpload', { compact: true })
  assert.equal(uploads.length, 0)
  nodes(tree).find(node => node.type === 'PhotoCrop').props.onConfirm(file)
  await new Promise(setImmediate)
  tree = view.render('PhotoUpload', { compact: true })
  assert.ok(text(tree).includes('Connection lost'))
  assert.equal(events.length, 0)
  await nodes(tree).find(node => node.type === 'PrimaryButton').props.onClick()
  tree = view.render('PhotoUpload', { compact: true })
  assert.equal(uploads.length, 2)
  assert.deepEqual(events, ['upcatch:native-reload'])
  assert.ok(text(tree).includes('Photo saved.'))
  view.close()
})

test('native invite shares the prepared personal URL and shows retry feedback without an untracked fallback', async t => {
  const calls = [], notices = []
  const previousClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => calls.push(text) } })
  t.after(() => { if (previousClipboard) Object.defineProperty(navigator, 'clipboard', previousClipboard); else delete navigator.clipboard })
  let fail = false
  const view = await fixture('components/upcatch/invite-friends-button.tsx', {
    '@/lib/supabase/client': { createClient: () => ({}) },
    '@/lib/create-friend-invite': { prepareFriendInvite: async () => ({ url: 'https://www.upcatch.uk/invite/11111111-1111-4111-8111-111111111111', expiresAt: Date.now() + 60000, memberId: 'a' }) },
    '@capacitor/core': { Capacitor: { isNativePlatform: () => true } },
    '@capacitor/share': { Share: { share: async options => { if (fail) throw Error('Sharing unavailable'); calls.push(options) } } },
    './app-provider': { useUpCatch: () => ({ state: { live: { memberId: 'a' } }, actions: { showToast: text => notices.push(text) } }) },
  })
  view.render('InviteFriendsButton')
  await new Promise(setImmediate)
  nodes(view.render('InviteFriendsButton')).find(node => node.type === 'PrimaryButton').props.onClick()
  await new Promise(setImmediate)
  assert.equal(calls[0].url, 'https://www.upcatch.uk/invite/11111111-1111-4111-8111-111111111111')
  fail = true
  nodes(view.render('InviteFriendsButton')).find(node => node.type === 'PrimaryButton').props.onClick()
  await new Promise(setImmediate)
  assert.equal(calls.length, 1)
  assert.ok(text(view.render('InviteFriendsButton')).includes('Could not share'))
  view.close()
})

test('saved nudge survives failed native dispatch without resending the RPC', async t => {
  const previousFetch = global.fetch, previousWindow = global.window
  const calls = []
  global.window = { setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {} }
  global.fetch = async url => { calls.push(url); return { ok: false } }
  t.after(() => { global.fetch = previousFetch; global.window = previousWindow })
  const view = await fixture('components/upcatch/nudge-friends-screen.tsx', {
    './app-provider': { useUpCatch: () => ({ state: { live: {}, friends: [{ person, status: 'offline' }] }, actions: {} }) },
    './use-friend-nudges': { useFriendNudges: () => ({ nudges: [], sent: [], loading: false, refresh: async () => {} }) },
    './use-nudge-clock': { useNudgeClock: () => Date.now() },
    '@/lib/nudge-expiry': { NUDGE_WINDOW_MS: 1800000, nudgeTimeLeft: () => 0, nudgeTimerLabel: () => '0:00' },
    '@/lib/supabase/client': { createClient: () => ({ rpc: async (name, args) => {
      if (name === 'nearby_nudge_friends') return { data: [person.id] }
      calls.push(args)
      return { data: { sent: 1 } }
    } }) },
  })
  view.render('NudgeFriendsScreen')
  await new Promise(setImmediate)
  let tree = view.render('NudgeFriendsScreen')
  await nodes(tree).find(node => node.props?.['aria-label'] === 'Nudge Sam').props.onClick()
  await new Promise(setImmediate)
  tree = view.render('NudgeFriendsScreen')
  assert.ok(text(tree).includes('Your request is saved, but push dispatch could not be confirmed.'))
  assert.deepEqual(calls, [{ p_recipient: person.id }, '/api/notifications'])
  view.close()
})

test('profile name saves a trimmed name through the owner RPC and keeps a failed edit for retry', async t => {
  const previousWindow = global.window, previousDocument = global.document
  const calls = [], events = []
  global.window = { dispatchEvent: event => events.push(event.type) }
  global.document = { body: {} }
  t.after(() => { global.window = previousWindow; global.document = previousDocument })
  const view = await fixture('components/upcatch/profile-name.tsx', {
    'react-dom': { createPortal: element => element },
    '@/lib/supabase/client': { createClient: () => ({ rpc: async (name, args) => {
      calls.push({ name, args }); return calls.length === 1 ? { error: {} } : { error: null }
    } }) },
  })
  let tree = view.render('ProfileName', { name: 'Sam' })
  nodes(tree).find(node => node.props?.['aria-label'] === 'Edit profile name').props.onClick()
  tree = view.render('ProfileName', { name: 'Sam' })
  nodes(tree).find(node => node.type === 'input').props.onChange({ target: { value: '  Taylor  ' } })
  tree = view.render('ProfileName', { name: 'Sam' })
  await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  tree = view.render('ProfileName', { name: 'Sam' })
  assert.ok(text(tree).includes('Your name could not be saved. Please retry.'))
  assert.equal(nodes(tree).find(node => node.type === 'input').props.value, '  Taylor  ')
  assert.deepEqual(events, [])
  await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} })
  tree = view.render('ProfileName', { name: 'Sam' })
  assert.equal(nodes(tree).some(node => node.type === 'dialog'), false)
  assert.ok(text(tree).includes('Taylor'))
  assert.deepEqual(calls, [1, 2].map(() => ({ name: 'save_profile', args: { p_name: 'Taylor', p_adult: true } })))
  assert.deepEqual(events, ['upcatch:native-reload'])
  view.close()
})

test('timed nudge cards restore persisted countdowns, block active duplicates and expire on resume', async t => {
  const now = Date.parse('2026-11-21T10:00:00Z')
  let clock = now
  const previousWindow = global.window
  global.window = { setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {} }
  t.after(() => { global.window = previousWindow })
  t.mock.method(Date, 'now', () => clock)
  const chats = []
  const createdAt = new Date(now - 5 * 60 * 1000).toISOString()
  const view = await fixture('components/upcatch/nudge-friends-screen.tsx', {
    './app-provider': { useUpCatch: () => ({ state: { live: {}, friends: [{ person, status: 'offline' }] }, actions: { openFriendChat: id => chats.push(id) } }) },
    './use-friend-nudges': { useFriendNudges: () => ({ nudges: [{ id: 'received', sender_id: person.id, sender_name: 'Sam', created_at: createdAt }], sent: [{ id: 'sent', recipient_id: person.id, created_at: createdAt }], loading: false, refresh: async () => {} }) },
    './use-nudge-clock': { useNudgeClock: () => clock },
    '@/lib/supabase/client': { createClient: () => ({ rpc: async () => ({ data: [person.id] }) }) },
  })
  view.render('NudgeFriendsScreen'); await new Promise(setImmediate)
  let tree = view.render('NudgeFriendsScreen')
  const sent = nodes(tree).find(node => node.props?.['aria-label'] === 'Nudge sent to Sam')
  assert.equal(sent.props.disabled, true)
  assert.ok(text(tree).includes('Sam nudged you'))
  assert.equal(nodes(tree).filter(node => node.props?.['aria-label'] === 'Time remaining').length, 2)
  assert.ok(nodes(tree).filter(node => node.props?.['aria-label'] === 'Time remaining').every(node => text(node) === '25:00'))
  const received = nodes(tree).find(node => node.props?.['aria-label'] === 'Open chat with Sam')
  received.props.onClick()
  assert.deepEqual(chats, [person.id])
  clock += 26 * 60 * 1000
  received.props.onClick()
  assert.deepEqual(chats, [person.id], 'stale expired cards cannot open chat')
  tree = view.render('NudgeFriendsScreen')
  assert.equal(nodes(tree).some(node => node.props?.['aria-label'] === 'Open chat with Sam'), false)
  assert.equal(nodes(tree).find(node => node.props?.['aria-label'] === 'Nudge Sam').props.disabled, false)
  assert.equal(nodes(tree).some(node => node.props?.['aria-label'] === 'Time remaining'), false)
  view.close()
})

test('notification inbox expires only nudges and routes an active row straight to its private chat', async t => {
  let clock = Date.parse('2026-11-21T10:00:00Z')
  t.mock.method(Date, 'now', () => clock)
  const previousWindow = global.window,previousDocument=global.document
  global.document={visibilityState:'visible',addEventListener(){},removeEventListener(){}}
  global.window = { setInterval: () => 1, clearInterval() {}, addEventListener() {}, removeEventListener() {} }
  t.after(() => { global.window = previousWindow;global.document=previousDocument })
  const peer = '11111111-1111-4111-8111-111111111111', chats = []
  const base = { destination: 'nudges', peer_id: peer, read_at: new Date(clock).toISOString(), body: 'Tap to chat' }
  const items = [
    { ...base, id: 'active', title: 'Active friend', created_at: new Date(clock - 60000).toISOString() },
    { ...base, id: 'expired', title: 'Expired friend', created_at: new Date(clock - 31 * 60000).toISOString() },
    { ...base, id: 'other', destination: 'map', title: 'Other update', created_at: new Date(clock - 60 * 60000).toISOString() },
  ]
  const view = await fixture('components/upcatch/notifications-screen.tsx', {
    './app-provider': { useUpCatch: () => ({ state: { live: {} }, actions: { openFriendChat: id => chats.push(id) } }) },
    './use-nudge-clock': { useNudgeClock: () => clock },
    '@/lib/supabase/client': { createClient: () => ({ from: () => ({ select: () => ({ order: () => ({ limit: async () => ({ data: items }) }) }) }) }) },
  })
  view.render('NotificationsScreen'); await new Promise(setImmediate)
  let tree = view.render('NotificationsScreen')
  assert.ok(text(tree).includes('Active friend'))
  assert.ok(!text(tree).includes('Expired friend'))
  assert.ok(text(tree).includes('Other update'))
  const active = nodes(tree).find(node => node.type === 'button' && text(node).includes('Active friend'))
  active.props.onClick(); await new Promise(setImmediate)
  assert.deepEqual(chats, [peer])
  clock += 31 * 60000
  active.props.onClick(); await new Promise(setImmediate)
  assert.deepEqual(chats, [peer], 'an expired stale row does not navigate')
  tree = view.render('NotificationsScreen')
  assert.ok(!text(tree).includes('Active friend'))
  assert.ok(text(tree).includes('Other update'))
  view.close()
})

test('location settings routes Android app access and device location separately; iOS opens app Settings', async () => {
  const code = ts.transpileModule(await readFile('lib/native/location-settings.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  let platform = 'android'
  const calls = [], exports = {}
  new Function('require', 'exports', code)(() => ({
    Capacitor: { isNativePlatform: () => platform !== 'web', getPlatform: () => platform },
    registerPlugin: name => ({
      openAppSettings: async () => calls.push([name, 'app']),
      openLocationSettings: async () => calls.push([name, 'location']),
      openSettings: async () => calls.push([name, 'ios']),
    }),
  }), exports)
  await exports.openLocationSettings(true)
  await exports.openLocationSettings(false)
  platform = 'ios'
  await exports.openLocationSettings(true)
  platform = 'web'
  await assert.rejects(exports.openLocationSettings(), /phone Settings/)
  assert.deepEqual(calls, [['UpCatchSettings', 'app'], ['UpCatchSettings', 'location'], ['UpCatchCamera', 'ios']])
})
