import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import './discussionThread.css';

type Props={
  title:string;
  submitLabel:string;
  field?:{label:string;initial?:string;minLength:number;maxLength:number};
  description?:string;
  onClose:()=>void;
  onSubmit:(text:string)=>Promise<unknown>;
};

export default function DiscussionDialog({title,submitLabel,field,description,onClose,onSubmit}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const heading=useId();
  const [text,setText]=useState(field?.initial??'');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{const element=dialog.current;element?.showModal();return()=>element?.close();},[]);
  async function submit(event:FormEvent){
    event.preventDefault();
    if(saving||(field&&text.trim().length<field.minLength))return;
    setSaving(true);setError('');
    try{await onSubmit(text.trim());onClose();}
    catch(cause){setError((cause as Error).message);}
    finally{setSaving(false);}
  }
  return <dialog ref={dialog} className="discussion-dialog" aria-labelledby={heading} onCancel={event=>{event.preventDefault();if(!saving)onClose();}}>
    <h2 id={heading}>{title}</h2>
    <form onSubmit={submit}>
      {description&&<p>{description}</p>}
      {field&&<label>{field.label}<textarea value={text} minLength={field.minLength} maxLength={field.maxLength} required onChange={event=>setText(event.target.value)}/></label>}
      {error&&<p role="alert">{error}</p>}
      <footer><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button disabled={saving||Boolean(field&&text.trim().length<field.minLength)}>{saving?'Saving...':submitLabel}</button></footer>
    </form>
  </dialog>;
}
