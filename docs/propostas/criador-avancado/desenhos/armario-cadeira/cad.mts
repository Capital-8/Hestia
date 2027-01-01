import { bancada, historia, N, M } from '../story.mts';
const L=450,P=520,A=900; const n:any=N;
const W=process.env.W??'comp_carvalho'; const b=bancada(); await b.chamar('criador.criar',{nome:'Cadeira',tipo:'livre',largura:L,altura:A,profundidade:P});
const fr=[[452,0,1],[412,240],[405,430],[429,660],[482,A,1]], tr=[[509,A,1],[463,660],[447,430],[451,240],[486,0,1]];
const c=(o:any)=>b.chamar('criador.corpo',{material:W,...o}).catch((x:any)=>console.log(o.id,x.message));
const par={espelho:{eixo:'x'}};
// 1: pé de trás
await c({id:'peT',nome:'Pé de trás',forma:{tipo:'contorno',eixo:'x',pontos:[...fr,...tr],comprimento:32,inicio:0,suave:true,boleado:3}});
const f1=structuredClone(b.familia());
await c({id:'peT',nome:'Pé de trás',forma:{tipo:'contorno',eixo:'x',pontos:[...fr,...tr],comprimento:32,inicio:0,suave:true,boleado:3},...par});
// 2: pé da frente e travessas; a espiga (10 x alt-16, 20 de comprimento) entra no pé
await c({id:'peF',nome:'Pé da frente',forma:{tipo:'caixa',tamanho:[34,34,428],boleado:3},posicao:[0,0,0],...par});
const trav=async(id:string,nome:string,z:number,h:number,y0:number,y1:number,x:number)=>c({id,nome,forma:{tipo:'contorno',eixo:'z',pontos:[[x,y0+20],[x+5,y0+20],[x+5,y0],[x+15,y0],[x+15,y0+20],[x+20,y0+20],[x+20,y1-20],[x+15,y1-20],[x+15,y1],[x+5,y1],[x+5,y1-20],[x,y1-20]],comprimento:h,inicio:z},...par});
await trav('travL','Travessa do lado',360,68,14,426,7); await trav('travLb','Travessa baixa do lado',170,34,14,441,7);
const frente=async(id:string,nome:string,z:number,h:number,y:number,x0=14,x1=L-14)=>c({id,nome,forma:{tipo:'contorno',eixo:'z',pontos:[[x0+20,y],[x1-20,y],[x1-20,y+5],[x1,y+5],[x1,y+15],[x1-20,y+15],[x1-20,y+20],[x0+20,y+20],[x0+20,y+15],[x0,y+15],[x0,y+5],[x0+20,y+5]],comprimento:h,inicio:z}});
await frente('travF','Travessa da frente',360,68,7); await frente('travT','Travessa de trás',360,68,417); 
const f2=structuredClone(b.familia());
// 3: encosto: travessa baixa, travessa de cima curva, ripas
console.log((b.familia() as any).corpos.length);
const arco=(y:number,fl:number,esp:number,x0=12,x1=L-12)=>{const k=14,a:any[]=[],d:any[]=[];for(let i=0;i<=k;i++){const t=i/k,x=x0+(x1-x0)*t,s=4*t*(1-t)*fl;a.push([x,y+s]);d.unshift([x,y+s+esp]);}return [...a,...d];};
const incl=-Math.atan2(70,360)*180/Math.PI; // encosto deita para trás
// travessa do alto e de baixo do encosto: arco na planta, deitado com o pé
await c({id:'encB',nome:'Travessa baixa do encosto',forma:{tipo:'contorno',eixo:'z',pontos:arco(0,16,20),comprimento:40,boleado:2},posicao:[12,419,545]});
await c({id:'encC',nome:'Travessa de cima do encosto',forma:{tipo:'contorno',eixo:'z',pontos:arco(0,16,22),comprimento:72,boleado:4},rotacao:[-12,0,0],posicao:[12,466,822]});
const rl=34,nr=5,gap=(L-64-nr*rl)/(nr+1),C=267;
const ripas:any[]=[];
for(let i=0;i<nr;i++){const x=32+gap*(i+1)+rl*i,t=(x+rl/2-12)/(L-24),sag=4*t*(1-t)*16; const id='ripa'+(i+1); ripas.push(id);
 await c({id,nome:'Ripa do encosto',forma:{tipo:'contorno',eixo:'y',pontos:[[5,0],[rl-5,0],[rl-5,12],[rl,12],[rl,C-12],[rl-5,C-12],[rl-5,C],[5,C],[5,C-12],[0,C-12],[0,12],[5,12]],comprimento:10},rotacao:[78,0,0],posicao:[x,423.5+sag,573]});}
console.log('vao entre ripas',gap);
const f3m=structuredClone(b.familia()) as any; 
const sobe=(f:any,dy:number,dz:number)=>{const g=structuredClone(f); const q=g.corpos.find((k:any)=>k.id==='encC').quadro.origem; q[1]=`(${q[1]}) + ${dy}`; q[2]=`(${q[2]}) + ${dz}`; return g;};
const f3=sobe(f3m,13,62);
await c({id:'assento',nome:'Assento',forma:{tipo:'contorno',eixo:'z',pontos:[[-4,-8],[L+4,-8],[L+4,402],[L-34,402],[L-34,446],[34,446],[34,402],[-4,402]],comprimento:22,inicio:428,boleado:5}});
const ff:any=b.familia(); for(const k of ff.corpos) if(/^pe|^ripa/.test(k.id)) k.variarVeio='cruzado';
for(const g of [f1,f2,f3] as any) for(const k of g.corpos) if(/^pe|^ripa/.test(k.id)) k.variarVeio='cruzado';
const f4=structuredClone(ff);
console.log(JSON.stringify(await b.chamar('criador.conferir',{})).slice(0,1500));
const h=historia('cadeira',{L,P,A,zoom:1.0,el:22});
const lado=(p:number[])=>[0,p[0],p[1]];
h.quadro({titulo:'Desenhe o pé de trás de lado',ferramenta:'Desenhar e puxar',modo:'modelar',familia:f1,novo:['peT'],az:-68,el:12,anot:[{t:'caixa',min:[0,0,0],max:[L,P,A]},{t:'plano',pts:[[0,0,0],[0,P,0],[0,P,A],[0,0,A]]},{t:'linha',pts:[...fr,...tr].map(lado) as any,pontos:true,fechada:true},{t:'seta',de:[32,430,560],ate:[290,430,560],texto:'32 mm'}]});
h.quadro({titulo:'Barra de um pé ao outro',ferramenta:'Barra entre dois pontos',modo:'modelar',familia:f2,novo:['travL','travLb','travF','travT'],anot:[{t:'linha',pts:[[17,-2,394],[L-17,-2,394]],pontos:true,cor:'laranja'},{t:'selo',p:[L-17,0,394],texto:'encostada',lado:'dir'},{t:'selo',p:[L-10,440,760],texto:'pé espelhado',lado:'dir'}]});
h.quadro({titulo:'Ripas iguais, com espiga',ferramenta:'Distribuir e unir',modo:'modelar',familia:f3,novo:ripas,anot:[{t:'seta',de:[L+40,500,945],ate:[L+40,485,850]},{t:'selo',p:[L-14,500,930],texto:'encaixa',lado:'dir'},{t:'selo',p:[32+gap+rl+gap/2,425,640],texto:'vãos iguais',lado:'esq'}]});
h.quadro({titulo:'Puxe o assento, cadeira pronta',ferramenta:'Desenhar e puxar',modo:'modelar',familia:f4});
h.gravar();
import { writeFileSync } from 'node:fs'; writeFileSync((process.env.CRIADOR_SAIDA ?? 'test-results/criador') + '/cad.json',JSON.stringify(f4));
