import {F,ex,M,N,C,MS,S,corpo,mm} from './lib.mts';
import * as U from './util.mts';
import fs from 'node:fs';
const A:any=M;
const inicio=(L:number,H:number,P:number)=>{ U.zera(); U.etapa('abrir/limpar/medidas'); const f=K2('fam_espreguicadeira_prainha'); S.useFamilia.getState().novaFamilia(f); U.c(4);/*abrir criador, busca, cartão, Avançado*/ 
 U.c(2); ex('x',(f:any)=>A.excluirPeca(f,'base')); U.c(2); ex('x',(f:any)=>A.excluirCorpo(f,'corpo')); U.medida('L',L);U.medida('A',H);U.medida('P',P);};
import {criarCopiaDeFamilia} from '../../../../../apps/web/src/ui/familia/familiaNovo.ts';
const K2=(id:string)=>criarCopiaDeFamilia(A.familiaDaBiblioteca(id));
const red=(t:string,L:number,P?:number)=>{console.log(' -- resize',t); ex('L',(f:any)=>A.definirMedidaFinal(f,'L',L)); if(P)ex('P',(f:any)=>A.definirMedidaFinal(f,'P',P)); return U.dumpC();};
const salva=(n:string,r:any)=>{const s=(N as any).malhaDosCorpos(r.corpos).solidas; const p=(N as any).malhaDasPecas(r.pecas).solidas; fs.writeFileSync(`${process.env.CRIADOR_SAIDA ?? 'test-results/criador'}/${n}.json`,JSON.stringify([{p:[...s.positions],i:[...s.indices]},{p:[...p.positions],i:[...p.indices]}]));};
const only=process.argv.slice(2).join(' ')||'arara tam';
function arara(fx:boolean){ const v=(a:string,b:string)=>fx?a:b; inicio(1030,1870,365);
 U.etapa('quadro lateral curvo'); const t=U.forma('varredura'); U.perfilTipo(t,'anel'); U.perfil(t,'diametroInterno','22'); U.perfil(t,'diametroExterno','25');
 U.ponto(t,0,['12.5','12.5',null]); U.ponto(t,1,['12.5','12.5',v('1857.5','A-12.5')]); U.ponto(t,2,['12.5',v('352.5','P-12.5'),v('1857.5','A-12.5')]); U.addPonto(t); U.ponto(t,3,['12.5',v('352.5','P-12.5'),'0']); U.raio(t,1,'100'); U.raio(t,2,'100'); U.mat(t,'comp_aco_preto_fosco'); U.c(); U.espelho(t); U.nome(t,'Quadro');
 U.etapa('varal'); const b=U.forma('extrusao'); U.perfilTipo(b,'anel'); U.perfil(b,'diametroInterno','22'); U.perfil(b,'diametroExterno','25'); U.med(b,'comprimento',v('1005','L-25')); U.quad(b,'origem',['12.5',v('182.5','P/2'),v('1857.5','A-12.5')]); U.quad(b,'rotacao',[null,'90',null]); U.mat(b,'comp_aco_preto_fosco'); U.nome(b,'Varal');
 U.etapa('travessas de apoio'); const s=U.forma('extrusao'); U.perfilTipo(s,'anel'); U.perfil(s,'diametroInterno','22'); U.perfil(s,'diametroExterno','25'); U.med(s,'comprimento',v('340','P-25')); U.quad(s,'origem',['12.5','12.5','347.5']); U.quad(s,'rotacao',['-90',null,null]); U.mat(s,'comp_aco_preto_fosco'); U.matriz(s,'linear',{quantidade:'2',passo:['0',null,'340']}); U.espelho(s); U.nome(s,'Travessa');
 U.etapa('tabuas'); const p=U.novaPeca('prateleira',['30',v('52.5','(P-260)/2'),'360'],[v('970','L-60'),'260'],'31'); U.c(2); ex('arr',(f:any)=>A.arranjoLinear(f,p,'z','2','340')); U.campo('340'); 
 U.c(2); ex('mat',(f:any)=>A.definirMaterialDaPeca(f,p,'comp_carvalho')); ex('fita',(f:any)=>A.definirFitaPreset(f,p,'quatro_lados','fita_pvc_1'));
 U.relat(fx?'ARARA fixa':'ARARA formula'); const d=U.dumpC(); if(fx)U.lista(d.r); salva('arara'+(fx?'F':''),d.r); const e=red('L 1236',1236); if(!fx)U.lista(e.r);}
function tam(fx:boolean){ const v=(a:string,b:string)=>fx?a:b; inicio(305,381,305);
 U.etapa('assento'); const s=U.novaPeca('tampo',['0','0',v('343','A-38')],['L','P'],'38'); U.campo(v('152.5','L/2')); ex('r',(f:any)=>{f.pecas.find((p:any)=>p.id===s).contorno={tipo:'retangulo',raioCanto:v('152.5','L/2')};return null;}); U.c(1); ex('mat',(f:any)=>A.definirMaterialDaPeca(f,s,'comp_carvalho'));
 U.etapa('pe torneado x3'); const t=U.forma('revolucao'); U.perfilTipo(t,'poligono'); U.med(t,'afastamento','0'); U.pontosPerfil(t,fx?'0, 0; 12, 0; 19, 120; 16, 330; 12.7, 351; 12.7, 389; 0, 389':'0, 0; 12, 0; 19, 120; 16, 330; 12.7, (A-38)/cos(12); 12.7, A/cos(12)-0.5; 0, A/cos(12)-0.5'); U.quad(t,'origem',[v('327','L/2+L/3+(A-38)*tan(12)'),v('152.5','L/2'),null]); U.quad(t,'rotacao',[null,'-12',null]); U.mat(t,'comp_carvalho'); U.c(1); U.matriz(t,'circular',{quantidade:'3',centro:[v('152.5','L/2'),v('152.5','L/2'),null]}); U.nome(t,'Pé');
 U.etapa('corte dos pés no piso'); const b=U.forma('extrusao'); U.perfil(b,'diametro','900'); U.med(b,'comprimento','40'); U.quad(b,'origem',['152.5','152.5','-40']); U.c(); ex('vazio',(f:any)=>A.editarCorpo(f,b,{vazio:true}));
 U.relat(fx?'TAMB fixa':'TAMB formula'); const d=U.dumpC(); U.lista(d.r); salva('tam'+(fx?'F':''),d.r); const e=red('L,P 366',366,366); U.lista(e.r);}
function cadeira(fx:boolean){ const v=(a:string,b:string)=>fx?a:b; inicio(451,800,530);
 U.etapa('casca: placa em L'); const m=U.forma('malhaEditavel'); const E=MS; const st=()=>E.useMalhaSel.getState(); const ok=(t:string,x:any)=>{if(x)console.log('RECUSA',t,x);};
 U.med(m,'largura',v('451','L')); U.med(m,'profundidade',v('400','P-130')); U.med(m,'altura','8'); U.quad(m,'origem',[null,'40','428']); U.mat(m,'comp_branco_eletrico');
 const mal=()=>E.malhaDoCorpoId(m)!; const esc=()=>{const q=E.quadroDoCorpo(m)!; return q.dimensoes.map((x:number)=>x*1000);};
 const cf=(fi:number)=>{const f=mal().faces[fi]!; const e=esc(); return [0,1,2].map(k=>f.reduce((s,i)=>s+mal().vertices[i*3+k]!,0)/f.length*e[k]!);};
 const nf=(fi:number)=>A.normalUnitariaDaFace(mal(),fi,esc());
 const acha=(pt:number[],n:number[])=>{let b=-1,bd=1e9; mal().faces.forEach((_:any,i:number)=>{const q=nf(i); if(q[0]*n[0]+q[1]*n[1]+q[2]*n[2]<0.7)return; const c=cf(i); const d=Math.hypot(c[0]!-pt[0]!,c[1]!-pt[1]!,c[2]!-pt[2]!); if(d<bd){bd=d;b=i;}}); return b;};
 const sel=(modo:any,ids:string[])=>{U.c(); st().definirSelecao(m,modo,ids);};
 const extr=(d:number)=>{cntN(); U.c(); ok('extrudar',E.extrudarSelecao(m,d));}; const cntN=()=>{U.cnt.N++;};
 sel('face',[String(acha([225,400,4],[0,1,0]))]); extr(8); sel('face',[String(acha([225,404,8],[0,0,1]))]); extr(364);
 const ar=(a:number[],b:number[])=>{ // aresta mais proxima do meio, paralela
   const e=esc(); const vp=(i:number)=>[0,1,2].map(k=>mal().vertices[i*3+k]!*e[k]!); let best='',bd=1e9; for(const k of A.mapaDeArestas(mal()).keys()){const [x,y]=k.split('-').map(Number); const p=vp(x),q=vp(y); const mid=[0,1,2].map(i=>(p[i]!+q[i]!)/2); const dir=[0,1,2].map(i=>q[i]!-p[i]!); const l=Math.hypot(...dir); const cs=Math.abs(dir[0]!*b[0]!+dir[1]!*b[1]!+dir[2]!*b[2]!)/l; if(cs<0.9)continue; const d=Math.hypot(mid[0]!-a[0]!,mid[1]!-a[1]!,mid[2]!-a[2]!); if(d<bd){bd=d;best=k;}} return best;};
 const laco=(a:number[],b:number[])=>{sel('aresta',[ar(a,b)]); U.c(); ok('laço',E.inserirLacoSelecao(m));};
 U.etapa('casca: laços'); U.c(2); /*modo aresta, simetria X*/ 
 laco([225,0,8],[1,0,0]); st().definirSimetria('x'); laco([112,0,8],[1,0,0]); laco([0,200,8],[0,1,0]); laco([0,100,8],[0,1,0]); laco([0,300,8],[0,1,0]); laco([0,400,190],[0,0,1]); laco([0,400,90],[0,0,1]); laco([0,400,280],[0,0,1]);
 U.etapa('casca: curvas e cantos'); U.c(2);/*modo face; subdivisão*/ 
 const arrasta=(modo:any,ids:string[],d:number[])=>{const e=esc(); const ml=mal(); const r=A.moverComSimetria(ml,A.verticesDaSelecao(ml,{modo,ids}),d.map((x,i)=>x/e[i]!),'x'); U.c(); ok('arrasto',E.gravarArrasto(m,r));};
 const fl=String(acha([0,200,4],[-1,0,0])); const fa=(A.faixaDeFaces(mal(),Number(fl))as number[]); const lat=mal().faces.map((_:any,i:number)=>i).filter((i:number)=>nf(i)[0]<-0.9); console.log('  faixa Alt+clique pega',fa.length,'faces; laterais',lat.length, 'só laterais?',fa.every(i=>lat.includes(i)));
 const porFaixa=fa.length===lat.length&&fa.every(i=>lat.includes(i)); 
 if(porFaixa)sel('face',fa.map(String)); else {U.c(lat.length-1); sel('face',lat.map(String));}
 arrasta('face',lat.map(String),[0,-35,35]);
 const fr=mal().faces.map((_:any,i:number)=>i).filter((i:number)=>nf(i)[1]<-0.9&&cf(i)[1]!<2&&cf(i)[2]!<60); U.c(Math.ceil(fr.length/2)-1); sel('face',fr.map(String)); arrasta('face',fr.map(String),[0,0,-18]);
 const tp=mal().faces.map((_:any,i:number)=>i).filter((i:number)=>nf(i)[2]>0.7&&cf(i)[2]!>350); U.c(Math.ceil(tp.length/2)-1); sel('face',tp.map(String)); arrasta('face',tp.map(String),[0,75,0]);
 // cantos: arestas curtas dos 2 cantos (frente e topo)
 U.c(); const q1=ar([0,-35,39-18],[0,0,1]); sel('aresta',[q1]); arrasta('aresta',[q1],[55,45,0]); const q2=ar([0,400+75-31,372+35],[0,1,0]); sel('aresta',[q2]); arrasta('aresta',[q2],[60,0,-50]);
 ok('sub',E.definirSubdivisao(m,2)); U.nome(m,'Casca');
 U.etapa('pés palito x4'); const t=U.forma('transicao'); U.perfil(t,'diametro','20','A'); U.perfil(t,'diametro','28','B'); U.med(t,'comprimento','421'); U.quad(t,'origem',[v('425.5','L/2+200'),v('440','P/2-25+200'),null]); U.quad(t,'rotacao',[null,'-18.4','45']); U.mat(t,'comp_carvalho'); U.c(); U.matriz(t,'circular',{quantidade:'4',centro:[v('225.5','L/2'),v('240','P/2-25'),null]}); U.nome(t,'Pé palito');
 U.etapa('cruzeta'); const x=U.forma('extrusao'); U.perfil(x,'diametro','12'); U.med(x,'comprimento','310'); U.quad(x,'origem',[v('335','L/2+109.6'),v('349.6','P/2-25+109.6'),'395']); U.quad(x,'rotacao',[null,'-90','45']); U.mat(x,'comp_aco_preto_fosco'); U.matriz(x,'circular',{quantidade:'2',angulo:'180',centro:[v('225.5','L/2'),v('240','P/2-25'),null]}); U.nome(x,'Travessa');
 U.relat(fx?'CADEIRA fixa':'CADEIRA formula'); const d=U.dumpC(); U.lista(d.r); salva('cad'+(fx?'F':''),d.r); red('L 541',541); }
for(const fx of [true,false]){ if(only.includes('arara'))arara(fx); if(only.includes('tam'))tam(fx); if(only.includes('cad'))cadeira(fx);}
