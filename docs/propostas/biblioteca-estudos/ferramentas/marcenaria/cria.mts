import * as M from '../obra/packages/model/src/index.ts'; import { resolverFamilia } from '../obra/packages/engine/src/componentes/resolver.ts'; import { listaDePecas } from '../obra/packages/engine/src/componentes/listaPecas.ts';
import { posicaoDoLado } from '../obra/apps/web/src/ui/familia/ladosFita.ts'; const m: any = M;
const fams: [string, any][] = [];
const a = m.criarFamiliaCaixaria({ L: 800, A: 720, P: 560 }); m.sincronizarCaixaria(a); fams.push(['armario novo 800x720x560', a]);
const b = structuredClone(a); m.dividirVaoEmIguais(b, 'raiz', 'z', 3); fams.push(['idem 2 prateleiras', b]);
for (const f of m.modelosDePartida()) fams.push([f.nome, f]);
for (const [n, f] of fams) {
  const r: any = resolverFamilia(f, { biblioteca: m.BIBLIOTECA_BASE } as any);
  console.log('##', n, r ? '' : 'SEM RESOLVER');
  const ps = r?.pecas ?? f.pecas;
  const seen = new Set<string>(); let metros = 0;
  for (const p of ps) { const fitas = Object.keys(p.fita ?? {}).filter((l) => p.fita[l]);
    for (const l of fitas) metros += (l === 'n' || l === 's') ? p.tamanho[0] : p.tamanho[1];
    const s = `${p.nome.replace(/\d+/g, '#')} ${p.eixo}: ${fitas.map((l: any) => posicaoDoLado(p.eixo, l)).join(',') || '-'}`; if (!seen.has(s)) { seen.add(s); if (!process.argv[2]) console.log('  ', s); } }
  console.log('   metros', metros.toFixed(2));
}
