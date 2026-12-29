import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeEspalhamento, makePlanta, ProjectStore, type Espalhamento } from '@hestia/model';
import { computeSection, estatisticasVegetacao, plantasDoProjeto, zerarEstatisticasVegetacao } from '@hestia/engine';
import { LIGHT } from './types.ts';
import { vegetacaoOps, vegetacaoSelectionOps } from './vegetacao.ts';
import { planStyleOf } from './style.ts';
import { buildSectionDrawList } from '../section/build.ts';
import { assinaturaVegetacao, Vegetacao3d } from '../model3d/vegetacao3d.ts';
import { conteudoDeVegetacao } from '../vegetacao/cenaVegetacao.ts';

const mistura = [{ especieId: 'clusia', peso: 1, altura: 2, copa: 1.5 }];

function cenario(alvo: number): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Fluidez'));
  const lado = 40;
  s.exec({
    type: 'addEspalhamento',
    espalhamento: makeEspalhamento({
      id: 'e1', levelId: 'lv_0', forma: 'regiao',
      tracado: [{ x: 0, y: 0 }, { x: lado, y: 0 }, { x: lado, y: lado }, { x: 0, y: lado }],
      mistura, densidade: alvo / (lado * lado), distanciaMinima: 0.25, semente: 7,
    }),
  });
  return s;
}

const semOcultos = new Set<string>();

beforeEach(() => zerarEstatisticasVegetacao());

describe('fluidez da vegetação em planta, seleção, corte, 3D e render', () => {
  it('desenha símbolos uma vez; selecionar, inserir, mover e editar propriedades não recalcula os outros', () => {
    const s = cenario(2400);
    const p = s.project;
    const todas = plantasDoProjeto(p, 'lv_0');
    expect(todas.length).toBeGreaterThanOrEqual(2000);
    expect(todas.length).toBeLessThanOrEqual(2500);
    const paint = planStyleOf(p, 'lv_0', 100).paint.vegetacao;

    zerarEstatisticasVegetacao();
    const ops1 = vegetacaoOps(p, 'lv_0', undefined, LIGHT, false, paint, 100);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    expect(ops1.strokes.length).toBeGreaterThan(2000);
    const primeiro = ops1.strokes[0]!;

    // Passar o mouse e selecionar não refaz o sorteio nem a geometria dos símbolos já prontos.
    zerarEstatisticasVegetacao();
    for (let i = 0; i < 20; i++) vegetacaoSelectionOps(p, 'lv_0', [], 'e1', LIGHT);
    const sel = vegetacaoSelectionOps(p, 'lv_0', ['e1'], null, LIGHT);
    expect(sel.length).toBe(todas.length);
    // o contorno de seleção é montado uma vez por planta: passar de novo devolve os mesmos objetos, todos
    const outraVez = vegetacaoSelectionOps(p, 'lv_0', ['e1'], null, LIGHT);
    expect(outraVez.every((o, i) => o.pts === sel[i]!.pts)).toBe(true);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    // Inserir uma planta: o símbolo novo é montado, os antigos continuam os mesmos objetos.
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'px', levelId: 'lv_0', especieId: 'clusia', at: { x: 1, y: 1 }, altura: 2, copa: 1.5 }) });
    zerarEstatisticasVegetacao();
    const ops2 = vegetacaoOps(s.project, 'lv_0', undefined, LIGHT, false, paint, 100);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    expect(ops2.strokes[0]!.pts).toBe(primeiro.pts);
    expect(ops2.strokes.length).toBeGreaterThan(ops1.strokes.length);

    // Mover e editar a planta nova não regenera o espalhamento nem refaz os símbolos dos outros.
    zerarEstatisticasVegetacao();
    s.exec({ type: 'transform', ids: ['px'], transform: { kind: 'translate', d: { x: 4, y: 0 } } });
    s.exec({ type: 'updatePlanta', id: 'px', patch: { altura: 3, giro: 0.4 } });
    const ops3 = vegetacaoOps(s.project, 'lv_0', undefined, LIGHT, false, paint, 100);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    expect(ops3.cena.length).toBe(ops2.cena.length);
    // com a ocultação, mover uma copa muda o recorte das vizinhas; todo o resto é o mesmo objeto de antes
    const antes = new Set(ops2.strokes.map((o) => o.pts));
    expect(ops3.strokes.filter((o) => antes.has(o.pts)).length).toBeGreaterThan(ops3.strokes.length * 0.99);

    // Editar a regra do espalhamento recalcula só esse espalhamento.
    zerarEstatisticasVegetacao();
    s.exec({ type: 'updateEspalhamento', id: 'e1', patch: { variacaoEscala: (s.project.elements.e1 as Espalhamento).variacaoEscala + 0.05 } });
    vegetacaoOps(s.project, 'lv_0', undefined, LIGHT, false, paint, 100);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(1);

    // Pan/zoom não muda o projeto e não ressorteia: outra escala usa os mesmos símbolos por planta.
    zerarEstatisticasVegetacao();
    const paint50 = planStyleOf(s.project, 'lv_0', 50).paint.vegetacao;
    vegetacaoOps(s.project, 'lv_0', undefined, LIGHT, false, paint50, 50);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
  });

  it('cenário de 6.000 plantas: planta, corte, 3D e render dentro do teto folgado', () => {
    const s = cenario(6000);
    const p = s.project;
    const todas = plantasDoProjeto(p, 'lv_0');
    expect(todas.length).toBeGreaterThan(5000);
    expect(todas.length).toBeLessThanOrEqual(10000);
    const secao = computeSection(p, { a: { x: 0, y: 0 }, b: { x: 40, y: 0 }, depth: 50 });

    zerarEstatisticasVegetacao();
    const t0 = performance.now();
    const corte = buildSectionDrawList({
      project: p,
      section: secao,
      viewport: { cx: 0, cy: 0, zoom: 40, width: 1200, height: 800 },
      theme: LIGHT,
      dark: false,
      showGrid: false,
    });
    const msCorte = performance.now() - t0;
    expect(corte.strokes.length).toBeGreaterThan(5000);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    const v3 = new Vegetacao3d();
    zerarEstatisticasVegetacao();
    const t1 = performance.now();
    expect(v3.atualizar(p, semOcultos, true)).toBe(true);
    const ms3d = performance.now() - t1;
    expect(v3.instancias).toBe(todas.length);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);
    // Mesma assinatura: não reconstrói.
    expect(v3.atualizar(p, semOcultos, true)).toBe(false);

    // Inserir/mover uma planta: 3D reconstrói, mas nenhum espalhamento é ressorteado.
    s.exec({ type: 'addPlanta', planta: makePlanta({ id: 'px', levelId: 'lv_0', especieId: 'clusia', at: { x: 2, y: 2 }, altura: 2, copa: 1.5 }) });
    const assinaturaAntes = assinaturaVegetacao(p, semOcultos);
    expect(assinaturaVegetacao(s.project, semOcultos)).not.toBe(assinaturaAntes);
    zerarEstatisticasVegetacao();
    const t2 = performance.now();
    expect(v3.atualizar(s.project, semOcultos, true)).toBe(true);
    const ms3dDepois = performance.now() - t2;
    expect(v3.instancias).toBe(todas.length + 1);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    zerarEstatisticasVegetacao();
    const t3 = performance.now();
    const conteudo = conteudoDeVegetacao(s.project, semOcultos);
    const msRender = performance.now() - t3;
    expect(conteudo.resumo.plantas).toBe(todas.length + 1);
    expect(estatisticasVegetacao().geracoesEspalhamento).toBe(0);

    console.log(`6000 plantas: corte ${msCorte.toFixed(1)} ms, 3D ${ms3d.toFixed(1)} ms, 3D após editar ${ms3dDepois.toFixed(1)} ms, render ${msRender.toFixed(1)} ms`);
    expect(msCorte + ms3d + ms3dDepois + msRender).toBeLessThan(6000);
  }, 120_000);
});
