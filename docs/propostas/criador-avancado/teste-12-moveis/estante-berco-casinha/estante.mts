import * as L from './lib.mts';const {etapa,nova,contorno,apagar,sel,campoPeca,espelharX,duplicar,S}=L;
const zs='busca(i,1,75,2,450,3,826,4,1158,5,1490,6,1772)';
let ref:any={};
for(const modo of ['formula','fixo']){const F=modo==='formula';L.zera();console.log('\n#### ESTANTE',modo);
 L.abrirModelo('fam_estante');for(const p of ['base','topo','fundo','latD'])apagar(p);
 L.medidas(800,1905,435);
 etapa('montantes (2)');sel('latE');campoPeca('origem2','0');campoPeca('tamanho1',F?'A':'1905');
 contorno(F?[['0','0'],['90','0'],['P-9','A'],['P-99','A']]:[['0','0'],['90','0'],['426','1905'],['336','1905']]);
 if(F)espelharX();else{duplicar();campoPeca('origem0','782');}
 etapa('prateleiras (6)');sel('prat');L.paramN('nPrat',6);
 if(F){campoPeca('origem2',`A/1905*${zs}`);campoPeca('origem1',`(P-99)/1905*${zs}`);campoPeca('tamanho1',`P-(P-99)/1905*${zs}`);}
 else{campoPeca('repetir','1');const Z=[75,450,826,1158,1490,1772];Z.forEach((z,i)=>{if(i)duplicar();const y=Math.round(z*1.7633)/10;campoPeca('origem0','18');campoPeca('origem1',String(y));campoPeca('origem2',String(z));if(!i)campoPeca('tamanho0','764');campoPeca('tamanho1',String(Math.round((435-y)*10)/10));});}
 etapa('sarrafo de parede');nova('Sarrafo','travessa','y',[F?'L-2*esp':'764','38'],undefined,['18',F?'P-18':'417',F?'A*0.91':'1734']);L.clique(2);S().executar('m',(f:any)=>{f.pecas.at(-1).material='corpo';return null;});
 L.total();L.mostra(modo,F);console.log(L.furosFora());
 for(const [k,v] of [['L',960],['A',2286]] as any){S().setValor('L',800);S().setValor('A',1905);S().setValor(k,v);const n=L.reais().map((x:string)=>x.split('|')[1]).sort();if(F){ref[k]=n;console.log(k,'conf',L.mostra(k+'+20',false)&&'');}else{const m=[...ref[k]];let e=0;for(const x of n){const q=m.findIndex((y:string)=>{const a=x.match(/-?\d+/g)!.map(Number),b=y.match(/-?\d+/g)!.map(Number);return a.every((v,i)=>Math.abs(v-b[i]!)<=3);});if(q<0)e++;else m.splice(q,1);}console.log('>>',k,'+20%: fora do lugar/tamanho',e,'de',n.length);}}
}
