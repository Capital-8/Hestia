import { bancada, historia, N, M } from '../story.mts';
import { suavizar } from '../../../../../apps/web/src/actions/criador/formas.ts';
const L=1200,P=450,A=850; const e=(x:any)=>{console.log('ERRO',x.message?.slice(0,300))};
const b=bancada(); await b.chamar('criador.criar',{nome:'Comoda',tipo:'armario',largura:L,altura:A,profundidade:P});
await b.chamar('criador.caixa',{estrutura:'base_topo',rodape:{tipo:'sapata',altura:120,recuo:50,sapataLados:['frente','fundo','esquerda','direita']}}).catch(e);
const d:any=await b.chamar('criador.dividir',{vaoId:'raiz',eixo:'x',distancia:480}); const [v1,v2]=d.vaos.filhos.map((x:any)=>x.id);
await b.chamar('criador.dividir',{vaoId:v2,eixo:'z',partes:2}).catch(e);
await b.chamar('criador.preencher',{vaoId:v1,tipo:'gavetas',quantidade:3}).catch(e);
await b.chamar('criador.preencher',{vaoId:v2,tipo:'portas',quantidade:2}).catch(e);
await b.chamar('criador.material',{material:'comp_freijo'}).catch(e); await b.chamar('criador.material',{funcao:'frente',material:'comp_offwhite'}).catch(e);
const arr=(f:any)=>{for(const p of f.pecas){ if(/^cx_pux/.test(p.id)) p.material='comp_preto_fosco'; if(/^cx_(lat|fundo|div)/.test(p.id)) p.mapeamento={rotacaoGraus:90};} return f;};
const f1:any=arr(structuredClone(b.familia()));
// modelado: tampo de frente curva e quatro pes torneados, presos as medidas do movel
const cl:number[][]=[[-.02,470],[1.02,470],[1.02,30],[.86,-38],[.64,-8],[.42,-62],[.18,-20],[-.02,20]];
const c2=suavizar(cl.map((p,i)=>[p[0]*L,p[1],i<2?1:0]) as any,true,7,2).map((p:any)=>[p[0]/L,p[1]]);
const ty=(y:number)=>Math.round(y*10)/10;
await b.chamar('criador.corpo',{id:'tampo',nome:'Tampo curvo',forma:{tipo:'extrusao',eixo:'z',comprimento:30,perfil:{tipo:'poligono',pontos:c2.map((p:any)=>[`L * ${Math.round(p[0]*1e4)/1e4}`,ty(p[1])])}},posicao:[0,0,'A'],material:'comp_nogueira'}).catch(e);
const pe=[[0,0],[13,0],[15,8],[17,60],[24,100],[24,120],[0,120]];
for(const [id,x,y] of [['pe1','70',60],['pe2','L - 70',60],['pe3','70','P - 60'],['pe4','L - 70','P - 60']] as any) await b.chamar('criador.corpo',{id,nome:'Pe torneado',forma:{tipo:'revolucao',angulo:360,perfil:{tipo:'poligono',pontos:pe}},posicao:[x,y,0],material:'comp_nogueira'}).catch(e);
for(const f of [1]) { const q=b.familia() as any; for(const c of q.corpos??[]) console.log(c.id,JSON.stringify(c.quadro)); }
const PX:any={tampo:['0','0','A'],pe1:['70','60','0'],pe2:['L - 70','60','0'],pe3:['70','P - 60','0'],pe4:['L - 70','P - 60','0']};
const arr0=arr; const arr2=(f:any)=>{arr0(f); for(const c of f.corpos) c.quadro={...c.quadro,origem:PX[c.id]}; return f;};
const f2:any=arr2(structuredClone(b.familia())); const sap=f2.pecas.map((p:any)=>p.id).filter((i:string)=>/sapata/.test(i));
console.log(f2.corpos?.map((c:any)=>c.id+JSON.stringify(c.quadro).slice(0,120)), sap);
// volta ao Facil: muda largura e cor; nada modelado e refeito
const b3=b; const r3:any=await b3.chamar('criador.material',{funcao:'frente',material:'comp_sage'}).catch(e);
const f3:any=arr2(structuredClone(b3.familia())); for(const p of f3.parametros) if(p.id==='L') p.padrao=1600; for(const t of f3.tipos??[]) if(t.valores?.L) t.valores.L=1600; 
const r=(N as any).resolverFamilia(f3); const q=(N as any).malhaDosCorpos(r.corpos.filter((c:any)=>c.id==='tampo'),{semCortes:true}).solidas.positions; let mx=-1e9; for(let i=0;i<q.length;i+=3) mx=Math.max(mx,q[i]); console.log('L',r.env?.L,'tampo ate',mx,'erros',JSON.stringify(r.erros??r.problemas));
const h=historia('ponte',{L:1600,P,A,zoom:1.28,az:-28,el:20} as any); const dx=200;
h.quadro({titulo:'Fácil: configure o armário',ferramenta:'Caixa, gavetas e portas',modo:'configurar',familia:f1,anot:[{t:'cota',de:[0,-160,0],ate:[1200,-160,0],texto:'1200'}]});
h.quadro({titulo:'Avançado: modele o que quiser',ferramenta:'Desenhar e puxar',modo:'modelar',familia:f2,novo:['tampo','pe1','pe2','pe3','pe4'],esconder:sap,anot:[{t:'linha',pts:cl.map((p)=>[p[0]*L,p[1],A+32]) as any,pontos:true,fechada:true},{t:'selo',p:[1130,60,60],texto:'pé torneado',lado:'dir'}]});
h.quadro({titulo:'No Fácil de novo: 1600 e verde',ferramenta:'Medidas e cores',modo:'configurar',familia:f3,esconder:sap,anot:[{t:'cota',de:[0,-160,0],ate:[1600,-160,0],texto:'1600'},{t:'selo',p:[1480,-20,A+30],texto:'modelada',lado:'cima'}]});
h.gravar();
