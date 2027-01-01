import { M, bancada, historia, vazio } from './story.mts';
import { corposDoAninhado } from '../../../../../packages/model/src/familia/biblioteca/corposAninhados.ts';
const g:any=M; const lib:any=Object.fromEntries(g.BIBLIOTECA_BASE.map((x:any)=>[x.id,x])); type P3=[number,number,number];
const ML=1800, MP=900; const AF=40; // a cadeira entra 40 mm menos que encostar: fica afastada
/** bloco copiado da biblioteca, girado em qualquer múltiplo de 90 e posto no lugar */
export const bloco=(id:string,fam:string,x:number,y:number,rot:number,valores:any)=>{ const c=Math.round(Math.cos(rot*Math.PI/180)),s=Math.round(Math.sin(rot*Math.PI/180)); return corposDoAninhado({id,nome:id,familiaId:fam,valores,origem:['0','0','0']} as any,lib[fam]).map((k:any)=>{ const [a,b2,z]=k.quadro.origem; const o=[`${x} + (${c}) * (${a}) - (${s}) * (${b2})`,`${y} + (${s}) * (${a}) + (${c}) * (${b2})`,z]; const r=k.quadro.rotacao??['0','0','0']; return {...k,quadro:{origem:o,rotacao:[r[0],r[1],`(${r[2]}) + ${rot}`]}}; }); };
const mesaV={L:String(ML),P:String(MP),A:'750'};
const monta=(ML2:number,porLado:number,cadV:any,quais:string[]|null=null)=>{ const f:any=structuredClone(vazio()); f.corpos=[...bloco('mesa','fam_mesa_jantar',0,0,0,{...mesaV,L:String(ML2)})]; const lug:any[]=[]; const passo=ML2/porLado; 
 for(let i=0;i<porLado;i++){const cx=passo*(i+.5); lug.push([`cF${i}`,cx+225,140,180]); lug.push([`cT${i}`,cx-225,MP-140,0]);}
 lug.push(['cE',140,MP/2-225,90]); lug.push(['cD',ML2-140,MP/2+225,270]);
 for(const [id,x,y,r] of lug) if(!quais||quais.includes(id)) f.corpos.push(...bloco(id,'fam_cadeira',x,y,r,cadV)); return f; };
const ids=(f:any,p:string[])=>f.corpos.filter((c:any)=>p.some(q=>c.id.startsWith(q+'_'))).map((c:any)=>c.id);
const mad={assento:'"madeira"'}, est={assento:'"estofado"'};
const f1=monta(ML,2,mad,[]), f2=monta(ML,2,mad,['cF0']), f3=monta(ML,2,mad);
// almofada modelada sobre o assento da cadeira original
const b=bancada(); await b.chamar('criador.criar',{nome:'x',tipo:'livre',largura:450,profundidade:460,altura:900}); await b.chamar('criador.estofado',{id:'alm',tamanho:[400,372,48],posicao:[25,12,449],material:'comp_tecido_couro',opcoes:{pressao:14,raioCanto:45,vivo:true,vivoDiametro:7,divisoes:20}});
const alm:any=structuredClone(b.familia().corpos![0]); const alvoC:any=structuredClone(lib.fam_cadeira); alvoC.id='cad2'; alvoC.corpos.push({...alm,id:'almofadaNova'}); lib.cad2=alvoC; 
const f4=structuredClone(f3); f4.corpos=f4.corpos.filter((k:any)=>k.id.startsWith('mesa_')); { const p=ML/2; const lug:any[]=[]; for(let i=0;i<2;i++){const x=p*(i+.5); lug.push([`cF${i}`,x+225,140,180],[`cT${i}`,x-225,MP-140,0]);} lug.push(['cE',140,MP/2-225,90],['cD',ML-140,MP/2+225,270]); for(const [id,x,y,r] of lug) f4.corpos.push(...bloco(id,'cad2',x,y,r,mad)); }
const h=historia('conjunto',{L:ML,P:MP,A:800,az:-30,el:26,zoom:1.12});
// a cadeira chega de fora
const longe=structuredClone(f2);
h.quadro({titulo:'Soltar a mesa já feita',ferramenta:'Meus blocos',modo:'configurar',familia:f1,novo:ids(f1,['mesa']),anot:[{t:'caixa',min:[0,0,0],max:[ML,MP,750]},{t:'cota',de:[0,-110,0],ate:[ML,-110,0],texto:'1800'},{t:'cota',de:[ML+110,0,0],ate:[ML+110,MP,0],texto:'900'},{t:'alca',p:[ML/2,MP/2,750]}]});
h.quadro({titulo:'Encostar a cadeira na mesa',ferramenta:'Mover e encostar',modo:'modelar',familia:f2,novo:ids(f2,['cF0']),anot:[{t:'seta',de:[450,-950,450],ate:[450,-420,450],texto:''},{t:'selo',p:[450,0,750],texto:'no meio do lugar',lado:'cima'},{t:'cota',de:[0,-20,755],ate:[900,-20,755],texto:''} ].filter((a:any)=>a.texto!==''||a.t==='seta') as any});
h.quadro({titulo:'Repetir em volta da mesa',ferramenta:'Distribuir e repetir',modo:'modelar',familia:f3,novo:ids(f3,['cF1','cT0','cT1','cE','cD']),anot:[{t:'seta',de:[650,-330,500],ate:[1100,-330,500],texto:''},{t:'selo',p:[450,-250,900],texto:'original',lado:'cima'},{t:'selo',p:[ML+250,MP/2,900],texto:'5 cópias ligadas',lado:'cima'}]});
h.quadro({titulo:'Pôr almofada em uma: todas ganham',ferramenta:'Almofada + ligação',modo:'modelar',familia:f4,anot:[{t:'selo',p:[450,-250,900],texto:'original',lado:'cima'}]});
h.gravar();
