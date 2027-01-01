import {F,ex,M,C} from './lib.mts';
import * as U from './util.mts';
function monta(fx:boolean){ U.zera(); const v=(a:string,b:string)=>fx?a:b;
 U.etapa('abrir/limpar'); U.comeca('branco'); U.limpa(); U.medida('L',1030); U.medida('A',1870); U.medida('P',365);
 U.etapa('quadro lateral curvo'); const t=U.forma('varredura'); U.perfilTipo(t,'anel'); U.perfil(t,'diametroExterno','25'); U.perfil(t,'diametroInterno','22');
 U.ponto(t,0,['12.5','12.5',null]); U.ponto(t,1,['12.5','12.5',v('1857.5','A-12.5')]); U.ponto(t,2,['12.5',v('352.5','P-12.5'),v('1857.5','A-12.5')]); U.addPonto(t); U.ponto(t,3,['12.5',v('352.5','P-12.5'),'0']); U.raio(t,1,'100'); U.raio(t,2,'100'); U.mat(t,'comp_grafite'); U.c(); U.espelho(t); if(fx)U.espPos(t,'515');
 U.nome(t,'Quadro');
 U.etapa('varal'); const b=U.forma('extrusao'); if(corpoTipo(b)!=='anel')U.perfilTipo(b,'anel'); U.perfil(b,'diametroExterno','25'); U.perfil(b,'diametroInterno','22'); U.med(b,'comprimento',v('1005','L-25')); U.quad(b,'origem',['12.5',v('182.5','P/2'),v('1857.5','A-12.5')]); U.quad(b,'rotacao',[null,'90',null]); U.mat(b,'comp_grafite'); U.nome(b,'Varal');
 U.etapa('travessas de apoio'); const s=U.forma('extrusao'); U.perfilTipo(s,'anel'); U.perfil(s,'diametroExterno','25'); U.perfil(s,'diametroInterno','22'); U.med(s,'comprimento',v('340','P-25')); U.quad(s,'origem',['12.5','12.5','347.5']); U.quad(s,'rotacao',['-90',null,null]); U.mat(s,'comp_grafite'); U.matriz(s,'linear',{quantidade:'2',passo:['0',null,'340']}); U.espelho(s); if(fx)U.espPos(s,'515'); U.nome(s,'Travessa');
 U.etapa('tabuas'); const p=U.novaPeca('prateleira',['30',v('52.5','(P-260)/2'),'360'],[v('970','L-60'),'260'],'31'); U.c(); ex('arr',(f:any)=>(M as any).arranjoLinear(f,p,'z','2','340')); U.c(); U.campo('2');U.campo('340'); 
 U.c(2); ex('mat',(f:any)=>(M as any).definirMaterialDaPeca(f,p,'comp_carvalho')); ex('fita',(f:any)=>(M as any).definirFitaPreset(f,p,'quatro_lados','fita_pvc_1'));
 U.relat(fx?'ARARA fixa':'ARARA formula'); }
const corpoTipo=(id:string)=>(F().corpos!.find((c:any)=>c.id===id) as any).forma.perfil.tipo;
for(const fx of [true,false]){ monta(fx); let d=U.dumpC(); if(fx){U.lista(d.r); console.log(JSON.stringify(d.r.corpos[0].forma.caminho.vertices), 'pts',d.r.corpos[0].forma.caminho.pontos.length/3);} console.log(' -- L+20%'); d=U.dumpC({L:1236}); U.lista(d.r);}
