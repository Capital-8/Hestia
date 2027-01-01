import { M, N } from './lib.mts';
import { caixas, compilar, contatos, IX, type Rel } from './rel.mts';
const B:any[]=(M as any).BIBLIOTECA_BASE; const A=N as any; const tol=0.05;
let tot=0,okR=0,okF=0; const linhas:string[]=[];
for(const f0 of B){ if(!['marcenaria','mobiliario'].includes(f0.categoria)||!f0.pecas.length||f0.aninhados.length) continue;
  const c0=caixas(f0); if(c0.erros.length||c0.r.pecas.length<4) continue; const e=c0.r.env; if(![e.L,e.A,e.P].every((v:any)=>typeof v==='number')) continue;
  const res=c0.r.pecas.filter((p:any)=>!p.vazio&&p.transformacao===undefined&&p.inclinacao===undefined&&p.curva===undefined&&p.contorno===null); if(res.length!==c0.r.pecas.length||res.length>60) continue;
  const dims:any={x:e.L,y:e.P,z:e.A}, nm:any={x:'L',y:'P',z:'A'};
  // congela em números (o que o arrasto livre grava)
  const q=(v:number)=>Math.round(v*1e6)/1e3; const ps=res.map((p:any,i:number)=>({id:`q${i}`,nome:p.id,papel:p.papel,eixo:p.eixo,origem:p.origem.map((v:number)=>String(q(v))),tamanho:p.tamanho.map((v:number)=>String(q(v))),espessura:String(q(p.espessura))}));
  const fixa:any={...f0,parametros:['L','A','P'].map(id=>({id,nome:id,tipo:'comprimento',escopo:'instancia',padrao:e[id]})),planos:[],cotasPlano:[],pecas:ps,ferragens:[],corpos:[],caixaria:undefined,tipos:[{id:'p',nome:'p',valores:{}}],tipoPadrao:'p',conectores:undefined,escolhas:undefined,alcas:undefined,verificacoes:undefined,tabelas:undefined,detalhes:undefined,simbolos:undefined};
  const cx=caixas(fixa).c; const p2=(z:any)=>ps.find((w:any)=>w.id===z.id)!; const R:Rel[]=[];
  // dedução ao "soltar": na ordem do arquivo, cada face procura móvel (0/L/P/A) e faces de peças ANTERIORES
  cx.forEach((p:any,i:number)=>{ for(const ex of ['x','y','z'] as const){ const k=IX[ex], D=dims[ex], n=nm[ex]; const cand=(v:number):any=>{ if(Math.abs(v)<tol) return {expr:'0'}; if(Math.abs(v-D)<tol) return {expr:n};
      let best:any=null; for(let j=0;j<i;j++){ const o=cx[j]; const toca=[0,1,2].every(m=>m===k||Math.min(p.max[m],o.max[m])-Math.max(p.min[m],o.min[m])>tol); for(const lado of ['min','max'] as const) if(Math.abs(o[lado][k]-v)<tol&&(toca||!best)) { best={peca:o.id,lado}; if(toca) return best; } } return best; };
    const a=cand(p.min[k]), b=cand(p.max[k]); 
    const vao=p.max[k]-p.min[k], esp=p2(p).eixo===ex&&vao<=40, grande=vao>D*0.5; const s0=String(Math.round(p.min[k]*1e3)/1e3).replace(/^-(.*)$/,'0 - $1'), s1=String(Math.round((D-p.max[k])*1e3)/1e3).replace(/^-(.*)$/,'0 - $1');
    if(esp&&a&&b) { if('expr' in a||!('expr' in b)) R.push({tipo:'encosta',peca:p.id,eixo:ex,lado:'min',em:a}); else R.push({tipo:'encosta',peca:p.id,eixo:ex,lado:'max',em:b}); }
    else if(a&&b) R.push({tipo:'estica',peca:p.id,eixo:ex,de:a,ate:b});
    else if(!esp&&grande) R.push({tipo:'estica',peca:p.id,eixo:ex,de:a??{expr:'0'},ate:b??{expr:n},...(a?{}:{folgaDe:s0}),...(b?{}:{folgaAte:s1})});
    else if(a) R.push({tipo:'encosta',peca:p.id,eixo:ex,lado:'min',em:a}); else if(b) R.push({tipo:'encosta',peca:p.id,eixo:ex,lado:'max',em:b});
    else if(Math.abs((p.min[k]+p.max[k])/2-D/2)<tol) R.push({tipo:'centra',peca:p.id,eixo:ex,de:{expr:'0'},ate:{expr:n}});
    else if(D-p.max[k]<p.min[k]) R.push({tipo:'encosta',peca:p.id,eixo:ex,lado:'max',em:{expr:n},folga:s1}); } });
  const g=compilar(fixa,R); const v={L:Math.round(e.L*1.2),A:Math.round(e.A*1.2),P:Math.round(e.P*1.2)};
  const alvo=caixas(f0,v); if(alvo.erros.length||alvo.r.pecas.length!==res.length) continue; // repetições que mudam de número ficam fora
  const igual=(x:any,y:any)=>x&&y&&[0,1,2].every(m=>Math.abs(x.min[m]-y.min[m])<1&&Math.abs(x.max[m]-y.max[m])<1);
  const cr=caixas(g.f,v), cf=caixas(fixa,v); let a=0,b=0; const m=new Map(cr.c.map((z:any)=>[z.id,z]));const m2=new Map(cf.c.map((z:any)=>[z.id,z]));
  alvo.c.forEach((z:any,i:number)=>{ if(igual(m.get('q'+i),z))a++; if(igual(m2.get('q'+i),z))b++; }); tot+=res.length;okR+=a;okF+=b;
  if(process.env.V){ const d=alvo.c.map((z:any,i:number)=>[ps[i].nome,z,m.get('q'+i)]).filter(([,x,y]:any)=>!igual(y,x)).slice(0,4); console.log(f0.id,JSON.stringify(d)); }
  linhas.push(`${f0.id} peças ${res.length} | rel ${R.length} planos ${g.nPlanos} erros ${g.erros.length+cr.erros.length} | iguais ao móvel com fórmulas: relação ${a}, número fixo ${b}`); }
console.log(linhas.join('\n')); console.log('TOTAL móveis',linhas.length,'peças',tot,'com relação deduzida',okR,(100*okR/tot).toFixed(0)+'%','número fixo',okF,(100*okF/tot).toFixed(0)+'%');
