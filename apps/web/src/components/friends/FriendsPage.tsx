import { useEffect, useState } from 'react';
import { Link } from '../../lib/router';
import ProfileSearch from '../profile/ProfileSearch';
import { friendApi, type Friend, type FriendRequest } from '../../services/friendApi';

export default function FriendsPage(){
  const [friends,setFriends]=useState<Friend[]>([]),[incoming,setIncoming]=useState<FriendRequest[]>([]),[outgoing,setOutgoing]=useState<FriendRequest[]>([]),[blocks,setBlocks]=useState<{userId:string;createdAt:string}[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function load(){setLoading(true);setError('');try{const [list,requests,blocked]=await Promise.all([friendApi.list(),friendApi.requests(),friendApi.blocks()]);setFriends(list.items);setIncoming(requests.incoming);setOutgoing(requests.outgoing);setBlocks(blocked.items);}catch(cause){setError((cause as Error).message);}finally{setLoading(false);}}
  useEffect(()=>{void load();},[]);
  async function action(work:()=>Promise<unknown>){setBusy(true);setError('');try{await work();await load();}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  return <section className="page-wrap friends-page"><div className="page-heading"><div><span className="eyebrow">YOUR PEOPLE</span><h1>Friends and requests</h1><p>Connect with students you know and choose who can reach you.</p></div></div><ProfileSearch/>
    {loading&&<p>Loading connections...</p>}{error&&<p role="alert">{error} <button onClick={()=>void load()}>Retry</button></p>}
    {!loading&&<><h2>Incoming requests</h2>{incoming.length?incoming.map(item=><div className="friend-row" key={item.id}><Link to={`/profile/${item.otherId}`}>{item.otherName??'Private student'}</Link><button disabled={busy} onClick={()=>void action(()=>friendApi.decide(item.id,'accept'))}>Accept</button><button disabled={busy} onClick={()=>void action(()=>friendApi.decide(item.id,'reject'))}>Decline</button></div>):<p>No incoming requests.</p>}
      <h2>Friends</h2>{friends.length?friends.map(item=><div className="friend-row" key={item.id}><Link to={`/profile/${item.id}`}>{item.visibleName??'Private student'}</Link><button disabled={busy} onClick={()=>void action(()=>friendApi.remove(item.id))}>Remove</button></div>):<p>No friends yet. Search for students to connect.</p>}
      <h2>Sent requests</h2>{outgoing.length?outgoing.map(item=><div className="friend-row" key={item.id}><Link to={`/profile/${item.otherId}`}>{item.otherName??'Private student'}</Link><button disabled={busy} onClick={()=>void action(()=>friendApi.decide(item.id,'cancel'))}>Cancel</button></div>):<p>No pending sent requests.</p>}
      <h2>Blocked students</h2>{blocks.length?blocks.map(item=><div className="friend-row" key={item.userId}><span>Student {item.userId.slice(0,8)}</span><button disabled={busy} onClick={()=>void action(()=>friendApi.unblock(item.userId))}>Unblock</button></div>):<p>No blocked students.</p>}</>}
  </section>;
}
