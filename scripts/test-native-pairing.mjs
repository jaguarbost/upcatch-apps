// Opt-in hosted checks. No schema/admin writes; only verified fixture accounts'
// normal member RPCs. All database queries below are read-only and parameterized.
import assert from 'node:assert/strict'
import { Client } from 'pg'
import { createClient } from '@supabase/supabase-js'
import { databaseConfig } from './database-client.mjs'
import { clientModule } from '../tests/client-test-modules.mjs'

const fixturePath = process.argv[2]
if(process.argv.includes('--run')&&!process.argv.includes('--allow-hosted-test-writes'))throw Error('Hosted writes are disabled under the current user restriction. Fresh explicit approval and --allow-hosted-test-writes are required.')
if (!fixturePath) throw Error('Pass the existing ignored fixture environment file.')
process.loadEnvFile('.env.local')
process.loadEnvFile(fixturePath)
const record = JSON.parse(process.env.UPCATCH_BROWSER_TEST_FIXTURES ?? '{}')
const ids = record.members?.map(member => member.id)
assert.equal(ids?.length, 3, 'Three recorded test accounts required')
assert.equal(new Set(ids).size, 3)
const db = new Client(databaseConfig())
const check = (ok, name) => { assert.ok(ok, name); console.log('PASS ' + name) }
let verified = false, started = false, checks = 0
const clients = new Map()
const { nativeNetworkFetch } = await clientModule('lib/network-work.ts')
async function rpc(id, name, args) {
  const { data, error } = await clients.get(id).rpc(name, args)
  if (error) throw Error('Test RPC failed: ' + name + ' (' + error.code + ')')
  return data
}
const state = id => rpc(id, 'my_live_state')
const command = (id, p_command) => rpc(id, 'meetup_command', { p_command })
async function idle() {
  return (await db.query(`select
    (select count(*) from private.match_queue where user_id=any($1::uuid[]))::int queued,
    (select count(*) from public.meetup_participants where user_id=any($1::uuid[]) and status='reserved')::int reserved,
    (select count(*) from private.member_presence where user_id=any($1::uuid[]) and status<>'offline')::int online`, [ids])).rows[0]
}
async function until(read, name, timeout = 85000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await read()
    if (value) { check(true, name); checks++; return value }
    await new Promise(resolve => setTimeout(resolve, 3000))
  }
  throw Error('Timed out: ' + name)
}
try {
  await db.connect()
  await db.query('begin read only')
  const users = (await db.query('select id,email,raw_user_meta_data,email_confirmed_at from auth.users where id=any($1::uuid[])', [ids])).rows
  assert.equal(users.length, 3)
  for (const user of users) {
    const saved = record.members.find(member => member.id === user.id)
    assert.equal(user.email, saved.email)
    assert.ok(user.email.startsWith('upcatch-rotation-' + record.run + '-'))
    assert.equal(user.raw_user_meta_data.browser_test_run, record.run)
    assert.ok(user.email_confirmed_at)
  }
  const city = (await db.query('select slug from public.cities where id=$1', [record.city])).rows[0]
  assert.equal(city?.slug, 'browser-test-' + record.run)
  const residents = (await db.query('select id from public.profiles where home_city_id=$1', [record.city])).rows.map(row => row.id)
  assert.deepEqual(residents.sort(), [...ids].sort(), 'Refuse any city containing a non-test account')
  const initial = await idle()
  check(Object.values(initial).every(value => value === 0), 'All recorded test accounts start offline and unreserved in their isolated city')
  await db.query('commit')
  verified = true
  if (!process.argv.includes('--run')) { console.log('Read-only preflight passed; use --run for member pairing actions.'); }
  else {
    for (const member of record.members) {
      const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: nativeNetworkFetch } })
      const { data, error } = await client.auth.signInWithPassword({ email: member.email, password: member.password })
      assert.ok(!error && data.user?.id === member.id, 'Recorded test login must match its verified ID')
      clients.set(member.id, client)
    }
    const [a, b, c] = ids
    started = true
    await rpc(a, 'go_online', { p_intent: 'coffee', p_duration: 30 })
    await new Promise(resolve => setTimeout(resolve, 3100))
    await rpc(b, 'go_online', { p_intent: 'coffee', p_duration: 30 })
    await rpc(c, 'go_online', { p_intent: 'coffee', p_duration: 30 })
    const offer = await until(async () => {
      const all = await Promise.all(ids.map(state))
      const index = all.findIndex(item => item.meetup?.status === 'draft' && !item.meetup.accepted)
      return index >= 0 ? { index, all } : null
    }, 'Matching retries produce a real offer with three isolated users')
    const first = ids[offer.index]
    check(first === a, 'Oldest queued test member receives the first offer')
    const meetupId = offer.all[offer.index].meetup.id
    const pair = (await db.query('select user_id from public.meetup_participants where meetup_id=$1 and status=$2', [meetupId, 'reserved'])).rows.map(row => row.user_id)
    check(pair.length === 2 && pair.every(id => ids.includes(id)), 'Exactly two test users reserved; no outsider or double reservation')
    const second = pair.find(id => id !== first)
    const third = ids.find(id => !pair.includes(id))
    check(!(await state(second)).meetup, 'Second user has no actionable offer before first acceptance')
    await command(first, 'accept')
    await until(async () => (await state(second)).meetup?.id === meetupId, 'Second offer appears only after first acceptance')
    // Lose the response after a real successful save. Do not resend the mutation.
    let acceptanceWrites=0
    await assert.rejects(async()=>{
      acceptanceWrites++
      await command(second,'accept')
      throw new TypeError('Simulated lost acceptance acknowledgement')
    },TypeError)
    check(acceptanceWrites===1, 'Acceptance acknowledgement loss simulated without a second write')
    await until(async () => {
      const pairStates = await Promise.all(pair.map(state))
      return pairStates.every(item => item.meetup?.id === meetupId && item.meetup.status === 'confirmed')
    }, 'A read reconciles mutual confirmation after the lost response')
    check(!(await state(third)).meetup, 'Third user remains unpaired while both members are reserved')
    const duplicate = (await db.query("select user_id from public.meetup_participants where user_id=any($1::uuid[]) and status='reserved' group by user_id having count(*)>1", [ids])).rows
    check(duplicate.length === 0, 'No test user has competing reservations')
    console.log('Hosted multi-user pairing and read reconciliation passed; no repeated acceptance mutation.')
  }
} catch (error) {
  await db.query('rollback').catch(() => {})
  console.error('Pairing check failed: ' + (error.code ?? error.message))
  process.exitCode = 1
} finally {
  if (verified && started) {
    try {
      for (let pass = 0; pass < 3; pass++) {
        for (const id of ids) {
          const current = await state(id)
          if (current.meetup?.status === 'confirmed') await rpc(id, 'cancel_current_meetup')
          else if (current.meetup?.status === 'draft') await command(id, 'pass')
          await command(id, 'offline')
        }
        if (Object.values(await idle()).every(value => value === 0)) break
      }
      const final = await idle()
      check(Object.values(final).every(value => value === 0), 'Cleanup verified: all three test accounts offline, no queue entries or reservations')
    } catch (error) { console.error('Test cleanup not confirmed: ' + (error.code ?? error.message)); process.exitCode = 1 }
  }
  for (const client of clients.values()) await client.auth.signOut({ scope: 'local' }).catch(() => {})
  await db.end().catch(() => {})
}
