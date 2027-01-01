// lista.mts RAIZ ids[:tipo],... : lista de peças de fábrica (mm), fitas por lado e ferragens
import { pathToFileURL } from 'node:url';
const raiz = process.argv.at(-2)!; const im = (p: string) => import(/* @vite-ignore */ pathToFileURL(`${raiz}/${p}`).href);
const g: any = await im('packages/model/src/index.ts'); const { resolverFamilia } = await im('packages/engine/src/componentes/resolver.ts'); const L: any = await im('packages/engine/src/componentes/listaPecas.ts');
const fn = L.listaDePecas ?? L.montarLista ?? L.listarPecas ?? Object.values(L).find((x: any) => typeof x === 'function');
for (const q of process.argv.at(-1)!.split(',')) { const [id, tipoId] = q.split(':'); const f = g.familiaDaBiblioteca(id); const r = resolverFamilia(f, { biblioteca: g.familiaDaBiblioteca, ...(tipoId ? { tipoId } : {}) });
  const l: any = L.listaDePecas(r.pecas, r.corpos ?? []); console.log(`\n## ${id} ${tipoId ?? ''} erros=${r.erros.length}`);
  for (const x of (l.pecas ?? l.linhas ?? l)) console.log(`${x.quantidade}x ${x.nomes?.join('/')} ${x.comprimento}x${x.largura}x${x.espessura} ${x.chapa ?? '-'} ${x.material} fita=${Object.entries(x.fita).filter(([, v]) => v).map(([k]) => k)} contorno=${x.contorno ? 'sim' : ''} rec=${x.recortes}`);
  console.log('ferragens:', (l.ferragens ?? r.ferragens).map((h: any) => `${h.quantidade}x ${h.nome} [${h.id}]`).join('; ')); }
