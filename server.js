import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStore, AppError } from './store.js';

const root = dirname(fileURLToPath(import.meta.url));
const assets = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/style.css',['style.css','text/css']]]);
function json(res,status,value) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(value));
}
async function readJson(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw new AppError(415,'Use application/json.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    chunks.push(chunk);
    size += chunk.length;
    if (size>16384) throw new AppError(413,'Request too large.');
  }
  try { const data=JSON.parse(Buffer.concat(chunks).toString('utf8')); if(!data || typeof data!=='object' || Array.isArray(data)) throw Error(); return data; }
  catch { throw new AppError(400,'Invalid JSON body.'); }
}
export function createApp({filename=resolve(root,'data/tutor.sqlite'),secureCookies=false}={}) {
  if(filename!==':memory:') mkdirSync(dirname(filename),{recursive:true});
  const store=createStore(filename);
  const cookie = (token, maxAge) => 'session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+(secureCookies?'; Secure':'');
  const server=createServer(async (req,res) => {
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('Referrer-Policy','no-referrer');
    try {
      const url=new URL(req.url,'http://localhost');
      const path=url.pathname, method=req.method;
      if(method==='GET' && assets.has(path)) {
        const [file,type]=assets.get(path);
        res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});
        return res.end(readFileSync(resolve(root,'public',file)));
      }
      const token=req.headers.cookie?.match(/(?:^|;\s*)session=([a-f0-9]{64})(?:;|$)/)?.[1];
      const actor=store.session(token);
      let body;
      if(method==='POST' || method==='PATCH') body=await readJson(req);
      if(path==='/api/register' && method==='POST') return json(res,201,store.register(body));
      if(path==='/api/login' && method==='POST') {
        const login=store.login(body.email,body.password);
        res.setHeader('Set-Cookie',cookie(login.token,86400));
        return json(res,200,login.user);
      }
      if(path==='/api/logout' && method==='POST') {
        store.logout(token); res.setHeader('Set-Cookie',cookie('',0)); return json(res,200,{ok:true});
      }
      if(!actor) throw new AppError(401,'Please sign in.');
      if(path==='/api/me' && method==='GET') return json(res,200,actor);
      if(path==='/api/me' && method==='PATCH') return json(res,200,store.profile(actor,body));
      if(path==='/api/tutors' && method==='GET') return json(res,200,store.tutors(url.searchParams.get('q')||''));
      if(path==='/api/bookings' && method==='GET') return json(res,200,store.listBookings(actor));
      if(path==='/api/bookings' && method==='POST') return json(res,201,store.book(actor,body));
      const match=path.match(/^\/api\/bookings\/(\d+)(\/messages)?$/);
      if(match) {
        const id=Number(match[1]);
        if(!match[2] && method==='PATCH') return json(res,200,store.transition(actor,id,body.status));
        if(match[2] && method==='GET') return json(res,200,store.messages(actor,id));
        if(match[2] && method==='POST') return json(res,201,store.message(actor,id,body.body));
      }
      throw new AppError(404,'Not found.');
    } catch(error) {
      if(!(error instanceof AppError)) console.error(error);
      if(!res.headersSent) json(res,error.status||500,{error:error instanceof AppError?error.message:'Unexpected server error.'});
    }
  });
  server.on('close',()=>store.close());
  return server;
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const port=Number(process.env.PORT||3000);
  createApp({filename:process.env.TUTOR_DB||undefined,secureCookies:process.env.SECURE_COOKIES==='true'}).listen(port,'127.0.0.1',()=>console.log('Tutor App: http://127.0.0.1:'+port));
}
