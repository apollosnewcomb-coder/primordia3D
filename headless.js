// Runs the game itself on the server, with a pretend screen, so that the public world needs no host.
const vm=require('vm'),fs=require('fs'),path=require('path');
function pretend(){
  const store={};
  const fn=function(){};
  return new Proxy(fn,{
    get(_,k){
      if(k in store)return store[k];
      if(k===Symbol.toPrimitive)return()=>0;
      if(k===Symbol.iterator)return function*(){};
      if(k==='then')return undefined;
      if(k==='length')return 0;
      if(k==='contains')return()=>true; // every panel counts as hidden
      if(k==='getImageData'||k==='createImageData')return(a,b,c,d)=>{const w=c??a?.width??a,h=d??b??a?.height;return{width:w,height:h,data:new Uint8ClampedArray(w*h*4)}};
      if(k==='measureText')return()=>({width:10});
      if(k==='getBoundingClientRect')return()=>({left:0,top:0,width:600,height:600});
      return store[k]=pretend();
    },
    set(_,k,v){store[k]=v;return true},
    apply:()=>pretend(),
    construct:()=>pretend(),
  });
}
module.exports=function load(dir,page='index.html',net='net.js'){
  const g={console,performance,URL,URLSearchParams,structuredClone,
    innerWidth:800,innerHeight:600,devicePixelRatio:1,
    document:pretend(),navigator:pretend(),localStorage:{getItem:()=>null,setItem(){}},
    location:{origin:'http://server',pathname:'/',search:''},
    indexedDB:pretend(),matchMedia:()=>({matches:false,addEventListener(){}}),
    addEventListener(){},removeEventListener(){},setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,clearInterval(){},requestAnimationFrame:()=>0,
  };
  for(const k of['Image','ImageData','Path2D','DOMMatrix','OffscreenCanvas','AudioContext','Worker','Blob','WebSocket','FileReader'])g[k]=pretend();
  g.window=g;g.self=g;g.headless=true;g.THREE=pretend(); // nothing is ever drawn here
  vm.createContext(g);
  const html=fs.readFileSync(path.join(dir,page),'utf8');
  // the game is the script that starts with "use strict"; the 3D page carries its 3D library in another one before it
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
  vm.runInContext(scripts.find(t=>t.trimStart().startsWith('"use strict"'))||scripts[0],g,{filename:'game.js'});
  vm.runInContext(fs.readFileSync(path.join(dir,net),'utf8'),g,{filename:net});
  return g.netServer;
};
