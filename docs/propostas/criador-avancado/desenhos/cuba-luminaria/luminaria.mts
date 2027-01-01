import { historia } from './story.mts';
import { lum, perfBase, tuboPts, foraCup, cupClique, noEixo, MB } from './lumFam.mts';
const {b,et}=await lum(); console.log(JSON.stringify(await b.chamar('criador.conferir',{}).catch((e:any)=>e.message)).slice(0,700));
const h=historia('luminaria',{L:410,P:200,A:460,az:42,el:16,zoom:1.27}); const cx={t:'caixa',min:[0,0,0],max:[390,200,460]} as any;
const s=-1; // meio perfil no plano de frente
const pb=(q:number[][])=>q.map(p=>[95+p[0],100,p[1]] as any); const pc=(q:number[][])=>q.map(p=>noEixo(p[0],p[1]) as any);
const arco=(cxx:number,cy:number,z:number,r:number,a0:number,a1:number)=>Array.from({length:20},(_,i)=>{const a=(a0+(a1-a0)*i/19)*Math.PI/180;return [cxx+r*Math.cos(a),cy+r*Math.sin(a),z] as any});
const A1=arco(95,100,14,108,-10,-95);
const A2=arco(95,100,8,112,-4,-112);
h.quadro({titulo:'Desenhe meio perfil e gire',ferramenta:'Torneado desenhado',modo:'modelar',familia:et.giro,novo:['giro'],az:-8,el:26,zoom:2.6,alvo:[100,100,45],anot:[{t:'plano',pts:[[95,100,0],[197,100,0],[197,100,92],[95,100,92]]},{t:'linha',pts:[[95,100,0],[95,100,110]],cor:'laranja'},{t:'linha',pts:pb([[0,0],...perfBase])},...pb([...perfBase]).map((p:any)=>({t:'alca',p})),{t:'linha',pts:A2.slice(0,19),cor:'laranja'},{t:'seta',de:A2[17],ate:A2[19],texto:'gire'},{t:'selo',p:[95,100,106],texto:'eixo',lado:'esq'},{t:'cota',de:[95,100,-26],ate:[183,100,-26],texto:'raio 88'}]} as any);
h.quadro({titulo:'Desenhe o tubo, ponto a ponto',ferramenta:'Tubo desenhado',modo:'modelar',familia:et.tubo,novo:['tubo'],anot:[{t:'linha',pts:tuboPts},...tuboPts.map((p:any)=>({t:'alca',p})),{t:'selo',p:[95,100,250],texto:'tubo Ø 14',lado:'esq'}]} as any);
h.quadro({titulo:'Desenhe e gire a cúpula',ferramenta:'Torneado desenhado',modo:'modelar',familia:et.cupula,novo:['cupula'],anot:[{t:'linha',pts:[noEixo(0,-45),noEixo(0,165)],cor:'laranja'},{t:'linha',pts:pc(foraCup)},...pc(cupClique).map((p:any)=>({t:'alca',p})),{t:'selo',p:noEixo(82,62),texto:'meio perfil',lado:'dir'}]} as any);
h.quadro({titulo:'Pronta: lâmpada, cor e luz',ferramenta:'Material e luz',modo:'configurar',familia:et.pronta,el:7,brilho:220,anot:[{t:'selo',p:noEixo(28,-4),texto:'2700 K, 800 lm',lado:'baixo',off:[95,70]}]} as any);
h.gravar();
