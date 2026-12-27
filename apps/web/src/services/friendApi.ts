import { request } from './api';

export type FriendStatus={status:'self'|'none'|'friends'|'incoming'|'outgoing'|'blocked'|'unavailable';requestId?:string|null;mutualCount:number};
export type Friend={id:string;visibleName:string|null;avatarUrl:string|null;friendsSince:string};
export type FriendRequest={id:string;senderId:string;receiverId:string;otherId:string;otherName:string|null;createdAt:string};
export const friendApi={
  status:(userId:string)=>request<FriendStatus>(`/friends/status/${userId}`),
  list:()=>request<{items:Friend[]}>('/friends'),
  profile:(userId:string)=>request<{count:number;items:Friend[]}>(`/friends/profile/${userId}`),
  requests:()=>request<{incoming:FriendRequest[];outgoing:FriendRequest[]}>('/friends/requests'),
  send:(userId:string)=>request<{id:string}>('/friends/requests',{method:'POST',body:JSON.stringify({userId})}),
  decide:(id:string,action:'accept'|'reject'|'cancel')=>request<{ok:boolean}>(`/friends/requests/${id}/${action}`,{method:'POST',body:'{}'}),
  remove:(userId:string)=>request<{ok:boolean}>(`/friends/${userId}`,{method:'DELETE'}),
  blocks:()=>request<{items:{userId:string;createdAt:string}[]}>('/blocks'),
  block:(userId:string)=>request<{ok:boolean}>('/blocks',{method:'POST',body:JSON.stringify({userId})}),
  unblock:(userId:string)=>request<{ok:boolean}>(`/blocks/${userId}`,{method:'DELETE'}),
  report:(userId:string,reason:string)=>request<{ok:boolean}>(`/users/${userId}/report`,{method:'POST',body:JSON.stringify({reason})}),
  mutual:(userId:string)=>request<{items:{id:string;visibleName:string|null}[]}>(`/friends/mutual/${userId}`)
};
