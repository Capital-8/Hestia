import * as L from './lib.mts';const {etapa,nova,contorno,sel,campoPeca,espelharX,duplicar,S}=L;let ref:any;
for(const modo of ['formula','fixo']){const F=modo==='formula';const v=(f:string,n:string)=>F?f:n;L.zera();L.resetAba();console.log('\n#### CASINHA',modo);
 L.abrir('cabeceira');L.limparTudo();L.medidas(1422,1930,813);
 const par=(x:string)=>{if(F)espelharX();else{duplicar();campoPeca('origem0',x);}};
 etapa('4 pés (topo 22,5°)');nova('Pé','lateral','x',['64',v('A-P/2','1523.5')],'38',[]);contorno([['0','0'],['64','0'],['64',v('A-P/2-26.5','1497')],['0',v('A-P/2','1523.5')]]);L.espelho('y');par('1384');
 etapa('4 caibros (45° e 22,5°)');nova('Caibro','lateral','x',[v('P/2','406.5'),v('P/2+26.5','433')],'38',['0','0',v('A-P/2-26.5','1497')]);
 contorno([['0','26.5'],[v('P/2','406.5'),v('P/2+26.5','433')],[v('P/2','406.5'),v('P/2-64','342.5')],['64','0']]);L.espelho('y');par('1384');
 etapa('cumeeira + 2 terças');nova('Cumeeira','travessa','z',[v('L-76','1346'),'38'],'38',['38',v('P/2-19','387.5'),v('A-57','1873')]);
 nova('Terça','travessa','z',[v('L-76','1346'),'38'],'64',['38','0',v('A-P/2-64','1459.5')]);L.espelho('y');
 etapa('quadro da cama (4)');nova('Barra longa','travessa','z',[v('L-76','1346'),'38'],'89',['38','13','150']);L.espelho('y');
 nova('Barra curta','lateral','x',[v('P-128','685'),'89'],'38',['0','64','150']);par('1384');
 etapa('guardas (10)');nova('Guarda curta','lateral','x',[v('P-128','685'),'89'],'19',['10','64','300']);L.arranjo('z','3','140');par('1393');
 nova('Guarda longa','fundo','y',[v('L-76','1346'),'89'],'19',['38','10','300']);L.arranjo('z','2','140');L.espelho('y');
 etapa('estrado (2 apoios + 8 ripas)');nova('Apoio','travessa','z',[v('L-76','1346'),'19'],'38',['38','51','180']);L.espelho('y');
 nova('Ripa','travessa','z',['89',v('P-102','711')],'19',['38','51','218']);L.arranjo('x','8',v('(L-165)/7','179.57'));
 L.pintar();L.total();L.mostra(modo,false);console.log(L.furosFora());
 if(F)console.log(L.reais().filter((x:string)=>/caibro|pe/.test(x)).join('\n'));
 S().setValor('L',1706);const n=L.reais().map((x:string)=>x.split('|')[1]);if(F){ref=n;console.log('n',n.length,L.mostra('L+20',false)&&'');S().setValor('L',1422);S().setValor('P',976);console.log(L.mostra('P+20',false)&&'');}else{const m=[...ref];let e=0;for(const x of n){const q=m.findIndex((y:string)=>{const a=x.match(/-?\d+/g)!.map(Number),b=y.match(/-?\d+/g)!.map(Number);return a.every((w,i)=>Math.abs(w-b[i]!)<=3);});if(q<0)e++;else m.splice(q,1);}console.log('>> L+20%: fora',e,'de',n.length);}
}
// alternativa: caibro como ripa inclinada
L.zera();L.abrir('cabeceira');L.limparTudo();L.medidas(1422,1930,813);etapa('x');nova('CaibroI','travessa','z',['38','575'],'64',['0','45','1478']);L.inclinar('45');console.log(L.reais());L.mostra('caibro inclinado');
