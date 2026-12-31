import { useEffect, useRef, useState, type FormEvent } from 'react';
import {ArrowLeft,Paperclip,Plus,X} from 'lucide-react';
import GroupComposer from './GroupComposer';
import './messagesLayout.css';
import { Link, useLocation, useNavigate } from '../../lib/router';
import { connectSocket } from '../../services/socket';
import { friendApi, type Friend } from '../../services/friendApi';
import { messageApi, type Conversation, type ConversationDetail, type Message } from '../../services/messageApi';
import { deleteStagedFile, loadPostFile, uploadPostFile } from '../../services/postApi';
import { profileApi } from '../../services/profileApi';
import { useLobbyStore } from '../../services/lobbyStore';
import FlairBadge from '../profile/FlairBadge';

function mergeMessages(current:Message[],incoming:Message[]){const merged=new Map([...current,...incoming].map(item=>[item.id,item]));return [...merged.values()].sort((a,b)=>a.createdAt.localeCompare(b.createdAt));}

function ConversationAvatar({name,url,assetId}:{name:string;url?:string|null;assetId?:string|null}){
  const [picture,setPicture]=useState('');
  useEffect(()=>{setPicture('');if(!assetId)return;let active=true;let blob='';void loadPostFile(assetId).then(result=>{blob=result;if(active)setPicture(result);else URL.revokeObjectURL(result);}).catch(()=>{});return()=>{active=false;if(blob)URL.revokeObjectURL(blob);};},[assetId]);
  return <span className="messages-avatar" aria-hidden="true">{url||picture?<img src={picture||url||undefined} alt=""/>:name.charAt(0).toUpperCase()}</span>;
}
function MessageAttachment({id,kind}:{id:string;kind:'image'|'attachment'}){
  const [url,setUrl]=useState(''),[error,setError]=useState('');
  useEffect(()=>{let active=true;let objectUrl='';loadPostFile(id).then(result=>{objectUrl=result;if(active)setUrl(result);else URL.revokeObjectURL(result);}).catch(cause=>{if(active)setError((cause as Error).message);});return()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl);};},[id]);
  if(error)return <span role="alert">{error}</span>;if(!url)return <span>Loading attachment...</span>;
  return kind==='image'?<img className="message-image" src={url} alt="Message attachment" loading="lazy"/>:<a href={url} download>Download attachment</a>;
}

export default function MessagesPage(){
  const location=useLocation(),navigate=useNavigate(),room=useLobbyStore(state=>state.room);
  const selected=location.pathname.startsWith('/personal/')?location.pathname.slice('/personal/'.length):null;
  const selectedRef=useRef(selected);selectedRef.current=selected;
  const [me,setMe]=useState(''),[conversations,setConversations]=useState<Conversation[]>([]),[friends,setFriends]=useState<Friend[]>([]),[detail,setDetail]=useState<ConversationDetail|null>(null),[messages,setMessages]=useState<Message[]>([]),[cursor,setCursor]=useState<string|null>(null),[online,setOnline]=useState<string[]>([]);
  const [loading,setLoading]=useState(true),[loadingMessages,setLoadingMessages]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [creatingGroup,setCreatingGroup]=useState(false),[replyTo,setReplyTo]=useState<Message|null>(null),[inviteId,setInviteId]=useState(''),[draft,setDraft]=useState(''),[file,setFile]=useState<File|null>(null),[typing,setTyping]=useState<string[]>([]);
  const [conversationQuery,setConversationQuery]=useState('');
  const [requested,setRequested]=useState<Conversation[]>([]);
  const [inbox,setInbox]=useState<'main'|'requests'>('main');
  const [requestRevision,reloadRequest]=useState(0);
  const typingTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  async function refreshInbox(){const [main,requests]=await Promise.all([messageApi.list(),messageApi.list('requests')]);setConversations(main.items);setRequested(requests.items);}
  async function refresh(){setLoading(true);setError('');try{const [own,people]=await Promise.all([profileApi.me(),friendApi.list(),refreshInbox()]);setMe(own.id);setFriends(people.items);}catch(cause){setError((cause as Error).message);}finally{setLoading(false);}}
  useEffect(()=>{void refresh();const socket=connectSocket();
    const onMessage=(message:Message)=>{if(message.conversationId===selectedRef.current){setMessages(old=>old.some(item=>item.id===message.id)?old:[...old,message]);void messageApi.read(message.conversationId).catch(()=>{}).finally(()=>void refreshInbox().catch(()=>{}));}else void refreshInbox().catch(()=>{});};
    const onTyping=({conversationId,userId,active}:{conversationId:string;userId:string;active:boolean})=>{if(conversationId===selectedRef.current)setTyping(old=>active?[...new Set([...old,userId])]:old.filter(id=>id!==userId));};
    const onPresence=({conversationId,userId,online:active}:{conversationId:string;userId:string;online:boolean})=>{if(conversationId===selectedRef.current)setOnline(old=>active?[...new Set([...old,userId])]:old.filter(id=>id!==userId));};
    const onRead=({conversationId,userId,readAt}:{conversationId:string;userId:string;readAt:string})=>{if(conversationId===selectedRef.current)setMessages(old=>old.map(message=>new Date(message.createdAt)<=new Date(readAt)&&message.senderId!==userId?{...message,readBy:[...message.readBy.filter(receipt=>receipt.userId!==userId),{userId,readAt}]}:message));};
    const onRemoved=({conversationId}:{conversationId:string})=>{if(conversationId===selectedRef.current)navigate('/personal');void refresh();};
    const onDecision=({conversationId,decision}:{conversationId:string;decision:string})=>{
      if(conversationId===selectedRef.current){
        if(decision==='declined')navigate('/personal');
        else {setInbox('main');reloadRequest(old=>old+1);}
      }
      void refreshInbox().catch(()=>{});
    };
    const onConnect=()=>{void refreshInbox().catch(()=>{});const id=selectedRef.current;if(!id)return;void messageApi.messages(id).then(page=>{if(selectedRef.current===id)setMessages(old=>mergeMessages(old,page.items));}).catch(()=>{});};
    socket.on('conversation:added',onConnect);socket.on('connect',onConnect);socket.on('message:new',onMessage);socket.on('message:typing',onTyping);socket.on('message:presence',onPresence);socket.on('message:read',onRead);socket.on('conversation:removed',onRemoved);socket.on('conversation:request-decision',onDecision);
    return()=>{socket.off('conversation:added',onConnect);socket.off('connect',onConnect);socket.off('message:new',onMessage);socket.off('message:typing',onTyping);socket.off('message:presence',onPresence);socket.off('message:read',onRead);socket.off('conversation:removed',onRemoved);socket.off('conversation:request-decision',onDecision);if(typingTimer.current)clearTimeout(typingTimer.current);};
  },[]);
  useEffect(()=>{if(!selected){setDetail(null);setMessages([]);return;}let active=true;setLoadingMessages(true);setMessages([]);setError('');setTyping([]);setFile(null);setDraft('');setReplyTo(null);
    const socket=connectSocket();
    Promise.all([messageApi.detail(selected),messageApi.messages(selected),messageApi.presence(selected)]).then(([conversation,page,presence])=>{
      if(!active)return;
      setDetail(conversation);setMessages(old=>mergeMessages(old,page.items));setCursor(page.nextCursor);setOnline(presence.onlineUserIds);
      if(conversation.requestDirection==='incoming')setInbox('requests');
      if(!conversation.requestStatus){
        socket.emit('conversation:subscribe',{conversationId:selected});
        void messageApi.read(selected).then(()=>{if(active)setConversations(old=>old.map(item=>item.id===selected?{...item,unreadCount:0}:item));}).catch(()=>{});
      }
    }).catch(cause=>{if(active){setError((cause as Error).message);setDetail(null);}}).finally(()=>{if(active)setLoadingMessages(false);});
    return()=>{active=false;socket.emit('conversation:unsubscribe',{conversationId:selected});};
  },[selected,requestRevision]);
  async function older(){if(!selected||!cursor)return;setBusy(true);try{const page=await messageApi.messages(selected,cursor);setMessages(old=>[...page.items.reverse(),...old]);setCursor(page.nextCursor);}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  async function send(event:FormEvent){event.preventDefault();if(!selected||!canCompose||!draft.trim()&&!file)return;setBusy(true);setError('');let staged:string|null=null;try{let input;if(file){const uploaded=await uploadPostFile(file);staged=uploaded.id;input={kind:uploaded.mimeType.startsWith('image/')?'image':'attachment',assetId:uploaded.id,body:draft.trim()||undefined} as const;}else input={kind:'text',body:draft.trim()} as const;
      const created=await messageApi.send(selected,{...input,replyToId:replyTo?.id});setMessages(old=>old.some(item=>item.id===created.id)?old:[...old,created]);setDraft('');setFile(null);setReplyTo(null);staged=null;await messageApi.read(selected);await refresh();
    }catch(cause){if(staged)await deleteStagedFile(staged).catch(()=>{});setError((cause as Error).message);}finally{setBusy(false);}}
  async function sendInvite(){if(!selected||!room)return;setBusy(true);try{const created=await messageApi.send(selected,{kind:'game_invite',roomCode:room.code,gameId:room.gameId});setMessages(old=>old.some(item=>item.id===created.id)?old:[...old,created]);setNotice('Game invitation sent.');}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  async function changeMute(){if(!selected)return;try{await messageApi.mute(selected,conversations.find(item=>item.id===selected)?.mutedUntil?0:1440);await refresh();}catch(cause){setError((cause as Error).message);}}
  async function invite(){if(!selected||!inviteId)return;setBusy(true);try{await messageApi.invite(selected,inviteId);setDetail(await messageApi.detail(selected));setNotice('Friend added to group.');}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  async function removeMember(id:string){if(!selected)return;setBusy(true);try{await messageApi.remove(selected,id);if(id===me){navigate('/personal');await refresh();}else setDetail(await messageApi.detail(selected));}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  async function promote(id:string){if(!selected)return;const current=detail?.members.find(member=>member.id===id);setBusy(true);try{await messageApi.role(selected,id,current?.role==='admin'?'member':'admin');setDetail(await messageApi.detail(selected));}catch(cause){setError((cause as Error).message);}finally{setBusy(false);}}
  async function report(id:string){const reason=window.prompt('Why are you reporting this message?');if(!reason)return;try{await messageApi.report(id,reason);setNotice('Report submitted for review.');}catch(cause){setError((cause as Error).message);}}
  async function blockDirect(){if(!detail?.otherId||!window.confirm('Block this student?'))return;try{await friendApi.block(detail.otherId);navigate('/personal');await refresh();}catch(cause){setError((cause as Error).message);}}
  async function decide(decision:'accept'|'decline'){
    if(!selected)return;
    setBusy(true);setError('');
    try{
      await messageApi.decideRequest(selected,decision);
      if(decision==='accept'){setInbox('main');reloadRequest(old=>old+1);}else navigate('/personal');
      await refreshInbox();
    }catch(cause){setError((cause as Error).message);}finally{setBusy(false);}
  }
  function typed(value:string){setDraft(value);if(!selected||detail?.requestStatus)return;const socket=connectSocket();socket.emit('message:typing',{conversationId:selected,active:true});if(typingTimer.current)clearTimeout(typingTimer.current);typingTimer.current=setTimeout(()=>socket.emit('message:typing',{conversationId:selected,active:false}),1500);}
  const selectedConversation=[...conversations,...requested].find(item=>item.id===selected);
  const visibleConversations=(inbox==='main'?conversations:requested).filter(item=>`${item.name??item.otherName??''} ${item.lastMessage??''}`.toLowerCase().includes(conversationQuery.trim().toLowerCase()));
  const canCompose=!detail?.requestStatus||(detail.requestDirection==='outgoing'&&messages.length===0&&!selectedConversation?.lastMessage);
  return <section className="page-wrap messages-page"><div className="page-heading"><div><h1>Messages</h1></div></div>
    {error&&<p role="alert" className="social-error">{error} <button onClick={()=>void refresh()}>Retry</button></p>}{notice&&<p role="status">{notice}</p>}
    {loading?<p>Loading conversations...</p>:<div className={`messages-layout ${selected?'has-selection':''}`}><aside className="messages-sidebar"><h2>Conversations</h2><div className="feed-tabs"><button type="button" className={inbox==='main'?'selected':''} onClick={()=>setInbox('main')}>Chats</button><button type="button" className={inbox==='requests'?'selected':''} onClick={()=>setInbox('requests')}>Message requests{requested.length>0&&` (${requested.length})`}</button></div><input className="messages-search" aria-label="Search conversations" value={conversationQuery} onChange={event=>setConversationQuery(event.target.value)} placeholder="Search conversations"/>{visibleConversations.length?visibleConversations.map(item=><Link className={item.id===selected?'selected':''} key={item.id} to={`/personal/${item.id}`}><ConversationAvatar name={item.name??item.otherName??'Student'} url={item.otherAvatarUrl} assetId={item.avatarAssetId}/><span className="messages-conversation-text"><strong>{item.name??item.otherName??'Private student'}</strong><small>{item.lastMessage??'Start the conversation'}</small></span><span className="message-list-status">{item.lastActivityAt&&<time dateTime={item.lastActivityAt}>{new Date(item.lastActivityAt).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</time>}{item.unreadCount>0&&<b aria-label={`${item.unreadCount} unread`}>{item.unreadCount}</b>}</span></Link>):<p>{conversationQuery?'No matching conversations.':(inbox==='requests'?'No message requests.':'No conversations yet.')}</p>}
      <button className="message-add-group" type="button" aria-label="Create group" onClick={()=>setCreatingGroup(true)}><Plus size={22}/></button></aside>
      <div className="messages-main">{!selected?<div className="messages-empty"><h2>Choose a conversation</h2><p>Find a student using search, or create a group.</p></div>:loadingMessages?<p>Loading messages...</p>:detail?<><div className="messages-head"><button className="messages-back" aria-label="Back to conversations" onClick={()=>navigate('/personal')}><ArrowLeft size={18}/></button><ConversationAvatar name={detail.name??selectedConversation?.otherName??'Student'} url={selectedConversation?.otherAvatarUrl} assetId={selectedConversation?.avatarAssetId}/><div className="messages-head-title"><h2>{selectedConversation?.name??selectedConversation?.otherName??'Private student'}</h2>{!detail.requestStatus&&<small>{online.filter(id=>id!==me).length} online</small>}</div>{detail.kind==='direct'&&detail.otherId&&<Link to={`/profile/${detail.otherId}`}>Profile</Link>}<button onClick={()=>void changeMute()}>{selectedConversation?.mutedUntil?'Unmute':'Mute'}</button>{detail.kind==='direct'&&<button onClick={()=>void blockDirect()}>Block</button>}</div>
        {detail.kind==='group'&&<div className="messages-members"><strong>Members</strong>{detail.members.map(member=><span key={member.id}>{member.visibleName??'Private student'} <FlairBadge flair={member.flair}/> {online.includes(member.id)?'●':''} {member.role==='admin'?'(admin)':''}{detail.role==='admin'&&member.id!==me&&<><button onClick={()=>void removeMember(member.id)}>Remove</button><button onClick={()=>void promote(member.id)}>{member.role==='admin'?'Remove admin role':'Make admin'}</button></>}{!detail.membershipManaged&&member.id===me&&<button onClick={()=>void removeMember(me)}>Leave</button>}</span>)}{detail.role==='admin'&&<div><select aria-label="Invite friend" value={inviteId} onChange={event=>setInviteId(event.target.value)}><option value="">Invite a friend</option>{friends.filter(friend=>!detail.members.some(member=>member.id===friend.id)).map(friend=><option key={friend.id} value={friend.id}>{friend.visibleName??'Private student'}</option>)}</select><button onClick={()=>void invite()} disabled={!inviteId||busy}>Invite</button></div>}</div>}
        {detail.requestDirection==='incoming'&&<div className="messages-members"><p>Accept this request to start a conversation.</p><button disabled={busy} onClick={()=>void decide('accept')}>Accept request</button><button disabled={busy} onClick={()=>void decide('decline')}>Decline request</button></div>}
        {detail.requestDirection==='outgoing'&&<p className="messages-typing">{canCompose?'Send one text message with your request.':'Message request sent. You can send more after they accept.'}</p>}
        <div className="messages-history">{cursor&&<button onClick={()=>void older()} disabled={busy}>Load older messages</button>}{messages.length?messages.map(message=><div className={`message-bubble ${message.senderId===me?'mine':''}`} key={message.id}><small>{message.senderId===me?'You':message.senderName??'Student'} <FlairBadge flair={message.senderFlair}/> · {new Date(message.createdAt).toLocaleString()}</small>{message.replyTo&&<blockquote>{message.replyTo.body??'Attachment'}</blockquote>}{message.body&&<p>{message.body}</p>}{message.assetId&&(message.kind==='image'||message.kind==='attachment')&&<MessageAttachment id={message.assetId} kind={message.kind}/>}{message.kind==='game_invite'&&<p>Game invitation: {message.gameId} · room {message.roomCode} <a href={`/gaming?room=${encodeURIComponent(message.roomCode??"")}`}>Join room</a></p>}<footer>{message.senderId===me&&message.readBy.length>0&&<span>Seen by {message.readBy.length}</span>}{!detail.requestStatus&&<button type="button" onClick={()=>setReplyTo(message)}>Reply</button>}{message.senderId!==me&&<button onClick={()=>void report(message.id)}>Report</button>}</footer></div>):<p>No messages yet. Say hello.</p>}</div>
        {typing.length>0&&<p className="messages-typing">Someone is typing...</p>}
        {canCompose&&<div className="message-composer-dock">{replyTo&&<div className="message-reply-draft"><span>Replying to {replyTo.senderName??'a message'} ? {replyTo.body?.slice(0,100)??'Attachment'}</span><button type="button" aria-label="Cancel reply" onClick={()=>setReplyTo(null)}><X size={16}/></button></div>}<form className="messages-compose" onSubmit={send}><input aria-label="Write a message" value={draft} onChange={event=>typed(event.target.value)} placeholder="Write a message" maxLength={detail.requestStatus?1000:4000}/>{!detail.requestStatus&&<label className="message-file-button"><Paperclip size={18}/><input aria-label="Attach a file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={event=>{setFile(event.target.files?.[0]??null);event.target.value='';}}/></label>}<button disabled={busy||!draft.trim()&&!file}>{detail.requestStatus?'Send request':'Send'}</button></form>{file&&<div className="message-reply-draft"><span>Attached: {file.name}</span><button type="button" aria-label="Remove attachment" onClick={()=>setFile(null)}><X size={16}/></button></div>}</div>}{room&&!detail.requestStatus&&<button onClick={()=>void sendInvite()} disabled={busy}>Invite to current game</button>}</>:<p>Conversation unavailable.</p>}</div></div>}
    {creatingGroup&&<GroupComposer me={me} people={friends} onClose={()=>setCreatingGroup(false)} onCreate={id=>{setCreatingGroup(false);setInbox('main');void refreshInbox().catch(()=>{});navigate(`/personal/${id}`);}}/>}
  </section>;
}
