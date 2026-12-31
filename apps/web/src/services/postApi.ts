import { backendBase, request, tokenKey } from './api';

export type PollOption={id:string;label:string;votes:number};
export type Post={id:string;isConfession?:boolean;kind:'text'|'question'|'poll';body:string;anonymous:boolean;authorId:string|null;authorName:string|null;authorFlair:string|null;communitySlug:string|null;communityName:string|null;createdAt:string;updatedAt:string;pinnedAt:string|null;viewerIsAuthor:boolean;viewerCommunityRole:string|null;score:number;commentCount:number;viewerVote:-1|0|1|null;saved:boolean;viewerPollOptionId:string|null;pollOptions:PollOption[];attachments:{id:string;filename:string;mimeType:string;byteSize:number}[]};
export type CommentSort='best'|'top'|'latest'|'controversial';
export type PostComment={id:string;parentId:string|null;body:string;anonymous:boolean;authorId:string|null;authorName:string|null;authorFlair:string|null;createdAt:string;viewerIsAuthor:boolean;score:number;viewerVote:-1|0|1|null;acceptedAnswer?:boolean;authorAvatarUrl?:string|null;replyCount?:number};
export type Page<T>={items:T[];nextCursor:string|null};
export const postApi={
  list:(params:{community?:string;sort?:'recent'|'trending';q?:string;saved?:boolean;cursor?:string},signal?:AbortSignal)=>request<Page<Post>>(`/posts?${new URLSearchParams(Object.entries(params).filter(([,value])=>value!==undefined&&value!=='' ).map(([key,value])=>[key,String(value)]))}`,{signal}),
  detail:(id:string,signal?:AbortSignal)=>request<Post>(`/posts/${id}`,{signal}),
  create:(body:{body:string;kind:'text'|'question'|'poll';communitySlug?:string|null;anonymous:boolean;pollOptions?:string[];attachmentIds?:string[]})=>request<Post>('/posts',{method:'POST',body:JSON.stringify(body)}),
  update:(id:string,body:string)=>request<Post>(`/posts/${id}`,{method:'PATCH',body:JSON.stringify({body})}),
  remove:(id:string)=>request<{ok:boolean}>(`/posts/${id}`,{method:'DELETE'}),
  vote:(id:string,value:-1|0|1)=>request<Post>(`/posts/${id}/vote`,{method:'PUT',body:JSON.stringify({value})}),
  save:(id:string,saved:boolean)=>request<{saved:boolean}>(`/posts/${id}/save`,{method:'PUT',body:JSON.stringify({saved})}),
  poll:(id:string,optionId:string)=>request<Post>(`/posts/${id}/poll`,{method:'PUT',body:JSON.stringify({optionId})}),
  report:(id:string,reason:string)=>request<{ok:boolean}>(`/posts/${id}/report`,{method:'POST',body:JSON.stringify({reason})}),
  pin:(id:string,pinned:boolean)=>request<{ok:boolean}>(`/posts/${id}/pin`,{method:'PUT',body:JSON.stringify({pinned})}),
  comments:(id:string,cursor?:string)=>request<Page<PostComment>>(`/posts/${id}/comments${cursor?`?cursor=${encodeURIComponent(cursor)}`:''}`),
  thread:(id:string,options:{parent?:string;sort:CommentSort;q?:string;cursor?:string},signal?:AbortSignal)=>request<Page<PostComment>>(`/posts/${id}/comments?${new URLSearchParams(Object.entries(options).filter(([,value])=>value!==undefined) as [string,string][])}`,{signal}),
  reportComment:(id:string,reason:string)=>request<{ok:boolean}>(`/comments/${id}/report`,{method:'POST',body:JSON.stringify({reason})}),
  acceptAnswer:(id:string,commentId:string|null)=>request<{ok:boolean}>(`/posts/${id}/accepted-answer`,{method:'PUT',body:JSON.stringify({commentId})}),
  comment:(id:string,body:string,parentId?:string|null,anonymous=false)=>request<{id:string}>(`/posts/${id}/comments`,{method:'POST',body:JSON.stringify({body,parentId,anonymous})}),
  editComment:(id:string,body:string)=>request<{ok:boolean}>(`/comments/${id}`,{method:'PATCH',body:JSON.stringify({body})}),
  deleteComment:(id:string)=>request<{ok:boolean}>(`/comments/${id}`,{method:'DELETE'}),
  voteComment:(id:string,value:-1|0|1)=>request<{ok:boolean}>(`/comments/${id}/vote`,{method:'PUT',body:JSON.stringify({value})})
};

export async function uploadPostFile(file:File){
  const response=await fetch(`${backendBase}/api/media`,{method:'POST',credentials:'include',headers:{Authorization:`Bearer ${localStorage.getItem(tokenKey)??''}`,'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name)},body:file});
  const data=await response.json();if(!response.ok)throw Error(data?.error?.message??'Upload failed');return data as {id:string;filename:string;mimeType:string;byteSize:number};
}
export async function loadPostFile(id:string){
  const response=await fetch(`${backendBase}/api/media/${id}`,{headers:{Authorization:`Bearer ${localStorage.getItem(tokenKey)??''}`},credentials:'include'});
  if(!response.ok)throw Error('Attachment unavailable');return URL.createObjectURL(await response.blob());
}
export async function deleteStagedFile(id:string){await request(`/media/${id}`,{method:'DELETE'});}
