import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import * as M from '@hestia/model';
import { createActionRegistry, type ActionContext } from '@hestia/action-api';
import { CAMPOS_PERFIL, pontosParaTexto, textoParaPontos } from './ui/familia/familiaCorpo.ts';
import { criadorActions } from './actions/criador/index.ts';
import { solidosDe, uniao } from './actions/criador/geometria.ts';
const g = M as any; const ids: string[] = JSON.parse(readFileSync(process.env.AUD!, 'utf8'));
const perfis = (fo: any): any[] => [fo.perfil, fo.perfilA, fo.perfilB, ...(fo.secoes ?? []).map((s: any) => s.perfil)].filter(Boolean);
it('refazer pelas ações', async () => {
  const out: any[] = [];
  for (const id of ids) {
    const f = g.familiaDaBiblioteca(id); const r: any = { id, nome: f.nome, pecas: f.pecas.length, corpos: (f.corpos ?? []).length, veio: 0, repetir: [], contorno: [], pontosVirgula: [], camposFora: [], malhaPronta: [], grupo: [], falhaAcao: [], desigual: [], foraPorTamanho: [] };
    const cheia = new Map<string, any>(); const agrupa = (fam: any): Map<string, any> => { const m = new Map<string, any[]>(); for (const s of solidosDe(fam).solidos) (m.get(s.id) ?? m.set(s.id, []).get(s.id)!).push(s); return new Map([...m].map(([k, v]) => [k, { n: v.length, c: uniao(v), v }])); };
    // Todos os corpos ligados, um a um, sem depender do `quando`: usa a família com `quando` tirado do corpo testado.
    for (const c of f.corpos ?? []) {
      if (c.variarVeio) r.veio++; if (c.repetir) r.repetir.push(c.id); if (c.grupo) r.grupo.push(c.id);
      for (const p of perfis(c.forma)) {
        if (p.tipo === 'contorno') r.contorno.push(c.id);
        if (p.tipo === 'poligono') { const v = textoParaPontos(pontosParaTexto(p.pontos)); if (typeof v === 'string' || JSON.stringify(v) !== JSON.stringify(p.pontos)) r.pontosVirgula.push(c.id); }
        for (const k of Object.keys(p)) if (!['tipo', 'pontos', 'externo', 'furos', ...(CAMPOS_PERFIL as any)[p.tipo]].includes(k)) r.camposFora.push(`${c.id}.${k}`);
      }
      if (c.forma.tipo === 'malhaEditavel' || (c.forma.tipo === 'malha' && !c.estofado)) r.malhaPronta.push(`${c.id}:${(c.forma.vertices ?? c.forma.posicoes).length / 3}`);
      const so = structuredClone(f); so.pecas = []; so.aninhados = []; so.ferragens = []; so.escolhas = []; so.conectores = []; so.simbolos = []; so.corpos = [{ ...structuredClone(c), quando: undefined, repetir: undefined, furar: undefined, matriz: undefined, espelho: undefined }]; delete so.corpos[0].quando; delete so.corpos[0].repetir;
      const base = agrupa(so).get(c.id); if (!base) continue;
      const proj = g.createEmptyProject('x'); const vazia = structuredClone(so); vazia.corpos = []; vazia.id = 'fam_x'; g.applyCommand(proj, { type: 'upsertFamily', family: vazia });
      const reg = createActionRegistry(criadorActions); const ctx = { sessionId: 't', pluginId: null, rev: 1, read: () => proj, newId: (s: string) => `${s}_1` } as unknown as ActionContext;
      try {
        const rot = c.quadro.rotacao?.map((v: string) => Number(v)); const rotOk = !rot || rot.every((n: number) => Number.isFinite(n));
        const pos = base.c.min.map((v: number) => Math.round(v * 1000) / 1000);
        const { materiais: _m, ...forma } = c.forma; void _m;
        const res: any = await reg.run('criador.corpo', { familiaId: 'fam_x', id: c.id, nome: c.nome, forma, posicao: pos, ...(rot ? { rotacao: rotOk ? rot : [0, 0, 0] } : {}), ...(c.material ? { material: c.material } : {}) }, ctx);
        for (const k of res.commands) g.applyCommand(proj, k);
        const novo = agrupa(proj.componentFamilies!.fam_x).get(c.id);
        const dif = Math.max(...[0, 1, 2].flatMap((d) => [Math.abs(novo.c.min[d] - base.c.min[d]), Math.abs(novo.c.max[d] - base.c.max[d])]));
        if (dif > 0.5 || !rotOk) r.desigual.push(`${c.id}:${dif.toFixed(1)}${rotOk ? '' : ' rotação com fórmula'}`);
      } catch (e) { r.falhaAcao.push(`${c.id}: ${(e as Error).message.slice(0, 140)}`); }
    }
    void cheia; r.caixaria = f.caixaria !== undefined; r.aninhados = (f.aninhados ?? []).length; r.simbolos = (f.simbolos ?? []).length;
    out.push(r); const s = (k: string): string => (r[k].length ? ` ${k}=[${r[k].slice(0, 12).join(', ')}${r[k].length > 12 ? ` +${r[k].length - 12}` : ''}]` : '');
    console.log(id, `veio=${r.veio}`, ['repetir', 'contorno', 'pontosVirgula', 'camposFora', 'malhaPronta', 'grupo', 'falhaAcao', 'desigual'].map(s).join(''));
  }
  writeFileSync(process.env.AUD!.replace('.json', '_3.json'), JSON.stringify(out, null, 1));
}, 900000);
