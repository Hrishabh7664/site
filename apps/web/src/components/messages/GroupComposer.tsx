import {useEffect,useRef,useState,type FormEvent} from 'react';
import {ImagePlus,Search,X} from 'lucide-react';
import {profileApi,type SearchProfile} from '../../services/profileApi';
import {messageApi} from '../../services/messageApi';
import {deleteStagedFile,uploadPostFile} from '../../services/postApi';

type Person={id:string;visibleName:string|null;avatarUrl:string|null};
export default function GroupComposer({me,people,onClose,onCreate}:{me:string;people:Person[];onClose:()=>void;onCreate:(id:string)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const [name,setName]=useState('');
  const [query,setQuery]=useState('');
  const [results,setResults]=useState<SearchProfile[]>([]);
  const [chosen,setChosen]=useState<Person[]>([]);
  const [image,setImage]=useState<File|null>(null);
  const [busy,setBusy]=useState(false);
  const [searching,setSearching]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{const element=dialog.current;element?.showModal();return()=>element?.close();},[]);
  useEffect(()=>{
    if(query.trim().length<2){setResults([]);setSearching(false);return;}
    const controller=new AbortController();
    setSearching(true);
    const timer=setTimeout(()=>{
      void profileApi.search(query.trim(),controller.signal).then(result=>{
        if(!controller.signal.aborted)setResults(result.items);
      }).catch(cause=>{if(!controller.signal.aborted)setError((cause as Error).message);})
        .finally(()=>{if(!controller.signal.aborted)setSearching(false);});
    },180);
    return()=>{clearTimeout(timer);controller.abort();};
  },[query]);
  async function submit(event:FormEvent){
    event.preventDefault();if(busy||name.trim().length<2||!chosen.length)return;
    setBusy(true);setError('');
    let staged:string|undefined;
    try{
      if(image)staged=(await uploadPostFile(image)).id;
      const group=await messageApi.group(name.trim(),chosen.map(person=>person.id),staged);
      onCreate(group.id);
    }catch(cause){if(staged)await deleteStagedFile(staged).catch(()=>{});setError((cause as Error).message);}
    finally{setBusy(false);}
  }
  const candidates=(query.trim().length>=2?results:people).filter(person=>person.id!==me&&!chosen.some(item=>item.id===person.id));
  return <dialog className="message-group-dialog" ref={dialog} aria-labelledby="new-group-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <header><h2 id="new-group-title">New group</h2><button type="button" aria-label="Close" disabled={busy} onClick={onClose}><X size={18}/></button></header>
    <form onSubmit={submit}>
      <label>Group name<input required minLength={2} maxLength={80} value={name} onChange={event=>setName(event.target.value)}/></label>
      <label className="group-upload"><ImagePlus size={18}/> {image?.name??'Add group picture'}<input aria-label="Group picture" type="file" accept="image/png,image/jpeg,image/webp" onChange={event=>{const file=event.target.files?.[0];if(file&&file.size>5242880){setError('Choose a picture up to 5 MB.');return;}setError('');setImage(file??null);}}/></label>
      {chosen.length>0&&<ul className="group-chips" aria-label="Selected members">{chosen.map(person=><li key={person.id}>
        {person.avatarUrl&&<img src={person.avatarUrl} alt=""/>}{person.visibleName??'Student'}
        <button type="button" aria-label={'Remove '+(person.visibleName??'student')} onClick={()=>setChosen(old=>old.filter(member=>member.id!==person.id))}><X size={14}/></button>
      </li>)}</ul>}
      <div className="group-search"><Search size={17}/><input aria-label="Find group members" placeholder="Search students" value={query} onChange={event=>setQuery(event.target.value)}/></div>
      <div className="group-results">{searching?<p role="status">Searching...</p>:candidates.length?candidates.map(person=><button type="button" key={person.id} disabled={chosen.length>=24} onClick={()=>setChosen(old=>[...old,person])}>
        {person.avatarUrl&&<img src={person.avatarUrl} alt=""/>}{person.visibleName??'Student'}
      </button>):<p>{query.trim().length>=2?'No matching students.':'Search by name to add students.'}</p>}</div>
      {error&&<p role="alert">{error}</p>}
      <button className="primary-button compact" disabled={busy||name.trim().length<2||chosen.length===0}>{busy?'Creating group...':'Create group'}</button>
    </form>
  </dialog>;
}
