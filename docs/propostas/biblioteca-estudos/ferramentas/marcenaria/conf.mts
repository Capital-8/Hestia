// conf.mts RAIZ id,id : valida, resolve todos os tipos e extremos, acusa peças atravessadas, medidas e achados do editor
import { pathToFileURL } from 'node:url';
const raiz = process.argv.at(-2)!; const im = (p: string) => import(/* @vite-ignore */ pathToFileURL(`${raiz}/${p}`).href);
const g: any = await im('packages/model/src/index.ts'); const { resolverFamilia } = await im('packages/engine/src/componentes/resolver.ts'); const { conferirFamilia } = await im('packages/engine/src/componentes/conferenciaFamilia.ts');
const bib = g.familiaDaBiblioteca; let ruins = 0; const vistos = new Map<string, number>();
for (const id of process.argv.at(-1)!.split(',')) { const f = bib(id); const v = g.validarFamilia(f); console.log(`## ${id} validar=${JSON.stringify(v).slice(0, 400)}`); if (v.length) ruins++;
  const casos: any[] = f.tipos.map((t: any) => [t.id, {}]);
  for (const p of f.parametros) if (p.formula === undefined) for (const x of (['comprimento', 'numero', 'inteiro'].includes(p.tipo) ? [p.min, p.max] : p.opcoes ? p.opcoes.map((o: any) => o.valor) : p.tipo === 'booleano' ? [true, false] : [])) for (const t of f.tipos) casos.push([t.id, { [p.id]: x }]);
  for (const [t, val] of casos) { const r: any = resolverFamilia(f, { tipoId: t, valores: val, biblioteca: bib }); const pr: string[] = r.erros.map((e: any) => `${e.onde}: ${e.mensagem}`); const ps = r.pecas.filter((p: any) => !p.vazio);
    const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const p of ps) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p.origem[k]); hi[k] = Math.max(hi[k]!, p.origem[k] + p.extensao[k]); }
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) { const a = ps[i], b = ps[j]; const d = [0, 1, 2].map((k) => Math.min(a.origem[k] + a.extensao[k], b.origem[k] + b.extensao[k]) - Math.max(a.origem[k], b.origem[k])); if (d.every((x) => x > 1e-9)) pr.push(`${a.id}#${a.indice} x ${b.id}#${b.indice} (${d.map((x) => Math.round(x * 1e4) / 10)})`); }
    const min = ps.reduce((m: any, p: any) => Math.min(m, ...p.extensao), 9); if (min < 0.002) pr.push(`peça com ${min} m`); const padrao = Object.keys(val).length === 0;
    const c: any = padrao ? conferirFamilia({ familia: f, pecas: r.pecas, env: r.env, errosResolucao: r.erros }) : null;
    const chv = id + pr.map((x) => x.replace(/#?\d+/g, '')).join(); const n0 = vistos.get(chv) ?? 0; vistos.set(chv, n0 + 1); if (padrao || (pr.length && n0 < 2)) console.log(`  ${t} ${JSON.stringify(val)} caixa ${lo.map((x) => Math.round(x * 1000))}..${hi.map((x) => Math.round(x * 1000))} n=${ps.length} ${pr.length ? 'PROBLEMA ' + pr.slice(0, 4).join(' | ') : 'ok'}${c?.total ? ' achados: ' + c.achados.slice(0, 3).map((a: any) => a.tipo + ' ' + a.pecas.join('/')).join('; ') : ''}`); if (pr.length) ruins++; } }
console.log(ruins ? `${ruins} CASOS RUINS` : 'TUDO OK');
