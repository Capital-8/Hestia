import * as L from './lib.mts';const {etapa,nova,sel,campoPeca,espelharX,duplicar,S,clique}=L;
const qL='ceil((L-150)/80)',qP='ceil((P-150)/80)';let ref:any;
for(const modo of ['formula','fixo']){const F=modo==='formula';const v=(f:string,n:string)=>F?f:n;L.zera();L.resetAba();console.log('\n#### BERCO',modo);
 L.abrir('cabeceira');L.limparTudo();L.medidas(1330,815,650);
 etapa('4 pés');nova('Pé','lateral','x',['45',F?undefined:'815'],'45',[]);L.arranjo('y','2',v('P-45','605'));
 if(F)espelharX();else{duplicar();campoPeca('origem0','1285');}
 etapa('4 travessas longas + furos');
 nova('Travessa longa','travessa','z',[v('L-90','1240'),'30'],'45',['45','0','150']);
 L.furo({face:'b',posicao:[v(`i*(L-70)/(${qL}+1)-10`,'i*78.75-10'),'15'],diametro:'20',profundidade:'15',quantidade:v(qL,'15')});
 const baixo=S().sel!;duplicar();campoPeca('origem0','45');campoPeca('origem2',v('A-45','770'));L.trocarFaceFuro('a');
 for(const z of [0,1]){if(z)sel(baixo);duplicar();campoPeca('origem0','45');campoPeca('origem1',v('P-30','620'));}
 etapa('4 travessas curtas + furos');
 nova('Travessa curta','travessa','z',['30',v('P-90','560')],'45',['0','45','150']);
 L.furo({face:'b',posicao:['15',v(`i*(P-70)/(${qP}+1)-10`,'i*72.5-10')],diametro:'20',profundidade:'15',quantidade:v(qP,'7')});
 const c=S().sel!;duplicar();campoPeca('origem0','0');campoPeca('origem2',v('A-45','770'));L.trocarFaceFuro('a');
 if(F){espelharX();sel(c);espelharX();}else{duplicar();campoPeca('origem0','1300');sel(c);duplicar();campoPeca('origem0','1300');}
 etapa('palitos (44)');
 L.cilindro('Palito longo','20',v('A-210','605'),[v(`35+(L-70)/(${qL}+1)`,'113.75'),'15','180']);clique(2);/* perfil já é círculo; 2 = material */
 L.matriz(v(qL,'15'),[v(`(L-70)/(${qL}+1)`,'78.75'),'0','0']);L.espelho('y');
 L.cilindro('Palito curto','20',v('A-210','605'),['15',v(`35+(P-70)/(${qP}+1)`,'107.5'),'180']);clique(2);
 L.matriz(v(qP,'7'),['0',v(`(P-70)/(${qP}+1)`,'72.5'),'0']);S();L.espelho('x');
 etapa('estrado + 2 apoios');
 nova('Estrado','base','z',[v('L-90','1240'),v('P-60','590')],'15',['45','30','195']);
 nova('Apoio','travessa','z',[v('L-90','1240'),'20'],'20',['45','30','175']);duplicar();campoPeca('origem0','45');campoPeca('origem1',v('P-50','600'));
 L.pintar();L.total();L.mostra(modo,false);if(F)console.log(L.furosFora());
 S().setValor('L',1596);const n=L.reais().map((x:string)=>x.split('|')[1]);if(F){ref=n;console.log('n',n.length,L.mostra('L+20',false)&&'');}else{const m=[...ref];let e=0;for(const x of n){const q=m.findIndex((y:string)=>{const a=x.match(/-?\d+/g)!.map(Number),b=y.match(/-?\d+/g)!.map(Number);return a.every((w,i)=>Math.abs(w-b[i]!)<=3);});if(q<0)e++;else m.splice(q,1);}console.log('>> L+20%: fora',e,'de',n.length,'certo teria',ref.length);}
}
