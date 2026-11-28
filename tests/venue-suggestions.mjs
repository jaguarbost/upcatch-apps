import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import ts from 'typescript'

const source=await readFile('lib/venue-suggestions.ts','utf8')
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const api={};new Function('exports',js)(api)

test('venue suggestions close at the end time for NOW and scheduled meetups',()=>{
  const deadline='2026-11-22T14:00:00Z'
  const timestamp=Date.parse(deadline)
  assert.equal(api.venueSuggestionsActive(deadline,timestamp-1),true)
  assert.equal(api.venueSuggestionsActive(deadline,timestamp),false)
  assert.equal(api.venueSuggestionsActive(deadline,timestamp+60000),false)
  assert.equal(api.venueSuggestionsActive('invalid',timestamp),false)
})

test('meetup types map only to their matching catalogue category',()=>{
  assert.equal(api.venueCategory('coffee'),'cafe')
  assert.equal(api.venueCategory('lunch'),'restaurant')
  assert.equal(api.venueCategory('drink'),'drinks')
  for(const intent of ['walk','chat','explore','networking'])assert.equal(api.venueCategory(intent),null)
})

test('shuffle includes every candidate without duplicates and leaves source untouched',()=>{
  const original=['a','b','c','d','e','f']
  const first=api.randomVenueOrder(original,()=>0)
  const last=api.randomVenueOrder(original,()=>0.999)
  assert.deepEqual([...first].sort(),original)
  assert.equal(new Set(first).size,6)
  assert.notDeepEqual(first,last)
  assert.deepEqual(original,['a','b','c','d','e','f'])
})

test('directions encode name and full address without inventing an origin or Place ID',()=>{
  const venue={name:'Café & Bar / Test',address:'9 Nicholas Croft, Manchester, M4 1EY'}
  const url=new URL(api.venueDirections(venue))
  assert.equal(url.origin,'https://www.google.com')
  assert.equal(url.searchParams.get('api'),'1')
  assert.equal(url.searchParams.get('destination'),venue.name+', '+venue.address)
  assert.equal(url.searchParams.has('origin'),false)
  assert.equal(url.searchParams.has('destination_place_id'),false)
})

test('external images and links accept only credential-free HTTPS',()=>{
  for(const value of ['javascript:alert(1)','data:image/png,test','http://example.com/x','https://user:secret@example.com/x','not a url'])assert.equal(api.safeVenueUrl(value),null)
  assert.equal(api.safeVenueUrl('https://example.com/photo.jpg'),'https://example.com/photo.jpg')
})

test('suggestions fit the existing eighty-character chat limit',()=>{
  assert.equal(api.venueSuggestionMessage({name:'Café',address:'Manchester'}),'How about Café, Manchester?')
  for(const name of ['Short venue','a'.repeat(120),'☕'.repeat(120)]){
    const text=api.venueSuggestionMessage({name,address:'Long address '.repeat(30)})
    assert.ok(text.length<=80)
    assert.ok(text.endsWith('?'))
  }
})

test('venue context is restricted to current confirmed pairs and their stored city',async()=>{
  const db=new PGlite()
  const member='11111111-1111-4111-8111-111111111111',peer='22222222-2222-4222-8222-222222222222',outsider='33333333-3333-4333-8333-333333333333'
  const city='44444444-4444-4444-8444-444444444444',meetup='55555555-5555-4555-8555-555555555555',post='66666666-6666-4666-8666-666666666666'
  try {
    await db.exec(`create role anon;create role authenticated;create schema private;create schema auth;
      create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create function private.is_confirmed() returns boolean language sql as $$select coalesce(current_setting('test.confirmed',true),'false')='true'$$;
      create table public.cities(id uuid primary key,slug text);
      create table public.meetups(id uuid primary key,city_id uuid,status text,ends_at timestamptz);
      create table private.meetup_details(meetup_id uuid,intent text);
      create table public.meetup_participants(meetup_id uuid,user_id uuid,status text);
      create table private.scheduled_posts(id uuid,city_id uuid,author_id uuid,status text,starts_at timestamptz,duration_min integer,intent text);
      create table private.scheduled_post_requests(post_id uuid,user_id uuid,status text);
      insert into public.cities values('${city}','manchester');
      insert into public.meetups values('${meetup}','${city}','draft',now()+interval '1 hour');
      insert into private.meetup_details values('${meetup}','coffee');
      insert into public.meetup_participants values('${meetup}','${member}','reserved'),('${meetup}','${peer}','reserved');
      insert into private.scheduled_posts values('${post}','${city}','${member}','matched',now()+interval '1 hour',30,'lunch');
      insert into private.scheduled_post_requests values('${post}','${peer}','accepted');`)
    await db.exec(await readFile('supabase/migrations/202611220002_venue_suggestion_context.sql','utf8'))
    const asMember=async id=>{await db.exec(`reset role;set role authenticated;select set_config('request.jwt.claim.sub','${id}',false);select set_config('test.confirmed','true',false)`)}
    const context=async(live=meetup,planned=null)=>(await db.query('select * from public.my_venue_suggestion_context($1,$2)',[live,planned])).rows
    await asMember(member)
    assert.deepEqual(await context(),[],'Pending offer has no suggestions')
    await db.exec('reset role');await db.query("update public.meetups set status='confirmed'")
    await asMember(member)
    assert.deepEqual(await context(),[{city_slug:'manchester',intent:'coffee'}])
    assert.deepEqual(await context(null,post),[{city_slug:'manchester',intent:'lunch'}])
    assert.deepEqual(await context(meetup,post),[])
    assert.deepEqual(await context(null,null),[])
    await asMember(peer);assert.equal((await context(null,post)).length,1)
    await asMember(outsider)
    assert.deepEqual(await context(),[]);assert.deepEqual(await context(null,post),[])
    await asMember(member);await db.exec("select set_config('test.confirmed','false',false)")
    assert.deepEqual(await context(),[])
    await db.exec('reset role');await db.exec("update public.meetups set ends_at=now()-interval '1 minute';update private.scheduled_post_requests set status='pending'")
    await asMember(member);assert.deepEqual(await context(),[]);assert.deepEqual(await context(null,post),[])
    await db.exec('reset role;set role anon')
    await assert.rejects(()=>context(),/permission denied/)
  } finally {await db.close()}
})

test('admin catalogue seeds six venues and allows members to read only active rows',async()=>{
  const db=new PGlite()
  try {
    await db.exec('create role anon;create role authenticated;create role service_role bypassrls')
    await db.exec(await readFile('supabase/migrations/202611220001_admin_venues.sql','utf8'))
    const catalogue=(await db.query('select category,city_slug,count(*)::int as count from public.admin_venues group by category,city_slug order by category')).rows
    assert.equal(catalogue.length,3)
    for(const group of catalogue){assert.equal(group.count,2);assert.equal(group.city_slug,'manchester')}
    await db.exec('set role anon')
    await assert.rejects(()=>db.query('select * from public.admin_venues'),/permission denied/)
    await db.exec('reset role;set role authenticated')
    assert.equal((await db.query('select * from public.admin_venues')).rows.length,6)
    await assert.rejects(()=>db.query("update public.admin_venues set name='Forged name'"),/permission denied/)
    await assert.rejects(()=>db.query('delete from public.admin_venues'),/permission denied/)
    await assert.rejects(()=>db.query("insert into public.admin_venues(name) values('Forged venue')"),/permission denied/)
    await db.exec('reset role;set role service_role')
    await db.query('update public.admin_venues set is_active=false where id=$1',['5b2ad178-62da-4f42-9c01-000000000001'])
    await db.exec('reset role;set role authenticated')
    assert.equal((await db.query('select * from public.admin_venues')).rows.length,5)
    assert.equal((await db.query("select * from public.admin_venues where category='cafe'")).rows.length,1)
    await db.exec('reset role')
    const additions=await readFile('supabase/migrations/202611220002_admin_venues_arndale.sql','utf8')
    await db.exec(additions)
    assert.equal((await db.query('select count(*)::int as count from public.admin_venues')).rows[0].count,11)
    const counts=(await db.query('select category,count(*)::int as count from public.admin_venues group by category order by category')).rows
    assert.deepEqual(counts,[{category:'cafe',count:2},{category:'drinks',count:6},{category:'restaurant',count:3}])
    assert.equal((await db.query("select count(*)::int as count from public.admin_venues where name like 'Banyan%' or name like 'MALA%'")).rows[0].count,2)
    await db.exec(additions)
    assert.equal((await db.query('select count(*)::int as count from public.admin_venues')).rows[0].count,11,'Additions do not duplicate rows on repeat')
  } finally {await db.close()}
})
