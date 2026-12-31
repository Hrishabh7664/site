import { useEffect, useState } from 'react';
import { friendApi, type FriendStatus } from '../../services/friendApi';
import { messageApi } from '../../services/messageApi';
import { useNavigate } from '../../lib/router';

export default function FriendControls({userId}:{userId:string}){
  const navigate=useNavigate();
  const [state,setState]=useState<FriendStatus|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  async function load(){try{setState(await friendApi.status(userId));}catch(cause){setError((cause as Error).message);}}
  useEffect(()=>{void load();},[userId]);
  async function act(action:()=>Promise<unknown>,message:string){setBusy(true);setError('');setNotice('');try{await action();setNotice(message);await load();window.dispatchEvent(new Event('friendship:changed'));}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  async function report(){const reason=window.prompt('Why are you reporting this student?');if(reason)await act(()=>friendApi.report(userId,reason),'Report submitted for review.');}
  return <div className="friend-controls" aria-label="Social connection">{!state?<span>Loading connection...</span>:<>
    {state.status==='none'&&<button disabled={busy} onClick={()=>void act(()=>friendApi.send(userId),'Friend request sent.')}>Add friend</button>}
    {state.status==='incoming'&&<><button disabled={busy} onClick={()=>void act(()=>friendApi.decide(state.requestId!,'accept'),'Friend request accepted.')}>Accept request</button><button disabled={busy} onClick={()=>void act(()=>friendApi.decide(state.requestId!,'reject'),'Request declined.')}>Decline</button></>}
    {state.status==='outgoing'&&<><span className="friend-pending">Request pending</span><button disabled={busy} onClick={()=>void act(()=>friendApi.decide(state.requestId!,'cancel'),'Request canceled.')}>Cancel request</button></>}
    {['none','incoming','outgoing','friends'].includes(state.status)&&<button disabled={busy} onClick={async()=>{setBusy(true);try{const conversation=await messageApi.direct(userId);navigate(`/personal/${conversation.id}`);}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}}>Message</button>}
    {state.status==='friends'&&<button disabled={busy} onClick={()=>void act(()=>friendApi.remove(userId),'Friend removed.')}>Remove friend</button>}
    {state.status==='blocked'?<button disabled={busy} onClick={()=>void act(()=>friendApi.unblock(userId),'Student unblocked.')}>Unblock</button>:state.status!=='unavailable'&&<button disabled={busy} onClick={()=>void act(()=>friendApi.block(userId),'Student blocked.')}>Block</button>}
    {state.status!=='unavailable'&&<button disabled={busy} onClick={()=>void report()}>Report</button>}
    {state.mutualCount>0&&<small>{state.mutualCount} mutual friend{state.mutualCount===1?'':'s'}</small>}
  </>}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}</div>;
}
