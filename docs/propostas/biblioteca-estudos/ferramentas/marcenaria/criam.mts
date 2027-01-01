import * as M from '../obra/packages/model/src/index.ts'; import { resolverFamilia } from '../obra/packages/engine/src/componentes/resolver.ts'; import { listaDePecas, resumirLista } from '../obra/packages/engine/src/componentes/listaPecas.ts'; const m: any = M;
const a = m.criarFamiliaCaixaria({ L: 800, A: 720, P: 560 }); m.sincronizarCaixaria(a); const b = structuredClone(a); m.dividirVaoEmIguais(b, 'raiz', 'z', 3);
const s = structuredClone(a); m.alterarEstruturaCaixaria(s, { estrutura: 'sem_topo', rodape: { tipo: 'recuado', altura: 100, recuo: 50 } });
const velho = (f: any) => { const c = structuredClone(f); for (const p of c.pecas) if (p.fita && Object.keys(p.fita).length === 1) p.fita = { n: Object.values(p.fita)[0] }; return c; };
const met = (f: any) => { const r: any = resolverFamilia(f, { biblioteca: m.BIBLIOTECA_BASE } as any); return resumirLista(listaDePecas(r.pecas)).fitaMetros.reduce((t, x) => t + x.metros, 0).toFixed(2); };
for (const [n, f] of [['novo', a], ['2 prat', b], ...m.modelosDePartida().map((f: any) => [f.nome, f])] as any) console.log(n, met(velho(f)), '->', met(f));
for (const p of s.pecas) console.log(p.nome, p.eixo, JSON.stringify(p.fita ?? null));
