import { request } from './api';

export type NotificationType='friend_request'|'friend_accepted'|'reply'|'mention'|'message'|'community_announcement'|'game_invite'|'moderation';
export type Notice={id:string;type:NotificationType;body:string;link:string;createdAt:string;readAt:string|null};
export const notificationApi={
  list:(cursor?:string)=>request<{items:Notice[];nextCursor:string|null;unreadCount:number}>(`/notifications${cursor?`?cursor=${encodeURIComponent(cursor)}`:''}`),
  count:()=>request<{unreadCount:number}>('/notifications/unread-count'),
  read:(id:string)=>request<{ok:boolean;unreadCount:number}>(`/notifications/${id}/read`,{method:'POST',body:'{}'}),
  readAll:()=>request<{ok:boolean;unreadCount:number}>('/notifications/read-all',{method:'POST',body:'{}'}),
  preferences:()=>request<{items:{type:NotificationType;enabled:boolean}[]}>('/notifications/preferences'),
  setPreference:(type:NotificationType,enabled:boolean)=>request<{ok:boolean}>('/notifications/preferences',{method:'PUT',body:JSON.stringify({type,enabled})})
};
