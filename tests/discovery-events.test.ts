import test from 'node:test'
import assert from 'node:assert/strict'
import { discoveryCover, discoveryExternalUrl, manchesterDiscoveryEvents, scheduledDiscoveryEvent } from '../lib/discovery-events.ts'

test('Native event artwork and ticket destinations reject unsafe schemes and embedded credentials', () => {
  for (const value of ['javascript:alert(1)', 'http://example.com', 'https://user:password@example.com', '/relative']) assert.equal(discoveryExternalUrl(value), null)
  assert.equal(discoveryExternalUrl('https://example.com/tickets'), 'https://example.com/tickets')
  const event = { id: 'external', category: 'Music' as const, title: '', description: '', venue_name: '', address: '', starts_at: '', ends_at: '', price_label: '', image_url: 'javascript:alert(1)' }
  assert.equal(discoveryCover(event), '/events/music.webp')
})

test('Manchester catalogue uses published organiser sources, fixed dates and real ticket links', () => {
  const events = manchesterDiscoveryEvents(new Date('2026-11-27T12:00:00Z'))
  assert.equal(events.length, 8)
  assert.equal(new Set(events.map(event => event.id)).size, events.length)
  assert.ok(events.every(event => /^[a-f0-9-]{36}$/.test(event.id) && event.source_url?.startsWith('https://') && event.verified_at === '2026-11-27'))
  assert.ok(events.some(event => event.title === 'Emeli Sandé' && event.starts_at === '2027-01-28T19:00:00Z'))
  assert.ok(events.some(event => event.starts_at === '2027-02-20T15:00:00Z'))
  assert.ok(events.every(event => !event.id.startsWith('sample-')))
})
test('Expired listings disappear without shifting dates or inventing new events', () => {
  const events = manchesterDiscoveryEvents(new Date('2027-01-10T12:00:00Z'))
  assert.deepEqual(events.map(event => event.title), ['Emeli Sandé', 'London Philharmonic Orchestra'])
  assert.equal(manchesterDiscoveryEvents(new Date('2027-03-01T12:00:00Z')).length, 0)
})
test('Member plan cards preserve real poster and join-request state', () => {
  const plan = { post_id: '72e5392d-f223-4aa1-90ff-812de7a35266', author_name: 'Poster', intent: 'coffee', starts_at: '2026-12-05T10:00:00Z', note: 'Coffee near the library', duration_min: 30, is_mine: false, request_status: 'pending' as const, post_status: 'open' as const }
  const event = scheduledDiscoveryEvent(plan)
  assert.equal(event.title, 'Coffee with Poster')
  assert.equal(event.description, plan.note)
  assert.equal(event.member_plan?.request_status, 'pending')
  assert.equal(event.ends_at, '2026-12-05T10:30:00.000Z')
  assert.equal(event.ticket_url, undefined)
})
