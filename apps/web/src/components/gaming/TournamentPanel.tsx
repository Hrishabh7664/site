import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { request } from '../../services/api';
import { messageApi, type Conversation } from '../../services/messageApi';
import type { Game } from '../../services/types';
import './gamingRankings.css';

type Tournament = {
  id: string; title: string; gameId: string; startsAt: string; registrationDeadline: string;
  status: string; scope: string; teamSize: number; registered: boolean; canManage: boolean;
  rules: { maxEntrants: number; notes?: string };
};
type Detail = Tournament & { participants: number; teams: number; teamInvitations: { id: string; name: string }[] };
type Person = { id: string; visibleName: string | null };

const scopeLabels: Record<string,string> = {college:'Entire college',branch:'Branch',group:'Friend group',private:'Private'};
const post = (path: string, body: unknown, method = 'POST') =>
  request<{ id?: string; ok?: boolean }>(path, { method, body: JSON.stringify(body) });

export default function TournamentPanel({ games, initialId, onClose }: { games: Game[]; initialId: string | null; onClose: () => void }) {
  const dialog=useRef<HTMLDialogElement>(null);
  const [selected,setSelected]=useState(initialId);
  const [items,setItems]=useState<Tournament[] | null>(null);
  const [detail,setDetail]=useState<Detail | null>(null);
  const [version,setVersion]=useState(0);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [creating,setCreating]=useState(false);
  const [scope,setScope]=useState('private');
  const [confirmCancel,setConfirmCancel]=useState(false);
  const [friends,setFriends]=useState<Person[]>([]);
  const [groups,setGroups]=useState<Conversation[]>([]);

  useEffect(()=>{
    const element=dialog.current;
    if(!element)return;
    element.showModal();
    return ()=>{element.close();};
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    const source=selected?'/tournaments/'+encodeURIComponent(selected):'/tournaments';
    setError('');
    if(selected) setDetail(null);
    else setItems(null);
    void request<Detail|{items:Tournament[]}>(source,{signal:controller.signal}).then(response=>{
      if(controller.signal.aborted)return;
      if('items' in response)setItems(response.items);
      else setDetail(response);
    }).catch(cause=>{if(!controller.signal.aborted)setError((cause as Error).message);});
    return ()=>controller.abort();
  },[selected,version]);
  useEffect(()=>{
    let active=true;
    void Promise.all([request<{items:Person[]}>('/friends'),messageApi.list()]).then(([friends,conversations])=>{
      if(!active)return;
      setFriends(friends.items.filter(person=>person.visibleName));
      setGroups(conversations.items.filter(item=>item.kind==='group'&&item.role==='admin'));
    }).catch(()=>{ /* The organizer can still see existing tournaments. */ });
    return ()=>{active=false;};
  },[]);

  async function act(path: string, payload: unknown, method?: string) {
    setBusy(true);
    setError('');
    try {
      const result=await post(path,payload,method);
      if(path==='/tournaments'&&result.id){setSelected(result.id);setCreating(false);}
      setConfirmCancel(false);
      setVersion(value=>value+1);
    }catch(cause){setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  function schedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields=new FormData(event.currentTarget);
    const startsAt=new Date(String(fields.get('startsAt')));
    const deadline=String(fields.get('deadline'));
    void act('/tournaments',{
      title:fields.get('title'),gameId:fields.get('gameId'),scope,startsAt:startsAt.toISOString(),
      ...(deadline?{registrationDeadline:new Date(deadline).toISOString()}:{}),
      teamSize:Number(fields.get('teamSize')),
      ...(scope==='group'?{conversationId:fields.get('conversationId')}:{inviteeIds:fields.getAll('invitees')}),
      rules:{maxEntrants:Number(fields.get('maxEntrants')),format:'single_elimination',notes:fields.get('notes')},
    });
  }
  const gameName=(id:string)=>games.find(game=>game.id===id)?.name??id;

  return <dialog className="guild-rankings guild-tournaments" ref={dialog} aria-labelledby="guild-tournaments-title"
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header><h2 id="guild-tournaments-title">Tournaments</h2>
      <button type="button" onClick={onClose} aria-label="Close tournaments"><X size={20}/></button>
    </header>
    {error&&<p role="alert">{error}</p>}
    {selected&&<button type="button" onClick={()=>{setSelected(null);setConfirmCancel(false);}}>All tournaments</button>}
    {!selected&&!creating&&<button type="button" onClick={()=>setCreating(true)}>Organize tournament</button>}
    {creating&&!selected&&<form className="guild-rankings-filters" onSubmit={schedule}>
      <label>Title<input name="title" required minLength={3} maxLength={120}/></label>
      <label>Game<select name="gameId">{games.filter(game=>game.status==='active').map(game=><option key={game.id} value={game.id}>{game.name}</option>)}</select></label>
      <label>Audience<select value={scope} onChange={event=>setScope(event.target.value)}><option value="private">Private</option>
        {groups.length>0&&<option value="group">Friend group</option>}</select></label>
      {scope==='group'?<label>Your group<select name="conversationId" required>{groups.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}</select></label>
        : <label>Invite friends<select name="invitees" multiple>{friends.map(friend=><option key={friend.id} value={friend.id}>{friend.visibleName}</option>)}</select></label>}
      <label>Starts at<input type="datetime-local" required name="startsAt"/></label>
      <label>Registration deadline<input type="datetime-local" name="deadline"/></label>
      <label>Players per entry<select name="teamSize">{[1,2,3,4].map(size=><option key={size}>{size}</option>)}</select></label>
      <label>Entry limit<input type="number" name="maxEntrants" min={2} max={128} required defaultValue={8}/></label>
      <label>Rules<textarea name="notes" maxLength={2000}/></label>
      <button type="submit" disabled={busy}>Open registration</button>
      <button type="button" onClick={()=>setCreating(false)}>Back</button>
    </form>}
    {!selected&&!creating&&(items?(items.length?<ul className="guild-tournament-list">{items.map(item=><li key={item.id}>
      <button type="button" onClick={()=>setSelected(item.id)}>{item.title}</button>
      <span>{gameName(item.gameId)} · {scopeLabels[item.scope]} · {item.status}</span>
    </li>)}</ul>:<p>No eligible tournaments yet.</p>):!error&&<p role="status">Loading tournaments…</p>)}
    {selected&&(detail?<section>
      <h3>{detail.title}</h3>
      <p>{gameName(detail.gameId)} · {scopeLabels[detail.scope]} · {detail.status}</p>
      <p>Starts {new Date(detail.startsAt).toLocaleString()} · Registration closes {new Date(detail.registrationDeadline).toLocaleString()}</p>
      <p>{detail.participants} registered {detail.participants===1?'player':'players'}{detail.teamSize>1&&` · ${detail.teams} of ${detail.rules.maxEntrants} teams · ${detail.teamSize} players per team`}</p>
      {detail.rules.notes&&<p>{detail.rules.notes}</p>}
      {detail.registered&&<p role="status">You are registered.</p>}
      {detail.status==='open'&&Date.parse(detail.registrationDeadline)>Date.now()&&!detail.registered&&
        (detail.teamSize===1?<button type="button" disabled={busy} onClick={()=>void act(`/tournaments/${detail.id}/join`,{})}>Register</button>:<>
          {detail.teamInvitations.map(invite=><button key={invite.id} type="button" disabled={busy} onClick={()=>
            void act(`/tournaments/${detail.id}/join`,{teamId:invite.id})}>Join {invite.name}</button>)}
          <form className="guild-rankings-filters" onSubmit={event=>{
            event.preventDefault();
            const fields=new FormData(event.currentTarget);
            void act(`/tournaments/${detail.id}/teams`,{name:fields.get('name'),memberIds:fields.getAll('members')});
          }}>
            <label>Team name<input name="name" required minLength={2} maxLength={40}/></label>
            <label>Invite {detail.teamSize-1} teammates<select name="members" required multiple>
              {friends.map(friend=><option key={friend.id} value={friend.id}>{friend.visibleName}</option>)}
            </select></label>
            <button type="submit" disabled={busy}>Register team</button>
          </form>
        </>)}
      {detail.canManage&&['private','group'].includes(detail.scope)&&['scheduled','open'].includes(detail.status)&&
        (confirmCancel?<p>Cancel this tournament? <button type="button" disabled={busy} onClick={()=>
          void act(`/tournaments/${detail.id}`,{status:'cancelled'},'PATCH')}>Confirm cancellation</button>
          <button type="button" onClick={()=>setConfirmCancel(false)}>Keep tournament</button></p>
          :<button type="button" onClick={()=>setConfirmCancel(true)}>Cancel tournament</button>)}
    </section>:!error&&<p role="status">Loading tournament…</p>)}
  </dialog>;
}
