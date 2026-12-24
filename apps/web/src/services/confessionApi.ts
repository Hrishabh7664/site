import { request } from './api';
import type { Page } from './postApi';

export type ConfessionCategory='campus'|'relationships'|'academics'|'gratitude'|'other';
export type ConfessionRank='daily'|'weekly'|'all'|'trending';
export type Confession={id:string;body:string;category:ConfessionCategory;createdAt:string;score:number;commentCount:number;viewerVote:-1|0|1|null;viewerIsAuthor:boolean};
export const confessionApi={
  list:(rank:ConfessionRank,category?:ConfessionCategory,cursor?:string)=>request<Page<Confession>>(`/confessions?${new URLSearchParams({rank,...(category?{category}:{}),...(cursor?{cursor}:{})})}`),
  top:()=>request<{item:Confession|null}>('/confessions/top'),
  create:(body:string,category:ConfessionCategory)=>request<Confession>('/confessions',{method:'POST',body:JSON.stringify({body,category})})
};
