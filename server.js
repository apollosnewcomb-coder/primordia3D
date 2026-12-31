// Primordia's website: serves the game and passes messages between the people in a room.
// The world itself runs in the host's browser, so this needs very little computing power.
const http=require('http'),fs=require('fs'),path=require('path'),zlib=require('zlib'),{WebSocketServer}=require('ws'),loadGame=require('./headless');
const html='text/html; charset=utf-8',js='text/javascript; charset=utf-8';
const page={'/':['index.html',html],'/net.js':['net.js',js]};
// the 3D page is big, so it is squeezed down on the way out
const server=http.createServer((req,res)=>{
  const hit=page[req.url.split('?')[0].replace(/(.)\/$/,'$1')];
  if(!hit){res.writeHead(404);return res.end('Not found')}
  fs.readFile(path.join(__dirname,'public',hit[0]),(err,data)=>{
    if(err){res.writeHead(500);return res.end('Error')}
    const head={'Content-Type':hit[1],'Cache-Control':'no-cache'},small=/\bgzip\b/.test(req.headers['accept-encoding']||'');
    if(small)head['Content-Encoding']='gzip';
    res.writeHead(200,head);small?zlib.gzip(data,(e,z)=>res.end(z)):res.end(data);
  });
});
/* the public world: the server runs it, and it only moves while somebody is in it */
const PUBLIC=12,pub={everyone:new Map(),world:null,clock:null,last:0};
function openWorld(p){
  if(p.world)return true;
  try{const w=loadGame(path.join(__dirname,'public'));
    w.start(text=>{const i=text.indexOf('\n');send(p.everyone.get(+text.slice(0,i)),text.slice(i+1))});
    p.world=w;return true;
  }catch(e){console.error('The public world could not start:',e);return false}
}
const safely=fn=>{try{fn()}catch(e){console.error(e)}};
function run(p){
  if(p.everyone.size&&!p.clock){p.last=performance.now();p.clock=setInterval(()=>{const now=performance.now(),dt=Math.min(.15,(now-p.last)/1000);p.last=now;safely(()=>p.world.step(dt))},66)}
  if(!p.everyone.size&&p.clock){clearInterval(p.clock);p.clock=null}
}
const GUESTS=3,ROOMS=50,LETTERS='ABCDEFGHJKMNPQRSTUVWXYZ',rooms=new Map();
const wss=new WebSocketServer({server,maxPayload:4*1024*1024,
  // squeeze the messages down; the lightest setting is nearly free and saves most of the data
  perMessageDeflate:{zlibDeflateOptions:{level:1},threshold:1024}});
const send=(ws,m)=>{if(ws&&ws.readyState===1&&ws.bufferedAmount<8e6)ws.send(m)};
wss.on('connection',ws=>{
  let room=null,id=0,open=0;
  ws.alive=true;ws.on('pong',()=>ws.alive=true);ws.on('error',()=>{});
  ws.on('message',data=>{
    const text=data.toString();
    if(open){ // someone in the public world
      let m;try{m=JSON.parse(text)}catch{return}
      return safely(()=>pub.world.message(open,m));
    }
    if(!room){
      let m;try{m=JSON.parse(text)}catch{return}
      if(m.t==='host'){
        if(rooms.size>=ROOMS)return send(ws,'!'+JSON.stringify({t:'error',why:'The server is full. Try again later.'}));
        let code;do code=Array.from({length:4},()=>LETTERS[Math.random()*LETTERS.length|0]).join('');while(rooms.has(code));
        room={code,host:ws,guests:new Map()};rooms.set(code,room);send(ws,'!'+JSON.stringify({t:'room',code}));
      }else if(m.t==='join'&&String(m.code).toUpperCase()==='PUBLIC'){
        let n=1;while(pub.everyone.has(n))n++;
        if(n>PUBLIC||!openWorld(pub))return send(ws,'!'+JSON.stringify({t:'error',why:n>PUBLIC?'The public world is full.':'The public world is not available right now.'}));
        open=n;pub.everyone.set(n,ws);send(ws,'!'+JSON.stringify({t:'joined'}));run(pub);
      }else if(m.t==='join'){
        const r=rooms.get(String(m.code||'').toUpperCase());
        if(!r)return send(ws,'!'+JSON.stringify({t:'error',why:'No game has that code. Check it with your friend.'}));
        let n=1;while(r.guests.has(n))n++;
        if(n>GUESTS)return send(ws,'!'+JSON.stringify({t:'error',why:'That game is full.'}));
        room=r;id=n;r.guests.set(n,ws);send(ws,'!'+JSON.stringify({t:'joined'}));
      }
      return;
    }
    if(id===0){ // from the host: "guest number\nmessage"
      const i=text.indexOf('\n');if(i>0)send(room.guests.get(+text.slice(0,i)),text.slice(i+1));
    }else send(room.host,id+'\n'+text);
  });
  ws.on('close',()=>{
    if(open){pub.everyone.delete(open);safely(()=>pub.world.left(open));run(pub);return}
    if(!room)return;
    if(id===0){rooms.delete(room.code);for(const g of room.guests.values()){send(g,'!'+JSON.stringify({t:'error',why:'The host left, so the game ended.'}));g.close()}}
    else if(room.guests.get(id)===ws){room.guests.delete(id);send(room.host,'!'+JSON.stringify({t:'left',id}))}
  });
});
// hosting services drop quiet connections, and dead ones need clearing out
setInterval(()=>{for(const ws of wss.clients){if(!ws.alive){ws.terminate();continue}ws.alive=false;ws.ping()}},25000);
const port=process.env.PORT||3000;
server.listen(port,()=>console.log('Primordia 3D is running on port '+port));
