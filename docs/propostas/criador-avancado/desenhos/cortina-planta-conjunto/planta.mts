import { M, N, bancada, historia } from './story.mts';
const b=bancada(); type P3=[number,number,number]; const H=1350, L=900;
await b.chamar('criador.criar',{nome:'Planta',tipo:'livre',largura:L,profundidade:L,altura:H});
const C=L/2; const mat:any={}; 
const etapa=()=>{const c:any=structuredClone(b.familia()); for(const x of c.corpos) for(const [r,m] of [[/^folha/,'folha'],[/^cabo/,'folha'],[/^caule/,'caule'],[/^terra/,'terra'],[/^vaso/,'barro']] as any) if(r.test(x.id)) x.material=m; return c;};
// 1 vaso: perfil de fora, borda e dentro
const fora:number[][]=[[0,0],[112,0],[120,6],[138,90],[156,190],[168,268],[172,276],[184,280],[187,292],[186,314],[182,320]];
const dentro=[[166,320],[162,314],[160,280],[146,190],[128,90],[112,26],[0,22]];
await b.chamar('criador.corpo',{id:'vaso',nome:'Vaso',material:'comp_branco',forma:{tipo:'torneado',eixo:'z',pontos:[...fora,...dentro],segmentos:72},posicao:[C-187,C-187,0]});
const f1=etapa();
await b.chamar('criador.corpo',{id:'terra',nome:'Terra',material:'comp_nogueira',forma:{tipo:'torneado',eixo:'z',pontos:[[0,22],[108,26],[126,90],[144,190],[157,276],[120,284],[60,290],[0,292]],segmentos:48},posicao:[C-157,C-157,22]});
// 2 caules
const caules:P3[][]=[[[C,C,270],[C+18,C-6,480],[C-14,C+4,720],[C-4,C+12,960],[C+22,C+4,1180]],[[C+12,C-4,520],[C+70,C-30,640],[C+120,C-48,790],[C+138,C-56,960]],[[C-12,C+4,700],[C-62,C+22,790],[C-96,C+44,910],[C-108,C+52,1010]]];
const dd=[[22,9],[13,7],[11,6]];
for(let i=0;i<3;i++) await b.chamar('criador.corpo',{id:'caule'+i,nome:'Caule '+(i+1),material:'comp_nogueira',forma:{tipo:'barra',pontos:caules[i],diametro:dd[i]![0],diametroFim:dd[i]![1],suave:true}});
const f2=etapa();
// curva suave dos caules, para achar ponto e direção
const cat=(p:P3[],t:number):P3=>{const n=p.length-1;const x=Math.min(n-1e-6,t*n),i=Math.floor(x),s=x-i;const e=(k:number)=>p[Math.min(n,Math.max(0,k))]!;return [0,1,2].map(d=>{const m1=i===0?e(1)[d]!-e(0)[d]!:(e(i+1)[d]!-e(i-1)[d]!)/2,m2=i+1===n?e(n)[d]!-e(n-1)[d]!:(e(i+2)[d]!-e(i)[d]!)/2;const s2=s*s,s3=s2*s;return (2*s3-3*s2+1)*e(i)[d]!+(s3-2*s2+s)*m1+(-2*s3+3*s2)*e(i+1)[d]!+(s3-s2)*m2;}) as P3;};
// 3 folha: contorno desenhado (meia largura ao longo do comprimento) + linha do meio curvada
const larg=(t:number)=>Math.pow(Math.sin(Math.PI*Math.pow(t,0.86)),0.8);
const folha=(p:P3,az:number,el0:number,curva:number,comp:number,la:number,gira:number)=>{ const NI=9,NJ=7; const grade:number[][][]=[]; const meio:P3[]=[]; let r=0,z=0,ult=0;
 const cab=comp*0.17; const u=[Math.cos(az),Math.sin(az)], n=[-Math.sin(az),Math.cos(az)]; const e0=el0; const base:P3=[p[0]+u[0]!*cab*Math.cos(e0),p[1]+u[1]!*cab*Math.cos(e0),p[2]+cab*Math.sin(e0)];
 for(let i=0;i<=NI;i++){const t=i/NI; const e=e0-curva*Math.pow(t,1.3); if(i){r+=comp/NI*Math.cos((e+ult)/2);z+=comp/NI*Math.sin((e+ult)/2);} ult=e; const w=Math.max(1.2,la/2*(t>=1?0:larg(Math.max(t,0.012)))); const m:P3=[base[0]+u[0]!*r,base[1]+u[1]!*r,base[2]+z]; meio.push(m); const lin:number[][]=[];
  for(let j=0;j<NJ;j++){const s=(j/(NJ-1)-0.5)*2; const lat=s*w*Math.cos(0.3), sobe=Math.abs(s)*w*Math.sin(0.3)+ (Math.abs(s)>0.9? w*0.05*Math.sin(t*14+gira*5):0); const g=s*w*Math.sin(gira)*0.5; lin.push([m[0]+n[0]!*lat-u[0]!*Math.sin(e)*sobe,m[1]+n[1]!*lat-u[1]!*Math.sin(e)*sobe,m[2]+Math.cos(e)*sobe+g].map(v=>Math.round(v*10)/10));} grade.push(lin);} 
 return {grade,meio,base}; };
let k=0; const rng=(s:number)=>{const x=Math.sin(s*127.1+3.7)*43758.5453;return x-Math.floor(x);}; const feitas:any[]=[];
const poe=async(c:number,t:number,az:number,el:number,cv:number,comp:number)=>{const p=cat(caules[c]!,t); const q=folha(p,az,el,cv,comp,comp*0.44,(rng(k+9)-0.5)*0.9); const id=String(k++); feitas.push({p,...q,az,el,comp});
 await b.chamar('criador.corpo',{id:'folha'+id,nome:'Folha '+id,material:'comp_sage',forma:{tipo:'casca',grade:q.grade,espessura:1.6,subdivisao:1}});
 await b.chamar('criador.corpo',{id:'cabo'+id,nome:'Cabo '+id,material:'comp_sage',forma:{tipo:'barra',pontos:[p,[(p[0]+q.base[0])/2,(p[1]+q.base[1])/2,(p[2]+q.base[2])/2+1],[q.base[0],q.base[1],q.base[2]]],diametro:5}}); };
const G=137.508*Math.PI/180;
await poe(0,1,-0.35,0.75,1.15,235); const fUma=etapa();
const n0=13; for(let i=0;i<n0;i++){const t=0.97-0.60*i/(n0-1); const v=rng(i+1); await poe(0,t,-0.35+G*(i+1)+(v-.5)*.35,0.95-0.75*i/(n0-1)+(v-.5)*.2,1.0+0.5*rng(i+40),235+65*Math.min(1,i/5)+30*(v-.5));}
for(const [c,n,a0] of [[1,8,0.2],[2,7,2.4]] as any) for(let i=0;i<n;i++){const v=rng(i+20*c);await poe(c,1-0.66*i/(n-1),a0+G*i+(v-.5)*.35,1.1-0.85*i/(n-1)+(v-.5)*.2,1.0+0.5*rng(i+60*c),200+55*Math.min(1,i/4)+25*(v-.5));}
const f4=etapa(); console.log('folhas',k,'corpos',f4.corpos.length,'alt',Math.max(...feitas.flatMap(f=>f.grade.flat().map((p:any)=>p[2]))));
const h=historia('planta',{L:600,P:600,A:H,az:-28,el:14,zoom:1.3}); const perfil=(r:number,z:number):P3=>[C+r*Math.cos(-0.49),C+r*Math.sin(-0.49),z];
h.quadro({titulo:'Desenhar meio perfil e girar',ferramenta:'Torneado desenhado',modo:'modelar',familia:f1,novo:['vaso'],zoom:3.1,alvo:[C,C,175],el:24,anot:[{t:'linha',pontos:true,cor:'laranja',pts:[[0,0],[112,0],[138,90],[156,190],[168,268],[187,292],[182,320]].map(([r,z])=>perfil(r!,z!))},{t:'linha',pts:[perfil(0,-10),perfil(0,410)]},{t:'linha',cor:'laranja',pts:Array.from({length:30},(_,i)=>{const a=-0.49+0.35+ i/29*5.1;return [C+90*Math.cos(a),C+90*Math.sin(a),395] as P3;})},{t:'seta',de:[C+90*Math.cos(4.90),C+90*Math.sin(4.90),395],ate:[C+92*Math.cos(5.35),C+92*Math.sin(5.35),395],texto:'360°'},{t:'cota',de:[C-245,C,0],ate:[C-245,C,320],texto:'320'}]});
h.quadro({titulo:'Desenhar os caules',ferramenta:'Tubo desenhado',modo:'modelar',familia:f2,novo:['caule0','caule1','caule2'],zoom:1.55,alvo:[C,C,790],anot:[{t:'linha',pontos:true,cor:'laranja',pts:[0,.25,.5,.75,1].map(t=>cat(caules[0]!,t))},{t:'selo',p:[C+2,C,310],texto:'nasce na terra',lado:'dir'},{t:'alca',p:caules[1]![3]},{t:'alca',p:caules[2]![3]},{t:'selo',p:caules[0]![4],texto:'afina de 22 para 9',lado:'cima'}] as any});
const F=feitas[0]; const ux=[Math.cos(F.az),Math.sin(F.az)], nn=[-Math.sin(F.az),Math.cos(F.az)]; const plano=(t:number,s:number):P3=>{const r=F.comp*t; return [F.base[0]+ux[0]*r+nn[0]*s*F.comp*.22+nn[0]*-230,F.base[1]+ux[1]*r+nn[1]*s*F.comp*.22+nn[1]*-230,F.base[2]];};
const ts=[0,.12,.3,.5,.7,.88,1]; const cont=[...ts.map(t=>plano(t,t===0||t===1?0:larg(t))),...ts.slice(1,-1).reverse().map(t=>plano(t,-larg(t)))];
h.quadro({titulo:'Desenhar uma folha e curvar',ferramenta:'Casca por cortes',modo:'modelar',familia:fUma,novo:['folha0'],zoom:4.3,el:38,az:-12,alvo:[C+120,C-130,1205],anot:[{t:'linha',pontos:true,fechada:true,cor:'laranja',pts:cont},{t:'linha',pts:F.meio},{t:'seta',de:[F.meio[9][0]+40*ux[0]!,F.meio[9][1]+40*ux[1]!,F.meio[9][2]+85],ate:[F.meio[9][0]+12*ux[0]!,F.meio[9][1]+12*ux[1]!,F.meio[9][2]+18],texto:''},{t:'alca',p:F.meio[9]},{t:'cota',de:[cont[0]![0]+nn[0]!*-75,cont[0]![1]+nn[1]!*-75,cont[0]![2]],ate:[cont[6]![0]+nn[0]!*-75,cont[6]![1]+nn[1]!*-75,cont[6]![2]],texto:'235'}] as any});
h.quadro({titulo:'Espalhar as folhas no caule',ferramenta:'Distribuir e repetir',modo:'modelar',familia:f4,zoom:1.14,alvo:[C,C,665],anot:[{t:'selo',p:[C+243,C-129,535],texto:`${k} cópias ligadas`,lado:'dir'}] as any});
h.gravar();
const f0:any=structuredClone(b.familia()); await b.chamar('criador.medidas',{altura:1620,largura:1080}); const caixaDe=(f:any)=>{const r:any=(N as any).resolverFamilia(f);return JSON.stringify(r.caixaCorpos);}; console.log('ANTES',caixaDe(f0),'DEPOIS',caixaDe(b.familia()));
