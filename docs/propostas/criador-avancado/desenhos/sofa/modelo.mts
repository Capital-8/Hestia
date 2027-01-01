import { bancada } from './story.mts';
import { suavizar } from '../../../../../apps/web/src/actions/criador/formas.ts';
// Sofa generico de 3 lugares (e parentes). mm, frente em y=0. Tudo por acoes do criador.
export let L=2100, N=3; export const P=850,A=840,BR=180,ZB=150,ZT=262;
export const medir=(l:number,n:number)=>{L=l;N=n;}; export const W=()=>(L-2*BR)/N;
const MAD='comp_madeira_clara', ESP='comp_offwhite', ZH=600, TC=ZT+36; // ZH topo do braco, TC topo da espuma do assento
type V=[number,number,number];
export const cx=(id:string,min:V,t:V,material=MAD,boleado=2,nome=id)=>({id,nome,forma:{tipo:'caixa',tamanho:t,...(boleado?{boleado}:{})},posicao:min,material});
const br=(id:string,a:V,b:V,secao:any=[45,45,2],material=MAD)=>({id,nome:id,forma:{tipo:'barra',pontos:[a,b],secao},material});
export const quadro=()=>{const o:any[]=[];
  o.push(cx('travF',[60,70,ZB+6],[L-120,30,106]),cx('travT',[60,745,ZB+6],[L-120,30,106]));
  const k=N+1; for(let i=0;i<k;i++){const x=i===0?60:i===k-1?L-90:BR+i*W()-15;o.push(cx('trans'+i,[x,100,ZB+6],[30,645,106]));}
  for(const [s,x] of [['E',62],['D',L-62-45]] as any) o.push(cx('bF'+s,[x,70,ZT],[45,45,265]),cx('bM'+s,[x,400,ZT],[45,45,265]),cx('bT'+s,[x,700,ZT],[45,45,265]),cx('bC'+s,[x,70,ZT+265],[45,675,30]));
  return o;};
export const montantes=()=>{const xs=[85];for(let i=1;i<N;i++)xs.push(BR+i*W());xs.push(L-85);return xs.map((x,i)=>br('mont'+i,[x,765,ZB+20],[x,800,768]));};
export const travTopo=()=>br('topo',[62,801,780],[L-62,801,780],[45,40,2]);
export const perc=()=>{const o:any[]=[],C='comp_grafite',n=Math.round((L-2*BR)/118);const p=(L-2*BR)/n;
  for(let i=0;i<n;i++)o.push(cx('pv'+i,[BR+(i+.5)*p-28,72,ZT],[56,700,3],C,0));
  for(let j=0;j<4;j++)o.push(cx('ph'+j,[100,165+j*150,ZT+3],[L-200,56,3],C,0));return o;};
export const percCostas=()=>[0,1,2].map(j=>br('pc'+j,[70,757+j*7,420+j*110],[L-70,757+j*7,420+j*110],[4,56],'comp_grafite'));
// silhueta do braco [x,z], vista de frente; 1 = quina
export const sil:number[][]=[[36,ZB+2,1],[BR-4,ZB+2,1],[BR-2,290],[BR,450],[BR-4,540],[BR-34,585],[BR-88,ZH],[30,585],[2,536],[6,462],[24,376],[34,280]];
const espelha=(p:number[][])=>[...p].reverse().map(q=>[L-q[0],...q.slice(1)]);
export const braco=(s:'E'|'D',material=ESP,y0=18,comp=P-36)=>({id:'braco'+s,nome:s==='E'?'Braço esquerdo':'Braço direito',forma:{tipo:'contorno',eixo:'y',pontos:s==='E'?sil:espelha(sil),suave:true,passos:10,inicio:y0,comprimento:comp,boleado:14},material});
export const silCurva=(rec=0,passos=5)=>{const c=suavizar(sil,true,passos,2);if(!rec)return c;const n=c.length;return c.map((p,i)=>{const a=c[(i-1+n)%n],b=c[(i+1)%n];const q=sil.find(s=>s[2]===1&&Math.hypot(s[0]-p[0],s[1]-p[1])<.5);if(q)return [p[0]+(p[0]<100?rec:-rec),p[1]+rec];const dx=b[0]-a[0],dz=b[1]-a[1],m=Math.hypot(dx,dz);return [p[0]-dz/m*rec,p[1]+dx/m*rec];});};
export const vivoBraco=(s:'E'|'D',material:string)=>{const c=silCurva(9);return {id:'vivoB'+s,nome:'Vivo do braço',forma:{tipo:'barra',pontos:c.map(p=>[s==='E'?p[0]:L-p[0],15,p[1]]),fechado:true,diametro:10},material};};
export const espAss=(x1=L-BR+10,material=ESP)=>cx('espAss',[BR-10,62,ZT+6],[x1-BR+10,690,30],material,8,'Espuma do assento');
export const saia=(material=ESP)=>cx('saia',[36,34,ZB],[L-72,P-62,TC-ZB],material,16,'Base revestida');
export const costas=(material=ESP)=>({id:'costas',nome:'Costas',forma:{tipo:'contorno',eixo:'x',pontos:[[690,ZT-20,1],[P-22,ZT-100,1],[P-14,500],[P-2,760],[P-12,800],[P-50,816],[P-92,800],[P-104,750],[724,520]],suave:true,passos:10,inicio:40,comprimento:L-80,boleado:22},material});
export const ASS={b:112,p:46,y:14,d:660};
export const assento=(i:number,material=ESP,o:any={})=>({id:'ass'+i,nome:'Almofada de assento',tamanho:[W()-3,ASS.d,ASS.b+(o.pressao??ASS.p)],posicao:[BR+1.5+i*W(),ASS.y,TC],material,opcoes:{pressao:ASS.p,raioCanto:38,vivo:true,vivoDiametro:10,vincoBorda:.75,divisoes:24,...o}});
export const encosto=(i:number,material=ESP,o:any={})=>({id:'enc'+i,nome:'Almofada de encosto',tamanho:[W()-6,385,200],rotacao:[77,0,0],posicao:[BR+3+i*W(),470,ZT+150],material,opcoes:{pressao:58,pressaoBase:30,raioCanto:60,vivo:true,vivoDiametro:10,vincoBorda:.5,divisoes:24,...o}});
export const pes=(material='comp_nogueira')=>{const xs=L>1500?[110,L/2,L-110]:[110,L-110];return xs.flatMap((x,i)=>[100,P-100].map((y,j)=>({id:`pe${i}${j}`,nome:'Pé',forma:{tipo:'torneado',eixo:'z',pontos:[[15,0],[17,4],[27,ZB-4],[27,ZB+4]]},posicao:[x-27,y-27,0],material})));};
export const solta=(id:string,pos:V,rot:V,material:string,t=430)=>({id,nome:'Almofada solta',tamanho:[t,t,170],rotacao:rot,posicao:pos,material,opcoes:{pressao:76,pressaoBase:76,raioCanto:34,vivo:true,vivoDiametro:7,vincoBorda:.1,divisoes:24}});
const idx=()=>Array.from({length:N},(_,i)=>i);
export const pronto=(T:string)=>[saia(T),braco('E',T),braco('D',T),vivoBraco('E',T),vivoBraco('D',T),costas(T),...idx().map(i=>assento(i,T)),...idx().map(i=>encosto(i,T)),...pes()];
export const novo=async(nome='Sofá',l=L,p=P,a=A)=>{const b=bancada();await b.chamar('criador.criar',{nome,tipo:'livre',largura:l,profundidade:p,altura:a});return b;};
// almofada solta cheia: malha do gerador do proprio Hestia (travesseiro), posta pela acao de poligonos
import { M as MM } from './story.mts';
export const cheia=(id:string,centro:V,rot:V,material:string,t=440,esp=170)=>{const m=(MM as any).gerarMalhaEstofado({larguraM:t/1000,profundidadeM:t/1000,alturaM:esp/1000,fofo:.55,costura:true,travesseiro:true,segmentos:16});
  const v:number[][]=[];for(let i=0;i<m.posicoes.length;i+=3)v.push([m.posicoes[i]*1000,m.posicoes[i+1]*1000,m.posicoes[i+2]*1000]);const f:number[][]=[];for(let i=0;i<m.indices.length;i+=3)f.push([m.indices[i],m.indices[i+1],m.indices[i+2]]);
  // gira em graus (x depois z) em volta do centro e solta no lugar
  const a=rot[0]*Math.PI/180,g=rot[2]*Math.PI/180,r=rot[1]*Math.PI/180;const w=v.map(([x,y,z])=>{x-=t/2;y-=t/2;z-=esp/2;[x,y]=[x*Math.cos(r)-y*Math.sin(r),x*Math.sin(r)+y*Math.cos(r)];[y,z]=[y*Math.cos(a)-z*Math.sin(a),y*Math.sin(a)+z*Math.cos(a)];[x,y]=[x*Math.cos(g)-y*Math.sin(g),x*Math.sin(g)+y*Math.cos(g)];return [x+centro[0],y+centro[1],z+centro[2]].map(q=>Math.round(q*100)/100);});
  return {id,nome:'Almofada solta',forma:{tipo:'poligonos',vertices:w,faces:f},material};};
// face capitone: malha de altura com botoes em losango (o que o "esculpir" teria de gerar)
export const capitone=(id:string,l:number,a:number,e:number,pos:V,material:string,px=200,pz=170,fundo=42)=>{const nx=Math.round(l/21.25),nz=Math.round(a/21.4);const v:number[][]=[],f:number[][]=[];
  const alt=(x:number,z:number)=>{const X=(x-l/2)/px,Z=(z-a/2)/pz;const u=X+Z,w=X-Z;const pu=Math.abs(Math.sin(Math.PI*u)),pw=Math.abs(Math.sin(Math.PI*w));const b=Math.pow(pu*pw,.42);const bd=Math.min(1,Math.min(x,l-x,z,a-z)/60);return b*(.35+.65*Math.sqrt(Math.max(0,bd*(2-bd))));};
  for(let j=0;j<=nz;j++)for(let i=0;i<=nx;i++){const x=i/nx*l,z=j/nz*a;v.push([x+pos[0],pos[1]+fundo*(1-alt(x,z)),z+pos[2]]);}
  const I=(i:number,j:number)=>j*(nx+1)+i;for(let j=0;j<nz;j++)for(let i=0;i<nx;i++)f.push([I(i,j),I(i+1,j),I(i+1,j+1),I(i,j+1)]);
  const aro:number[]=[];for(let i=0;i<nx;i++)aro.push(I(i,0));for(let j=0;j<nz;j++)aro.push(I(nx,j));for(let i=nx;i>0;i--)aro.push(I(i,nz));for(let j=nz;j>0;j--)aro.push(I(0,j));
  const n=v.length;for(const k of aro)v.push([v[k][0],pos[1]+e,v[k][2]]);const c=v.length;v.push([pos[0]+l/2,pos[1]+e,pos[2]+a/2]);
  for(let k=0;k<aro.length;k++){const q=(k+1)%aro.length;f.push([aro[k],n+k,n+q,aro[q]]);f.push([c,n+q,n+k]);}
  return {id,nome:'Face capitonê',forma:{tipo:'poligonos',vertices:v,faces:f,subdivisao:1},material};};
