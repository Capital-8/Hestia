// Auditoria: cada família mudada abre no estado real do criador, é editada, salva e relida sem perda.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as M from '@hestia/model';
import { createActionRegistry, type ActionContext } from '@hestia/action-api';
import { useFamilia } from './ui/familia/familiaStore.ts';
import { executarCorpo, comCampo, lerCampo, quadroComEixo } from './ui/familia/familiaCorpo.ts';
import { carregarNoProjeto } from './ui/familia/carregarNoProjeto.ts';
import { criadorActions } from './actions/criador/index.ts';
import { solidosDe } from './actions/criador/geometria.ts';
const g = M as any; const ids: string[] = JSON.parse(readFileSync(process.env.AUD!, 'utf8'));
const limpa = (x: unknown): string => JSON.stringify(x);
const CAMPOS: Record<string, string[]> = { extrusao: ['comprimento'], revolucao: ['angulo'], transicao: ['comprimento'], malha: ['largura', 'altura'], malhaEditavel: ['largura', 'altura'] };
it('auditoria', async () => {
  const saida: any[] = [];
  for (const id of ids) {
    const f = g.familiaDaBiblioteca(id); const r: any = { id, nome: f.nome, problemas: [] as string[], n: 0 }; const p = (s: string): void => { if (r.problemas.length < 40) r.problemas.push(s); };
    const S = useFamilia.getState();
    S.novaFamilia(f);
    const orig = limpa(f); const atual = (): any => useFamilia.getState().familia();
    if (limpa(atual()) !== orig) p('abrir mudou a família');
    r.validacao = M.validarFamilia(f).map((x: any) => `${x.nivel}:${x.mensagem}`).slice(0, 6);
    const volta = (rot: string): void => { useFamilia.getState().desfazer(); if (limpa(atual()) !== orig) p(`desfazer não voltou: ${rot}`); };
    const testa = (rot: string, erro: string | null, conf: () => boolean): void => { r.n++; if (erro !== null) { p(`${rot}: ${erro}`); return; } if (!conf()) p(`${rot}: não gravou`); volta(rot); };
    for (const c of f.corpos ?? []) {
      const at = (): any => atual().corpos.find((x: any) => x.id === c.id);
      testa(`corpo ${c.id} nome`, executarCorpo('n', (x) => M.editarCorpo(x, c.id, { nome: 'Teste' })), () => at().nome === 'Teste');
      testa(`corpo ${c.id} material`, executarCorpo('m', (x) => M.editarCorpo(x, c.id, { material: 'comp_nogueira' })), () => at().material === 'comp_nogueira');
      testa(`corpo ${c.id} origem`, executarCorpo('o', (x) => M.editarCorpo(x, c.id, { quadro: quadroComEixo(c.quadro, 'origem', 0, `(${c.quadro.origem[0]}) + 10`) })), () => at().quadro.origem[0].endsWith('+ 10'));
      for (const k of CAMPOS[c.forma.tipo] ?? []) testa(`corpo ${c.id} ${k}`, executarCorpo('f', (x) => M.editarCorpo(x, c.id, { forma: comCampo(c.forma, k, `(${lerCampo(c.forma, k)}) * 1.05`) })), () => at().forma[k].endsWith('1.05'));
    }
    for (const q of f.pecas) {
      const at = (): any => atual().pecas.find((x: any) => x.id === q.id);
      testa(`peça ${q.id} material`, S.executar('m', (x) => g.definirMaterialDaPeca(x, q.id, 'comp_nogueira')), () => JSON.stringify(at()).includes('comp_nogueira'));
      const alt = at(); void alt;
    }
    for (const q of f.parametros) {
      if (q.formula !== undefined || q.tipo === undefined) continue;
      if (typeof q.padrao === 'number' && typeof q.max === 'number') testa(`parâmetro ${q.id}`, S.executar('p', (x) => { const y: any = x.parametros.find((z: any) => z.id === q.id); y.padrao = q.max; return null; }), () => atual().parametros.find((z: any) => z.id === q.id).padrao === q.max);
    }
    // salvar em arquivo e reler
    const lido: any = g.lerArquivo(g.serializar(g.exportarFamilias([atual()])));
    const relida = lido.familias?.find((x: any) => x.id === id);
    if (!relida) p(`arquivo: não releu ${JSON.stringify(lido.problemas ?? lido.erros ?? lido).slice(0, 200)}`);
    else { const a = JSON.parse(orig); for (const k of new Set([...Object.keys(a), ...Object.keys(relida)])) if (JSON.stringify(ordena(a[k])) !== JSON.stringify(ordena(relida[k]))) p(`arquivo mudou "${k}"`); }
    // carregar no projeto e reabrir
    const loja = new g.ProjectStore(g.createEmptyProject('aud'));
    const c = carregarNoProjeto(loja, atual()); if (!c.ok) p(`projeto: ${(c as any).erro}`);
    else if (limpa(loja.project.componentFamilies[id]) !== orig) p('projeto mudou a família');
    // refazer estofado
    if ((f.corpos ?? []).some((x: any) => x.estofado)) { const e = S.executar('r', (x) => M.refazerEstofado(x)); r.refazer = e ?? (limpa(atual()) === orig ? 'igual' : 'muda a malha'); if (e === null) S.desfazer(); }
    // ações de IA: ler e conferir
    const reg = createActionRegistry(criadorActions); const ctx = { sessionId: 't', pluginId: null, rev: 1, read: () => loja.project, newId: (s: string) => `${s}_1` } as unknown as ActionContext;
    try { const l: any = (await reg.run('criador.ler', { familiaId: id }, ctx)).result; r.ler = l.erros.length ? l.erros.slice(0, 3) : 'ok'; } catch (e) { p(`criador.ler: ${(e as Error).message.slice(0, 160)}`); }
    try { const k: any = (await reg.run('criador.conferir', { familiaId: id }, ctx)).result; const h: any = {}; for (const a of k.avisos) h[a.tipo] = (h[a.tipo] ?? 0) + 1; r.conferir = h; r.av = k.avisos.slice(0, 4).map((a: any) => a.mensagem.slice(0, 160)); } catch (e) { p(`criador.conferir: ${(e as Error).message.slice(0, 160)}`); }
    if (solidosDe(f).solidos.length === 0) p('sem sólidos no criador');
    saida.push(r); console.log(id, r.n, 'edições', r.problemas.length ? 'PROBLEMAS ' + r.problemas.slice(0, 8).join(' | ') : 'ok', 'refazer:', r.refazer ?? '-', 'ler:', JSON.stringify(r.ler), 'conferir:', JSON.stringify(r.conferir));
  }
  writeFileSync(process.env.AUD!.replace('.json', '_res.json'), JSON.stringify(saida, null, 1)); expect(saida.length).toBe(ids.length);
}, 900000);
function ordena(v: any): any { return Array.isArray(v) ? v.map(ordena) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => [k, ordena(v[k])])) : v; }
