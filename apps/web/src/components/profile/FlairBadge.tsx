import './flair.css';

export default function FlairBadge({flair}:{flair:string|null|undefined}){
  if(!flair)return null;
  const style=flair==='Campus Head'?'campus-head':flair==='Guild Master'?'guild-master':flair==='Campus Elite'?'campus-elite':'standard';
  return <span className={`identity-flair ${style}`}>{flair}</span>;
}
