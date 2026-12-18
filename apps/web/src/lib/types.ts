import type { SectionKey } from '../theme/sectionThemes';
export type { SectionKey };
export type FlairType = 'campus-elite'|'academic-excellence'|'gaming-champion'|'community-contributor'|'tournament-winner'|'verified'|'anonymous';
export interface Student { id:string; name:string; avatar:string; branch:'IT'|'CE'|'EXTC'|'MECH'|'CIVIL'; year:1|2|3|4; gpa?:number; flairs:FlairType[]; role?:'student'|'tech-club-writer'|'college-rep'; online?:boolean; }
export interface Community { id:string; name:string; description:string; memberCount:number; isPrivate:boolean; academicAuto:boolean; members:string[]; joined?:boolean; }
export interface Post { id:string; authorId:string; communityId:string; content:string; imageUrl?:string; poll?:{question:string;options:string[]}; upvotes:number; downvotes:number; commentCount:number; createdAt:string; anonymous?:boolean; }
export interface ConfessionComment { id:string; parentId:string|null; content:string; author:string; replies:ConfessionComment[]; }
