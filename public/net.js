/* Playing together in 3D. The host's browser runs the world. Friends send what they press and get back
   what is around them. Everything here sits on top of the single player game. */
(()=>{
let ws=null,role=null,code='',myName='',joinedSeat=0,sendClock=0,worldClock=0,beat=0,ticker=null,snapEvery=.09;
const MOST_SEEN=750; // the murk hides anything farther off than this
const css=document.createElement('style');
css.textContent=`#netBox{z-index:40;background:rgba(3,12,24,.94)}
#netBox p{max-width:460px;overflow-wrap:anywhere}
#netBox input{width:min(260px,80vw);padding:10px 12px;margin:4px;border-radius:10px;border:1px solid #3a6c8c;background:#06182a;color:#e8f6ff;font:inherit;text-align:center}
#netTag{position:fixed;left:50%;bottom:72px;transform:translateX(-50%);z-index:2;background:rgba(5,18,32,.8);color:#cfeaff;padding:4px 12px;border-radius:999px;font:13px system-ui;cursor:pointer;white-space:nowrap}`;
document.head.append(css);
const add=(before,id,text)=>{const b=document.createElement('button');b.id=id;b.textContent=text;before.before(b);return b};
const hostMenu=add($('mSettings'),'mHost','Play with friends'),joinMenu=add($('mSettings'),'mJoin','Join a friend');
const hostPause=add($('pSettings'),'pHost','Invite friends');
const box=document.createElement('div');box.id='netBox';box.className='screen hide';
box.innerHTML=`<h2 id="netTitle"></h2><p id="netText"></p><input id="netName" maxlength="16" placeholder="Your name" aria-label="Your name"><input id="netCode" maxlength="4" placeholder="4 letter code" aria-label="Game code" autocapitalize="characters"><button id="netGo" class="main"></button><button id="netBack">Back</button>`;
$('menu').after(box);
const tag=document.createElement('div');tag.id='netTag';tag.className='hide';document.body.append(tag);
try{$('netName').value=localStorage.getItem('primordia.name')||''}catch{}
const clean=v=>String(v||'').replace(/[^\p{L}\p{N} _-]/gu,'').slice(0,16).trim();
const note=t=>{$('netText').textContent=t};
function panel(title,text,go,withCode,onGo){
  $('netTitle').textContent=title;note(text);$('netGo').textContent=go;show('netCode',withCode);show('netName',true);show('netGo',true);
  $('netGo').disabled=false;$('netGo').onclick=onGo;show('netBox',true);
}
$('netBack').onclick=()=>{show('netBox',false);if(role==='joining')stop()};
function name(){myName=clean($('netName').value)||'Friend';try{localStorage.setItem('primordia.name',myName)}catch{}return myName}
const link=()=>`${location.origin}${location.pathname}?join=${code}`;
function showTag(){
  show('netTag',!!code);
  if(!code)return;
  const n=role==='host'?seats.filter(Boolean).length:0;
  tag.textContent=role==='host'?`Code ${code} · ${n} friend${n===1?'':'s'} here · tap to copy invite link`:(code==='PUBLIC'?'Public world':`In game ${code}`)+(ping?` · ping ${Math.round(ping)} ms`:'');
}
tag.onclick=()=>{if(role==='host')navigator.clipboard?.writeText(link()).then(()=>toast('Invite link copied. Send it to your friend.'),()=>toast(link(),12000))};

function connect(first,onControl,onData){
  const sock=new WebSocket(location.origin.replace(/^http/,'ws'));ws=sock;
  const slow=setTimeout(()=>note('Waking the server up. This can take a minute on a free host.'),3000);
  sock.onopen=()=>{clearTimeout(slow);sock.send(JSON.stringify(first))};
  sock.onmessage=e=>{if(ws!==sock)return;const t=e.data;try{t[0]==='!'?onControl(JSON.parse(t.slice(1))):onData(t)}catch(err){console.error(err)}};
  sock.onclose=()=>{clearTimeout(slow);if(ws!==sock)return;const was=role;stop();
    if(was==='guest'||was==='joining')leftGame('The connection to the game was lost.');else toast('The connection to the server was lost, so your friends left. Your world is fine.',8000);
    if(shown('netBox'))note('Could not reach the server. Try again in a minute.')};
}
function stop(){
  const was=role,sock=ws;ws=null;role=null;code='';
  if(was==='host'){for(const s of seats)if(s)free(s);for(const c of cells)delete c.seat;if(player)player.away=false;seats=[]}
  if(ticker){ticker.terminate();ticker=null}
  sock?.close();showTag();
}

/* ---------- hosting ---------- */
function startHost(){
  name();$('netGo').disabled=true;note('Opening a game…');
  connect({t:'host',game:'3d'},m=>{
    if(m.t==='room'){
      code=m.code;role='host';player.seat=0;player.pname=myName;seats=[];showTag();
      show('netGo',false);show('netName',false);
      note(`Your game code is ${code}. Friends open this website, choose “Join a friend” and type it. Or send them ${link()} . Press Back to keep playing.`);
      // a hidden tab gets no animation frames, so a worker keeps the world moving for your friends
      ticker=new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),50)'],{type:'text/javascript'})));
      let last=performance.now();
      ticker.onmessage=()=>{const now=performance.now(),dt=Math.min(.15,(now-last)/1000);last=now;if(document.hidden)hostStep(dt)};
    }else if(m.t==='left'){const s=seats[m.id];if(s){free(s);seats[m.id]=undefined;toast(`${s.name} left the game.`);showTag()}}
    else if(m.t==='error'){note(m.why);stop()}
  },t=>{const i=t.indexOf('\n'),id=+t.slice(0,i);fromGuest(id,JSON.parse(t.slice(i+1)))});
}
// someone who leaves hands their cells back to the wild
function free(s){
  delete s.cell.seat;delete s.cell.pname;s.cell.away=false;
  for(const c of cells)if(c.sister&&c.owner===s.id){c.sister=false;delete c.owner}
}
/* run one of the game's own actions as though that friend were the player */
function as(s,fn){
  const keep={player,owned,dna,gen,draft,paint,mode,paused,evolving,typesWas,frameOf};
  player=s.cell;owned=[...(player.g.tech||[])];dna=s.dna;gen=s.gen;draft=draftFromGenome(player.g);paint=paintOf(player.g);mode='play';paused=false;evolving=false;
  acting=s;
  try{fn()}finally{
    s.dna=dna;s.gen=gen;s.cell.gen=gen;acting=null;
    ({player,owned,dna,gen,draft,paint,mode,paused,evolving,typesWas,frameOf}=keep);
    if(shown('tech'))drawTech();if(shown('types'))drawTypes();if(mode==='play')hud();
  }
}
let acting=null;
const ownToast=toast,ownSfx=sfx;
toast=(t,ms)=>acting?acting.msgs.push([t,ms]):ownToast(t,ms);
sfx=n=>acting?acting.sounds.push(n):ownSfx(n);
/* a friend's drawing arrives as data, so check it is a sensible cell before using it */
function goodCell(g){
  const num=Number.isFinite,list=v=>Array.isArray(v)&&v.length<400;
  return !!g&&JSON.stringify(g).length<300000&&Array.isArray(g.shape)&&g.shape.length===48&&g.shape.every(num)&&num(g.size)&&g.size>5&&g.size<80&&num(g.hue)&&
    ['tails','paddles','cilia','spikes','strands','organelles','body'].every(k=>list(g[k]))&&g.body.length<=MAXBODY&&(g.sec===undefined||g.sec>=1&&g.sec<=MAXSEC)&&!!g.nucleus&&num(g.nucleus.x);
}
function spawn(id,m){
  if(seats[id]||!goodCell(m.g)||!player)return;
  const who=clean(m.name)||'Friend',g={...m.g,tech:[],types:[]};delete g.sec;delete g.tip;g.body=[];
  const genus=tidy(String(m.names?.[0]||''),true)||genusName(g);
  let ep=tidy(String(m.names?.[1]||''))||epithetName(g);if(taken(genus,ep))ep='';
  const sp=newSpecies(g,null,genus,ep);
  const a=rnd(TAU),far=player.ghost?rnd(200,1100):260,x=mod(player.x+Math.cos(a)*far),y=mod(player.y+Math.sin(a)*far),z=wrapZ(player.z+rnd(-60,60));
  const cell=makeCell(g,x,y,sp.id,{z,seat:id,pname:who,energy:50,amino:2,life:LIFE,safe:8,gen:1});
  for(let i=0;i<30;i++){const b=rnd(TAU),d=rnd(60,380);foods.push(makeFood(i%5<3?0:1,mod(x+Math.cos(b)*d),mod(y+Math.sin(b)*d),z+rnd(-70,70)))}
  seats[id]={id,name:who,cell,dna:0,gen:1,input:[0,0,0,0],n:0,ack:0,view:750,msgs:[],sounds:[],seen:new Map(),sent:0};
  to(id,{t:'welcome',seat:id});
  toast(`${who} joined, as ${sp.name}.`,6000);showTag();
  seats[id].msgs.push(['You are in. Eat sugar and amino acids. Your friend can see you as “'+who+'”.',7000]);
}
function fromGuest(id,m){
  if(m.t==='spawn')return spawn(id,m);
  const s=seats[id];
  if(m.t==='ping')return to(id,{t:'pong',n:+m.n||0});
  if(!s)return;
  if(m.t==='in'){
    if(m.ack)s.ack=+m.ack;
    const n=v=>Number.isFinite(v)?clamp(v,-1,1):0;
    s.input=[n(m.k?.[0]),n(m.k?.[1]),Math.max(0,n(m.k?.[2])),n(m.k?.[3])];s.cell.away=!!m.away;s.view=clamp(+m.view||750,600,MOST_SEEN);
  }else if(m.t==='split')as(s,()=>split(!!m.stick));
  else if(m.t==='buy'){const node=nodeOf(m.id);if(node)as(s,()=>buy(node))}
  else if(m.t==='types'&&Array.isArray(m.types)&&m.types.length<=3&&JSON.stringify(m.types).length<4000)as(s,()=>{typesWas=JSON.stringify(player.g.types||[]);setTypes(m.types);applyTypes()});
  else if(m.t==='evolve'&&goodCell(m.g))as(s,()=>{
    if(!canEvolve())return toast('Not enough saved up to evolve any more. Fill up and try again.');
    const g={...m.g,tech:[...owned],types:player.g.types||[],sec:player.g.sec};if(!g.sec)delete g.sec;
    const names=[tidy(String(m.names?.[0]||''),true)||genusName(g),tidy(String(m.names?.[1]||''))||epithetName(g)];
    evolveCore(g,names);
  });
}
const to=(id,m)=>{if(ws?.readyState===1&&ws.bufferedAmount<2e6)ws.send(id+'\n'+JSON.stringify(m))};
/* every distinct body gets a number, and each friend is sent it once */
const gids=new WeakMap();let nextG=1,nextC=1,nextF=1;
function gid(g){
  const sig=[g.tech,g.body.length,g.sec,g.tip,JSON.stringify(g.types||0)].join('|');let e=gids.get(g);
  if(!e||e.sig!==sig)gids.set(g,e={id:nextG++,sig});
  return e.id;
}
const FIELDS=['x','y','z','vx','vy','vz','yaw','pit','dir','phase','sp','energy','atp','amino','age','life','hp','pulse','hurt','safe','sister','owner','seat','pname','lostN','N','S','P','O2','CO2','H','slow','shrink'];
const r1=v=>typeof v==='number'?Math.round(v*100)/100:v;
function snapshot(s,full){
  const me=s.cell,genes={},near=(o,r)=>Math.abs(wrap(o.x-me.x))<r&&Math.abs(wrap(o.y-me.y))<r&&Math.abs(wrapZ(o.z-me.z))<r;
  const know=g=>{const id=gid(g);if(!s.seen.has(id)){s.seen.set(id,1);genes[id]=g}return id};
  const list=cells.filter(c=>!c.ghost).filter(c=>c===me||c.seat!==undefined||c.owner===s.id&&c.sister||near(c,s.view+c.st.extent)).map(c=>{
    c.nid??=nextC++;const o={i:c.nid,g:know(c.g)};
    for(const k of FIELDS)if(c[k]!==undefined)o[k]=r1(c[k]);
    for(const k of['wounds','cut','lost'])if(c[k]?.length)o[k]=c[k];
    return o});
  const food=!(full||!(beat%3))?null:foods.filter(f=>near(f,s.view)).map(f=>{f.nid??=nextF++;return[f.nid,Math.round(f.x),Math.round(f.y),f.type,f.hue,Math.round(f.vx),Math.round(f.vy),r1(f.a),Math.round(f.z)]});
  const m={t:'s',n:++s.n,me:(me.nid??=nextC++),dna:s.dna,gen:s.gen,time:Math.round(time),cells:list};
  if(food)m.food=food; // food drifts steadily, so it need not be sent as often
  if(full){
    m.vents=vents;m.suns=suns;
    m.species=species.map(x=>[x.id,x.name,x.genus,x.parent,Math.round(x.born),x.count,x.peak,know(x.look||x.genome)]);
  }
  if(s.msgs.length)m.msgs=s.msgs.splice(0);
  if(s.sounds.length)m.sounds=[...new Set(s.sounds.splice(0))];
  if(Object.keys(genes).length)m.genes=genes;
  return m;
}
function hostStep(dt){
  if(!player||!species.length)return;
  player.seat=0;player.away=!!player.ghost||paused||mode!=='play'; // pausing or drawing only stops your own cell
  for(let left=dt;left>1e-4;){const h=Math.min(1/20,left);left-=h;update(h)}
  for(const s of seats){
    if(!s)continue;const c=s.cell;
    if(c.away)continue;
    if(c.hp<=0)as(s,()=>playerDies(c.absorbed?'A bigger cell absorbed you.':'You were killed!'));
    else if(c.age>=c.life)as(s,()=>playerDies('You died of old age.'));
    else if(c.age>c.life-35&&c.age-dt<=c.life-35)s.msgs.push(['You are getting old. Split or evolve to become young again.',6000]);
  }
  sendClock+=dt;worldClock+=dt;
  if(sendClock>=snapEvery){
    beat++;
    for(const s of seats)if(s&&s.nsp!==species.length)s.sent=0; // a new species: send the list at once
    sendClock=0;const full=worldClock>=2;if(full)worldClock=0;
    for(const s of seats)if(s&&ws?.bufferedAmount<2e5&&(s.n-s.ack<9||full)){const all=full||!s.sent++;if(all)s.nsp=species.length;to(s.id,snapshot(s,all))}
  }
}

/* ---------- joining ---------- */
let genes=new Map(),byId=new Map(),grains=new Map(),drawn=null;
function startJoin(open){
  const wanted=open==='PUBLIC'?open:$('netCode').value.toUpperCase().replace(/[^A-Z]/g,'');
  name();if(wanted!=='PUBLIC'&&wanted.length!==4)return note('Type the 4 letter code your friend sees.');
  $('netGo').disabled=true;note('Looking for that game…');
  stop();role='joining';
  connect({t:'join',code:wanted,game:'3d'},m=>{
    if(m.t==='joined'){
      code=wanted;parked=null;species=[];cells=[];foods=[];vents=[];suns=[];player=null;gen=1;owned=[];dna=0;
      genes=new Map();byId=new Map();grains=new Map();drawn=null;
      show('netBox',false);show('menu',false);evolving=false;openLab();$('clear').click();$('begin').textContent='Join the game';
    }else if(m.t==='error'){const was=role;stop();if(was==='guest'||mode==='lab')leftGame(m.why);else{note(m.why);$('netGo').disabled=false}}
  },t=>fromHost(JSON.parse(t)));
}
function leftGame(why){
  player=null;species=[];cells=[];foods=[];parked=null;evolving=false;showMenu();$('mInfo').textContent=why;
}
function fromHost(m){
  if(m.t==='welcome'){role='guest';joinedSeat=m.seat;lastSeen=0;ping=0;showTag();return}
  if(m.t==='pong'){const d=performance.now()-m.n;ping=ping?ping*.7+d*.3:d;showTag();return}
  if(m.t!=='s'||role!=='guest')return;
  if(m.genes)for(const id in m.genes)genes.set(+id,m.genes[id]);
  lastSeen=m.n||0;
  const fresh=new Map();
  for(const o of m.cells){
    const g=genes.get(o.g);if(!g)continue;
    let c=byId.get(o.i);const x=o.x,y=o.y,dir=o.dir;
    if(!c)c={g,st:stats(g),x,y,dir,phase:o.phase,pulse:0};
    else if(c.g!==g){c.g=g;c.st=stats(g)}
    for(const k of FIELDS)if(!['x','y','z','yaw','pit','dir','phase','pulse'].includes(k))c[k]=o[k];
    c.z??=o.z||0;c.yaw??=o.yaw??-dir;c.pit??=o.pit||0;
    for(const k of['wounds','cut','lost'])c[k]=o[k]||[];
    c.aim={x,y,z:o.z||0,dir};c.pulse=Math.max(c.pulse||0,o.pulse||0);
    fresh.set(o.i,c);
  }
  byId=fresh;cells=[...byId.values()];
  const me=byId.get(m.me);if(!me)return;
  const changed=me.g!==drawn;player=me;gen=m.gen;dna=m.dna;time=m.time;
  if(changed&&!evolving){drawn=me.g;owned=[...(me.g.tech||[])];draft=draftFromGenome(me.g);paint=paintOf(me.g);if(shown('tech'))drawTech()}
  if(m.food){const g2=new Map();
  for(const[i,x,y,type,hue,vx,vy,a,z]of m.food){const f=grains.get(i)||{a,spin:(i%7-3)*.25};Object.assign(f,{x,y,z,type,hue,vx,vy});g2.set(i,f)}
  grains=g2;foods=[...g2.values()]}
  if(m.vents){vents=m.vents;suns=m.suns}
  if(m.species)species=m.species.map(([id,name,genus,parent,born,count,peak,g])=>({id,name,genus,parent,born,count,peak,genome:genes.get(g)}));
  if(mode!=='play'&&!evolving){parked=null;closeLab();buildTools()}
  for(const[t,ms]of m.msgs||[])toast(t,ms);
  for(const n of m.sounds||[])sfx(n);
}
/* between messages, carry everything along the way it was going. Your own cell answers you at
   once, and is eased towards where the host says it is */
let lastSeen=0,ping=0,pingClock=0,sent='',mine={vx:0,vy:0,vz:0};
/* the same steering as when you play alone: you look, and swim the way you look */
function steer(dt){
  const c=player;let tx=0,ty=0,tz=0,power=0;
  const rise=(keys.q||keys.far?1:0)-(keys.z||keys.near?1:0);
  if(view3d()){
    if(lookFor!==c){lookFor=c;lookYaw=c.yaw;lookPit=c.pit}
    lookYaw-=((keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0))*2*dt;
    if(!document.pointerLockElement&&pointer.mouse&&pointer.on){const nx=(pointer.x-W/2)/(W/2);if(Math.abs(nx)>.72)lookYaw-=Math.sign(nx)*(Math.abs(nx)-.72)*7*dt}
    const go=(keys.w||keys.arrowup||pointer.held?1:0)-(keys.s||keys.arrowdown?.6:0),k=Math.min(1,dt*9);
    c.yaw+=Math.atan2(Math.sin(lookYaw-c.yaw),Math.cos(lookYaw-c.yaw))*k;c.pit+=(lookPit-c.pit)*k;
    const f=fwdOf(c.yaw,c.pit);tx=f.x*go;ty=-f.y*go-rise;tz=f.z*go;power=Math.min(1,Math.hypot(tx,ty,tz));
  }else{ // no 3D graphics: steer flat
    let ix=(keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0),iy=(keys.s||keys.arrowdown?1:0)-(keys.w||keys.arrowup?1:0),mag=Math.min(1,Math.hypot(ix,iy));
    if(!mag&&pointer.on){ix=pointer.x-W/2;iy=pointer.y-H/2;mag=clamp((Math.hypot(ix,iy)-12)/110,0,1)}
    const l=Math.hypot(ix,iy)||1;tx=ix/l*mag;ty=iy/l*mag;tz=rise;power=Math.min(1,Math.hypot(tx,ty,tz));
  }
  const m=Math.hypot(tx,ty,tz)||1;return[r1(tx/m),r1(ty/m),r1(power),r1(tz/m)];
}
function guestStep(dt,t){
  const ease=1-Math.exp(-dt*10),still=paused||mode!=='play',k=still?[0,0,0,0]:steer(dt);
  for(const c of cells){
    const a=c.aim;a.x=mod(a.x+c.vx*dt);a.y=mod(a.y+c.vy*dt);a.z=wrapZ(a.z+(c.vz||0)*dt);
    const dx=wrap(a.x-c.x),dy=wrap(a.y-c.y),dz=wrapZ(a.z-c.z),own=c===player&&!still&&!c.shrink;
    if(Math.hypot(dx,dy,dz)>250){c.x=a.x;c.y=a.y;c.z=a.z}
    else if(own){
      const sp=c.st.speed*(c.slow??1)*(c.atp<=0?.45:1),e=1-Math.exp(-dt*3.2),lead=Math.min(.25,ping/2000+.04),fix=Math.min(1,dt*2.5);
      mine.vx+=(k[0]*k[2]*sp-mine.vx)*e;mine.vy+=(k[1]*k[2]*sp-mine.vy)*e;mine.vz+=(k[3]*k[2]*sp-mine.vz)*e;
      c.x=mod(c.x+mine.vx*dt+wrap(a.x+c.vx*lead-c.x)*fix);c.y=mod(c.y+mine.vy*dt+wrap(a.y+c.vy*lead-c.y)*fix);c.z=wrapZ(c.z+mine.vz*dt+wrapZ(a.z+(c.vz||0)*lead-c.z)*fix);
    }else{c.x=mod(c.x+c.vx*dt+(dx-c.vx*dt)*ease);c.y=mod(c.y+c.vy*dt+(dy-c.vy*dt)*ease);c.z=wrapZ(c.z+(c.vz||0)*dt+(dz-(c.vz||0)*dt)*ease)}
    c.dir+=Math.atan2(Math.sin(a.dir-c.dir),Math.cos(a.dir-c.dir))*ease;
    const full=Math.hypot(c.vx,c.vy,c.vz||0); // which way everyone else is facing
    if(!(c===player&&view3d())&&full>8){const wy=Math.atan2(-(c.vz||0),c.vx),wp=Math.asin(clamp(-c.vy/full,-1,1)),q=Math.min(1,dt*5);c.yaw+=Math.atan2(Math.sin(wy-c.yaw),Math.cos(wy-c.yaw))*q;c.pit+=(wp-c.pit)*q}
    c.phase+=dt*(2+Math.hypot(c.vx,c.vy)*.06);c.pulse=Math.max(0,c.pulse-dt*1.6);
  }
  for(const f of foods){f.x=mod(f.x+f.vx*dt);f.y=mod(f.y+f.vy*dt);f.a+=f.spin*dt}
  for(const v of vents){v.x=mod(v.x+v.vx*dt);v.y=mod(v.y+v.vy*dt)}
  for(const b of bursts){b.x+=b.vx*dt;b.y+=b.vy*dt;b.vx*=.95;b.vy*=.95;b.life-=dt}
  bursts=bursts.filter(b=>b.life>0);
  sendClock+=dt;pingClock-=dt;
  if(pingClock<=0){pingClock=2;tell({t:'ping',n:performance.now()})}
  const now=k.join()+still;
  if(sendClock>=.05||now!==sent&&sendClock>=.033){sendClock=0;sent=now;tell({t:'in',k,away:still,ack:lastSeen,view:MOST_SEEN})}
}
const tell=m=>{if(ws?.readyState===1)ws.send(JSON.stringify(m))};

/* ---------- the game asks us first ---------- */
let hudClock=0;
window.netFrame=(dt,t)=>{
  if(!role||role==='joining')return false;
  if(role==='guest'){if(!player)return true;guestStep(dt,t)}else hostStep(dt);
  render(t);if(mode==='lab')drawPad(t);
  hudClock+=dt;if(hudClock>.2&&mode==='play'){hudClock=0;hud()}
  return true;
};
const own={split,buy,setTypes,applyTypes,finishEvolve,showMenu,loadWorld,writeSlot,pauseGame};
split=stick=>{if(role==='guest'&&!acting){if(mode==='play'&&!paused)tell({t:'split',stick:!!stick})}else own.split(stick)};
buy=node=>role==='guest'?tell({t:'buy',id:node[0]}):own.buy(node);
applyTypes=()=>role==='guest'?tell({t:'types',types:player.g.types||[]}):own.applyTypes();
finishEvolve=()=>{
  if(role!=='guest')return own.finishEvolve();
  const g=genomeFromDraft(),names=chosenNames(g);tell({t:'evolve',g,names});closeLab();
};
const begin=$('begin').onclick;
$('begin').onclick=()=>{
  if(role!=='joining')return begin();
  const g=genomeFromDraft(),names=chosenNames(g);tell({t:'spawn',g,names,name:myName});toast('Joining…');
};
// leaving the world ends the game for everyone in it, or takes a guest out of it
showMenu=()=>{
  if(role){const guest=role!=='host';stop();if(guest){player=null;species=[];cells=[];foods=[];parked=null}}
  return own.showMenu();
};
loadWorld=rec=>{if(role)stop();own.loadWorld(rec)};
writeSlot=k=>role==='guest'?Promise.resolve():own.writeSlot(k);
const exit=$('pExit').onclick;
$('pExit').onclick=()=>{if(role==='guest'){showMenu();$('mInfo').textContent='You left the game.'}else exit()};
$('pauseBtn').onclick=()=>pauseGame();
pauseGame=()=>{own.pauseGame();if(shown('pause')){show('pSaves',role!=='guest');show('pHost',role!=='guest')}};

hostMenu.onclick=async()=>{
  // hosting needs a world: carry on with the autosave if there is one
  if(parked)$('mContinue').onclick();else{const rec=await readSlot('auto').catch(()=>null);if(rec)loadWorld(rec)}
  if(mode!=='play'){$('mInfo').textContent='Make a world first with “New world”. Then pause and choose “Invite friends”.';return}
  invite();
};
function invite(){
  show('pause',false);paused=false;fromPause=false;
  if(role==='host'){panel('Invite friends',`Your game code is ${code}. Friends can type it, or open ${link()}`,'Copy invite link',false,()=>tag.onclick());show('netName',false)}
  else panel('Invite friends','Up to 3 friends can swim in your world. Keep this page open while they play.','Open my world to friends',false,startHost);
}
hostPause.onclick=invite;
joinMenu.onclick=()=>panel('Join a friend','Type the code from your friend’s screen.','Join',true,startJoin);
const asked=new URLSearchParams(location.search).get('join');
if(asked){joinMenu.onclick();$('netCode').value=asked.toUpperCase().slice(0,4)}
const publicMenu=add($('mSettings'),'mPublic','Public world');
publicMenu.onclick=()=>panel('Public world','A shared 3D world that is always open. No code needed. Up to 12 players.','Join',false,()=>startJoin('PUBLIC'));
globalThis.netServer={
  start(send){
    role='host';code='PUBLIC';ws={readyState:1,bufferedAmount:0,send,close(){}};seats=[];
    species=[];cells=[];foods=[];bursts=[];scraps=[];gen=1;time=0;owned=[];dna=0;makeHabitat();
    const blank={shape:Array(N).fill(1),hue:200,hue2:240,sat:80,sat2:80,lit:60,lit2:55,tails:[],paddles:[],cilia:[],spikes:[],strands:[],organelles:[],body:[],nucleus:{x:0,y:0,r:.25},size:13,tech:[],pattern:0};
    player=makeCell(blank,WORLD/2,WORLD/2,newSpecies(blank,null).id,{}); // an unseen stand-in: no cell lives here until someone joins
    Object.assign(player,{ghost:true,away:true,seat:0,pname:''});
    for(let i=0;i<MAXFOOD*.9;i++)foods.push(makeFood());
    mode='play';paused=false;snapEvery=.11;
  },
  step:hostStep,message:fromGuest,
  left(id){const s=seats[id];if(s){free(s);seats[id]=undefined}},
};
addEventListener('keydown',e=>{if(e.key==='Escape'&&shown('netBox')){e.stopImmediatePropagation();$('netBack').click()}},true);
})();
