// desenho.mts RAIZ SAIDA : tudo o que se desenha (peças sem a fita, corpos, ferragens) em todos os tipos + metros de fita por peça
import { pathToFileURL } from 'node:url'; import { writeFileSync } from 'node:fs'; import { createHash } from 'node:crypto';
const raiz = process.argv.at(-2)!; const im = (p: string) => import(/* @vite-ignore */ pathToFileURL(`${raiz}/${p}`).href);
const g: any = await im('packages/model/src/index.ts'); const { resolverFamilia } = await im('packages/engine/src/componentes/resolver.ts'); const L: any = await im('packages/engine/src/componentes/listaPecas.ts');
const s: any = {}; for (const f of g.BIBLIOTECA_BASE) { const v = g.validarFamilia(f).length; for (const t of f.tipos) { const r: any = resolverFamilia(f, { tipoId: t.id, biblioteca: g.familiaDaBiblioteca });
  const h = createHash('sha1').update(JSON.stringify([r.pecas.map(({ fita, ...p }: any) => p), r.corpos, r.ferragens, r.erros])).digest('hex'); const l = L.listaDePecas(r.pecas, r.corpos ?? []); const res = L.resumirLista(l);
  s[`${f.id}:${t.id}`] = { h, v, padrao: t.id === f.tipoPadrao, n: l.reduce((a: number, x: any) => a + x.quantidade, 0), fita: res.fitaMetros.reduce((a: number, x: any) => a + x.metros, 0) }; } }
writeFileSync(process.argv.at(-1)!, JSON.stringify(s));
