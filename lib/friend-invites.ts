export const FRIEND_INVITE_COOKIE='upcatch-friend-invite'
export const FRIEND_INVITE_METADATA='upcatch_invite_token'
export const FRIEND_INVITE_STORAGE='upcatch:pending-friend-invite'
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function friendInviteToken(value:unknown):string|null {
  return typeof value==='string'&&UUID.test(value)?value.toLowerCase():null
}
export function friendInviteUrl(token:string) {
  const valid=friendInviteToken(token)
  if(!valid)throw new Error('Invalid friend invite')
  return 'https://www.upcatch.uk/invite/'+valid
}
export function parseFriendInviteLink(raw:string):string|null {
  let url:URL
  try{url=new URL(raw)}catch{return null}
  if(url.username||url.password||url.hash)return null
  if(url.origin==='https://www.upcatch.uk'){
    const match=/^\/invite\/([^/]+)$/.exec(url.pathname)
    return match?friendInviteToken(match[1]):url.pathname==='/app'?friendInviteToken(url.searchParams.get('invite')):null
  }
  if(url.protocol==='uk.co.upcatch.app:'&&url.hostname==='app'&&url.pathname==='/invite')return friendInviteToken(url.searchParams.get('token'))
  return null
}

export type FriendInviteResult={status:'none'|'pending'|'consumed'|'already_friends'|'needs_onboarding'|'unavailable'|'invalid'|'self';request_id?:string;sender_name?:string;newly_created?:boolean}
