import * as M from '../obra/packages/model/src/index.ts'; import { resolverFamilia } from '../obra/packages/engine/src/componentes/resolver.ts'; import { listaDePecas } from '../obra/packages/engine/src/componentes/listaPecas.ts'; import { medidaDeCorteDaLinha } from '../obra/packages/engine/src/componentes/planoCorte.ts'; const m: any = M;
const esp = Object.fromEntries(m.CATALOGO_PADRAO.fitas.map((f: any) => [f.id, f.espessura])), alt = Object.fromEntries(m.CATALOGO_PADRAO.fitas.map((f: any) => [f.id, f.altura]));
const res = (f: any) => resolverFamilia(f, { biblioteca: m.BIBLIOTECA_BASE } as any) as any;
const a = m.criarFamiliaCaixaria({ L: 800, A: 720, P: 560 }); m.sincronizarCaixaria(a);
for (const l of listaDePecas(res(a).pecas)) console.log(l.nome, l.comprimento, 'x', l.largura, 'corte', JSON.stringify(medidaDeCorteDaLinha(l, esp)));
const larga = (f: any) => [...new Set(res(f).pecas.filter((p: any) => !p.vazio && p.fita && Object.values(p.fita).some((v: any) => v && alt[v] !== undefined && alt[v] < p.espessura * 1000 - .01)).map((p: any) => `${p.nome.replace(/ \d+/, '')} ${Math.round(p.espessura * 1000)} mm [${p.chapa ?? p.material}]`))];
for (const f of m.modelosDePartida()) { const x = larga(f); if (x.length) console.log('criador', f.nome, x); }
let n = 0; for (const b of m.BIBLIOTECA_BASE) { const f = b.familia ?? b; try { const x = larga(f); if (x.length) { n++; console.log('biblioteca', f.id, x.join('; ')); } } catch {} } console.log('familias', n);
