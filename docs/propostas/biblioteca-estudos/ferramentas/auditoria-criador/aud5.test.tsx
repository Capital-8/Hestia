import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import * as M from '@hestia/model';
import { FamilyEditor } from './ui/familia/FamilyEditor.tsx';
import { FamiliaCorpoPainel } from './ui/familia/FamiliaCorpoPainel.tsx';
import { executarCorpo, pontosParaTexto, selecionarCorpo, textoParaPontos } from './ui/familia/familiaCorpo.ts';
import { useFamilia, resolucaoCorrente } from './ui/familia/familiaStore.ts';
const g = M as any; void readFileSync;
vi.mock('react', async (io) => { const real = await io<typeof import('react')>(); const vivo = ((s: never, q: never) => real.useSyncExternalStore(s, q, q)) as typeof real.useSyncExternalStore; return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } }; });
const R = createRequire(import.meta.url)('react') as typeof React; const o = R.useSyncExternalStore;
beforeAll(() => { R.useSyncExternalStore = ((s: never, q: never) => o(s, q, q)) as typeof React.useSyncExternalStore; }); afterAll(() => { R.useSyncExternalStore = o; });
const S = () => useFamilia.getState();
const salvarEReler = (): any => { const f = S().familia(); const r = g.lerArquivo(g.serializar(g.exportarFamilias([f]))).familias[0]; expect(JSON.parse(JSON.stringify(r))).toEqual(JSON.parse(JSON.stringify(f))); const p = g.createEmptyProject('x'); g.applyCommand(p, { type: 'upsertFamily', family: structuredClone(f) }); expect(p.componentFamilies[f.id]).toBeDefined(); return r; };
const corpo = (id: string): any => S().familia().corpos!.find((c) => c.id === id);
const casos: Array<[string, string, (id: string) => void]> = [
  ['fam_mesa', '', (id) => { expect(executarCorpo('v', (f) => M.editarCorpo(f, id, { variarVeio: undefined }))).toBeNull(); expect(salvarEReler().corpos.find((c: any) => c.id === id).variarVeio).toBeUndefined(); S().desfazer(); expect(corpo(id).variarVeio).toBe('cruzado'); }],
  ['fam_cadeira', '', (id) => { expect(executarCorpo('v', (f) => M.editarCorpo(f, id, { variarVeio: 'tabuas', material: 'comp_nogueira' }))).toBeNull(); expect(salvarEReler().corpos.find((c: any) => c.id === id).variarVeio).toBe('tabuas'); }],
  ['fam_cama', 'colcha', (id) => {
    const antes = corpo(id).forma.posicoes; expect(M.refazerEstofado(structuredClone(S().familia()))).toBeNull();
    expect(executarCorpo('refazer', (f) => M.refazerEstofado(f))).toBeNull(); const igual = JSON.stringify(corpo(id).forma.posicoes) === JSON.stringify(antes); console.log('refazer no tamanho base igual?', igual, corpo(id).forma.dimensaoBase);
    expect(S().executar('L', (x: any) => { x.tipos.find((z: any) => z.id === 'casal').valores.L = 1580; return null; })).toBeNull();
    expect(executarCorpo('refazer', (f) => M.refazerEstofado(f))).toBeNull(); expect(corpo(id).forma.dimensaoBase[0]).toBeCloseTo(1.648, 3); console.log('refeito', corpo(id).forma.dimensaoBase, corpo(id).forma.ancoras);
    expect(executarCorpo('c', (f) => M.editarCorpo(f, 'virado', { forma: { ...corpo('virado').forma, perfil: { ...corpo('virado').forma.perfil, altura: '320' } } }))).toBeNull(); expect(salvarEReler().corpos.find((c: any) => c.id === 'virado').forma.perfil.altura).toBe('320'); }],
  ['fam_mesa_cadeiras', 'mesa_trapECorpo', (id) => { const pts = corpo(id).forma.perfil.pontos; const t = pontosParaTexto(pts); console.log('pontos', t); const novo = textoParaPontos(t.replace('0.5', '0.6')); expect(typeof novo).not.toBe('string'); expect(executarCorpo('p', (f) => M.definirPerfil(f, id, { ...corpo(id).forma.perfil, pontos: novo } as any))).toBeNull(); expect(salvarEReler().corpos.find((c: any) => c.id === id).forma.perfil.pontos).toEqual(novo); }],
];
it.each(casos)('%s', (id, alvo, muda) => {
  S().abrir(); S().novaFamilia(structuredClone(g.familiaDaBiblioteca(id))); useFamilia.setState({ nivel: 'avancado', dialogo: null, escolhendoTipo: false } as any);
  const c = alvo || S().familia().corpos!.find((x) => x.variarVeio === 'cruzado')!.id; selecionarCorpo(c);
  const tela = renderToStaticMarkup(createElement(FamilyEditor)); const painel = renderToStaticMarkup(createElement(FamiliaCorpoPainel, { corpoId: c }));
  console.log(id, c, 'tela', tela.length, 'nome na tela', tela.includes(g.familiaDaBiblioteca(id).nome), 'painel com veio', painel.includes(`fcn-${c}-veio`), 'na tela', tela.includes(`fcn-${c}-veio`));
  muda(c); const r: any = resolucaoCorrente(); console.log('  erros', JSON.stringify(r?.erros ?? r?.mensagens ?? []).slice(0, 200)); expect(renderToStaticMarkup(createElement(FamilyEditor)).length).toBeGreaterThan(1000);
});
