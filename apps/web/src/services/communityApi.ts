import { request } from './api';

export type Community = {
  id:string;slug:string;name:string;description:string;type:string;visibility:'public'|'private';
  createdAt:string;memberCount:number;viewerRole:'member'|'moderator'|'admin'|null;autoJoined:boolean|null;
};
export type Member = {id:string;visibleName:string|null;avatarUrl:string|null;role:string;joinedAt:string};
export type CommunityDetail = Community & {members:Pick<Member,'id'|'visibleName'|'avatarUrl'>[]};

export const communityApi = {
  list: (type?:string,q?:string,signal?:AbortSignal) => request<{items:Community[]}>(`/communities?${new URLSearchParams({...type?{type}:{},...q?{q}:{}})}`,{signal}),
  detail: (slug:string) => request<CommunityDetail>(`/communities/${encodeURIComponent(slug)}`),
  create: (body:{name:string;description:string;type:string;visibility:string}) => request<Community>('/communities',{method:'POST',body:JSON.stringify(body)}),
  join: (slug:string) => request<{ok:boolean}>(`/communities/${encodeURIComponent(slug)}/join`,{method:'POST',body:'{}'}),
  leave: (slug:string) => request<{ok:boolean}>(`/communities/${encodeURIComponent(slug)}/leave`,{method:'POST',body:'{}'}),
  members: (slug:string,cursor?:string) => request<{items:Member[];nextCursor:string|null}>(`/communities/${encodeURIComponent(slug)}/members${cursor?`?cursor=${encodeURIComponent(cursor)}`:''}`),
  setMemberRole:(slug:string,userId:string,role:'member'|'moderator')=>request<{ok:boolean}>(`/communities/${encodeURIComponent(slug)}/members/${userId}`,{method:'PATCH',body:JSON.stringify({role})}),
  removeMember:(slug:string,userId:string)=>request<{ok:boolean}>(`/communities/${encodeURIComponent(slug)}/members/${userId}`,{method:'DELETE'}),
  invite:(slug:string,userId:string)=>request<{ok:boolean}>(`/communities/${encodeURIComponent(slug)}/invite`,{method:'POST',body:JSON.stringify({userId})}),
  edit:(slug:string,description:string)=>request<Community>(`/communities/${encodeURIComponent(slug)}`,{method:'PATCH',body:JSON.stringify({description})})
};
