import { request } from './api';
import type { Page } from './postApi';

export type TechCategory='software'|'cloud_devops'|'cybersecurity'|'ai'|'robotics'|'game_development'|'open_source'|'hackathons';
export type TechFormat='discussion'|'project'|'team'|'resource'|'mentorship'|'event'|'announcement';
export type TechItem={id:string;body:string;category:TechCategory;format:TechFormat;githubUrl:string|null;eventAt:string|null;teamSize:number|null;createdAt:string;authorId:string|null;authorName:string|null;authorFlair:string|null;viewerIsAuthor:boolean;canInteract:boolean;canEdit:boolean;canAdmin:boolean;showcaseApproved:boolean;score:number;commentCount:number;viewerVote:-1|0|1|null};
export type TechInput={body:string;category:TechCategory;format:TechFormat;githubUrl?:string|null;eventAt?:string|null;teamSize?:number|null};
export const techHubApi={
  list:(options:{category?:TechCategory;format?:TechFormat;sort:'recent'|'trending';cursor?:string})=>request<Page<TechItem>>(`/tech-hub?${new URLSearchParams(Object.entries(options).filter(([,value])=>value!==undefined) as [string,string][])}`),
  memberChat:()=>request<{id:string}>('/tech-hub/member-chat'),
  create:(input:TechInput)=>request<TechItem>('/tech-hub',{method:'POST',body:JSON.stringify(input)}),
  update:(id:string,input:TechInput)=>request<TechItem>(`/tech-hub/${id}`,{method:'PATCH',body:JSON.stringify(input)}),
  remove:(id:string)=>request<{ok:boolean}>(`/tech-hub/${id}`,{method:'DELETE'})
};
