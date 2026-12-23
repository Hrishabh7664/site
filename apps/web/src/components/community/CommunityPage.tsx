import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from '../../lib/router';
import { communityApi, type Community, type CommunityDetail, type Member } from '../../services/communityApi';
import FeedPage from '../feed/FeedPage';

export default function CommunityPage() {
  const { pathname }=useLocation(),navigate=useNavigate();
  const slug=pathname.startsWith('/communities/')?decodeURIComponent(pathname.slice('/communities/'.length)):null;
  const [items,setItems]=useState<Community[]>([]),[detail,setDetail]=useState<CommunityDetail|null>(null),[members,setMembers]=useState<Member[]>([]);
  const [cursor,setCursor]=useState<string|null>(null),[type,setType]=useState(''),[q,setQ]=useState('');
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [name,setName]=useState(''),[description,setDescription]=useState(''),[newType,setNewType]=useState('interest'),[visibility,setVisibility]=useState('public');
  async function loadList(signal?:AbortSignal){setLoading(true);setError('');try{setItems((await communityApi.list(type||undefined,q||undefined,signal)).items);}catch(cause){if(!signal?.aborted)setError((cause as Error).message);}finally{if(!signal?.aborted)setLoading(false);}}
  async function loadDetail(){if(!slug)return;setLoading(true);setError('');try{const result=await communityApi.detail(slug);setDetail(result);const page=await communityApi.members(slug);setMembers(page.items);setCursor(page.nextCursor);}catch(cause){setError((cause as Error).message);setDetail(null);}finally{setLoading(false);}}
  useEffect(()=>{if(slug){void loadDetail();return;}const controller=new AbortController();const timer=setTimeout(()=>void loadList(controller.signal),q?250:0);return()=>{controller.abort();clearTimeout(timer);};},[slug,type,q]);
  async function membership(action:'join'|'leave',target:Community){setBusy(true);setError('');setNotice('');try{if(action==='join')await communityApi.join(target.slug);else await communityApi.leave(target.slug);setNotice(action==='join'?'Joined community.':'Left community.');if(slug)await loadDetail();else await loadList();}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  async function create(event:FormEvent){event.preventDefault();setBusy(true);setError('');setNotice('');try{const result=await communityApi.create({name,description,type:newType,visibility});setNotice('Community created.');navigate(`/communities/${result.slug}`);}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  async function more(){if(!slug||!cursor)return;setBusy(true);try{const page=await communityApi.members(slug,cursor);setMembers(value=>[...value,...page.items]);setCursor(page.nextCursor);}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  const action=(item:Community)=>item.viewerRole?<button disabled={busy||Boolean(item.autoJoined)} title={item.autoJoined?'Academic communities cannot be left':undefined} onClick={()=>void membership('leave',item)}>{item.autoJoined?'Joined automatically':'Leave'}</button>:item.visibility==='private'?<button disabled title="Private communities require an invitation">Invite only</button>:<button disabled={busy} onClick={()=>void membership('join',item)}>Join</button>;
  return <section className="page-wrap community-page"><div className="community-heading"><Link to="/communities">Communities</Link><h1>{slug?detail?.name??'Community':'Find your communities'}</h1><p>{slug?detail?.description:'Join interest and technical communities alongside your academic circles.'}</p></div>
    {error&&<div className="community-error" role="alert">{error} <button onClick={()=>void (slug?loadDetail():loadList())}>Retry</button></div>}{notice&&<p role="status">{notice}</p>}
    {loading?<div className="community-skeleton">Loading communities…</div>:slug?detail?<>
      <div className="community-card"><span>{detail.type.replaceAll('_',' ')} · {detail.visibility}</span><strong>{detail.memberCount} members</strong>{action(detail)}</div>
      <h2>Members</h2>{members.length?<div className="community-member-list">{members.map(member=><Link key={member.id} to={`/profile/${member.id}`}>{member.visibleName||'Student'} <small>{member.role}</small></Link>)}</div>:<p>No visible members yet.</p>}{cursor&&<button disabled={busy} onClick={()=>void more()}>Load more members</button>}
      <FeedPage communitySlug={slug} canPost={Boolean(detail.viewerRole)}/>
    </>:<p>Community unavailable.</p>:<>
      <div className="community-filters"><label>Search<input value={q} onChange={event=>setQ(event.target.value)} placeholder="Name or description"/></label><label>Type<select value={type} onChange={event=>setType(event.target.value)}><option value="">All types</option>{['college_wide','branch','year','division','interest','technical','custom'].map(value=><option value={value} key={value}>{value.replaceAll('_',' ')}</option>)}</select></label></div>
      {items.length?<div className="community-grid">{items.map(item=><article className="community-card" key={item.id}><Link to={`/communities/${item.slug}`}><h2>{item.name}</h2></Link><p>{item.description||'A place for students to connect.'}</p><small>{item.type.replaceAll('_',' ')} · {item.memberCount} members</small>{action(item)}</article>)}</div>:<p>No communities found. Try another search.</p>}
      <form className="community-create" onSubmit={create}><h2>Create a community</h2><label>Name<input value={name} onChange={event=>setName(event.target.value)} minLength={3} maxLength={80} required/></label><label>Description<textarea value={description} onChange={event=>setDescription(event.target.value)} maxLength={1000}/></label><label>Type<select value={newType} onChange={event=>setNewType(event.target.value)}><option value="interest">Interest</option><option value="technical">Technical</option><option value="custom">Custom</option></select></label><label>Visibility<select value={visibility} onChange={event=>setVisibility(event.target.value)}><option value="public">Public</option><option value="private">Private (invite only)</option></select></label><button disabled={busy} type="submit">{busy?'Creating…':'Create community'}</button></form>
    </>}
  </section>;
}
