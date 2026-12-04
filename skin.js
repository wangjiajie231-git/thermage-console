/* Layered tissue and applicator display. No device or input data is required. */
(() => {
  'use strict';
  const display = document.getElementById('skinCanvas');
  if (!display) return;
  const screen = display.getContext('2d');
  if (!screen) return;
  const SIZE = 480;
  const base = document.createElement('canvas');
  base.width = base.height = SIZE * 1.5;
  const art = base.getContext('2d');
  art.scale(1.5, 1.5);
  let seed = 64031;
  function rand() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const between = (low, high) => low + (high - low) * rand();
  const bound = (value, low, high) => Math.max(low, Math.min(high, value));
  const top = x => 214 + 6 * Math.exp(-Math.pow((x - 240) / 93, 4)) + 1.5 * Math.sin(x * .025);
  const epidermis = x => top(x) + 20 + 2.2 * Math.sin(.053 * x + .6);
  const junction = x => 260 + 4.5 * Math.sin(x * .034) + 6.8 * Math.cos(x * .111) + 2.5 * Math.cos(x * .198);
  const fatLine = x => 361 + 9 * Math.sin(x * .021) + 5 * Math.cos(x * .059) + 2.3 * Math.sin(x * .108);
  const bottom = () => SIZE + 7;
  function gradient(ctx, x1, y1, x2, y2, stops) {
    const g = ctx.createLinearGradient(x1, y1, x2, y2);
    for (const [t,c] of stops) g.addColorStop(t,c);
    return g;
  }
  function fillBand(high, low, fill) {
    art.beginPath();
    for(let x=-8;x<=SIZE+8;x+=2) {
      if(x===-8) art.moveTo(x,high(x)); else art.lineTo(x,high(x));
    }
    for(let x=SIZE+8;x>=-8;x-=2) art.lineTo(x,low(x));
    art.closePath();
    if(fill){art.fillStyle=fill;art.fill();}
  }
  function traceEdge(fn, stroke, width) {
    art.beginPath();
    for(let x=-8;x<=SIZE+8;x+=1.5) {
      if(x===-8) art.moveTo(x,fn(x)); else art.lineTo(x,fn(x));
    }
    art.lineJoin='round';art.lineWidth=width;art.strokeStyle=stroke;art.stroke();
  }
  function wash(cx, cy, radius, stops) {
    const glow=art.createRadialGradient(cx,cy,0,cx,cy,radius);
    stops.forEach(([v,c])=>glow.addColorStop(v,c));
    art.fillStyle=glow;art.fillRect(cx-radius,cy-radius,radius*2,radius*2);
  }
  art.fillStyle=gradient(art,0,0,0,240,[[0,'#090812'],[.62,'#181421'],[1,'#393041']]);
  art.fillRect(0,0,SIZE,SIZE);
  wash(239,169,195,[[0,'#403746'],[.65,'rgba(49,40,56,.52)'],[1,'rgba(36,29,45,0)']]);

  // Golden lobules, shaped as softly rounded cells inside a connective network.
  fillBand(fatLine,bottom,gradient(art,0,338,0,480,[[0,'#bb6032'],[.40,'#c77838'],[1,'#8f5b30']]));
  art.save();fillBand(fatLine,bottom);art.clip();
  const cells=[];
  for(let row=-1;row<=5;row++)for(let col=-1;col<=10;col++){
    cells.push({x:col*53+(row%2)*22+between(-12,12),y:355+row*33+between(-8,8)});
  }
  function clipHalfPlane(polygon,cx,cy,nx,ny) {
    const result=[];
    let a=polygon[polygon.length-1], da=(a.x-cx)*nx+(a.y-cy)*ny;
    for (const b of polygon) {
      const db=(b.x-cx)*nx+(b.y-cy)*ny;
      if((da<=0)!==(db<=0)){
        const t=da/(da-db);
        result.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
      }
      if(db<=0)result.push(b);
      a=b;da=db;
    }
    return result;
  }
  function smoothCell(points) {
    art.beginPath();
    for(let i=0;i<points.length;i++){
      const a=points[(i+points.length-1)%points.length],b=points[i],c=points[(i+1)%points.length];
      if(!i)art.moveTo((a.x+b.x)/2,(a.y+b.y)/2);
      art.quadraticCurveTo(b.x,b.y,(b.x+c.x)/2,(b.y+c.y)/2);
    }
    art.closePath();
  }
  for (const cell of cells) {
    const {x,y}=cell;
    if(x<-30||x>510||y<327||y>512)continue;
    let polygon=[{x:x-80,y:y-65},{x:x+80,y:y-65},{x:x+80,y:y+65},{x:x-80,y:y+65}];
    for(const neighbor of cells){
      if(neighbor===cell)continue;
      const dx=neighbor.x-x,dy=neighbor.y-y;
      if(Math.abs(dx)>100||Math.abs(dy)>80)continue;
      polygon=clipHalfPlane(polygon,x+dx/2,y+dy/2,dx,dy);
      if(!polygon.length)break;
    }
    if(polygon.length<3)continue;
    smoothCell(polygon);
    const hue=Math.round(between(37,48));
    const g=art.createRadialGradient(x-6,y-6,1,x,y,33);
    g.addColorStop(0,'hsl('+hue+' 88% 78%)');g.addColorStop(.52,'hsl('+hue+' 83% 69%)');g.addColorStop(1,'hsl('+(hue-9)+' 66% 50%)');
    art.fillStyle=g;art.fill();art.lineWidth=1.45;art.strokeStyle='rgba(255,216,138,.72)';art.stroke();
    art.beginPath();art.ellipse(x-7,y-4,between(3,7),1.65,-.3,0,Math.PI*2);art.fillStyle='rgba(255,246,190,.42)';art.fill();
  }
  art.restore();
  traceEdge(fatLine,'#d9a372',3.5);

  // Woven fibers sweep across the dermis in small, coherent bundles.
  fillBand(junction,fatLine,gradient(art,0,250,0,380,[[0,'#be665b'],[.23,'#e08a74'],[.59,'#da8876'],[1,'#c07562']]));
  art.save();fillBand(junction,fatLine);art.clip();
  art.lineCap='round';
  function fiber(x,y,dx,dy,a,b,w,color) {
    art.beginPath();art.moveTo(x,y);
    art.bezierCurveTo(x+dx*.28,y+dy*.22+a,x+dx*.64,y+dy*.68+b,x+dx,y+dy);
    art.strokeStyle=color;art.lineWidth=w;art.stroke();
  }
  for(let i=0;i<93;i++){
    const x=between(-130,486),y=between(238,389),dx=between(48,135),dy=between(-36,33);
    const a=between(-21,21),b=between(-22,22);
    fiber(x,y+.9,dx,dy,a,b,between(2.4,4.4),'rgba(142,70,66,.17)');
    fiber(x,y,dx,dy,a,b,between(1.2,2.2),'rgba(255,201,167,.53)');
    fiber(x+1,y-2.6,dx*.94,dy,a,b,.75,'rgba(255,223,185,.43)');
    if(i%3===0)fiber(x-3,y+3,dx*.95,dy,a,b,.68,'rgba(160,69,71,.51)');
  }
  for(let i=0;i<560;i++){
    const x=between(0,SIZE),y=between(243,377);
    art.fillStyle=i%4?'rgba(255,199,166,.22)':'rgba(151,69,65,.20)';
    art.beginPath();art.ellipse(x,y,between(.3,1.3),between(.3,.6),between(-1,1),0,Math.PI*2);art.fill();
  }
  art.restore();

  // The folded basal seam lies below a pale, laminated surface.
  fillBand(epidermis,junction,gradient(art,0,225,0,272,[[0,'#eebda4'],[.43,'#e6a995'],[1,'#c87f70']]));
  art.save();fillBand(epidermis,junction);art.clip();
  for(let row=0;row<4;row++)for(let column=-1;column<63;column++){
    const x=column*8.3+(row%2)*4+between(-1.8,1.8);
    const d=(row+.38)/4;
    const y=epidermis(x)+(junction(x)-epidermis(x))*d+between(-1,1);
    art.beginPath();art.ellipse(x,y,between(2.5,4.3),between(1.25,2.35),between(-.38,.38),0,Math.PI*2);
    art.fillStyle=row===3?'rgba(158,84,78,.39)':'rgba(177,106,96,.25)';
    art.fill();art.lineWidth=.65;art.strokeStyle='rgba(255,223,193,.52)';art.stroke();
  }
  art.restore();
  traceEdge(junction,'rgba(158,78,74,.79)',2.15);
  traceEdge(x=>junction(x)+2.1,'rgba(255,185,153,.82)',1.6);
  fillBand(top,epidermis,gradient(art,0,211,0,242,[[0,'#fcdfc4'],[.30,'#f8dfc6'],[.72,'#f3c7a9'],[1,'#e6ac93']]));
  art.save();fillBand(top,epidermis);art.clip();
  for(let row=0;row<6;row++)for(let col=-1;col<26;col++){
    const x=col*20+(row%2)*9+between(-6,4), y=top(x)+2+row*3.3;
    fiber(x,y,between(13,29),between(-1,1),between(-2,2),between(-2,2),between(.7,1.05),row%2?'rgba(255,240,210,.81)':'rgba(191,137,118,.47)');
  }
  art.restore();traceEdge(top,'#ffead3',2.4);

  // Beveled applicator descends from the top. The broad shell gives way to a
  // brushed collar and a polished, flat sole at the point of contact.
  const body=gradient(art,93,0,381,0,[[0,'#777783'],[.08,'#b4b5c2'],[.22,'#e5e4ed'],[.43,'#f6f5f8'],[.65,'#dddde7'],[.86,'#a9aab9'],[1,'#777889']]);
  art.beginPath();art.moveTo(80,-12);art.lineTo(390,-12);
  art.bezierCurveTo(379,33,358,74,342,115);
  art.bezierCurveTo(338,127,327,143,321,155);
  art.quadraticCurveTo(318,165,306,169);art.lineTo(172,169);
  art.quadraticCurveTo(157,165,152,154);art.bezierCurveTo(144,138,138,124,130,111);
  art.bezierCurveTo(116,78,96,23,80,-12);art.closePath();
  art.fillStyle=body;art.fill();
  art.save();art.clip();
  const shade=gradient(art,0,0,0,173,[[0,'rgba(118,117,135,.1)'],[.5,'rgba(255,255,255,0)'],[.81,'rgba(169,170,184,.28)'],[1,'rgba(88,88,110,.50)']]);
  art.fillStyle=shade;art.fillRect(70,-10,335,192);
  art.beginPath();art.moveTo(103,-8);art.bezierCurveTo(118,48,141,106,164,148);art.lineTo(171,151);art.bezierCurveTo(146,98,125,35,114,-9);art.closePath();
  art.fillStyle='rgba(255,255,255,.24)';art.fill();
  art.beginPath();art.moveTo(358,-9);art.bezierCurveTo(344,57,327,102,308,141);art.lineWidth=2.5;art.strokeStyle='rgba(255,255,255,.48)';art.stroke();
  art.restore();
  const line=(x1,y1,x2,y2,c,w)=>{art.beginPath();art.moveTo(x1,y1);art.lineTo(x2,y2);art.strokeStyle=c;art.lineWidth=w;art.stroke();};
  art.beginPath();art.moveTo(154,151);art.quadraticCurveTo(233,162,323,151);art.lineWidth=2;art.strokeStyle='rgba(119,118,138,.7)';art.stroke();
  art.beginPath();art.moveTo(160,154);art.quadraticCurveTo(239,165,316,154);art.lineWidth=1.4;art.strokeStyle='rgba(255,255,255,.72)';art.stroke();
  const steel=gradient(art,165,0,311,0,[[0,'#787782'],[.05,'#c7c6ca'],[.2,'#dddde0'],[.40,'#f5f4f1'],[.68,'#cdcccd'],[.91,'#92929e'],[1,'#666473']]);
  art.beginPath();art.moveTo(164,160);art.quadraticCurveTo(238,169,313,159);art.lineTo(312,187);
  art.quadraticCurveTo(307,194,299,196);art.lineTo(177,196);art.quadraticCurveTo(168,193,166,187);art.closePath();
  art.fillStyle=steel;art.fill();
  for(let y=165;y<187;y+=2.5)line(169,y,309,y+.15,'rgba(255,255,255,.15)',.65);
  art.beginPath();art.moveTo(168,185);art.quadraticCurveTo(237,191,310,185);art.lineWidth=1.2;art.strokeStyle='#a3a1ac';art.stroke();
  art.fillStyle=gradient(art,0,191,0,220,[[0,'#9b99a5'],[.18,'#dbd9d9'],[.42,'#edece7'],[.88,'#bebcc2'],[1,'#83818d']]);
  art.beginPath();art.moveTo(175,191);art.quadraticCurveTo(238,195,302,191);art.lineTo(301,212);art.quadraticCurveTo(301,219,295,220);
  art.quadraticCurveTo(237,222,180,220);art.quadraticCurveTo(173,219,173,211);art.lineTo(173,196);art.quadraticCurveTo(173,192,175,191);art.closePath();art.fill();
  line(176,197,298,197,'rgba(255,255,255,.53)',1.4);
  line(181,219.8,295,219.8,'rgba(129,95,91,.50)',1.4);
  // Soft edge falloff helps all five tissue layers remain legible in the bezel.
  const edge=art.createRadialGradient(240,242,145,240,242,267);
  edge.addColorStop(0,'rgba(29,13,36,0)');edge.addColorStop(.79,'rgba(25,12,30,.08)');edge.addColorStop(1,'rgba(23,10,31,.34)');
  art.fillStyle=edge;art.fillRect(0,0,SIZE,SIZE);

  let zone='D2', active=false, cooling=0, vibration=0, energy=1;
  let started=-Infinity, token=0, width=0,height=0;
  const quiet=window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration=1270;
  function refresh(){if(!token)token=requestAnimationFrame(draw);}
  function draw(now) {
    token=0;
    if(!width||!height)return;
    screen.setTransform(display.width/SIZE,0,0,display.height/SIZE,0,0);
    screen.clearRect(0,0,SIZE,SIZE);screen.drawImage(base,0,0,SIZE,SIZE);
    const age=now-started;
    if(!active||age<0||age>=duration)return;
    const t=age/duration;
    const fade=quiet.matches?.7*(1-t):Math.max(0,Math.sin(Math.PI*t));
    const depth={D1:267,D2:305,D3:345}[zone];
    const strength=.55+.45*bound(energy/8,0,1);
    const cx=238,heatY=quiet.matches ? depth : 226+(depth-226)*Math.min(1,t*2);
    screen.save();
    screen.beginPath();screen.rect(0,220,SIZE,176);screen.clip();
    screen.translate(cx,heatY);screen.scale(1,.6);
    const radius=43+20*strength;
    const halo=screen.createRadialGradient(0,0,0,0,0,radius);
    halo.addColorStop(0,'rgba(255,235,144,'+(fade*strength*.72)+')');
    halo.addColorStop(.46,'rgba(255,155,79,'+(fade*strength*.40)+')');halo.addColorStop(1,'rgba(255,111,61,0)');
    screen.fillStyle=halo;screen.fillRect(-radius,-radius,radius*2,radius*2);screen.restore();
    if(!quiet.matches)for(let i=0;i<3;i++){
      const phase=t*1.8-i*.24;
      if(phase<=0||phase>=1)continue;
      screen.beginPath();
      const rx=22+phase*(49+3*bound(vibration,0,5)),ry=5+phase*(depth-220);
      screen.ellipse(cx,218,rx,ry,0,Math.PI*.13,Math.PI*.87);
      screen.lineWidth=1.7;screen.strokeStyle='rgba(255,234,160,'+(Math.sin(phase*Math.PI)*.87*strength)+')';screen.stroke();
    }
    if(cooling>0){
      const cold=gradient(screen,171,0,303,0,[[0,'rgba(148,245,255,0)'],[.5,'rgba(155,239,255,'+(Math.min(1,cooling/4)*fade*.85)+')'],[1,'rgba(148,245,255,0)']]);
      screen.fillStyle=cold;screen.fillRect(171,217.5,132,3.2);
    }
    refresh();
  }
  function number(v){const n=Number(v);return Number.isFinite(n)?Math.max(0,n):0;}
  window.SkinView={
    setDepth(v){if(['D1','D2','D3'].includes(v)){zone=v;refresh();}},
    setActive(v){active=Boolean(v);if(!active)started=-Infinity;refresh();},
    pulse(){started=performance.now();refresh();},
    setCooling(v){cooling=number(v);refresh();},
    setVibration(v){vibration=number(v);refresh();},
    setEnergy(v){energy=number(v);refresh();}
  };
  function resize() {
    const b=display.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1);
    width=b.width;height=b.height;
    const w=Math.max(1,Math.round(width*dpr)),h=Math.max(1,Math.round(height*dpr));
    if(display.width!==w||display.height!==h){display.width=w;display.height=h;}
    refresh();
  }
  if(window.ResizeObserver)new ResizeObserver(resize).observe(display);
  else window.addEventListener('resize',resize);
  resize();
})();
