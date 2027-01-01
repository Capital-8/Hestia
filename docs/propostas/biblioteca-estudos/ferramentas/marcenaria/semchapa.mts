import { pathToFileURL } from 'node:url';
const raiz = process.argv.at(-1)!; const im = (p: string) => import(/* @vite-ignore */ pathToFileURL(`${raiz}/${p}`).href);
const g: any = await im('packages/model/src/index.ts'); const { resolverFamilia } = await im('packages/engine/src/componentes/resolver.ts'); const v = new Set();
for (const f of [...g.BIBLIOTECA_BASE, ...(g.GERADORES_MOVEIS ?? [])]) { if (v.has(f.id)) continue; v.add(f.id); const r: any = resolverFamilia(f, { biblioteca: g.familiaDaBiblioteca }); const m = new Set<string>();
  for (const p of r.pecas) { const lados = Object.entries(p.fita ?? {}).filter(([, x]) => x).map(([k]) => k).join(''); if (!p.chapa && lados) m.add(`   ${p.id.replace(/\[\d+\]/, '[]')} ${p.papel} ${p.extensao.map((x: number) => Math.round(x * 1000)).join('x')} mat=${p.material} fita=${lados}`); }
  if (m.size) console.log(`## ${f.id}\n${[...m].join('\n')}`); }
