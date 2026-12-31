import { request } from './api';

export type RequestDirection='incoming'|'outgoing'|null;
export type Conversation={id:string;kind:'direct'|'group';name:string|null;createdAt:string;role:'member'|'admin';otherId:string|null;otherName:string|null;otherAvatarUrl?:string|null;avatarAssetId?:string|null;lastActivityAt?:string|null;unreadCount:number;lastMessage:string|null;mutedUntil:string|null;requestDirection:RequestDirection};
export type ConversationMember={id:string;role:'member'|'admin';joinedAt:string;lastReadAt:string;visibleName:string|null;avatarUrl:string|null;flair:string|null};
export type ConversationDetail={id:string;kind:'direct'|'group';name:string|null;role:'member'|'admin';membershipManaged:boolean;otherId:string|null;members:ConversationMember[];requestStatus:'pending'|null;requestDirection:RequestDirection};
export type Message={id:string;conversationId:string;senderId:string|null;senderName:string|null;senderFlair:string|null;kind:'text'|'image'|'attachment'|'game_invite';body:string|null;assetId:string|null;gameId:string|null;roomCode:string|null;createdAt:string;replyTo?:{id:string;body:string|null;kind:string}|null;readBy:{userId:string;readAt:string}[]};
export type MessageInput=({kind:'text';body:string}|{kind:'image'|'attachment';assetId:string;body?:string}|{kind:'game_invite';roomCode:string;gameId:string;body?:string})&{replyToId?:string};
export const messageApi={
  list:(inbox:'main'|'requests'='main')=>request<{items:Conversation[]}>(`/conversations?inbox=${inbox}`),
  decideRequest:(id:string,decision:'accept'|'decline')=>request<{ok:boolean}>(`/conversations/${id}/request-decision`,{method:'POST',body:JSON.stringify({decision})}),
  direct:(userId:string)=>request<{id:string}>('/conversations/direct',{method:'POST',body:JSON.stringify({userId})}),
  group:(name:string,memberIds:string[],avatarAssetId?:string)=>request<{id:string}>('/conversations/groups',{method:'POST',body:JSON.stringify({name,memberIds,avatarAssetId})}),
  detail:(id:string)=>request<ConversationDetail>(`/conversations/${id}`),
  messages:(id:string,cursor?:string)=>request<{items:Message[];nextCursor:string|null}>(`/conversations/${id}/messages${cursor?`?cursor=${encodeURIComponent(cursor)}`:''}`),
  send:(id:string,message:MessageInput)=>request<Message>(`/conversations/${id}/messages`,{method:'POST',body:JSON.stringify(message)}),
  read:(id:string)=>request<{ok:boolean}>(`/conversations/${id}/read`,{method:'POST',body:'{}'}),
  presence:(id:string)=>request<{onlineUserIds:string[]}>(`/conversations/${id}/presence`),
  mute:(id:string,minutes:number)=>request<{mutedUntil:string|null}>(`/conversations/${id}/mute`,{method:'PATCH',body:JSON.stringify({minutes})}),
  invite:(id:string,userId:string)=>request<{ok:boolean}>(`/conversations/${id}/members`,{method:'POST',body:JSON.stringify({userId})}),
  remove:(id:string,userId:string)=>request<{ok:boolean}>(`/conversations/${id}/members/${userId}`,{method:'DELETE'}),
  role:(id:string,userId:string,role:'admin'|'member')=>request<{ok:boolean}>(`/conversations/${id}/members/${userId}`,{method:'PATCH',body:JSON.stringify({role})}),
  report:(id:string,reason:string)=>request<{ok:boolean}>(`/messages/${id}/report`,{method:'POST',body:JSON.stringify({reason})})
};
