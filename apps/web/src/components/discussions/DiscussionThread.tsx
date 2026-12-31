import {useEffect,useState,type FormEvent} from 'react';
import {ArrowDown,ArrowUp,ChevronDown,ChevronRight,CornerDownRight,Search} from 'lucide-react';
import {postApi,type CommentSort,type PostComment} from '../../services/postApi';
import FlairBadge from '../profile/FlairBadge';
import DiscussionDialog from './DiscussionDialog';
import './discussionThread.css';

type ThreadProps={
  postId:string;
  interactive?:boolean;
  anonymousOnly?:boolean;
  canAccept?:boolean;
  onCount:(delta:number)=>void;
};
type BranchProps=ThreadProps&{parent:string;sort:CommentSort;query:string;depth:number;revision:number;refresh:()=>void};
const options:{value:CommentSort;label:string}[]=[
  {value:'best',label:'Best'},{value:'top',label:'Top'},{value:'latest',label:'Latest'},{value:'controversial',label:'Controversial'}
];

function CommentForm({postId,parent,anonymousOnly=false,onSaved,onCancel}:{
  postId:string;parent?:string;anonymousOnly?:boolean;onSaved:()=>void;onCancel?:()=>void;
}){
  const [draft,setDraft]=useState('');
  const [anonymous,setAnonymous]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function submit(event:FormEvent){
    event.preventDefault();
    if(!draft.trim()||busy)return;
    setBusy(true);setError('');
    try{
      await postApi.comment(postId,draft.trim(),parent,anonymousOnly||anonymous);
      setDraft('');setAnonymous(false);onSaved();
    }catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  const label=parent?'Write a reply':anonymousOnly?'Anonymous thought':'Add a comment';
  return <form className="discussion-form" onSubmit={submit}>
    <input aria-label={label} placeholder={label} value={draft} onChange={event=>setDraft(event.target.value)} maxLength={4000} autoFocus={Boolean(parent)}/>
    <div className="discussion-tools">
      {!anonymousOnly&&<label><input type="checkbox" checked={anonymous} onChange={event=>setAnonymous(event.target.checked)}/> Anonymous</label>}
      <button className="discussion-primary" disabled={busy||!draft.trim()}>{parent?'Reply':'Comment'}</button>
      {onCancel&&<button type="button" onClick={onCancel}>Cancel</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
  </form>;
}

function CommentBranch(props:BranchProps){
  const {postId,parent,sort,query,depth,revision}=props;
  const [items,setItems]=useState<PostComment[]>([]);
  const [cursor,setCursor]=useState<string|null>(null);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setBusy(true);setError('');
    void postApi.thread(postId,{parent:query?undefined:parent,sort,q:query||undefined},controller.signal)
      .then(result=>{if(!controller.signal.aborted){setItems(result.items);setCursor(result.nextCursor);}})
      .catch(cause=>{if(!controller.signal.aborted)setError((cause as Error).message);})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false);});
    return ()=>controller.abort();
  },[postId,parent,sort,query,revision]);

  async function more(){
    if(!cursor||busy)return;
    setBusy(true);setError('');
    try{
      const page=await postApi.thread(postId,{parent:query?undefined:parent,sort,q:query||undefined,cursor});
      setItems(previous=>[...new Map([...previous,...page.items].map(item=>[item.id,item])).values()]);
      setCursor(page.nextCursor);
    }catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  return <div className={depth>0?'discussion-branch':''} data-depth={Math.min(depth,4)}>
    {items.map(item=><Comment key={item.id} item={item} {...props}/>)}
    {busy&&<p role="status">Loading comments...</p>}
    {error&&<p role="alert">{error} <button type="button" onClick={props.refresh}>Retry</button></p>}
    {!busy&&!error&&!items.length&&<p>{query?'No matching comments.':'No comments yet.'}</p>}
    {cursor&&<button type="button" disabled={busy} onClick={()=>void more()}>{depth?'View more replies':'More comments'}</button>}
  </div>;
}

function Comment({item,...props}:BranchProps&{item:PostComment}){
  const [replying,setReplying]=useState(false);
  const [expanded,setExpanded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [action,setAction]=useState<'edit'|'delete'|'report'|null>(null);
  const [version,setVersion]=useState(0);
  const [vote,setVote]=useState<{value:number;score:number}|null>(null);
  useEffect(()=>{setVote(null);},[item.viewerVote,item.score]);
  const value=vote?.value??item.viewerVote??0;
  const score=vote?.score??item.score;
  async function act(action:()=>Promise<unknown>,after?:()=>void){
    if(busy)return;
    setBusy(true);setError('');setNotice('');
    try{await action();after?.();}
    catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  function cast(direction:-1|1){
    const next=value===direction?0:direction;
    void act(()=>postApi.voteComment(item.id,next),()=>setVote({value:next,score:score+next-value}));
  }
  const name=item.anonymous?'Anonymous':item.authorName??'Student';
  const replies=item.replyCount??0;
  return <div className="discussion-comment">
    <div className="discussion-meta">
      <span className="discussion-avatar" aria-hidden="true">{!item.anonymous&&item.authorAvatarUrl?<img src={item.authorAvatarUrl} alt=""/>:name.charAt(0)}</span>
      <strong>{name}</strong>{!item.anonymous&&<FlairBadge flair={item.authorFlair}/>}
      <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})}</time>
      {item.acceptedAnswer&&<span className="identity-flair standard">Accepted answer</span>}
    </div>
    <p className="discussion-body">{item.body}</p>
    <div className="discussion-tools">
      <button type="button" aria-label="Upvote comment" aria-pressed={value===1} disabled={!props.interactive||item.viewerIsAuthor||busy} onClick={()=>cast(1)}><ArrowUp size={15}/></button>
      <span aria-label="Comment score">{score}</span>
      <button type="button" aria-label="Downvote comment" aria-pressed={value===-1} disabled={!props.interactive||item.viewerIsAuthor||busy} onClick={()=>cast(-1)}><ArrowDown size={15}/></button>
      {props.interactive&&<button type="button" onClick={()=>setReplying(!replying)}><CornerDownRight size={15}/> Reply</button>}
      {props.canAccept&&!item.viewerIsAuthor&&!item.anonymous&&<button type="button" disabled={busy} onClick={()=>void act(()=>postApi.acceptAnswer(props.postId,item.acceptedAnswer?null:item.id),props.refresh)}>{item.acceptedAnswer?'Clear accepted answer':'Accept answer'}</button>}
      {item.viewerIsAuthor?<><button type="button" onClick={()=>setAction('edit')}>Edit</button>
        <button type="button" onClick={()=>setAction('delete')}>Delete</button></>:
        <button type="button" onClick={()=>setAction('report')}>Report</button>}
    </div>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {replying&&<CommentForm {...props} parent={item.id} onCancel={()=>setReplying(false)} onSaved={()=>{setReplying(false);setExpanded(true);setVersion(old=>old+1);props.onCount(1);props.refresh();}}/>}
    {replies>0&&!props.query&&<button type="button" className="discussion-replies" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
      {expanded?<ChevronDown size={15}/>:<ChevronRight size={15}/>} {expanded?'Hide': 'View'} {replies} {replies===1?'reply':'replies'}
    </button>}
    {expanded&&!props.query&&<CommentBranch {...props} parent={item.id} depth={props.depth+1} revision={props.revision+version}/>}
    {action==='edit'&&<DiscussionDialog title="Edit comment" submitLabel="Save changes" field={{label:'Comment',initial:item.body,minLength:1,maxLength:4000}} onClose={()=>setAction(null)} onSubmit={async body=>{await postApi.editComment(item.id,body);props.refresh();}}/>}
    {action==='delete'&&<DiscussionDialog title="Delete comment" submitLabel="Delete comment" description="Your replies and other students’ replies stay in the discussion." onClose={()=>setAction(null)} onSubmit={async()=>{await postApi.deleteComment(item.id);props.onCount(-1);props.refresh();}}/>}
    {action==='report'&&<DiscussionDialog title="Report comment" submitLabel="Submit report" field={{label:'Reason',minLength:3,maxLength:500}} onClose={()=>setAction(null)} onSubmit={async reason=>{await postApi.reportComment(item.id,reason);setNotice('Report submitted.');}}/>}
  </div>;
}

export default function DiscussionThread(props:ThreadProps){
  const [sort,setSort]=useState<CommentSort>('best');
  const [search,setSearch]=useState('');
  const [query,setQuery]=useState('');
  const [revision,setRevision]=useState(0);
  const refresh=()=>setRevision(value=>value+1);
  return <section className="discussion-thread" aria-label="Comments">
    {props.interactive!==false&&<CommentForm postId={props.postId} anonymousOnly={props.anonymousOnly} onSaved={()=>{props.onCount(1);refresh();}}/>}
    <div className="discussion-filter">
      <form onSubmit={event=>{event.preventDefault();setQuery(search.trim());}}><Search size={15}/><input aria-label="Search comments" value={search} onChange={event=>{setSearch(event.target.value);if(!event.target.value)setQuery('');}} maxLength={100} placeholder="Search comments"/><button>Search</button></form>
      <div className="discussion-tools" role="group" aria-label="Sort comments">{options.map(option=><button type="button" key={option.value} aria-pressed={sort===option.value} onClick={()=>setSort(option.value)}>{option.label}</button>)}</div>
    </div>
    <CommentBranch key={sort+':'+query} {...props} interactive={props.interactive!==false} parent="root" depth={0} sort={sort} query={query} revision={revision} refresh={refresh}/>
  </section>;
}
