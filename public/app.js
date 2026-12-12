const $=id=>document.getElementById(id);
let actor=null, selectedBooking=null;
function el(tag,text,cls) { const node=document.createElement(tag); if(text!==undefined) node.textContent=text; if(cls) node.className=cls; return node; }
function action(label,fn) { const b=el('button',label,'outline'); b.type='button'; b.onclick=()=>run(fn); return b; }
function notice(message,error=false) { $('notice').textContent=message; $('notice').className=message?(error?'error':'success'):''; }
async function run(fn) { notice(''); try { await fn(); } catch(e){ notice(e.message,true); } }
async function api(path,method='GET',body) {
  const response=await fetch('/api'+path,{method,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  const data=await response.json(); if(!response.ok) throw Error(data.error||'Request failed.'); return data;
}
const values=form=>Object.fromEntries(new FormData(form));
function submit(id,fn) { $(id).addEventListener('submit',event=>{event.preventDefault();run(()=>fn(values(event.currentTarget),$(id)));}); }
function authView() {
  $('auth').hidden=!!actor; $('dashboard').hidden=!actor; $('logout').hidden=!actor;
  if(!actor){ $('conversation').hidden=true; selectedBooking=null; return; }
  $('welcome').textContent='Hello, '+actor.name; $('role').textContent=actor.role.toUpperCase()+' DASHBOARD';
  $('directory').hidden=actor.role!=='student'; $('booking').hidden=true;
  $('profile-subject').hidden=actor.role!=='tutor';
  for(const key of ['name','subject','bio']) $('profile').elements[key].value=actor[key]||'';
}
async function showTutors(query='') {
  const rows=await api('/tutors?q='+encodeURIComponent(query)); const box=$('tutors'); box.replaceChildren();
  if(!rows.length)box.append(el('p','No tutors found. Try another search or create a tutor account.','muted'));
  for(const tutor of rows) {
    const item=el('article',undefined,'item');
    item.append(el('h3',tutor.name),el('p',tutor.subject),el('p',tutor.bio||'No biography yet.','muted'),
      action('Request lesson',()=>{ const f=$('booking'); f.hidden=false; $('booking-title').textContent='Book '+tutor.name; f.elements.tutorId.value=tutor.id; f.elements.subject.value=tutor.subject; f.elements.startsAt.focus(); }));
    box.append(item);
  }
}
async function showLessons() {
  const items=await api('/bookings'); const box=$('lessons'); box.replaceChildren();
  for(const status of ['pending','confirmed','completed']) $(status).textContent=items.filter(row=>row.status===status).length;
  if(!items.length)box.append(el('p','No lessons yet.','muted'));
  for(const row of items){
    const item=el('article',undefined,'item'), actions=el('div',undefined,'actions');
    item.append(el('span',row.status,'status'),el('h3',row.subject),el('p','With '+(actor.role==='student'?row.tutor_name:row.student_name)),el('p',new Date(row.starts_at).toLocaleString()));
    let statuses=[];
    if(row.status==='pending') statuses=actor.role==='tutor'?(Date.parse(row.starts_at)>Date.now()?['confirmed','declined','cancelled']:['declined','cancelled']):['cancelled'];
    if(row.status==='confirmed') statuses=actor.role==='tutor'&&Date.parse(row.starts_at)+3600000<=Date.now()?['completed','cancelled']:['cancelled'];
    for(const status of statuses) actions.append(action({confirmed:'Confirm',declined:'Decline',cancelled:'Cancel',completed:'Complete'}[status],async()=>{await api('/bookings/'+row.id,'PATCH',{status});await showLessons();}));
    actions.append(action('Messages',async()=>{selectedBooking=row.id;$('chat-title').textContent='Messages · '+row.subject;$('conversation').hidden=false;await showMessages();}));
    item.append(actions);box.append(item);
  }
}
async function showMessages() {
  if(selectedBooking===null)return;
  const data=await api('/bookings/'+selectedBooking+'/messages');const box=$('messages');box.replaceChildren();
  if(!data.length)box.append(el('p','No messages yet.','muted'));
  for(const m of data){const item=el('article',undefined,'item');item.append(el('strong',m.author),el('p',m.body),el('small',m.created_at+' UTC'));box.append(item);}
}
async function refresh(){await showLessons();if(actor.role==='student')await showTutors($('search').elements.q.value);await showMessages();}
$('register').elements.role.onchange=()=>{$('subject-wrap').hidden=$('register').elements.role.value!=='tutor';$('register').elements.subject.required=!$('subject-wrap').hidden;};
submit('register',async(data,form)=>{await api('/register','POST',data);$('login').elements.email.value=data.email;form.reset();$('register').elements.role.onchange();notice('Account created. Sign in to continue.');});
submit('login',async(data,form)=>{actor=await api('/login','POST',data);form.reset();authView();await refresh();});
submit('profile',async data=>{actor=await api('/me','PATCH',data);authView();await refresh();notice('Profile saved.');});
submit('search',async data=>showTutors(data.q));
submit('booking',async(data,form)=>{const date=new Date(data.startsAt);if(!Number.isFinite(date.getTime()))throw Error('Choose a valid date.');data.startsAt=date.toISOString();await api('/bookings','POST',data);form.reset();await showLessons();form.hidden=true;notice('Lesson requested.');});
submit('message',async(data,form)=>{await api('/bookings/'+selectedBooking+'/messages','POST',data);form.reset();await showMessages();});
$('close-chat').onclick=()=>{$('conversation').hidden=true;selectedBooking=null;};
$('refresh').onclick=()=>run(refresh);
$('logout').onclick=()=>run(async()=>{await api('/logout','POST',{});actor=null;authView();});
try{actor=await api('/me');authView();await run(refresh);}catch{authView();}
