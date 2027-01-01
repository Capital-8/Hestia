import { bancada, N, M } from './story.mts';
import { suavizar } from '../../../../../apps/web/src/actions/criador/formas.ts';
export const L0=500,P0=350,A0=140,W=10;
// contorno livre, em planta, como a pessoa clicaria (8 pontos)
export const clique:number[][]=[[500,155],[440,305],[335,350],[205,315],[80,300],[0,180],[90,50],[275,0],[430,40]];
const bruto=suavizar(clique,true,6,2);
const xs=bruto.map(p=>p[0]),ys=bruto.map(p=>p[1]); const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
export const enc=(p:number[])=>[(p[0]-x0)/(x1-x0)*L0,(p[1]-y0)/(y1-y0)*P0];
export const curva=bruto.map(enc); export const cliqueN=clique.map(enc);
const n=curva.length; const nor=curva.map((_,i)=>{const a=curva[(i+n-1)%n],b=curva[(i+1)%n];const dx=b[0]-a[0],dy=b[1]-a[1],m=Math.hypot(dx,dy);return [-dy/m,dx/m];}); // para dentro (anti-horario)
const c=[L0/2,P0/2];
const r=(x:number)=>Math.round(x*1e4)/1e4;
/** anel: contorno x escala, recuado d mm; modo texto usa L e P. */
export const anel=(s:number,d:number,form=false,ab=false):any[]=>curva.map((p,i)=>{const fx=r(.5+(p[0]-c[0])/L0*s),fy=r(.5+(p[1]-c[1])/P0*s),ox=r(nor[i][0]*d),oy=r(nor[i][1]*d);return form?[`L * ${fx} + ${ox}`,`P * ${fy} + ${oy}`]:[r(L0*fx+ox),r(P0*fy+oy)]});
export const FORA:[number,number][]=[[0,.60],[4,.63],[25,.755],[65,.90],[105,.975],[134,1]];
const esc=(z:number)=>{for(let i=1;i<FORA.length;i++)if(z<=FORA[i][0]){const[a,b]=[FORA[i-1],FORA[i]];return a[1]+(b[1]-a[1])*(z-a[0])/(b[0]-a[0])}return 1};
// miolo: [altura, escala, recuo]
export const MIOLO:[number,number,number][]=[[15,.30,0],[16.5,.47,0],[22,.62,2],[34,.755,7],[65,esc(65),W],[105,esc(105),W],[134,1,W],[146,1,W]];
export async function cuba(form=true){
  const b=bancada(); await b.chamar('criador.criar',{nome:'Cuba livre',tipo:'livre',largura:L0,profundidade:P0,altura:A0});
  const z=(v:number)=>form?`A * ${r(v/A0)}`:v; const et:any={};
  const per=(s:number,d:number)=>({tipo:'poligono',pontos:anel(s,d,form)});
  const corpo=async(id:string,forma:any,material:string,extra:any={})=>{await b.chamar('criador.corpo',{id,forma,material,...extra});};
  await corpo('massa',{tipo:'secoes',eixo:'z',secoes:FORA.map(([h,s])=>({posicao:z(h),perfil:per(s,0)}))},'mat_ceramica',{posicao:[0,0,0]}); et.massa=structuredClone(b.familia());
  const mn=(ps:any[],k:number)=>Math.min(...ps.map(p=>p[k]));
  const maiores=anel(1,W); await corpo('miolo',{tipo:'secoes',eixo:'z',secoes:MIOLO.map(([h,s,d])=>({posicao:z(h),perfil:per(s,d)}))},'mat_ceramica',{posicao:[mn(maiores,0),mn(maiores,1),MIOLO[0][0]],vazio:true});
  // borda arredondada: filete redondo no meio da parede
  const meio=anel(1,W/2,form).filter((_,i)=>i%1===0).slice(0,64);
  await corpo('borda',{tipo:'varredura',perfil:{tipo:'circulo',diametro:W,segmentos:24},caminho:{fechado:true,pontos:meio.map(p=>[p[0],p[1],form?'A * '+r(134/A0):134])}},'mat_ceramica'); et.oca=structuredClone(b.familia());
  const ralo=[L0/2,P0/2];
  await corpo('furo',{tipo:'cilindro',diametro:45,altura:40},'mat_ceramica',{posicao:[ralo[0]-22.5,ralo[1]-22.5,-5],vazio:true}); et.furada=structuredClone(b.familia());
  await corpo('valvula',{tipo:'torneado',eixo:'z',pontos:[[0,-60],[16,-60],[16,8],[22,14],[31,14],[32,16],[29,18],[24,18],[23.4,20],[20,21.5],[0,22.5]],segmentos:64},'comp_aco_preto_fosco',{posicao:[ralo[0]-32,ralo[1]-32,-60]});
  et.pronta=structuredClone(b.familia());
  // só para a foto: bancada e torneira, feitas com os mesmos caminhos (torneado e tubo)
  await corpo('bancada',{tipo:'contorno',eixo:'z',pontos:[[-70,-60],[590,-60],[590,470],[-70,470]],comprimento:30,inicio:-30,boleado:2,furos:[{tipo:'circulo',centro:ralo,diametro:50}]},'comp_nogueira');
  await corpo('torneiraCorpo',{tipo:'torneado',eixo:'z',pontos:[[0,0],[26,0],[26,5],[24,7],[17,8],[17,9],[17,70],[15,72],[0,72]],segmentos:64},'comp_aco_preto_fosco',{posicao:[224,394,0]});
  await corpo('torneiraBica',{tipo:'varredura',perfil:{tipo:'circulo',diametro:22,segmentos:32},caminho:{pontos:[[250,420,60],[250,420,260],[250,290,260],[250,290,222]],raios:[55,30],segmentosPorCurva:16}},'comp_aco_preto_fosco');
  await corpo('torneiraAlavanca',{tipo:'cilindro',eixo:'x',diametro:11,altura:58,boleado:3},'comp_aco_preto_fosco',{posicao:[262,414.5,42]});
  et.foto=structuredClone(b.familia()); et.valvula={...structuredClone(et.pronta),corpos:et.pronta.corpos.filter((c:any)=>c.id==='valvula')}; return {b,et};
}

/** indice do contorno no angulo dado (graus, 0 = direita, -90 = frente). */
export const noAng=(g:number)=>{let m=0,d=9;curva.forEach((p,i)=>{let e=Math.abs(Math.atan2(p[1]-c[1],p[0]-c[0])-g*Math.PI/180);e=Math.min(e,2*Math.PI-e);if(e<d){d=e;m=i}});return m};
