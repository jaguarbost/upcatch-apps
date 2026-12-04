import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'

const compiled = ts.transpileModule(await readFile('native-client/load-member.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const exports = {}
new Function('exports', compiled)(exports)

test('startup runs independent identity and bootstrap reads together but waits for every mandatory gate', async () => {
  const calls = []
  let restore, user
  const initial = { memberId: 'member-a', completed: true }
  const result = exports.loadNativeMember({
    session: { restore: () => { calls.push('restore'); return new Promise(resolve => { restore = resolve }) } },
    supabase: { auth: { getSession: async()=>({data:{session:{user:{id:'member-a'}}}}),getUser: () => { calls.push('getUser'); return new Promise(resolve => { user = resolve }) } } },
    api: { bootstrap: async () => { calls.push('bootstrap'); return initial } },
  })
  assert.deepEqual(calls, ['restore', 'getUser'])
  restore({ memberId: 'member-a' })
  await new Promise(setImmediate)
  assert.equal(calls.includes('bootstrap'), true)
  user({ data: { user: { id: 'member-a', user_metadata: { terms_version: 'accepted' } } } })
  assert.deepEqual(await result, { kind: 'ready', initial })
})

test('startup keeps terms and account identity gates before private bootstrap', async () => {
  const fixture = (member, user) => ({ session: { restore: async () => member }, supabase: { auth: { getUser: async () => ({ data: { user } }) } }, api: { bootstrap: async () => { throw Error('Bootstrap unavailable') } } })
  assert.deepEqual(await exports.loadNativeMember(fixture(null, null)), { kind: 'anonymous' })
  assert.deepEqual(await exports.loadNativeMember(fixture({ memberId: 'a' }, { id: 'a' })), { kind: 'terms' })
  await assert.rejects(exports.loadNativeMember(fixture({ memberId: 'a' }, { id: 'b' })), /sign-in could not be checked/)
})

test('pending about data routes back to onboarding; completed existing accounts remain completed', async () => {
  const load = initial => exports.loadNativeMember({ session: { restore: async () => ({ memberId: 'a' }) }, supabase: { auth: { getSession:async()=>({data:{session:{user:{id:'a'}}}}),getUser: async () => ({ data: { user: { id: 'a', user_metadata: { terms_version: 'accepted' } } } }) } }, api: { bootstrap: async () => initial } })
  const pending = await load({ memberId: 'a', completed: true, photoSaved: true, aboutPending: true })
  assert.equal(pending.initial.completed, false)
  const existing = await load({ memberId: 'a', completed: true, photoSaved: true, aboutPending: false })
  assert.equal(existing.initial.completed, true)
})

test('duplicate startup requests share work; stale bootstrap cannot restore a signed-out account',async()=>{
  let finish,reads=0,current={user:{id:'a'}}
  const active={session:{restore:async()=>({memberId:'a'})},supabase:{auth:{getUser:async()=>({data:{user:{id:'a',user_metadata:{terms_version:'yes'}}}}),getSession:async()=>({data:{session:current}})}},api:{bootstrap:()=>{reads++;return new Promise(resolve=>{finish=resolve})}}}
  const first=exports.loadNativeMember(active),second=exports.loadNativeMember(active)
  assert.equal(first,second);await new Promise(setImmediate);assert.equal(reads,1)
  current=null;finish({memberId:'a',completed:true})
  await assert.rejects(first,/account changed/)
})

test('stalled startup has a finite deadline and supports retry without caching offline authentication',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let stalled=true
  const active={session:{restore:async()=>({memberId:'a'})},supabase:{auth:{getUser:async()=>({data:{user:{id:'a',user_metadata:{terms_version:'yes'}}}}),getSession:async()=>({data:{session:{user:{id:'a'}}}})}},api:{bootstrap:async()=>stalled?new Promise(()=>{}):{memberId:'a',completed:true}}}
  const first=assert.rejects(exports.loadNativeMember(active),/too long/)
  await new Promise(setImmediate);t.mock.timers.tick(18000);await first
  stalled=false;assert.equal((await exports.loadNativeMember(active)).kind,'ready')
})
