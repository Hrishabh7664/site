import { useEffect, useState } from 'react';
import { Link } from '../../lib/router';
import { friendApi, type Friend, type FriendRequest } from '../../services/friendApi';

export default function ProfileFriends({userId,mine}:{userId:string;mine:boolean}){
  const [count,setCount]=useState(0),[friends,setFriends]=useState<Friend[]>([]),[mutual,setMutual]=useState<{id:string;visibleName:string|null}[]>([]);
  const [incoming,setIncoming]=useState<FriendRequest[]>([]),[outgoing,setOutgoing]=useState<FriendRequest[]>([]);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function load(){setLoading(true);setError('');try{
    const [list,extra]=await Promise.all([friendApi.profile(userId),mine?friendApi.requests():friendApi.mutual(userId)]);
    setCount(list.count);setFriends(list.items);
    if(mine){const requests=extra as Awaited<ReturnType<typeof friendApi.requests>>;setIncoming(requests.incoming);setOutgoing(requests.outgoing);setMutual([]);}
    else{setMutual((extra as Awaited<ReturnType<typeof friendApi.mutual>>).items);setIncoming([]);setOutgoing([]);}
  }catch(cause){setError((cause as Error).message);}finally{setLoading(false);}}
  useEffect(()=>{void load();const refresh=()=>void load();window.addEventListener('friendship:changed',refresh);return()=>window.removeEventListener('friendship:changed',refresh);},[userId,mine]);
  async function decide(id:string,action:'accept'|'reject'|'cancel'){setBusy(true);setError('');try{await friendApi.decide(id,action);window.dispatchEvent(new Event('friendship:changed'));}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  return <section className="profile-friends" aria-label="Friends"><header><h2>Friends <span>{loading?'…':count}</span></h2>{mine&&<small>{incoming.length} incoming · {outgoing.length} pending</small>}</header>
    {error&&<p role="alert">{error} <button onClick={()=>void load()}>Retry</button></p>}
    {!loading&&!error&&<>
      <div className="profile-friend-list">{friends.length?friends.map(friend=><Link key={friend.id} to={`/profile/${friend.id}`}><span className="avatar avatar-small">{friend.visibleName?.slice(0,1)??'?'}</span><span>{friend.visibleName??'Private student'}</span></Link>):<p>No visible friends yet.</p>}</div>
      {count>friends.length&&<small>Some friends are hidden by their privacy settings.</small>}
      {!mine&&mutual.length>0&&<><h3>Mutual friends</h3><div className="profile-friend-list">{mutual.map(friend=>friend.visibleName?<Link key={friend.id} to={`/profile/${friend.id}`}>{friend.visibleName}</Link>:<span key={friend.id}>Private student</span>)}</div></>}
      {mine&&<><h3>Friend requests {incoming.length>0&&<span className="request-count">{incoming.length}</span>}</h3>
        {incoming.length?incoming.map(request=><div className="profile-request" key={request.id}><Link to={`/profile/${request.otherId}`}>{request.otherName??'Private student'}</Link><button disabled={busy} onClick={()=>void decide(request.id,'accept')}>Accept</button><button disabled={busy} onClick={()=>void decide(request.id,'reject')}>Decline</button></div>):<p>No incoming requests.</p>}
        {outgoing.length>0&&<><h3>Pending requests</h3>{outgoing.map(request=><div className="profile-request" key={request.id}><Link to={`/profile/${request.otherId}`}>{request.otherName??'Private student'}</Link><span>Pending</span><button disabled={busy} onClick={()=>void decide(request.id,'cancel')}>Cancel</button></div>)}</>}
      </>}
    </>}
  </section>;
}
