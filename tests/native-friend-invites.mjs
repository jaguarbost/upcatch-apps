import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

async function load(path, imports = {}) {
  const exports = {}
  const js = ts.transpileModule(await readFile(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  new Function('require', 'exports', js)(name => { if (!(name in imports)) throw Error('Unexpected import ' + name); return imports[name] }, exports)
  return exports
}
const shared = await load('lib/friend-invites.ts')
const native = await load('lib/native/friend-invites.ts', { '../friend-invites': shared })
const links = await load('lib/app-links.ts', { './friend-invites.ts': shared })
const pushes = await load('lib/native/push-links.ts', { '../app-links': links })
const creation = await load('lib/create-friend-invite.ts', { './friend-invites': shared })
const TOKEN = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const REQUEST = '33333333-3333-4333-8333-333333333333'
function fixture({ status = 'pending', metadata = TOKEN, error = false, values = new Map(), cleanupError = false } = {}) {
  let current = 'member-a', reply
  const calls = [], updates = [], metadataByMember = new Map([['member-a', metadata]])
  const store = { get: async ({ key }) => ({ value: values.get(key) ?? null }), set: async ({ key, value }) => { values.set(key, value) }, remove: async ({ key }) => { values.delete(key) } }
  const client = {
    auth: {
      getUser: async () => ({ data: { user: { id: current, email_confirmed_at: '2026-01-01', user_metadata: { [shared.FRIEND_INVITE_METADATA]: metadataByMember.get(current) } } } }),
      getSession: async () => ({ data: { session: { user: { id: current } } } }),
      updateUser: async ({ data }) => { updates.push([current, data]); if (!cleanupError) metadataByMember.set(current, data[shared.FRIEND_INVITE_METADATA]); return { error: cleanupError ? Error('Offline') : null } },
    },
    rpc: async (name, args) => {
      calls.push([name, args])
      if (reply) return reply()
      return { data: { status, request_id: REQUEST, newly_created: true }, error: error ? Error('Offline') : null }
    },
  }
  return { manager: new native.NativeFriendInvites(store, client), client, calls, updates, values, metadataByMember, setAccount: id => { current = id }, setReply: fn => { reply = fn } }
}

test('trusted invite URLs round-trip while foreign origins, paths, credentials and malformed tokens are rejected', () => {
  for (const raw of [`https://www.upcatch.uk/invite/${TOKEN}`, `uk.co.upcatch.app://app/invite?token=${TOKEN}`, `https://www.upcatch.uk/app?invite=${TOKEN}`]) assert.equal(links.parseUpCatchAppLink(raw), '/app?invite=' + TOKEN)
  for (const raw of [`https://evil.test/invite/${TOKEN}`, `https://www.upcatch.uk.evil.test/invite/${TOKEN}`, `https://user:password@www.upcatch.uk/invite/${TOKEN}`, `https://www.upcatch.uk/invite/${TOKEN}#x`, 'uk.co.upcatch.app://app/invite?token=invalid', `https://www.upcatch.uk/invite/${TOKEN}/extra`]) assert.equal(links.parseUpCatchAppLink(raw), null)
})

test('new-install token persists across manager recreation, is included in signup and waits for completed onboarding', async () => {
  const f = fixture({ metadata: null })
  await f.manager.capture(TOKEN, null)
  const restored = fixture({ metadata: null, values: f.values })
  assert.equal(await restored.manager.tokenForSignup(), TOKEN)
  assert.equal(await restored.manager.redeem(false), null)
  assert.equal(restored.calls.length, 0)
  assert.equal((await restored.manager.redeem(true)).status, 'pending')
  assert.deepEqual(restored.calls, [['redeem_friend_invite', { p_token: TOKEN }]])
  assert.equal(restored.values.has(shared.FRIEND_INVITE_STORAGE), false)
})

test('metadata recovers a cross-device signup invitation and terminal results remove pending state and metadata', async () => {
  for (const status of ['pending', 'consumed', 'already_friends', 'invalid', 'self', 'unavailable']) {
    const f = fixture({ status })
    assert.equal((await f.manager.redeem(true)).status, status)
    assert.equal(f.values.has(shared.FRIEND_INVITE_STORAGE), false)
    assert.equal(f.metadataByMember.get('member-a'), null)
    assert.ok(f.calls.every(call => call[0] === 'redeem_friend_invite'), 'redemption never confirms friendship')
  }
})

test('network/RPC failures and needs_onboarding retain both token and metadata for foreground retry', async () => {
  const offline = fixture({ error: true })
  await offline.manager.capture(TOKEN, null)
  await assert.rejects(offline.manager.redeem(true), /saved/)
  assert.equal(offline.values.get(shared.FRIEND_INVITE_STORAGE), TOKEN)
  assert.equal(offline.metadataByMember.get('member-a'), TOKEN)
  const pending = fixture({ status: 'needs_onboarding' })
  assert.equal((await pending.manager.redeem(true)).status, 'needs_onboarding')
  assert.equal(pending.values.get(shared.FRIEND_INVITE_STORAGE), TOKEN)
  assert.equal(pending.updates.length, 0)
})

test('account-owned tokens are never attached to a new email signup or redeemed by another account', async () => {
  const f = fixture({ metadata: null })
  await f.manager.capture(TOKEN, 'member-a')
  assert.equal(await f.manager.tokenForSignup(), null)
  f.setAccount('member-b')
  assert.equal(await f.manager.redeem(true), null)
  assert.equal(f.calls.length, 0)
  assert.equal(f.values.has(shared.FRIEND_INVITE_STORAGE), false)
})

test('signout/account switch invalidates an in-flight claim before result handling or metadata cleanup', async () => {
  const f = fixture()
  let finish, started
  const begun = new Promise(resolve => { started = resolve })
  f.setReply(() => { started(); return new Promise(resolve => { finish = resolve }) })
  const result = f.manager.redeem(true)
  await begun
  await f.manager.clear()
  f.setAccount('member-b')
  finish({ data: { status: 'pending', request_id: REQUEST }, error: null })
  assert.equal(await result, null)
  assert.equal(f.updates.length, 0)
  assert.equal(f.values.has(shared.FRIEND_INVITE_STORAGE), false)
})

test('a newer captured link survives an older in-flight response', async () => {
  const f = fixture()
  let finish, started
  const begun = new Promise(resolve => { started = resolve })
  f.setReply(() => { started(); return new Promise(resolve => { finish = resolve }) })
  const result = f.manager.redeem(true)
  await begun
  await f.manager.capture(OTHER, 'member-a')
  finish({ data: { status: 'pending', request_id: REQUEST }, error: null })
  assert.equal(await result, null)
  assert.equal(f.values.get(shared.FRIEND_INVITE_STORAGE), OTHER)
})

test('interrupted metadata cleanup never replays a terminal claim on foreground', async () => {
  const f = fixture({ cleanupError: true })
  await f.manager.redeem(true)
  assert.equal(f.calls.length, 1)
  await f.manager.redeem(true)
  assert.equal(f.calls.length, 1)
  assert.equal(f.values.has(shared.FRIEND_INVITE_STORAGE), false)
})

test('handling a newer link also clears older signup metadata rather than claiming two different invitations', async () => {
  for (const cleanupError of [false, true]) {
    const f = fixture({ cleanupError })
    await f.manager.capture(OTHER, 'member-a')
    await f.manager.redeem(true)
    assert.deepEqual(f.calls[0], ['redeem_friend_invite', { p_token: OTHER }])
    await f.manager.redeem(true)
    assert.equal(f.calls.length, 1)
    if (!cleanupError) assert.equal(f.metadataByMember.get('member-a'), null)
  }
})

test('personal share preparation uses the RPC URL and never substitutes an untracked landing link', async () => {
  let current = 'a', fail = false
  const client = { auth: { getSession: async () => ({ data: { session: { user: { id: current } } } }) }, rpc: async name => { assert.equal(name, 'create_friend_invite'); return { data: fail ? null : { token: TOKEN, expires_at: '2099-01-01T00:00:00Z' }, error: fail } } }
  assert.equal((await creation.prepareFriendInvite(client, 'a')).url, `https://www.upcatch.uk/invite/${TOKEN}`)
  fail = true
  await assert.rejects(creation.prepareFriendInvite(client, 'a'), /retry/)
})

test('event invite and acceptance push links retain the friend chat and never fall back to a different live chat', () => {
  for (const event of ['invitation', 'acceptance']) assert.equal(pushes.nativePushLink('messages', 'friend', undefined, TOKEN), `uk.co.upcatch.app://app/messages?chat=friend&peer=${TOKEN}`, event)
  assert.equal(pushes.nativePushLink('messages', 'friend'), null)
  assert.equal(pushes.nativePushLink('messages', 'friend', undefined, 'invalid'), null)
  assert.equal(pushes.nativePushLink('messages', 'scheduled'), null)
  assert.equal(pushes.nativePushLink('messages'), 'uk.co.upcatch.app://app/messages')
})
