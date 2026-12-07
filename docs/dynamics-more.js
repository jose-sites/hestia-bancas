// Trinta modalidades adicionais. Todas consomem o fluxo pseudoaleatório da
// partida e devolvem quadros reproduzíveis com a mesma lista congelada.
const between = (rng, low, high) => low + (high - low) * rng();
const clamp = (value, low = 0, high = 100) => Math.max(low, Math.min(high, value));
const round = value => Math.round(value * 100) / 100;
const frame = (tick, people, extra = {}) => ({
  tick, people: (people.length > 40 ? [...people].sort((a,b) => b.score-a.score).slice(0,40) : people)
    .map(p => ({ id:p.id,x:round(p.x),y:round(p.y),score:round(p.score),
      alive:p.alive !== false,team:p.team ?? null })), ...extra,
});
const ranking = people => [...people].sort((a,b)=>b.score-a.score || a.id.localeCompare(b.id)).map(p=>p.id);
const result = (people, frames, rule) => ({ frames, ranking:ranking(people), rule });

const RACES = {
  'queda-livre':'Desça pelo vão dos portões e evite as colisões durante a queda.',
  'fuga-pedra':'Fuja da pedra rolando; quem ficar para trás perde terreno.',
  'ponte-quebrada':'Cada ponte tem tábuas frágeis; encontrar a passagem segura acelera.',
  'escalada-tigres':'Suba os apoios; a fadiga cresce e há descansos estratégicos.',
  'tigre-kart':'Contorne curvas sem derrapar para terminar na frente.',
  'carrinhos-mercado':'Carrinhos carregados custam velocidade; pegue atalhos.',
  'corrida-foguetes':'Gerencie combustível e impulso do foguete.',
  'corrida-jet-ski':'Enfrente ondas e procure o lado mais calmo da água.',
  'corrida-patinetes':'Equilibre a bateria e evite buracos no asfalto.',
  'corrida-trenos':'Desça a ladeira sem perder o trenó nas curvas de gelo.',
  'corrida-pinguins':'Deslize no gelo, controlando a inércia nas placas.',
  'corrida-baloes':'Use as correntes de ar, sem subir demais.',
  'corrida-barquinhos':'Reme contra a correnteza e pegue o fluxo favorável.',
  'corrida-maluca':'Troque de veículo em três trechos com características diferentes.',
};

function race(mode, people, rng) {
  const frames = [], lane = between(rng, 0, 100), turns = [19,36,53,71,88],
    safe = turns.map(()=>Math.floor(rng()*3));
  for (const p of people) {
    p.x=0;p.y=between(rng, 10, 90);p.score=0;p.speed=between(rng,.8,1.3);
    p.energy=between(rng,.7,1.2);p.fuel=between(rng,55,85);p.load=between(rng,.3,1);
    p.inertia=0;p.lastGate=-1;p.alive=true;
  }
  for(let tick=0;tick<68;tick++){
    const wind = between(rng,-.6,.6), wave = Math.sin(tick*.55)*.65,
      segment = Math.min(2,Math.floor(tick/23));
    for(const p of people){
      const old=p.x, drift=between(rng,-.18,.18);
      let stride=clamp(p.speed+drift,.15,3);
      switch(mode){
        case 'queda-livre': {
          p.y=clamp(p.y+between(rng,-8,8));
          const gate=Math.floor(p.x/19);
          if(gate>p.lastGate && gate<5){p.lastGate=gate;stride*=Math.abs(p.y-(safe[gate]*28+22))<17?1.3:.28;}
          stride+=.3;break;
        }
        case 'fuga-pedra': {
          const stone=tick*1.32-7;
          if(p.x<stone){p.alive=false;stride*=.25;}
          else stride+=p.energy*.3;break;
        }
        case 'ponte-quebrada': {
          const gate=Math.floor(p.x/20);
          if(gate>p.lastGate && gate<5){p.lastGate=gate;stride*=Math.floor(p.y/34)===safe[gate]?1.55:.16;}
          p.y=clamp(p.y+between(rng,-12,12));break;
        }
        case 'escalada-tigres':
          p.energy=clamp(p.energy+(tick%10===0?.15:-.015),.15,1.2);
          stride*=p.energy*(tick%13===0?.4:1.2);break;
        case 'tigre-kart': {
          const bend=Math.abs(Math.sin(tick*.22+lane));
          p.y=clamp(p.y+between(rng,-5,5));stride*=1.65-bend*Math.abs(p.y-50)/38;break;
        }
        case 'carrinhos-mercado':
          p.load=clamp(p.load+between(rng,-.08,.07),.1,1);
          stride*=1.7-p.load*(tick%17<3?.8:.35);break;
        case 'corrida-foguetes':
          if(p.fuel>2){stride*=2.1;p.fuel-=between(rng,.8,1.7);}
          else stride*=.28;
          p.y=clamp(p.y+wind*5);break;
        case 'corrida-jet-ski':
          p.y=clamp(p.y+between(rng,-7,7));
          stride*=1.25-Math.abs(wave)*(.25+Math.abs(p.y-50)/100);break;
        case 'corrida-patinetes':
          p.fuel-=.8;stride*=p.fuel>10?1.2:.45;
          if(tick%11===0 && rng()<.35)stride*=.2;break;
        case 'corrida-trenos':
          p.inertia=clamp(p.inertia+.025,0,.85);stride*=1+p.inertia;
          if(tick%15===0 && rng()<.35){p.inertia=0;stride*=.2;}break;
        case 'corrida-pinguins':
          p.inertia=clamp(p.inertia+between(rng,-.09,.14),0,1.2);
          stride*=.65+p.inertia;break;
        case 'corrida-baloes':
          p.y=clamp(p.y+wind*8+between(rng,-4,4));
          stride*=.75+Math.max(0,1-Math.abs(p.y-(50+wind*35))/70);break;
        case 'corrida-barquinhos':
          p.y=clamp(p.y+between(rng,-5,5));
          stride*=.75+Math.max(0,Math.sin(tick*.17+p.y*.06))*.75;break;
        case 'corrida-maluca':
          stride*=[1.5, .85, 1.1][segment];
          if(tick===23 || tick===46)stride*=rng()<.55?.4:1.2;break;
      }
      p.x=clamp(old+Math.max(.02,stride));p.score=p.x;
    }
    if(tick%2===0)frames.push(frame(tick,people,{scene:mode,stone:round(tick*1.32-7),
      wind:round(wind),wave:round(wave),fuel:tick<48,segment,safe:tick===67?safe:undefined}));
  }
  return result(people,frames,RACES[mode]);
}

const SURVIVALS={
  'bomba-relogio':'Passe a bomba antes do tempo acabar; quem a segura ao toque é eliminado.',
  'tsunami':'A onda varre uma faixa da praia; encontre espaço antes da água.',
  'ilha-afundando':'A ilha encolhe em anéis; ficar fora da área seca elimina.',
  'chuva-meteoros':'Evite os impactos marcados no mapa.',
  'fuga-vulcao':'A lava sobe; ganhe altura e saia do caminho das pedras.',
  'tigre-congelado':'Vento frio congela tigres parados por muito tempo.',
  'arena-giratoria':'Desvie da haste giratória no instante em que ela passa.',
  'parede-esmagadora':'Escolha o vão correto quando a parede avançar.',
  'furacao':'Resista ao vento e não ultrapasse os limites da arena.',
  'avalanche':'Fuja da neve acumulada e encontre proteção nas encostas.',
  'invasao-alienigena':'Fuja dos feixes luminosos que cruzam a arena.',
};
function survival(mode,people,rng){
  const frames=[],maxTicks=38;
  for(const p of people){p.x=between(rng,10,90);p.y=between(rng,10,90);
    p.score=0;p.alive=true;p.warmth=between(rng,65,95);}
  let carrier=Math.floor(rng()*people.length);
  for(let tick=0;tick<maxTicks;tick++){
    const hazard={x:between(rng,10,90),y:between(rng,10,90),radius:between(rng,8,17)},
      gap=Math.floor(rng()*4),angle=tick*.31,edge=clamp(49-tick*.9,15,49),
      wave=clamp(tick*2.1,0,95),blast=tick%7===6;
    const alive=people.filter(p=>p.alive);
    if(mode==='bomba-relogio' && alive.length)carrier=people.indexOf(alive[Math.floor(rng()*alive.length)]);
    for(const p of alive){
      p.x=clamp(p.x+between(rng,-9,9));p.y=clamp(p.y+between(rng,-9,9));
      let hit=false;
      switch(mode){
        case 'bomba-relogio': hit=blast&&people[carrier]===p;break;
        case 'tsunami': hit=blast&&p.y<wave;break;
        case 'ilha-afundando':hit=blast&&Math.hypot(p.x-50,p.y-50)>edge;break;
        case 'chuva-meteoros':hit=blast&&Math.hypot(p.x-hazard.x,p.y-hazard.y)<hazard.radius;break;
        case 'fuga-vulcao':hit=blast&&(p.y>wave || Math.abs(p.x-hazard.x)<9);break;
        case 'tigre-congelado':
          p.warmth-=Math.abs(p.x-50)>25?between(rng,2,5):between(rng,0,2);
          hit=p.warmth<0;break;
        case 'arena-giratoria':
          hit=blast&&Math.abs(Math.sin(angle-Math.atan2(p.y-50,p.x-50)))<.24;break;
        case 'parede-esmagadora':hit=blast&&Math.floor(p.x/25)!==gap;break;
        case 'furacao': {
          p.x=clamp(p.x+Math.sin(angle)*8);p.y=clamp(p.y+Math.cos(angle)*8);
          hit=blast&&(p.x<12||p.x>88||p.y<12||p.y>88);break;
        }
        case 'avalanche':hit=blast&&p.y>wave&&Math.abs(p.x-hazard.x)>15;break;
        case 'invasao-alienigena':hit=blast&&Math.abs(p.x-hazard.x)<hazard.radius;break;
      }
      if(hit)p.alive=false;
      else p.score=tick+1;
    }
    frames.push(frame(tick,people,{scene:mode,hazard:{x:round(hazard.x),y:round(hazard.y),radius:round(hazard.radius)},
      gap,edge:round(edge),wave:round(wave),angle:round(angle),carrier:people[carrier]?.id,blast}));
  }
  return result(people,frames,SURVIVALS[mode]);
}

function arena(people,rng,king=false){
  const frames=[];let crown=Math.floor(rng()*people.length);
  for(const p of people){p.x=between(rng,5,95);p.y=between(rng,5,95);p.alive=true;p.score=0;}
  for(let tick=0;tick<44;tick++){
    for(const p of people){p.x=clamp(p.x+between(rng,-10,10));p.y=clamp(p.y+between(rng,-10,10));
      const target=people[Math.floor(rng()*people.length)];
      if(king){if(p===people[crown])p.score+=2;
        if(p!==target&&Math.hypot(p.x-target.x,p.y-target.y)<18&&target===people[crown]){crown=people.indexOf(p);p.score+=3;}}
      else if(p!==target&&Math.hypot(p.x-target.x,p.y-target.y)<25){
        p.score+=between(rng,.2,1.5);target.score=Math.max(0,target.score-.2);}
    }
    frames.push(frame(tick,people,{scene:king?'rei-selva':'arena-tigres',crown:people[crown].id}));
  }
  return result(people,frames,king?'Segure a coroa o maior tempo possível; capturas valem pontos.':'Dê golpes de espuma na arena; quem somar mais pontos vence.');
}
function collect(mode,people,rng){
  const frames=[],fish=mode==='pescaria-maluca';
  for(const p of people){p.x=between(rng,5,95);p.y=between(rng,5,95);p.score=0;}
  for(let tick=0;tick<36;tick++){
    const item={x:between(rng,5,95),y:between(rng,5,95),weight:between(rng,1,8)};
    for(const p of people){
      p.x=clamp(p.x+Math.sign(item.x-p.x)*between(rng,0,8));
      p.y=clamp(p.y+Math.sign(item.y-p.y)*between(rng,0,8));
      if(Math.hypot(p.x-item.x,p.y-item.y)<(fish?14:18))
        p.score+=fish?item.weight:Math.max(1,7-Math.floor(item.weight));
    }
    frames.push(frame(tick,people,{scene:mode,item:{x:round(item.x),y:round(item.y)}}));
  }
  return result(people,frames,fish?'Pesque os peixes de maior peso antes que sumam.':'Colete comida espalhada; itens leves dão mais pontos.');
}
function maze(people,rng){
  const frames=[],exit={x:6,y:6},walls=Array.from({length:7},()=>Math.floor(rng()*6));
  for(const p of people){p.x=0;p.y=0;p.score=0;p.alive=true;}
  for(let tick=0;tick<36;tick++){
    for(const p of people){
      if(p.x===6&&p.y===6)continue;
      const alongX=p.x<6&&(p.y===walls[p.x]||rng()<.65);
      if(alongX)p.x++;
      else if(p.y<6)p.y++;
      p.score=(p.x+p.y)*5+(p.x===6&&p.y===6?36-tick:0);
    }
    frames.push(frame(tick,people,{scene:'labirinto-tigres',exit,walls}));
  }
  return result(people,frames,'Encontre a saída do labirinto; sair mais cedo rende bônus.');
}
export const EXTRA_GAMES=new Map([
  ...Object.keys(RACES).map(id=>[id,(people,rng)=>race(id,people,rng)]),
  ...Object.keys(SURVIVALS).map(id=>[id,(people,rng)=>survival(id,people,rng)]),
  ['arena-tigres',(people,rng)=>arena(people,rng)],
  ['rei-selva',(people,rng)=>arena(people,rng,true)],
  ['pescaria-maluca',(people,rng)=>collect('pescaria-maluca',people,rng)],
  ['tigre-faminto',(people,rng)=>collect('tigre-faminto',people,rng)],
  ['labirinto-tigres',maze],
]);
