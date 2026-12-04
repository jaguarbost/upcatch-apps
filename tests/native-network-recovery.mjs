import test from 'node:test'
import assert from 'node:assert/strict'
import { networkWork, messageDelivery, clientModule } from './client-test-modules.mjs'
const { SingleRead, pollReads, nativeNetworkFetch } = networkWork
const flush=()=>new Promise(setImmediate)

function environment(t) {
  const before={window:global.window,document:global.document}
  const win=new EventTarget(),doc=new EventTarget()
  doc.visibilityState='visible';global.window=win;global.document=doc
  t.after(()=>Object.assign(global,before))
  return {win,doc}
}
test('one in-flight read is shared; cancelling an obsolete read cannot publish its late response',async()=>{
  const request=new SingleRead()
  let resolve,signal,calls=0
  const first=request.run(async s=>{signal=s;calls++;return new Promise(r=>{resolve=r})})
  const rejected=assert.rejects(first,{name:'AbortError'})
  assert.equal(request.run(async()=>{calls++;return 'duplicate'}),first)
  request.cancel();assert.equal(signal.aborted,true)
  assert.equal(await request.run(async()=> 'new screen'),'new screen')
  resolve('old screen');await rejected;assert.equal(calls,1)
})
test('read polling coalesces resume events, backs off failure and wakes promptly on connectivity recovery',async t=>{
  const {win}=environment(t);t.mock.timers.enable({apis:['setTimeout']})
  let calls=0,reject
  const loop=pollReads(async()=>{calls++;if(calls===1)await new Promise((_,r)=>{reject=r})},1000)
  win.dispatchEvent(new Event('online'));win.dispatchEvent(new Event('upcatch:native-resume'))
  assert.equal(calls,1)
  reject(Error('offline'));await flush();t.mock.timers.tick(0);await flush()
  assert.equal(calls,2,'Foreground events coalesce into one follow-up read')
  loop.stop()
  let failures=0
  const retry=pollReads(async()=>{failures++;throw Error('no usable internet')},1000)
  await flush();t.mock.timers.tick(1000);await flush();assert.equal(failures,1)
  t.mock.timers.tick(1000);await flush();assert.equal(failures,2)
  win.dispatchEvent(new Event('online'));await flush();assert.equal(failures,3)
  retry.stop()
})
test('active matching reads retain the three-second retry cadence after errors',async t=>{
  environment(t);t.mock.timers.enable({apis:['setTimeout']})
  let calls=0
  const loop=pollReads(async()=>{calls++;throw Error('temporary outage')},()=>3000,false)
  await flush();t.mock.timers.tick(2999);await flush();assert.equal(calls,1)
  t.mock.timers.tick(1);await flush();assert.equal(calls,2)
  loop.stop()
})
test('background polling pauses and refreshes promptly when the app becomes visible again',async t=>{
  const {doc}=environment(t);t.mock.timers.enable({apis:['setTimeout']})
  let calls=0
  const loop=pollReads(async()=>{calls++},1000)
  await flush();assert.equal(calls,1)
  doc.visibilityState='hidden';t.mock.timers.tick(10000);await flush();assert.equal(calls,1)
  doc.visibilityState='visible';doc.dispatchEvent(new Event('visibilitychange'))
  await flush();assert.equal(calls,2)
  loop.stop()
})
test('native transport aborts a stalled JSON body and never retries a mutation',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const original=global.fetch;let calls=0,signal
  global.fetch=async(_input,init)=>{calls++;signal=init.signal;return new Response(new ReadableStream({start(){}}),{headers:{'Content-Type':'application/json'}})}
  t.after(()=>{global.fetch=original})
  const result=assert.rejects(nativeNetworkFetch('https://example.invalid/rest/v1/rpc/accept',{method:'POST'}),/too long/)
  await flush();t.mock.timers.tick(15000);await result
  assert.equal(signal.aborted,true);assert.equal(calls,1)
})
test('lost message acknowledgement is reconciled by reading, without repeating the successful send',async()=>{
  messageDelivery.clearMessageDelivery()
  let writes=0,reads=0
  const write=async()=>{writes++;throw TypeError('Response lost after server saved')}
  const read=async()=>{reads++;return [{id:12,body:'On my way',sender_is_me:true}]}
  assert.equal(await messageDelivery.deliverMessage('a','friend:b','On my way',11,write,read),'uncertain')
  assert.equal(await messageDelivery.deliverMessage('a','friend:b','On my way',11,write,read),'saved')
  assert.equal(writes,1);assert.equal(reads,1)
})
test('failed reconciliation cannot send; account changes clear all personal delivery markers',async()=>{
  messageDelivery.clearMessageDelivery();let writes=0
  const write=async()=>{writes++;throw TypeError('Offline')}
  const read=async()=>{throw TypeError('Offline')}
  await messageDelivery.deliverMessage('a','friend:b','Hello',0,write,read)
  await messageDelivery.deliverMessage('a','friend:b','Hello',0,write,read)
  assert.equal(writes,1)
  messageDelivery.pendingEventInvites.set('a:event',['b'])
  messageDelivery.clearMessageDelivery()
  assert.equal(messageDelivery.pendingEventInvites.size,0)
  await messageDelivery.deliverMessage('b','friend:a','Hello',0,write,read)
  assert.equal(writes,2)
  messageDelivery.clearMessageDelivery()
})
test('shared photo requests cap concurrency, reuse bytes and reject late results after account cleanup',async()=>{
  const {ImageRequests}=await clientModule('lib/image-requests.ts')
  const ends=new Map();let count=0
  const images=new ImageRequests(key=>{count++;return new Promise(resolve=>ends.set(key,resolve))},2,3)
  const first=images.get('photo-a'),duplicate=images.get('photo-a'),second=images.get('photo-b'),third=images.get('photo-c')
  assert.equal(first,duplicate);assert.equal(count,2)
  ends.get('photo-a')('bytes-a');assert.equal(await first,'bytes-a');await flush()
  assert.equal(count,3);assert.equal(await images.get('photo-a'),'bytes-a')
  const rejected=assert.rejects(second,/Account changed/),rejectedThird=assert.rejects(third,/Account changed/)
  images.clear();ends.get('photo-b')('private-b');ends.get('photo-c')('private-c')
  await Promise.all([rejected,rejectedThird]);await assert.rejects(images.get('photo-a'),/Account changed/)
})
