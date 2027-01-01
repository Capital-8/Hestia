// borda.mts RAIZ [ids] : para cada peça de chapa, lados que aparecem (sem encostar em outra peça) x lados com fita
import { pathToFileURL } from 'node:url';
const raiz = process.argv.at(-2)!; const im = (p: string) => import(/* @vite-ignore */ pathToFileURL(`${raiz}/${p}`).href);
const g: any = await im('packages/model/src/index.ts'); const { resolverFamilia } = await im('packages/engine/src/componentes/resolver.ts');
const q = process.argv.at(-1)!; const todas = [...g.BIBLIOTECA_BASE, ...(g.GERADORES_MOVEIS ?? [])];
const fams = q === 'todas' ? todas : q.split(',').map((i) => g.familiaDaBiblioteca(i));
const ax: any = { x: [1, 2, 0], y: [0, 2, 1], z: [0, 1, 2] }; const nm = ['X', 'Y', 'Z'];
const vistos = new Set<string>();
for (const f of fams) { if (vistos.has(f.id)) continue; vistos.add(f.id); let r: any; try { r = resolverFamilia(f, { biblioteca: g.familiaDaBiblioteca }); } catch { continue; }
  const ps = r.pecas.filter((p: any) => !p.vazio); const madeira = ps.filter((p: any) => p.chapa && !/fundo|vidro|mdf3|mdf6/i.test(p.chapa) && !/vidro|pedra|marmore|granito/i.test(p.material ?? '')); if (!madeira.length) continue;
  const linhas: string[] = []; const jaV = new Set<string>();
  for (const p of madeira) { const e = p.extensao; const k = [0, 1, 2].reduce((m, i) => (e[i] < e[m] ? i : m), 0); const eixo = p.eixo ?? nm[k]!.toLowerCase(); const [u, v, w] = ax[eixo] ?? ax[nm[k]!.toLowerCase()];
    const lados: any = { o: [u, -1], l: [u, 1], s: [v, -1], n: [v, 1] }; const res: string[] = [];
    for (const [ld, [a, sg]] of Object.entries(lados) as any) { const b = a === u ? v : u; const N = 24; let liv = 0; const pl = sg < 0 ? p.origem[a] - 0.001 : p.origem[a] + e[a] + 0.001;
      for (let i = 0; i < N; i++) { const pt = [0, 0, 0]; pt[a] = pl; pt[b] = p.origem[b] + e[b] * (i + 0.5) / N; pt[w] = p.origem[w] + e[w] / 2; if (pt[2]! < 0) continue;
        if (!ps.some((o: any) => o !== p && [0, 1, 2].every((c) => pt[c]! > o.origem[c] - 1e-6 && pt[c]! < o.origem[c] + o.extensao[c] + 1e-6))) liv++; }
      const tem = !!p.fita?.[ld]; const dir = (sg < 0 ? '-' : '+') + nm[a]; const pct = Math.round(100 * liv / N); res.push(`${ld}(${dir}) ${pct}%${tem ? ' F' : ''}`); }
    const c = `${p.id.replace(/\d+$/, '')}|${res.join()}`; if (jaV.has(c)) continue; jaV.add(c);
    // suspeita: frente (-Y) livre sem fita, ou fita em lado encostado / virado para a parede sem a frente
    const frenteSem = res.some((x) => /\(-Y\)/.test(x) && !/ 0%/.test(x) && !/F$/.test(x)); const fitaCoberta = res.some((x) => /F$/.test(x) && / 0%/.test(x)); const fitaAtras = res.some((x) => /\(\+Y\).*F$/.test(x));
    linhas.push(`   ${frenteSem ? '!' : fitaCoberta ? 'c' : fitaAtras ? 'a' : ' '} ${p.id} «${p.nome}» ${p.papel} ${eixo} ${e.map((x: number) => Math.round(x * 1000)).join('x')} ${p.chapa} ${res.join('  ')}`); }
  const n = linhas.filter((l) => l[3] === '!' || l[3] === 'c' || l[3] === 'a').length; console.log(`## ${f.id} ${n ? 'SUSPEITA ' + n : 'ok'}`); for (const l of linhas) console.log(l); }
