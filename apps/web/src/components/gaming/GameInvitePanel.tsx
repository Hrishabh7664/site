import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { friendApi, type Friend } from "../../services/friendApi";
import { messageApi, type Conversation } from "../../services/messageApi";
import type { Room } from "../../services/types";

export default function GameInvitePanel({room,onClose}:{room:Room;onClose:()=>void}){
  const dialogRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const [friends,setFriends]=useState<Friend[]>([]),[groups,setGroups]=useState<Conversation[]>([]),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
  useEffect(()=>{void Promise.all([friendApi.list(),messageApi.list()]).then(([friendList,conversationList])=>{setFriends(friendList.items);setGroups(conversationList.items.filter(item=>item.kind==='group'));}).catch(error=>setNotice((error as Error).message));},[]);
  const send=async(target:{friendId?:string;groupId?:string})=>{setBusy(true);setNotice("");try{const conversationId=target.groupId??(await messageApi.direct(target.friendId!)).id;await messageApi.send(conversationId,{kind:'game_invite',roomCode:room.code,gameId:room.gameId});setNotice('Invitation sent.');}catch(error){setNotice((error as Error).message);}finally{setBusy(false);}};
  return <dialog ref={dialogRef} className="room-invite-dialog" aria-label="Invite players" onCancel={event=>{event.preventDefault();onClose();}}><header style={{display:"flex",justifyContent:"space-between"}}><h2>INVITE TO {room.code}</h2><button onClick={onClose} aria-label="Close invitations"><X size={18}/></button></header><p>Friends and group members receive the room code in their messages.</p><h3>FRIENDS</h3>{friends.length?friends.map(friend=><div key={friend.id} style={{display:"flex",justifyContent:"space-between",padding:"8px 0"}}><span>{friend.visibleName??"Student"}</span><button disabled={busy} onClick={()=>void send({friendId:friend.id})}>INVITE</button></div>):<p>No friends available.</p>}<h3>GROUPS</h3>{groups.length?groups.map(group=><div key={group.id} style={{display:"flex",justifyContent:"space-between",padding:"8px 0"}}><span>{group.name??"Group"}</span><button disabled={busy} onClick={()=>void send({groupId:group.id})}>INVITE GROUP</button></div>):<p>No groups available.</p>}{notice&&<p role="status">{notice}</p>}</dialog>;
}
