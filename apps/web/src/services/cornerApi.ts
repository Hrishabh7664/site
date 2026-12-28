import { request } from './api';
import type { Page } from './postApi';

export type CornerType='notice'|'lost_found'|'question'|'campus_problem'|'suggestion'|'event'|'general_discussion'|'complaint';
export type CornerStatus='open'|'under_review'|'response_received'|'resolved';
export type CornerItem={id:string;body:string;type:CornerType;status:CornerStatus;anonymous:boolean;authorId:string|null;authorName:string|null;authorFlair:string|null;createdAt:string;statusUpdatedAt:string;viewerIsAuthor:boolean;score:number;commentCount:number;viewerVote:-1|0|1|null;canManage:boolean;canModerate:boolean;attachments:{id:string;filename:string;mimeType:string;byteSize:number}[];officialResponses:{id:string;body:string;createdAt:string;authorName:string|null;designation:'official'}[]};
export const cornerApi={
  list:(options:{type?:CornerType;sort:'recent'|'trending';q?:string;cursor?:string})=>request<Page<CornerItem>>(`/college-corner?${new URLSearchParams(Object.entries(options).filter(([,value])=>value!==undefined) as [string,string][])}`),
  create:(body:string,type:CornerType,anonymous:boolean,attachmentIds:string[]=[])=>request<CornerItem>('/college-corner',{method:'POST',body:JSON.stringify({body,type,anonymous,attachmentIds})}),
  status:(id:string,status:CornerStatus)=>request<CornerItem>(`/college-corner/${id}/status`,{method:'PATCH',body:JSON.stringify({status})}),
  respond:(id:string,body:string)=>request<CornerItem>(`/college-corner/${id}/responses`,{method:'POST',body:JSON.stringify({body})}),
  remove:(id:string)=>request<{ok:boolean}>(`/college-corner/${id}`,{method:'DELETE'})
};
