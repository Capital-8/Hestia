import { bancada } from './story.mts';
import { suavizar } from '../../../../../apps/web/src/actions/criador/formas.ts';
// caixa 360 x 200 x 460; base Ø 180 em x=90..; tubo Ø 14; cupula Ø 200
export const L0=410,P0=200,A0=460, CB=[95,100];
export const perfBase=[[88,0],[88,9],[84,14],[40,20],[17,30],[12,44],[12,60],[0,60]];  // meio perfil (raio, altura)
export const TH=32*Math.PI/180, E=[268,100,383], U=[-Math.sin(TH),0,Math.cos(TH)], V=[Math.cos(TH),0,Math.sin(TH)];
const topo=453-7+0; const k0=(topo-E[2])/U[2]; export const tuboPts=[[95,100,50],[95,100,topo],[E[0]+U[0]*k0,100,topo],E]; export const tuboR=[90,70];
export const MB=[E[0]-U[0]*108,100,E[2]-U[2]*108]; /** ponto da cupula: raio r, altura h acima da boca, no eixo inclinado */
export const noEixo=(r:number,h:number)=>[MB[0]+U[0]*h+V[0]*r,100,MB[2]+U[2]*h+V[2]*r];
// meio perfil da cupula (raio, altura a partir da boca): chapa repuxada
export const cupClique=[[100,0],[93,38],[70,80],[36,104],[6,110]];
const fora=suavizar(cupClique.map((p,i)=>[...p,i===0||i===4?1:0]),false,8,2);
const e=1.5; const dentro=fora.map((p,i)=>{const a=fora[Math.max(0,i-1)],b=fora[Math.min(fora.length-1,i+1)];const dx=b[0]-a[0],dy=b[1]-a[1],m=Math.hypot(dx,dy);return [p[0]-dy/m*e,p[1]+dx/m*e]}).reverse();
export const perfCup=[...fora,...dentro]; export const foraCup=fora;
export async function lum(){
  const b=bancada(); await b.chamar('criador.criar',{nome:'Luminaria livre',tipo:'livre',largura:L0,profundidade:P0,altura:A0}); const et:any={};
  const k=async(id:string,forma:any,material:string,extra:any={})=>b.chamar('criador.corpo',{id,forma,material,...extra}) as any;
  const met='comp_sage';
  // giro parcial, so para o quadro 1
  await k('giro',{tipo:'revolucao',perfil:{tipo:'poligono',pontos:[[0,0],...perfBase]},angulo:235,segmentos:72},met,{}); 
  {const f=structuredClone(b.familia()) as any; const c=f.corpos.find((c:any)=>c.id==='giro'); c.quadro={origem:['95','100','0'],rotacao:['0','0','0']}; et.giro=f;}
  await b.chamar('criador.remover',{ids:['giro']});
  await k('base',{tipo:'torneado',pontos:perfBase,segmentos:96},met,{posicao:[7,12,0]});
  await k('tubo',{tipo:'varredura',perfil:{tipo:'circulo',diametro:14,segmentos:32},caminho:{pontos:tuboPts,raios:tuboR,segmentosPorCurva:24}},met); et.tubo=structuredClone(b.familia());
  // corpo torneado inclinado, com a origem do perfil num ponto do eixo
  const inclinado=async(id:string,forma:any,mat:string,o:number[])=>{const x={rotacao:[0,-32,0]};await k(id,forma,mat,{...x,posicao:[0,0,0]});const q=(b.familia() as any).corpos.find((c:any)=>c.id===id).quadro.origem.map(Number);await k(id,forma,mat,{...x,posicao:o.map((v,d)=>v-q[d])});};
  await inclinado('cupula',{tipo:'torneado',pontos:[...perfCup,perfCup[0]],segmentos:96},met,MB);
  et.cupula=structuredClone(b.familia());
  await inclinado('soquete',{tipo:'torneado',pontos:[[0,0],[19,0],[20,3],[20,38],[17,44],[10,50],[0,50]],segmentos:64},'comp_aco_preto_fosco',noEixo(0,60));
  await inclinado('lampada',{tipo:'torneado',suave:true,pontos:[[0,0],[16,4],[28,18],[30,32],[24,50],[15,64],[13,74,1]],segmentos:64},'comp_lampada_acesa_2700',noEixo(0,-8));
  await k('fio',{tipo:'barra',suave:true,pontos:[[95,184,6],[92,215,4],[60,250,3.5],[10,262,3.5],[-50,250,3.5],[-120,262,3.5]],diametro:6},'comp_preto_fosco');
  await k('feltro',{tipo:'cilindro',diametro:170,altura:2},'comp_preto_fosco',{posicao:[10,15,-1]});
  et.pronta=structuredClone(b.familia()); return {b,et};
}
