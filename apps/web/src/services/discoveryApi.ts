import { request } from './api';

export type DiscoverySettings={optIn:boolean;privacyProfile:'college'|'friends'|'private';interests:string[];skills:string[];hobbies:string[];games:string[];technicalInterests:string[];careerGoals:string[];personalityPreferences:string[]};
export type Recommendation={id:string;visibleName:string|null;avatarUrl:string|null;flair:string|null;branch:string|null;shared:Record<string,string[]>;score:number;explanation:string;conversationStarter:string};
export type GroupRecommendation={slug:string;name:string;description:string;type:string;joined:boolean;sharedTags:string[]};
export const discoveryApi={
  me:()=>request<DiscoverySettings>('/discovery/me'),
  update:(settings:Omit<DiscoverySettings,'privacyProfile'|'interests'|'skills'>)=>request<DiscoverySettings>('/discovery/me',{method:'PUT',body:JSON.stringify(settings)}),
  recommendations:(mode:'daily'|'all')=>request<{date:string;items:Recommendation[]}>(`/discovery/recommendations?mode=${mode}`),
  groups:()=>request<{items:GroupRecommendation[]}>('/discovery/groups')
};
