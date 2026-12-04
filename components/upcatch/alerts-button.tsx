'use client'
import { Bell, MessageCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useUpCatch } from './app-provider'
import { pollReads, readWithSignal } from '@/lib/network-work'
export function AlertsButton({compact=false}:{compact?:boolean}={}){
 const {state,actions}=useUpCatch()
 const [unread,setUnread]=useState(0)
 const current=useRef({tab:state.tab,showToast:actions.showToast})
 useEffect(()=>{current.current={tab:state.tab,showToast:actions.showToast}},[state.tab,actions.showToast])
 useEffect(()=>{
  if(!state.live)return
  let latestId:string|null|undefined
  const loop=pollReads(async signal=>{
    const client=createClient()
    const [counter,newest]=await Promise.all([
     readWithSignal(client.from('member_notifications').select('id',{count:'exact',head:true}).is('read_at',null),signal),
     readWithSignal(client.from('member_notifications').select('id,title').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1),signal),
    ])
    if(signal.aborted)return
    if(!counter.error)setUnread(counter.count??0)
    if(!newest.error){
     const item=newest.data?.[0]
     // Establish a baseline on entry; never replay the existing inbox as toasts.
     if(latestId!==undefined&&item&&item.id!==latestId&&current.current.tab!=='notifications')current.current.showToast(item.title+' · See Notifications')
     latestId=item?.id??null
    }
    if(counter.error||newest.error)throw counter.error??newest.error
  },10000)
  const refresh=()=>loop.wake()
  window.addEventListener('focus',refresh)
  window.addEventListener('upcatch:notifications-updated',refresh)
  return()=>{loop.stop();window.removeEventListener('focus',refresh);window.removeEventListener('upcatch:notifications-updated',refresh)}
 },[state.live])
 const count=state.requests.length+(state.incoming?1:0)+unread
 return <button type="button" onClick={()=>actions.setTab('notifications')} aria-label={count?'Notifications, '+count+' new':'Notifications'} aria-current={state.tab==='notifications'?'page':undefined} className={`press grid place-items-center rounded-full bg-card/95 shadow-lg shadow-foreground/10 backdrop-blur ${compact?'relative size-9 shrink-0 min-[375px]:size-10':'absolute right-4 top-[max(env(safe-area-inset-top),1rem)] z-35 size-12'}`}>
  <Bell className="size-5" aria-hidden="true" />
  {count>0&&<span className="absolute -right-1 -top-1 grid size-5 place-items-center rounded-full bg-live text-[10px] font-bold text-live-foreground ring-2 ring-card">{Math.min(count,99)}</span>}
 </button>
}

export function MessagesButton({compact=false}:{compact?:boolean}={}){
 const {state,actions}=useUpCatch()
 return <button type="button" onClick={()=>actions.setTab('messages')} aria-label="Messages" aria-current={state.tab==='messages'?'page':undefined} className={`press flex flex-col items-center justify-center gap-0.5 rounded-full bg-card/95 shadow-lg shadow-foreground/10 backdrop-blur ${compact?'relative size-9 shrink-0 min-[375px]:size-10':'absolute right-[4.5rem] top-[max(env(safe-area-inset-top),1rem)] z-35 size-12'}`}>
  <MessageCircle className="size-5" aria-hidden="true" />
  {!compact&&<span className="text-[9px] leading-none font-bold">Messages</span>}
 </button>
}
