import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStore } from '../store.js';
import { createApp } from '../server.js';

const future = () => new Date(Math.ceil((Date.now()+86400000)/3600000)*3600000).toISOString();
const account=(name,role)=>({name,email:name.toLowerCase()+'@example.test',password:'fictional-pass-123',role,subject:'Python'});
test('password validation, login, session expiry on logout and public profiles',()=>{
  const s=createStore(':memory:');
  try{
    assert.throws(()=>s.register({...account('A','student'),password:'short'}),/password/);
    const u=s.register(account('Alice','student'));
    assert.equal(u.email,undefined);assert.equal(u.password,undefined);
    assert.throws(()=>s.register(account('Alice','student')),/registered/);
    assert.throws(()=>s.login('alice@example.test','wrong'),/credentials/);
    const login=s.login('alice@example.test','fictional-pass-123');
    assert.equal(s.session(login.token).id,u.id);s.logout(login.token);assert.equal(s.session(login.token),null);
  }finally{s.close();}
});
test('tutor search, booking conflict, ownership and status transitions',()=>{
  const s=createStore(':memory:');
  try{
    const student=s.register(account('Alice','student')), tutor=s.register(account('Bob','tutor')), other=s.register(account('Charlie','student'));
    s.profile(tutor,{name:'Bob',subject:'Python',bio:'Learn by building'});
    assert.equal(s.tutors('Python')[0].bio,'Learn by building');
    assert.equal(s.tutors('Math').length,0);
    const payload={tutorId:tutor.id,subject:'Loops',startsAt:future()};
    const row=s.book(student,payload);
    assert.throws(()=>s.book(other,{...payload,startsAt:new Date(Date.parse(payload.startsAt)+1800000).toISOString()}),/already booked/);
    assert.throws(()=>s.transition(student,row.id,'confirmed'),/not allowed/);
    assert.throws(()=>s.messages(other,row.id),/not found/);
    assert.equal(s.transition(tutor,row.id,'confirmed').status,'confirmed');
    assert.throws(()=>s.transition(tutor,row.id,'completed'),/not allowed/);
    assert.equal(s.message(student,row.id,'Can we cover arrays?')[0].author,'Alice');
    assert.equal(s.messages(tutor,row.id)[0].body,'Can we cover arrays?');
    assert.equal(s.transition(student,row.id,'cancelled').status,'cancelled');
    assert.equal(s.book(other,payload).status,'pending');
  }finally{s.close();}
});
test('SQLite persists records across restarts',()=>{
  const dir=mkdtempSync(join(tmpdir(),'tutor-')), db=join(dir,'app.sqlite');
  try{const s=createStore(db);s.register(account('Bob','tutor'));s.close();const reopened=createStore(db);assert.equal(reopened.tutors()[0].name,'Bob');reopened.close();}
  finally{rmSync(dir,{recursive:true,force:true});}
});
test('HTTP API supports registration, login, profile, booking, messaging and logout',async()=>{
  const server=createApp({filename:':memory:'});server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  async function req(path,method='GET',body,cookie) {
    const r=await fetch(base+path,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  }
  try{
    const page=await fetch(base);assert.equal(page.status,200);assert.match(await page.text(),/Tutor App/);
    assert.equal((await req('/api/me')).status,401);
    assert.equal((await req('/api/register','POST',account('Alice','student'))).status,201);
    const tutor=(await req('/api/register','POST',account('Bob','tutor'))).body;
    const studentSession=(await req('/api/login','POST',account('Alice','student'))).cookie;
    const tutorSession=(await req('/api/login','POST',account('Bob','tutor'))).cookie;
    assert.ok(studentSession); assert.ok(tutorSession);
    assert.equal((await req('/api/me','PATCH',{name:'Alice A',bio:'Learning'},studentSession)).body.name,'Alice A');
    const booking=await req('/api/bookings','POST',{tutorId:tutor.id,subject:'Arrays',startsAt:future()},studentSession);
    assert.equal(booking.status,201);
    const path='/api/bookings/'+booking.body.id;
    assert.equal((await req(path,'PATCH',{status:'confirmed'},studentSession)).status,409);
    assert.equal((await req(path,'PATCH',{status:'confirmed'},tutorSession)).body.status,'confirmed');
    assert.equal((await req(path+'/messages','POST',{body:'Hello'},studentSession)).status,201);
    assert.equal((await req(path+'/messages','GET',undefined,tutorSession)).body[0].body,'Hello');
    assert.equal((await req('/api/logout','POST',{},studentSession)).status,200);
    assert.equal((await req('/api/me','GET',undefined,studentSession)).status,401);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
