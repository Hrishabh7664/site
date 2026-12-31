import DiscussionDialog from '../discussions/DiscussionDialog';
import DiscussionThread from '../discussions/DiscussionThread';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, MessageCircle, Plus } from 'lucide-react';
import { confessionApi, type Confession, type ConfessionCategory, type ConfessionRank } from '../../services/confessionApi';
import './confessions.css';
import { postApi } from '../../services/postApi';
import { Link } from '../../lib/router';

const categories:ConfessionCategory[]=['campus','relationships','academics','gratitude','other'];
export function TopConfession() {
  const [item, setItem] = useState<Confession | null>();
  useEffect(() => {
    let active = true;
    void confessionApi.top().then(
      result => { if (active) setItem(result.item); },
      () => { if (active) setItem(null); },
    );
    return () => { active = false; };
  }, []);
  if (item === null) return null;
  if (!item) return <div className="confession-preview confession-preview-loading" aria-hidden="true"/>;
  return <Link to="/confessions" className="confession-feature confession-preview">
    <div className="eyebrow">TOP CONFESSION OF THE DAY</div>
    <p>{item.body}</p>
    <span className="anonymous-label">anonymous · {item.score} votes</span>
  </Link>;
}
export default function ConfessionsPage(){
  const [items,setItems]=useState<Confession[]>([]),[top,setTop]=useState<Confession|null>(null),[rank,setRank]=useState<ConfessionRank>('trending'),[category,setCategory]=useState<ConfessionCategory|''>(''),[cursor,setCursor]=useState<string|null>(null),[body,setBody]=useState(''),[draftCategory,setDraftCategory]=useState<ConfessionCategory>('campus'),[open,setOpen]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function load(next?:string){setBusy(true);setError('');try{const page=await confessionApi.list(rank,category||undefined,next);setItems(old=>next?[...old,...page.items]:page.items);setCursor(page.nextCursor);}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  useEffect(()=>{setItems([]);void load();void confessionApi.top().then(result=>setTop(result.item)).catch(()=>{});},[rank,category]);
  async function create(event:FormEvent){event.preventDefault();if(!body.trim())return;setBusy(true);try{const item=await confessionApi.create(body.trim(),draftCategory);setBody('');setItems(old=>[item,...old]);setTop((await confessionApi.top()).item);}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  const [dialog,setDialog]=useState<{action:'edit'|'delete'|'report';item:Confession}|null>(null);
  const [pendingVote,setPendingVote]=useState<string|null>(null);
  async function vote(item:Confession,value:-1|0|1){if(item.viewerIsAuthor||pendingVote)return;setPendingVote(item.id);setError('');const applied=item.viewerVote===value?0:value;setItems(old=>old.map(row=>row.id===item.id?{...row,score:row.score+applied-(row.viewerVote??0),viewerVote:applied}:row));try{const result=await postApi.vote(item.id,applied);setItems(old=>old.map(row=>row.id===item.id?{...row,score:result.score,viewerVote:result.viewerVote}:row));void confessionApi.top().then(data=>setTop(data.item)).catch(()=>{});}catch(cause){setItems(old=>old.map(row=>row.id===item.id?item:row));setError((cause as Error).message);}finally{setPendingVote(null);}}
  return <div className="page-wrap confessions-page"><div className="page-heading"><div><div className="eyebrow">A LITTLE ANONYMOUS, A LOT HUMAN</div><h1>Things we carry</h1><p>Leave a thought here. Someone might need to hear it.</p></div></div>
    <form className="confession-composer" onSubmit={create}><textarea aria-label="Share a confession" value={body} onChange={event=>setBody(event.target.value)} maxLength={10000} placeholder="Share anonymously"/><select aria-label="Confession category" value={draftCategory} onChange={event=>setDraftCategory(event.target.value as ConfessionCategory)}>{categories.map(value=><option key={value} value={value}>{value}</option>)}</select><button className="primary-button compact" disabled={busy||!body.trim()}><Plus size={16}/> Share a confession</button></form>
    {top&&<div className="confession-feature"><div className="confession-star">✳</div><span className="eyebrow">TOP CONFESSION OF THE DAY</span><p>{top.body}</p><span className="anonymous-label">anonymous · {top.score} votes</span></div>}
    <div className="social-filters"><div className="feed-tabs">{(['trending','daily','weekly','all'] as const).map(value=><button key={value} className={rank===value?'selected':''} onClick={()=>setRank(value)}>{value}</button>)}</div><select aria-label="Filter confessions" value={category} onChange={event=>setCategory(event.target.value as ConfessionCategory|'')}><option value="">All categories</option>{categories.map(value=><option key={value} value={value}>{value}</option>)}</select></div>
    {error&&<p role="status" className="social-error">{error}</p>}{busy&&!items.length&&<p>Loading confessions...</p>}{!busy&&!items.length&&<p>No confessions here yet.</p>}
    <div className="confession-list">{items.map(item=><article className="confession-card" key={item.id}><div className="anonymous-label"><span className="avatar avatar-tiny">?</span> anonymous · {item.category}</div><p className="confession-copy">{item.body}</p><div className="post-actions"><button aria-label={`Upvote confession ${item.id}`} disabled={item.viewerIsAuthor||pendingVote!==null} title={item.viewerIsAuthor?'You cannot vote on your own confession':undefined} aria-pressed={item.viewerVote===1} onClick={()=>void vote(item,1)}><ArrowUp size={16}/> {item.score}</button><button aria-label={`Downvote confession ${item.id}`} disabled={item.viewerIsAuthor||pendingVote!==null} title={item.viewerIsAuthor?'You cannot vote on your own confession':undefined} aria-pressed={item.viewerVote===-1} onClick={()=>void vote(item,-1)}><ArrowDown size={16}/></button><button onClick={()=>setOpen(open===item.id?null:item.id)}><MessageCircle size={16}/> {item.commentCount} thoughts</button><button onClick={()=>setDialog({action:'report',item})}>Report</button>{item.viewerIsAuthor&&<><button onClick={()=>setDialog({action:'edit',item})}>Edit</button><button onClick={()=>setDialog({action:'delete',item})}>Delete</button></>}</div>{open===item.id&&<DiscussionThread postId={item.id} anonymousOnly onCount={delta=>setItems(old=>old.map(row=>row.id===item.id?{...row,commentCount:row.commentCount+delta}:row))}/>}</article>)}</div>
    {dialog?.action==='edit'&&<DiscussionDialog title="Edit confession" submitLabel="Save changes" field={{label:'Confession',initial:dialog.item.body,minLength:1,maxLength:10000}} onClose={()=>setDialog(null)} onSubmit={async body=>{await postApi.update(dialog.item.id,body);setItems(old=>old.map(item=>item.id===dialog.item.id?{...item,body}:item));setTop(old=>old?.id===dialog.item.id?{...old,body}:old);}}/>}
    {dialog?.action==='delete'&&<DiscussionDialog title="Delete confession" description="Remove your confession from the discussion." submitLabel="Delete confession" onClose={()=>setDialog(null)} onSubmit={async()=>{await postApi.remove(dialog.item.id);setItems(old=>old.filter(item=>item.id!==dialog.item.id));void confessionApi.top().then(result=>setTop(result.item)).catch(()=>{});}}/>}
    {dialog?.action==='report'&&<DiscussionDialog title="Report confession" submitLabel="Submit report" field={{label:'Reason',minLength:3,maxLength:500}} onClose={()=>setDialog(null)} onSubmit={async reason=>{await postApi.report(dialog.item.id,reason);setError('Report submitted for review.');}}/>}
    {cursor&&<button disabled={busy} onClick={()=>void load(cursor)}>Load more</button>}</div>;
}
