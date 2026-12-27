import { beforeEach, describe, expect, it } from 'vitest';
import { createActionRegistry, type ActionContext } from '@hestia/action-api';
import { criadorActions } from './index.ts';
import {
  CHAT_MOVEL_PREFS_DEFAULT,
  avaliarRefinoMovel,
  criarEstadoMovelTurno,
  type ChatEvent,
  type ChatRefinementRound,
  type JsonValue,
} from '@hestia/action-api';
import { bancada } from './apoioTeste.ts';
import { definirCodecs, limparReferencias } from './forma/sessao.ts';
import { vistaDaCamera, type CameraFoto } from './forma/vista.ts';
import { cameras, limparCacheConferencias } from './forma/conferencia/acao.ts';

const PNG_1X1_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function notasNoveJson() {
  return {
    choices: [
      {
        message: {
          content: JSON.stringify({
            notas: { silhueta: 9, vaosApoios: 9, volumes: 9, pecas: 9, materiais: 9 },
            defeitos: [],
            resumo: 'Visualmente ótimo (nota 9)',
          }),
        },
      },
    ],
    usage: { cost: 0.01 },
  };
}

function criarBancadaComRef() {
  const b = bancada();
  const executarLeitura = async (id: string, params: Readonly<Record<string, JsonValue>>) => {
    return b.chamar(id, params as Record<string, unknown>);
  };
  return { b, executarLeitura };
}

beforeEach(() => {
  limparReferencias();
  cameras.clear();
  limparCacheConferencias();
  definirCodecs(
    async () => ({ largura: 600, altura: 500, rgb: new Uint8ClampedArray(600 * 500 * 3).fill(245) }),
    async (r) => ({ imagemBase64: PNG_1X1_B64, width: r.largura, height: r.altura }),
  );
});

describe('conferência de forma no ciclo de refino (TDD)', () => {
  it('contorno longe da foto com notas 9 NÃO aprova', async () => {
    const { b, executarLeitura } = criarBancadaComRef();
    const marcas = [
      { px: [50, 450], mm: [0, 0, 0] },
      { px: [450, 450], mm: [800, 0, 0] },
    ];
    await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } });
    // Silhueta esperada: largura 800 (x 50..450), altura 600 (y 450..150)
    await b.chamar('criador.tracar', {
      refId: 'frente',
      linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: [[50, 450, 1], [450, 450, 1], [450, 150, 1], [50, 150, 1]] }],
    });
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Errada', largura: 800, altura: 600, profundidade: 400 });
    // Corpo tem só metade da altura (300 mm vs 600 mm da foto)!
    await b.chamar('criador.corpo', { id: 'bloco', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 300] }, posicao: [0, 0, 0] });
    const fam = Object.values(b.projeto.componentFamilies!).at(-1)!;

    const estado = criarEstadoMovelTurno('Poltrona conforme foto', [], {
      cardId: 'c1',
      titulo: 'Foto frente',
      itens: [],
      medidasUsadas: { largura: 800, profundidade: 400 },
    });
    estado.familiaId = fam.id;
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = structuredClone(fam);

    const rounds: ChatRefinementRound[] = [];
    await avaliarRefinoMovel({
      threadId: 't_longe',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2, separateReviewEnabled: true },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'pronto',
      stopped: () => false,
      emit: (ev: ChatEvent) => {
        if (ev.type === 'refinement') rounds.push(ev.round);
      },
      executarAcaoLeitura: executarLeitura,
      reverterFamilia: async () => undefined,
      chamarJson: async () => notasNoveJson(),
    });

    expect(rounds).toHaveLength(1);
    const round = rounds[0] as ChatRefinementRound & { formaMedida?: { status: string } };
    expect(round.aprovado).toBe(false);
    expect(round.formaMedida?.status).toBe('reprovada');
  });

  it('contorno certo com medidas certas APROVA', async () => {
    const { b, executarLeitura } = criarBancadaComRef();
    const marcas = [
      { px: [50, 450], mm: [0, 0, 0] },
      { px: [450, 450], mm: [800, 0, 0] },
    ];
    await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } });
    // Silhueta esperada: 800x600 mm (px 50..450, y 450..150)
    await b.chamar('criador.tracar', {
      refId: 'frente',
      linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: [[50, 450, 1], [450, 450, 1], [450, 150, 1], [50, 150, 1]] }],
    });
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Certa', largura: 800, altura: 600, profundidade: 400 });
    await b.chamar('criador.corpo', { id: 'bloco', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 600] }, posicao: [0, 0, 0] });
    const fam = Object.values(b.projeto.componentFamilies!).at(-1)!;

    const estado = criarEstadoMovelTurno('Poltrona fiel à foto', [], {
      cardId: 'c1',
      titulo: 'Foto frente',
      itens: [],
      medidasUsadas: { largura: 800, altura: 600, profundidade: 400 },
    });
    estado.familiaId = fam.id;
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = structuredClone(fam);

    const rounds: ChatRefinementRound[] = [];
    await avaliarRefinoMovel({
      threadId: 't_certa',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2, separateReviewEnabled: false },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'pronto',
      stopped: () => false,
      emit: (ev: ChatEvent) => {
        if (ev.type === 'refinement') rounds.push(ev.round);
      },
      executarAcaoLeitura: executarLeitura,
      reverterFamilia: async () => undefined,
      chamarJson: null,
    });

    expect(rounds).toHaveLength(1);
    const round = rounds[0] as ChatRefinementRound & { formaMedida?: { status: string } };
    expect(round.formaMedida?.status).toBe('aprovada');
    expect(round.aprovado).toBe(true);
  });

  it('câmera não confiável NÃO aprova e explica o motivo', async () => {
    const { b, executarLeitura } = criarBancadaComRef();
    const marcas = [
      { px: [50, 450], mm: [0, 0, 0] },
      { px: [450, 450], mm: [800, 0, 0] },
    ];
    // Referência aberta SEM silhueta traçada -> cameraConfiavel === false
    await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } });
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Sem Contorno', largura: 800, altura: 600, profundidade: 400 });
    await b.chamar('criador.corpo', { id: 'bloco', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 600] }, posicao: [0, 0, 0] });
    const fam = Object.values(b.projeto.componentFamilies!).at(-1)!;

    const estado = criarEstadoMovelTurno('Poltrona conforme foto', [], {
      cardId: 'c1',
      titulo: 'Foto sem contorno',
      itens: [],
      medidasUsadas: { largura: 800, altura: 600, profundidade: 400 },
    });
    estado.familiaId = fam.id;
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = structuredClone(fam);

    const rounds: ChatRefinementRound[] = [];
    await avaliarRefinoMovel({
      threadId: 't_sem_cam',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2, separateReviewEnabled: true },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'pronto',
      stopped: () => false,
      emit: (ev: ChatEvent) => {
        if (ev.type === 'refinement') rounds.push(ev.round);
      },
      executarAcaoLeitura: executarLeitura,
      reverterFamilia: async () => undefined,
      chamarJson: async () => notasNoveJson(),
    });

    expect(rounds).toHaveLength(1);
    const round = rounds[0] as ChatRefinementRound & { formaMedida?: { status: string; motivo?: string } };
    expect(round.aprovado).toBe(false);
    expect(round.formaMedida?.status).toBe('nao_conferida');
    expect(round.formaMedida?.motivo).toBeTruthy();
  });

  it('criador.comparar com refId reutiliza câmera e erro de contorno da conferência única', async () => {
    const { b } = criarBancadaComRef();
    const marcas = [
      { px: [50, 450], mm: [0, 0, 0] },
      { px: [450, 450], mm: [800, 0, 0] },
    ];
    await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } });
    await b.chamar('criador.tracar', {
      refId: 'frente',
      linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: [[50, 450, 1], [450, 450, 1], [450, 150, 1], [50, 150, 1]] }],
    });
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Unica', largura: 800, altura: 600, profundidade: 400 });
    await b.chamar('criador.corpo', { id: 'bloco', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 300] }, posicao: [0, 0, 0] });

    const conf = await b.chamar<{ errosFotos: { foto: string; cameraConfiavel: boolean; medioMm: number; maxMm: number }[]; refPrincipal?: { refId: string; silhueta?: string } }>('criador.confrontar', { usarAbertas: true });
    expect(conf.refPrincipal?.refId).toBe('frente');
    const cmp = await b.chamar<{ width: number; contorno: { medido: boolean; cameraConfiavel: boolean; medioMm: number; maxMm: number } }>('criador.comparar', {
      refId: conf.refPrincipal!.refId,
      silhueta: conf.refPrincipal!.silhueta,
      vista: 'frente',
      largura: 160,
      altura: 120,
    });
    expect(cmp.width).toBe(480); // 3 painéis com o contorno da referência aberta
    expect(cmp.contorno.medido).toBe(true);
    expect(cmp.contorno.cameraConfiavel).toBe(true);
    expect(cmp.contorno.medioMm).toBe(conf.errosFotos[0]!.medioMm);
    expect(cmp.contorno.maxMm).toBe(conf.errosFotos[0]!.maxMm);
  });

  it('chama o ponto único antesDePedirCorrecao entre conferir e pedir correção à IA', async () => {
    const { b, executarLeitura } = criarBancadaComRef();
    const marcas = [
      { px: [50, 450], mm: [0, 0, 0] },
      { px: [450, 450], mm: [800, 0, 0] },
    ];
    await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } });
    await b.chamar('criador.tracar', {
      refId: 'frente',
      linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: [[50, 450, 1], [450, 450, 1], [450, 150, 1], [50, 150, 1]] }],
    });
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Gancho', largura: 800, altura: 600, profundidade: 400 });
    await b.chamar('criador.corpo', { id: 'bloco', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 300] }, posicao: [0, 0, 0] });
    const fam = Object.values(b.projeto.componentFamilies!).at(-1)!;

    const estado = criarEstadoMovelTurno('Poltrona com gancho', [], null);
    estado.familiaId = fam.id;
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = structuredClone(fam);

    let chamado = 0;
    let qtdDefeitos = 0;
    const decisao = await avaliarRefinoMovel({
      threadId: 't_hook',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2, separateReviewEnabled: false },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'pronto',
      stopped: () => false,
      emit: () => undefined,
      executarAcaoLeitura: executarLeitura,
      reverterFamilia: async () => undefined,
      chamarJson: null,
      antesDePedirCorrecao: async (ctx) => {
        chamado += 1;
        qtdDefeitos = ctx.defeitosMedidos.length;
        return { acao: 'finalizar' };
      },
    });
    expect(chamado).toBe(1);
    expect(qtdDefeitos).toBeGreaterThan(0);
    expect(decisao.acao).toBe('finalizar');
  });

  it('contorno longe da foto com caixa envolvente exata (0% em L/P/A) e notas 9 NÃO aprova', async () => {
    const { b, executarLeitura } = criarBancadaComRef();
    const marcas = [
      { px: [50, 450], mm: [0, 0, 0] },
      { px: [450, 450], mm: [800, 0, 0] },
    ];
    await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } });
    // Silhueta esperada: retângulo cheio 800x600 mm (px 50..450, y 450..150)
    await b.chamar('criador.tracar', {
      refId: 'frente',
      linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: [[50, 450, 1], [450, 450, 1], [450, 150, 1], [50, 150, 1]] }],
    });
    // Modelo em L: caixa total EXATA 800x400x600 (0% de erro em L/P/A), mas metade superior esquerda faltando!
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona L', largura: 800, altura: 600, profundidade: 400 });
    await b.chamar('criador.corpo', { id: 'base', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [800, 400, 220] }, posicao: [0, 0, 0] });
    await b.chamar('criador.corpo', { id: 'torre', material: 'comp_carvalho', forma: { tipo: 'caixa', tamanho: [180, 400, 380] }, posicao: [620, 0, 220] });
    const fam = Object.values(b.projeto.componentFamilies!).at(-1)!;

    const estado = criarEstadoMovelTurno('Poltrona conforme foto', [], {
      cardId: 'c1',
      titulo: 'Foto frente',
      itens: [],
      medidasUsadas: { largura: 800, profundidade: 400, altura: 600 },
    });
    estado.familiaId = fam.id;
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = structuredClone(fam);

    const rounds: ChatRefinementRound[] = [];
    await avaliarRefinoMovel({
      threadId: 't_l_exata',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2, separateReviewEnabled: true },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'pronto',
      stopped: () => false,
      emit: (ev: ChatEvent) => {
        if (ev.type === 'refinement') rounds.push(ev.round);
      },
      executarAcaoLeitura: executarLeitura,
      reverterFamilia: async () => undefined,
      chamarJson: async () => notasNoveJson(),
    });

    expect(rounds).toHaveLength(1);
    expect(rounds[0]!.medidas.every((m) => m.diferencaPct === 0)).toBe(true);
    expect(rounds[0]!.aprovado).toBe(false);
    expect(rounds[0]!.formaMedida?.status).toBe('reprovada');
    expect(rounds[0]!.formaMedida?.errosFotos[0]?.maxPct).toBeGreaterThan(rounds[0]!.formaMedida!.limiteMaxPct);
  });

  it('mede tempo de uma rodada completa de conferência na poltrona (meta <= 5 s)', async () => {
    const { b, executarLeitura } = criarBancadaComRef();
    const marcas = [
      { px: [50, 450], mm: [0, 0, 0] },
      { px: [450, 450], mm: [820, 0, 0] },
    ];
    await b.chamar('criador.referencia', { refId: 'frente', dados: 'iVBORw0KGgo=', orto: { vista: 'frente', pontos: marcas } });
    await b.chamar('criador.tracar', {
      refId: 'frente',
      linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: [[50, 450, 1], [460, 450, 1], [460, 60, 1], [50, 60, 1]] }],
    });
    await b.chamar('criador.criar', { tipo: 'livre', nome: 'Poltrona Tempo', largura: 820, altura: 780, profundidade: 760 });
    await b.chamar('criador.corpo', { id: 'assento', forma: { tipo: 'caixa', tamanho: [780, 720, 180], raioCanto: 25 }, material: 'comp_sage', posicao: [20, 20, 260] });
    await b.chamar('criador.corpo', { id: 'encosto', forma: { tipo: 'caixa', tamanho: [780, 140, 340], raioCanto: 25 }, material: 'comp_sage', posicao: [20, 600, 440] });
    for (const [i, x, y] of [[1, 60, 60], [2, 720, 60], [3, 60, 660], [4, 720, 660]] as const) {
      await b.chamar('criador.corpo', { id: `pe_${i}`, forma: { tipo: 'cilindro', diametro: 42, altura: 265 }, material: 'comp_carvalho', posicao: [x, y, 0] });
    }
    const fam = Object.values(b.projeto.componentFamilies!).at(-1)!;
    const estado = criarEstadoMovelTurno('Poltrona', [], null);
    estado.familiaId = fam.id;
    estado.alterouDesdeUltimaRodada = true;
    estado.ultimoSnapshot = structuredClone(fam);

    const t0 = performance.now();
    await avaliarRefinoMovel({
      threadId: 't_tempo',
      estado,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2, separateReviewEnabled: false },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'ok',
      stopped: () => false,
      emit: () => undefined,
      executarAcaoLeitura: executarLeitura,
      reverterFamilia: async () => undefined,
      chamarJson: null,
    });
    const elapsedOrtoMs = performance.now() - t0;
    console.log(`[bench] poltrona orto (conferir+confrontar+comparar): ${elapsedOrtoMs.toFixed(1)} ms`);
    expect(elapsedOrtoMs).toBeLessThanOrEqual(5000);

    // Perspectiva real (6+ pontos -> dispara encaixarCamera na 1a rodada, cache na 2a rodada)
    limparReferencias();
    cameras.clear();
    limparCacheConferencias();
    const camReal: CameraFoto = { olho: [2.4, -2.1, 1.35], alvo: [0.41, 0.38, 0.39], fov: 32, giro: 0 };
    const vistaReal = vistaDaCamera(camReal, 640, 480);
    const pts3d: [number, number, number][] = [
      [0, 0, 0], [820, 0, 0], [0, 760, 0], [820, 760, 0],
      [20, 20, 440], [800, 20, 440], [20, 740, 780], [800, 740, 780],
    ];
    const marcasPersp = pts3d.map((mm, i) => ({ px: vistaReal.projetar(mm)!, mm, nome: `p${i}` }));
    const cantosSilhueta = [
      [20, 20, 260], [800, 20, 260], [800, 740, 260], [800, 740, 780],
      [20, 740, 780], [20, 740, 440], [20, 20, 440],
    ] as [number, number, number][];
    const silPts = cantosSilhueta.map((mm) => {
      const q = vistaReal.projetar(mm)!;
      return [q[0], q[1], 1];
    });
    const reg = createActionRegistry(criadorActions);
    const ctxRef = { sessionId: 't', pluginId: null, rev: 1, read: () => b.projeto, newId: (p: string) => `${p}_r` } as unknown as ActionContext;
    await reg.run('criador.referencia', { refId: 'persp', dados: 'iVBORw0KGgo=', pontos: marcasPersp }, ctxRef);
    await reg.run('criador.tracar', { refId: 'persp', linhas: [{ id: 'silhueta', livre: true, fechada: true, pontos: silPts }] }, ctxRef);

    const estadoP = criarEstadoMovelTurno('Poltrona persp', [], null);
    estadoP.familiaId = fam.id;
    estadoP.alterouDesdeUltimaRodada = true;
    estadoP.ultimoSnapshot = structuredClone(fam);
    const t1 = performance.now();
    await avaliarRefinoMovel({
      threadId: 't_tempo_p1',
      estado: estadoP,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2, separateReviewEnabled: false },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'ok',
      stopped: () => false,
      emit: () => undefined,
      executarAcaoLeitura: executarLeitura,
      reverterFamilia: async () => undefined,
      chamarJson: null,
    });
    const elapsedPersp1Ms = performance.now() - t1;

    estadoP.alterouDesdeUltimaRodada = true;
    const t2 = performance.now();
    await avaliarRefinoMovel({
      threadId: 't_tempo_p2',
      estado: estadoP,
      prefs: { ...CHAT_MOVEL_PREFS_DEFAULT, maxRounds: 2, separateReviewEnabled: false },
      temVisao: true,
      model: 'openai/gpt-4o-mini',
      assistantText: 'ok',
      stopped: () => false,
      emit: () => undefined,
      executarAcaoLeitura: executarLeitura,
      reverterFamilia: async () => undefined,
      chamarJson: null,
    });
    const elapsedPersp2Ms = performance.now() - t2;
    console.log(`[bench] poltrona persp rodada1 (busca camera): ${elapsedPersp1Ms.toFixed(1)} ms | rodada2 (cache): ${elapsedPersp2Ms.toFixed(1)} ms`);
    expect(elapsedPersp1Ms).toBeLessThanOrEqual(5000);
    expect(elapsedPersp2Ms).toBeLessThanOrEqual(5000);
  });
});
