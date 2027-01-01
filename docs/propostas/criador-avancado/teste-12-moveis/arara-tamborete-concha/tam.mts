import {F,ex,M,N,C,corpo} from './lib.mts';
import * as U from './util.mts';
export const inicio=()=>{ U.comeca('cabeceira'); U.c(0); };
// teste solto do motor: rotacao, matriz circular e vazio
U.comeca('cabeceira');
console.log('pecas',F().pecas.map((p:any)=>p.id),'corpos',F().corpos!.map((p:any)=>p.id));
for(const p of [...F().pecas])ex('x',(f:any)=>(M as any).excluirPeca(f,p.id)); for(const p of [...F().corpos!])ex('x',(f:any)=>(M as any).excluirCorpo(f,p.id));
const t=U.forma('revolucao'); U.perfilTipo(t,'poligono'); U.pontosPerfil(t,'0, 0; 12, 0; 19, 120; 16, 330; 12.7, 351; 12.7, 389; 0, 389'); U.quad(t,'origem',['327','152.5','0']); U.quad(t,'rotacao',[null,'-12',null]); U.matriz(t,'circular',{quantidade:'3',centro:['152.5','152.5',null]});
const s=U.novaPeca('tampo',['0','0','343'],['305','305'],'38'); ex('r',(f:any)=>{f.pecas.find((p:any)=>p.id===s).contorno={tipo:'retangulo',raioCanto:'152.5'};return null;});
const b=U.forma('extrusao'); U.med(b,'comprimento','40'); U.perfil(b,'largura','900');
let d=U.dumpC(); U.lista(d.r);
// vazio para cortar os pes no piso
const v=F().corpos!.at(-1)!.id; console.log('tipo perfil novo',JSON.stringify(corpo(v).forma)); U.perfilTipo(v,'retangulo'); U.perfil(v,'largura','900');U.perfil(v,'altura','900'); U.quad(v,'origem',['152.5','152.5','-40']); ex('vazio',(f:any)=>(M as any).editarCorpo(f,v,{vazio:true}));
d=U.dumpC(); const vol=(x:any)=>{const m=(N as any).malhaDosCorpos(x).solidas; let z=9; for(let i=2;i<m.positions.length;i+=3)z=Math.min(z,m.positions[i]); return [z*1000,m.positions.length/3,(N as any).volumeDaMalha?.(m)];}; console.log('com corte',vol(d.r.corpos),'sem',vol(d.r.corpos.filter((c:any)=>!c.vazio))); U.lista(d.r);
