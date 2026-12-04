import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import { fixture, nodes, text } from './native-meetup-ui.mjs'
import { messageDelivery } from './client-test-modules.mjs'
const flush=()=>new Promise(setImmediate)
const screen=tree=>tree.type==='Suspense'?tree.props.children.type:tree.type
function environment(t,path='/app') {
  const cleanups=[]
  const before={window:global.window,document:global.document,requestAnimationFrame:global.requestAnimationFrame,cancelAnimationFrame:global.cancelAnimationFrame}
  const win=new EventTarget(),doc=new EventTarget()
  win.location={pathname:path,search:'',hash:''}
  const update=raw=>{const url=new URL(raw,'https://native.invalid');Object.assign(win.location,{pathname:url.pathname,search:url.search,hash:url.hash})}
  win.history={replaceState:(_a,_b,url)=>update(url),pushState:(_a,_b,url)=>update(url)}
  win.setTimeout=(...args)=>setTimeout(...args);win.clearTimeout=(...args)=>clearTimeout(...args)
  doc.visibilityState='visible';doc.getElementById=()=>({})
  global.window=win;global.document=doc;global.requestAnimationFrame=fn=>{fn();return 1};global.cancelAnimationFrame=()=>{}
  t.after(async()=>{for(const cleanup of cleanups.reverse())cleanup();await flush();Object.assign(global,before)})
  return {win,doc,onCleanup:fn=>cleanups.push(fn)}
}
async function startup(t,load) {
  const {win,onCleanup}=environment(t,'/start')
  const listeners=new Map(),calls=[]
  const initial={memberId:'a',completed:true,name:'Sam',venues:[]}
  const runtime={supabase:{auth:{getSession:async()=>({data:{session:{user:{id:'a'}}}})}}}
  const view=await fixture('native-client/main.tsx',{
    'react-dom/client':{createRoot:()=>({render(){}})},
    '@/components/account/shell':{AccountShell:'AccountShell'},
    '@/components/upcatch/upcatch-app':{UpCatchApp:'UpCatchApp'},
    '@/components/upcatch/brand-badge':{},
    '@/components/upcatch/primitives':{PrimaryButton:'PrimaryButton'},
    '@/lib/native/runtime':{createNativeRuntime:async()=>runtime},
    '@/lib/app-links':{parseUpCatchAppLink:()=>null},
    '@/lib/friend-invites':{parseFriendInviteLink:()=>null},
    '@/lib/native/push-links':{},
    '@/lib/push-client':{listenForNativePushTaps:()=>new Promise(()=>{})},
    '@capacitor/app':{App:{addListener:async(name,handler)=>{listeners.set(name,handler);return name==='appUrlOpen'?new Promise(()=>{}):{remove:async()=>{}}}}},
    '@capacitor/browser':{},
    '@capacitor/splash-screen':{SplashScreen:{hide:async()=>{calls.push('hide')}}},
    './config':{nativePublicConfig:{}},
    './api-bridge':{installNativeApiBridge:()=>()=>{},installPrivateImageBridge:()=>()=>{}},
    './supabase-client':{setNativeSupabaseClient(){}},
    './runtime-store':{setNativeRuntime(){}},
    './load-member':{loadNativeMember:()=>load(initial),invalidateNativeMember(){}},
    './screens':new Proxy({},{get:(_,name)=>String(name)}),
    './fonts.css':{},'./styles.css':{},
  })
  runtime.authFlow={listen:()=>new Promise(()=>{})}
  onCleanup(()=>view.close())
  return {view,win,listeners,calls,initial}
}
test('native splash dismisses on first frame; stalled optional plugins cannot delay verified startup',async t=>{
  const f=await startup(t,async initial=>({kind:'ready',initial}))
  assert.equal(f.view.render('NativeClient').type.name,'StartupScreen')
  await flush();await flush()
  assert.equal(screen(f.view.render('NativeClient')),'UpCatchApp')
  assert.deepEqual(f.calls,['hide'])
})
test('offline cold launch can retry, while a warm foreground 503 retains the verified app and recovers online',async t=>{
  let offline=true,calls=0
  const f=await startup(t,async initial=>{calls++;if(offline)throw Object.assign(Error('Temporary upstream failure'),{status:503});return {kind:'ready',initial}})
  f.view.render('NativeClient');await flush();await flush()
  let tree=f.view.render('NativeClient')
  assert.equal(tree.type,'AccountShell');assert.ok(text(tree).includes('Temporary upstream failure'))
  offline=false
  nodes(tree).find(node=>node.type==='PrimaryButton').props.onClick()
  await flush();tree=f.view.render('NativeClient');assert.equal(screen(tree),'UpCatchApp')
  offline=true;f.listeners.get('appStateChange')({isActive:true});await flush();await flush()
  assert.equal(screen(f.view.render('NativeClient')),'UpCatchApp')
  offline=false;f.win.dispatchEvent(new Event('online'));await flush()
  assert.equal(screen(f.view.render('NativeClient')),'UpCatchApp');assert.equal(calls,4)
})
test('even a never-resolving startup dependency exits the splash and offers a working retry',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});let stalled=true
  const f=await startup(t,async initial=>stalled?new Promise(()=>{}):{kind:'ready',initial})
  f.view.render('NativeClient');await flush();t.mock.timers.tick(20000);await flush()
  const tree=f.view.render('NativeClient');assert.equal(tree.type,'AccountShell')
  stalled=false;nodes(tree).find(node=>node.type==='PrimaryButton').props.onClick()
  await flush();assert.equal(screen(f.view.render('NativeClient')),'UpCatchApp')
})

const data={}
new Function('require','exports',ts.transpileModule(await readFile('lib/upcatch-data.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(()=>new Proxy({},{get:(_,name)=>String(name)}),data)
const initial={memberId:'a',name:'Sam',completed:true,venues:[],center:[0,0],timezone:'Europe/London',pushEnabled:false}
const state={meetup:null,queue:{intent:'coffee',duration_min:30},history:[],friends:[],messages:[],feedback_pending:null}
async function provider(t,rpc) {
  const {onCleanup}=environment(t)
  const view=await fixture('components/upcatch/app-provider.tsx',{
    '@/lib/upcatch-data':data,
    '@/lib/supabase/client':{createClient:()=>({rpc,auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}})},
    '@/lib/push-client':{restorePush:async()=>true},
    '@/lib/browser-location':{},
    '@/lib/browser-permissions':{observeLocationPermission:()=>()=>{}},
    '@/lib/haptics':{haptic(){}},
  })
  onCleanup(()=>view.close())
  return ()=>view.render('UpCatchProvider',{initial}).props.value
}
test('live status applies independently of a stalled schedule read and no closed scheduled chats are fetched',async t=>{
  const calls=[]
  const render=await provider(t,async name=>{calls.push(name);return name==='my_scheduled_plans'?new Promise(()=>{}):{data:state}})
  render();await flush();assert.equal(render().state.phase,'free')
  assert.equal(calls.includes('list_scheduled_messages'),false)
})
test('confirmed actions unlock before a stalled follow-up read; duplicate clicks do not repeat the mutation',async t=>{
  let reads=0,writes=0
  const render=await provider(t,async name=>{
    if(name==='my_live_state')return ++reads===1?{data:state}:new Promise(()=>{})
    if(name==='my_scheduled_plans')return {data:[]}
    writes++;return {error:null}
  })
  render();await flush()
  render().actions.acceptOffer();render().actions.acceptOffer()
  await flush();assert.equal(writes,1)
  render().actions.imHere();await flush();assert.equal(writes,2,'Confirmed accept is not held busy by the stalled refresh')
})
test('only the open scheduled conversation loads; obsolete conversation responses are cancelled',async t=>{
  const calls=[];let finish
  const plans=['p-a','p-b'].map(post_id=>({post_id,partner_name:'Friend',starts_at:'2099-01-01T19:00:00Z'}))
  const render=await provider(t,async(name,args)=>{
    calls.push([name,args])
    if(name==='my_live_state')return {data:state}
    if(name==='my_scheduled_plans')return {data:plans}
    return args.p_post==='p-a'?new Promise(resolve=>{finish=resolve}):{data:[{id:2,body:'Current chat',sender_is_me:false}]}
  })
  render();await flush();render().actions.openMessages('scheduled','p-a');render();await flush()
  render().actions.openMessages('scheduled','p-b');render();await flush()
  finish({data:[{id:1,body:'Obsolete chat',sender_is_me:false}]});await flush()
  const current=render().state.scheduledMessageMap
  assert.equal(current['p-a'],undefined);assert.equal(current['p-b'][0].text,'Current chat')
  assert.equal(calls.filter(([name])=>name==='list_scheduled_messages').length,2)
})
test('a failed message send preserves its draft and blocks repeated clicks while sending',async t=>{
  const {onCleanup}=environment(t);messageDelivery.clearMessageDelivery();let writes=0
  const context={state:{live:{memberId:'a'},messageTarget:'live',meetup:{person:{name:'Sam'}},friends:[],scheduledPlans:[],scheduledMessageMap:{},messages:[],friendChatId:null},actions:{sendMessage:async()=>{writes++;return false},clearVenueSuggestion(){}}}
  const view=await fixture('components/upcatch/messages-screen.tsx',{'./app-provider':{useUpCatch:()=>context},'@/lib/supabase/client':{createClient:()=>({})},'./message-timestamp':{MessageTimestamp:'MessageTimestamp'}})
  onCleanup(()=>view.close())
  let tree=view.render('MessagesScreen')
  nodes(tree).find(node=>node.type==='input').props.onChange({target:{value:'Keep my draft'}})
  tree=view.render('MessagesScreen')
  const form=nodes(tree).find(node=>node.type==='form')
  form.props.onSubmit({preventDefault(){}});form.props.onSubmit({preventDefault(){}})
  await flush();tree=view.render('MessagesScreen')
  assert.equal(nodes(tree).find(node=>node.type==='input').props.value,'Keep my draft');assert.equal(writes,1)
})
