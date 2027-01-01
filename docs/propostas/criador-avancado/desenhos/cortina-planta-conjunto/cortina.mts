import { M, N, bancada, historia } from './story.mts';
const g: any = M; const b = bancada(); type P3=[number,number,number];
const L=2400, H=2600, Y=150, NP=9, PANO=2.2;
await b.chamar('criador.criar',{nome:'Cortina',tipo:'livre',largura:L,profundidade:260,altura:H});
const cor=(f:any,m:any)=>{const c=structuredClone(f); for(const x of c.corpos) if(m[x.id]) x.material=m[x.id]; return c;};
// contexto: parede do projeto com a janela
await b.chamar('criador.lote',{corpos:[
 {id:'parede',material:'comp_branco',forma:{tipo:'contorno',eixo:'y',inicio:262,comprimento:40,pontos:[[-260,0],[2660,0],[2660,2600],[-260,2600]],furos:[{tipo:'retangulo',centro:[1200,1500],largura:1500,altura:1300}]}},
 {id:'quadro',material:'comp_aluminio',forma:{tipo:'contorno',eixo:'y',inicio:262,comprimento:45,pontos:[[440,840],[1960,840],[1960,2160],[440,2160]],furos:[{tipo:'retangulo',centro:[1200,1500],largura:1420,altura:1220}]}},
 {id:'montante',material:'comp_aluminio',forma:{tipo:'caixa',tamanho:[50,35,1216]},posicao:[1175,266,892]},
 {id:'vidro',material:'comp_vidro_incolor',forma:{tipo:'caixa',tamanho:[1430,6,1230]},posicao:[485,282,885]},
 {id:'trilho',nome:'Trilho',material:'comp_aluminio',forma:{tipo:'contorno',eixo:'x',inicio:0,comprimento:L,pontos:[[Y-15,2568],[Y-5,2568],[Y-5,2572],[Y-11,2572],[Y-11,2596],[Y+11,2596],[Y+11,2572],[Y+5,2572],[Y+5,2568],[Y+15,2568],[Y+15,2600],[Y-15,2600]]}},
]});
const etapa=()=>cor(b.familia(),{parede:'parede'}); const f1=etapa();
// pano: malha da folha do próprio Hestia, com topo no trilho
const HP=2555, W0=L/2; const amp=g.amplitudeDePrega(W0*PANO/1000,W0/1000,NP)*1000; console.log('profundidade da prega',amp.toFixed(1)); const PD=2*amp+12;
const folha=(s:number)=>g.gerarCortinaCaida({largura:W0/1000,profundidade:PD/1000,altura:HP/1000,pregas:NP,semente:s});
const malhaForma=(pos:number[],idx:number[])=>{ const mn=[9e9,9e9,9e9],mx=[-9e9,-9e9,-9e9]; for(let i=0;i<pos.length;i++){const k=i%3; mn[k]=Math.min(mn[k]!,pos[i]!); mx[k]=Math.max(mx[k]!,pos[i]!);} const q=pos.map((v,i)=>Math.round((v-mn[i%3]!)*1e5)/1e5); const d=mx.map((v,k)=>v-mn[k]!); return {forma:{tipo:'malha',largura:d[0]!*1000,profundidade:d[1]!*1000,altura:d[2]!*1000,posicoes:q,indices:idx,dimensaoBase:d.map(v=>Math.round(v*1e5)/1e5)},min:mn.map(v=>v*1000)}; };
const por=async(id:string,m:any,nome:string)=>b.chamar('criador.corpo',{id,nome,material:'comp_tecido_linho',forma:m.forma,posicao:m.min});
const desloca=(m:any,dx:number)=>m.posicoes.map((v:number,i:number)=>i%3===0?v+dx/1000:i%3===1?v+(Y-PD/2)/1000:v+0.013);
const e0=folha(1), d0=folha(2);
const t0=Date.now(); folha(3); console.log('ms para gerar uma folha',Date.now()-t0);
await por('esq',malhaForma(desloca(e0,0),e0.indices),'Folha esquerda'); const f3=etapa();
{ const x:any=structuredClone(b.familia()); const c=x.corpos.find((k:any)=>k.id==='esq'); x.parametros.push({id:'pano',nome:'Pano',tipo:'numero',escopo:'instancia',padrao:2.2}); const q=Number(c.forma.altura); c.forma.largura='L / 2'; c.forma.altura='A - 47'; c.forma.profundidade=`2 * sqrt((L / 2 * 2.2 / 9) * (L / 2 * 2.2 / 9) - (L / 2 / 9) * (L / 2 / 9)) / 4 + 12`; x.corpos=[c]; for(const v of [{L:2400,A:2600},{L:2880,A:2600},{L:2400,A:2900}]){ const r:any=(N as any).resolverFamilia(x,{valores:v}); console.log('FOLHA COM FORMULA',JSON.stringify(v),JSON.stringify(r.caixaCorpos),JSON.stringify(r.erros).slice(0,200)); } }
// prender: cada coluna de pano guarda o comprimento e passa pela abraçadeira
const ZT=870; const sm=(a:number,c:number,x:number)=>{const t=Math.min(1,Math.max(0,(x-a)/(c-a)));return t*t*(3-2*t);};
const prende=(m:any,espelho:boolean)=>{ const pos:number[]=[]; const zt=ZT, top=HP+13;
 const borda=(u:number,z:number)=>{ let x0:number,x1:number; if(z>=zt){const t=(z-zt)/(top-zt); x0=10+30*(1-t)*(1-t)*0; x1=150+(W0-150)*Math.pow(t,0.42); x0=25*(1-t);} else {const t=(zt-z)/zt; x0=25-35*sm(0,0.9,t); x1=150+230*(1-Math.pow(1-t,1.7));} return x0+(x1-x0)*u; };
 const N=220; const cols=new Map<number,number[][]>();
 const caminho=(u:number)=>{const k=Math.round(u*600); let c=cols.get(k); if(!c){c=[];let s=0,px=borda(k/600,top),pz=top;c.push([0,px,pz]);for(let i=1;i<=N;i++){const z=top-(top+40)*i/N;const x=borda(k/600,z);s+=Math.hypot(x-px,z-pz);c.push([s,x,z]);px=x;pz=z;}cols.set(k,c);}return c;};
 for(let i=0;i<m.posicoes.length;i+=3){ const u=m.posicoes[i]*1000/W0, y=m.posicoes[i+1]*1000-PD/2, v=1-m.posicoes[i+2]*1000/HP; const s=v*HP; const c=caminho(Math.min(1,Math.max(0,u))); let j=1; while(j<c.length-1&&c[j]![0]!<s)j++; const a=c[j-1]!,d=c[j]!; const t=Math.min(1,(s-a[0]!)/(d[0]!-a[0]!)); let x=a[1]!+(d[1]!-a[1]!)*t; const z=a[2]!+(d[2]!-a[2]!)*t;
  const ap=Math.exp(-Math.pow((z-zt)/150,2)); const yy=Y+y*(1-0.62*ap); if(espelho)x=L-x; pos.push(x/1000,yy/1000,z/1000);} 
 const idx=espelho?m.indices.flatMap((_:number,i:number,a:number[])=>i%3===0?[a[i],a[i+2],a[i+1]]:[]):m.indices; return malhaForma(pos,idx); };
await por('esq',prende(e0,false),'Folha esquerda'); await por('dir',prende(d0,true),'Folha direita');
// abraçadeira e gancho na parede
const anel=(cx:number,a:number,c:number,n=40)=>Array.from({length:n},(_,i)=>{const t=2*Math.PI*i/n;return [cx+a*Math.cos(t),Y+c*Math.sin(t)];});
const tira=async(id:string,cx:number,rot:number)=>b.chamar('criador.corpo',{id,nome:'Abraçadeira',material:'comp_tecido_camurca',forma:{tipo:'contorno',eixo:'z',comprimento:64,boleado:2,suave:true,pontos:anel(0,82,43).map(([x,y])=>[x,y!-Y]),furos:[{tipo:'pontos',pontos:anel(0,76,37).map(([x,y])=>[x,y!-Y])}]},posicao:[cx-82,Y-43,ZT-32],rotacao:[0,rot,0]});
await tira('tiraE',88,14); await tira('tiraD',L-88,-14);
for(const [id,x] of [['gE',0],['gD',L]] as any) await b.chamar('criador.corpo',{id:'gancho'+id,nome:'Gancho de parede',material:'comp_latao',forma:{tipo:'barra',pontos:[[x,262,ZT+22],[x,175,ZT+22],[x+(x?-10:10),160,ZT+40]],diametro:10}});
for(const [id,x0] of [['pE',0],['pD',1]] as any) await b.chamar('criador.corpo',{id:'patim'+id,nome:'Patins',material:'comp_branco',forma:{tipo:'caixa',tamanho:[8,8,26]},posicao:[x0?L-W0+W0/NP/2:W0/NP/2,Y-4,2558],matriz:{tipo:'linear',quantidade:NP,passo:[W0/NP,0,0]}});
const conf=await b.chamar('criador.conferir',{}).catch((e:any)=>e.message); console.log(JSON.stringify(conf).slice(0,600));
const f4=etapa(); const h=historia('cortina',{L,P:260,A:H,az:-24,el:12,zoom:1.2});
const onda=(n:number):P3[]=>Array.from({length:NP*n+1},(_,i)=>[W0*i/(NP*n),Y-amp*Math.cos(2*Math.PI*i/n),2556] as P3);
const cx={t:'caixa',min:[0,0,0],max:[L,260,H]} as any;
h.quadro({titulo:'Puxar o trilho sobre a janela',ferramenta:'Desenhar e puxar',modo:'modelar',familia:f1,novo:['trilho'],anot:[{t:'alca',p:[0,Y,2584]},{t:'seta',de:[1300,Y-60,2470],ate:[2250,Y-60,2470]},{t:'cota',de:[0,0,-90],ate:[L,0,-90],texto:'2400'},{t:'cota',de:[-140,0,0],ate:[-140,0,H],texto:'2600'},{t:'selo',p:[880,Y,2570],texto:'encostado no teto',lado:'baixo'}]});
h.quadro({titulo:'Desenhar a linha de cima do pano',ferramenta:'Pano pela linha',modo:'modelar',familia:f1,zoom:2.7,el:42,az:-20,alvo:[720,100,2440],anot:[{t:'linha',pts:onda(12)},{t:'linha',pontos:true,cor:'laranja',pts:[[0,Y,2556],[W0,Y,2556]]},{t:'seta',de:[W0+330,Y-170,2556],ate:[W0+60,Y-170,2556],texto:''},{t:'cota',de:[0,-190,2500],ate:[W0,-190,2500],texto:'2640 de pano em 1200'}]});
h.quadro({titulo:'Puxar para baixo: o pano cai',ferramenta:'Pano pela linha',modo:'modelar',familia:f3,novo:['esq'],anot:[{t:'linha',pts:onda(12)},{t:'seta',de:[W0/2,-20,1500],ate:[W0/2,-20,500],texto:''},{t:'alca',p:[W0/2,Y-amp,14]},{t:'cota',de:[W0+110,Y,15],ate:[W0+110,Y,2556],texto:'2540'},{t:'selo',p:[20,Y-amp,30],texto:'15 mm do piso',lado:'esq'}]});
h.quadro({titulo:'Puxar com a mão e prender',ferramenta:'Mão no pano',modo:'modelar',familia:f4,anot:[{t:'alca',p:[1080,Y-60,1300]},{t:'seta',de:[1040,Y-60,1280],ate:[330,Y-60,900],texto:''},{t:'selo',p:[L-250,Y-60,330],texto:'espelhada',lado:'esq'}]});
h.gravar(); console.log(f4.corpos.map((c:any)=>c.id).join(' '));
