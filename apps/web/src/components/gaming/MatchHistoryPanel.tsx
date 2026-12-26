import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "../../services/api";
import type { MatchHistoryItem } from "../../services/types";

export default function MatchHistoryPanel({onClose}:{onClose:()=>void}){
  const [items,setItems]=useState<MatchHistoryItem[]>([]),[cursor,setCursor]=useState<string|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState("");
  const load=async(next?:string)=>{setLoading(true);setError("");try{const page=await api.matches(next);setItems(current=>next?[...current,...page.matches]:page.matches);setCursor(page.nextCursor);}catch(cause){setError((cause as Error).message);}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);
  return <div role="dialog" aria-modal="true" aria-label="Match history" style={{position:"fixed",inset:0,zIndex:1200,background:"#050b10e8",display:"grid",placeItems:"center",padding:16}}><section style={{background:"#142330",color:"#f3f9fc",width:"min(100%,700px)",maxHeight:"85vh",overflow:"auto",border:"1px solid #5a8292",borderRadius:12,padding:20}}><header style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><h2>MATCH HISTORY</h2><button onClick={onClose} aria-label="Close match history"><X size={18}/></button></header>
    {items.length===0&&!loading&&<p>No matches recorded yet.</p>}{items.map(match=><article key={match.id} style={{padding:"12px 0",borderTop:"1px solid #365060",display:"flex",justifyContent:"space-between",gap:12}}><div><strong>{match.gameId.toUpperCase()}</strong><div>{match.map} · {match.mode}</div><small>{new Date(match.startedAt).toLocaleString()}</small></div><div style={{textAlign:"right"}}><strong>{match.status==="completed"?match.winner?"WIN":`RANK ${match.rank}`:match.status.toUpperCase()}</strong><div>{match.status==="completed"?`${match.score} points`:""}</div></div></article>)}
    {error&&<p role="alert">{error}</p>}{cursor&&<button disabled={loading} onClick={()=>void load(cursor)}>{loading?"LOADING…":"LOAD MORE"}</button>}
  </section></div>;
}
