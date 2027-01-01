import {S,N,M,C,comecar,etapa,geo,fam,executarPeca,c,k,ult,ok,mm,redim} from './lib.mts';
// motor: contorno de curva suave (sem caminho na tela) e tampo em arco
comecar(1100,320,870);etapa('x');S.novo('extrusao');S.perfilTipo('contorno');
console.log('perfil contorno na tela vira', JSON.stringify(fam().corpos[0].forma.perfil));
const pts=[[30,120],[420,10],[900,40],[1090,330],[960,760],[620,720],[300,860],[20,560]].map(p=>p.map(String));
console.log('motor contorno suave',C.executarCorpo('e',(f:any)=>M.editarCorpo(f,ult(),{forma:{tipo:'extrusao',perfil:{tipo:'contorno',externo:{tipo:'pontos',pontos:pts}},comprimento:'40',arredondarArestas:'12'}})));
let g=geo(fam());const ex=g.r.corpos[0].forma.perfil.externo;console.log('pontos',ex.length/2,g.o[0].b,g.r.erros);
// peça curva "de pé" usada como tampo: espessura 330, largura 30
comecar(1778,1168,813);etapa('y');const p=S.peca({nome:'Tampo atalho',papel:'fundo',eixo:'y',a:'L',b:'30',esp:'330',o:['L/2','0','1138']});S.curva(p,'1230','41.19','30');executarPeca('c',(f:any)=>{f.pecas[0].chapa='mdf25';return null;});g=geo(fam());console.log(g.o[0].b,(N as any).listaDePecas(g.r.pecas,[]).map((l:any)=>`${l.comprimento}x${l.largura}x${l.espessura} ${l.chapa} R${l.curva?.raio}`));
// limite de cópias da matriz
comecar(1778,1168,813);etapa('z');const r=S.peca({nome:'Ripa',papel:'bloco',eixo:'y',a:'20',b:'A',esp:'20',o:['0','0','0']});S.circular({tipo:'peca',id:r},'90','90','889','1350');g=geo(fam());console.log('pediu 90 ripas, saíram',g.r.pecas.length,'erros',g.r.erros);
