import { useState } from 'react';
import type { SavedTask, TasksKeeperPayload, TaskSendBack } from '../api.ts';
import { TASK_PART_LABEL, taskDayLabel, taskRows, taskWeekday, type TaskPerson, type TaskOccurrence } from '../tasks-client.ts';
import { TaskPersonMark, TaskPictureMark } from './TaskMarks.tsx';
import { KitPicture } from '../wall/kit/KitPicture.tsx';
import { creditWords } from '../../../shared/credits.ts';

/** `wall`: at the kitchen wall, whose typeface has no emoji, each face is the person's mark and name (TaskPersonMark), never
 *  the glyph; two people may share a first letter, so the name always stands beside it. The phone keeps the glyph. */
export function TaskFaces({people,user,busy,onPick,wall=false}:{people:TaskPerson[];user:string;busy:boolean;onPick:(id:string)=>void;wall?:boolean}) {
  return <div className={wall?'tasks-faces is-wall':'tasks-faces'} aria-label="Choose a person">{people.map(person=><button className="btn btn-quiet" key={person.id} aria-label={person.name} aria-pressed={person.id===user} title={person.name} disabled={busy} onClick={()=>onPick(person.id)}>{wall?<><TaskPersonMark id={person.id} name={person.name} size={48}/><span aria-hidden="true">{person.name}</span></>:person.glyph}</button>)}</div>;
}
/** What a task pays, beside its row in Settings › Tasks & credits: the coin and the number, or "no pay". */
export function PayChip({pays}:{pays:number|null}) {
  return pays?<span className="tasks-paychip" aria-label={`pays ${creditWords(pays)}`}><KitPicture place="root" name="koin" on="card" size={22}/><b>{pays}</b></span>:<span className="tasks-paychip is-none">no pay</span>;
}
function ParentTaskRow({row,today,busy,onEdit,onSendBack,onMark,wall,pays}:{row:ReturnType<typeof taskRows<TaskOccurrence>>[number];today:boolean;busy:boolean;onEdit:()=>void;onSendBack:(input:TaskSendBack,parts?:TaskOccurrence[])=>void;onMark?:(item:TaskOccurrence)=>void;wall:boolean;pays?:number|null}) {
  const item=row.parts[0];
  const tickable=today&&!!onMark&&row.parts.every(part=>typeof part.href!=='string');
  return <div className={`tasks-parent-entry${row.done?' is-done':''}`} data-task-id={row.id}>
    <div className="tasks-row">
      {tickable&&row.parts.length===1?<button type="button" className="btn btn-quiet tasks-check" disabled={busy} aria-label={`${item.done?'Untick':'Tick'} ${item.name} · ${TASK_PART_LABEL[item.part]}`} aria-pressed={item.done} onClick={()=>onMark(item)}><span className="tasks-box" data-tick={item.done?'':undefined} aria-hidden="true"/></button>:null}
      <span className="tasks-picture" aria-hidden="true"><TaskPictureMark picture={item.picture} name={item.name} size={44} fill/></span><button className="btn btn-quiet tasks-edit" disabled={busy} onClick={onEdit}><span className="tasks-name">{item.name}</span><span className="tasks-meta">{row.words} · {item.repeat}{item.habit?' · habit':''}{item.your_turn?' · your turn':''}</span></button>
      {pays!==undefined?<PayChip pays={pays}/>:null}{today&&row.done?<button className="btn btn-quiet tasks-small" disabled={busy} aria-label={`Send back ${item.name} · ${row.words}`} onClick={()=>onSendBack({task_id:item.id,part:item.part,day:item.day},row.parts)}>Send back</button>:<button className="btn btn-quiet tasks-chevron" aria-label={`Change ${item.name}`} disabled={busy} onClick={onEdit}>›</button>}
    </div>
    {tickable&&row.parts.length>1?<div className="tasks-chips">{row.parts.map(part=><button key={part.part} type="button" className={`btn btn-quiet tasks-step${part.done?' is-done':''}`} disabled={busy} aria-label={`${part.done?'Untick':'Tick'} ${part.name} · ${TASK_PART_LABEL[part.part]}`} aria-pressed={part.done} onClick={()=>onMark(part)}><span className="tasks-box" data-tick={part.done?'':undefined} aria-hidden="true"/><span>{TASK_PART_LABEL[part.part]}</span></button>)}</div>:null}
    {row.parts.some(part=>part.state==='sent_back')?<p className="tasks-note">{wall?'':'↩ '}Sent back{row.parts.find(part=>part.note)?.note?`: ${row.parts.find(part=>part.note)!.note}`:''}</p>:null}
  </div>;
}
export function TaskParent({payload,selectedDay,busy,onPick,onDay,onEdit,onAdd,onRecord,onSendBack,onPin,onRead,onMark,deskHead=false,wall=false,embedded=false,pays}:{embedded?:boolean;pays?:ReadonlyMap<string,number|null>;payload:TasksKeeperPayload;selectedDay:string;busy:boolean;onPick:(id:string)=>void;onDay:(day:string)=>void;onEdit:(saved:SavedTask)=>void;onAdd:()=>void;onRecord:()=>void;onSendBack:(input:TaskSendBack,parts?:TaskOccurrence[])=>void;onPin:(pin:string)=>Promise<void>;onRead:(read:boolean)=>void;onMark?:(item:TaskOccurrence)=>void;deskHead?:boolean;/** Drawn at the kitchen wall: faces are marks and names, never glyphs. */wall?:boolean}) {
  const [pin,setPin]=useState(''),[pinMessage,setPinMessage]=useState('');
  const person=payload.people.find(p=>p.id===payload.user_id)!,day=payload.week.find(d=>d.day===selectedDay)??payload.week[0];
  const selectedTasks=new Set(day.items.map(item=>item.id)),rows=taskRows(day.items,payload.today.current_part);
  const pinForm=<form className="tasks-field" onSubmit={async e=>{e.preventDefault();const value=pin;setPin('');setPinMessage('');try{await onPin(value);setPinMessage('PIN saved.');}catch(error){setPinMessage(error instanceof Error?error.message:'PIN could not be saved.');}}}><label className="tasks-field">{payload.pin_set?'Change':'Set'} {person.name}’s wall PIN<input type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4}" minLength={4} maxLength={4} required value={pin} onChange={e=>setPin(e.currentTarget.value.replace(/\D/g,''))}/></label><button className="btn btn-quiet" disabled={busy}>Save PIN</button><p role="status" className="tasks-meta">{pinMessage}</p></form>;
  const readToggle=<label className="tasks-toggle"><span>Read it out loud<small>For {person.name}’s list</small></span><input type="checkbox" disabled={busy} checked={payload.read_aloud} onChange={e=>onRead(e.currentTarget.checked)}/></label>;
  const week=<div className="tasks-week" aria-label="Week ahead">{payload.week.map(d=><button key={d.day} className="btn btn-quiet" aria-pressed={d.day===day.day} onClick={()=>onDay(d.day)}><span>{taskWeekday(d.day,true)}</span><b>{Number(d.day.slice(-2))}</b><small>{new Set(d.items.map(item=>item.id)).size} due</small></button>)}</div>;
  const dayRows=rows.map(row=><ParentTaskRow key={row.id} row={row} today={day.day===payload.today.day} busy={busy} onEdit={()=>onEdit(payload.tasks.find(task=>task.id===row.id)!)} onSendBack={onSendBack} onMark={onMark} wall={wall} pays={pays?pays.get(row.id)??null:undefined}/>);
  // Settings › Tasks & credits (approved mockup var/mockup-tasks-credits.html, screen b): the section draws the
  // person picker; this page adds, shows the week, every task with what it pays, and her wall settings in the open.
  if(embedded){
    const all=payload.tasks.filter(t=>!t.archived_at&&t.who.includes(person.id));
    const unassigned=payload.tasks.filter(t=>!t.archived_at&&!t.who.length);
    return <section className="tasks-phone tasks-embedded">
      <button className="btn tasks-main" onClick={onAdd} disabled={busy}>+ New task for {person.name}</button>
      {week}
      <section className="card"><h2 className="label">{taskDayLabel(day.day,true)} · tap a task to change it</h2>
        {dayRows}
        {!rows.length?<p className="tasks-meta">Nothing on this day.</p>:null}
      </section>
      <section className="card" aria-label={`All of ${person.name}’s tasks`}><h2 className="label">All of {person.name}’s tasks <em>{all.length}</em></h2>
        {all.map(t=><button key={t.id} className="btn btn-quiet tasks-future" disabled={busy} onClick={()=>onEdit(t)}><TaskPictureMark picture={t.picture} name={t.name} size={32}/> <span className="tasks-future-name">{t.name}</span>{pays?<PayChip pays={pays.get(t.id)??null}/>:null}<span className="tasks-chevron" aria-hidden="true">›</span></button>)}
        {!all.length?<p className="tasks-meta">No tasks yet. Add the first one above.</p>:null}
      </section>
      {unassigned.length?<section className="card" aria-label="Not given to anyone"><h2 className="label">Not given to anyone <em>{unassigned.length}</em></h2>
        {unassigned.map(t=><button key={t.id} className="btn btn-quiet tasks-future" disabled={busy} onClick={()=>onEdit(t)}><TaskPictureMark picture={t.picture} name={t.name} size={32}/> <span className="tasks-future-name">{t.name}</span><span className="tasks-meta">Give it to someone</span></button>)}
      </section>:null}
      <section className="card" aria-label={`${person.name} at the wall`}><h2 className="label">{person.name} at the wall</h2>{readToggle}{pinForm}</section>
      <button className="btn tasks-ground-button" onClick={onRecord} disabled={busy}>See {person.name}’s last two weeks</button>
    </section>;
  }
  return <section className="tasks-phone">
    {/* deskHead: the page's shared masthead carries "Tasks · the Keeper's desk" at desk width. */}
    <header className="tasks-bar"><h1 className={deskHead?'page-title touch-only':'page-title'}>Tasks</h1><span className={deskHead?'label touch-only':'label'}>Keeper</span></header><p className="tasks-sub">Who are you setting up?</p>
    <TaskFaces people={payload.people} user={payload.user_id} busy={busy} onPick={onPick} wall={wall}/>
    <div className="tasks-week" aria-label="Week ahead">{payload.week.map(d=><button key={d.day} className="btn btn-quiet" aria-pressed={d.day===day.day} onClick={()=>onDay(d.day)}><span>{taskWeekday(d.day,true)}</span><b>{Number(d.day.slice(-2))}</b><small>{new Set(d.items.map(item=>item.id)).size} due</small></button>)}</div>
    <section className="card"><h2 className="label">{person.name} · {taskDayLabel(day.day,true)} · tap a task to change it</h2>
      {rows.map(row=><ParentTaskRow key={row.id} row={row} today={day.day===payload.today.day} busy={busy} onEdit={()=>onEdit(payload.tasks.find(task=>task.id===row.id)!)} onSendBack={onSendBack} onMark={onMark} wall={wall}/>)}
      {!rows.length?<p className="tasks-meta">Nothing on this day.</p>:null}
    </section>
    <button className="btn tasks-main" onClick={onAdd} disabled={busy}>+ Add a task for {person.name}</button><button className="btn tasks-ground-button" onClick={onRecord} disabled={busy}>See the last two weeks</button>
    <details className="card"><summary className="label">Other tasks · people and wall settings</summary>
      {payload.tasks.filter(t=>!t.archived_at&&!selectedTasks.has(t.id)).map(t=><button key={t.id} className="btn btn-quiet tasks-future" disabled={busy} onClick={()=>onEdit(t)}><TaskPictureMark picture={t.picture} name={t.name} size={32}/> {t.name}<span className="tasks-meta">{!t.who.length?'Unassigned':'Change task or assignment'}</span></button>)}
      <label className="tasks-toggle"><span>Read it out loud<small>For {person.name}’s list</small></span><input type="checkbox" disabled={busy} checked={payload.read_aloud} onChange={e=>onRead(e.currentTarget.checked)}/></label>
      <form className="tasks-field" onSubmit={async e=>{e.preventDefault();const value=pin;setPin('');setPinMessage('');try{await onPin(value);setPinMessage('PIN saved.');}catch(error){setPinMessage(error instanceof Error?error.message:'PIN could not be saved.');}}}><label className="tasks-field">{payload.pin_set?'Change':'Set'} {person.name}’s wall PIN<input type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4}" minLength={4} maxLength={4} required value={pin} onChange={e=>setPin(e.currentTarget.value.replace(/\D/g,''))}/></label><button className="btn btn-quiet" disabled={busy}>Save PIN</button><p role="status" className="tasks-meta">{pinMessage}</p></form>
    </details>
  </section>;
}
