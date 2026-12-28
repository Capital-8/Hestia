import { describe, expect, it } from 'vitest';
import type { ChatDiffMedida, ChatEvent } from '../chat.ts';
import {
  ControladorConsentimentoBusca,
  ControladorRefinoMovel,
  criterioAprovacaoMovel,
  estimarCustoChamada,
  executarBuscaReferenciaNoProvedor,
  limitesPorTipoMovel,
  montarMensagensRevisao,
  parseRespostaRevisao,
  precisaBuscaOuRevisaoMovel,
} from './index.ts';

const MEDIDAS_EXATAS: ChatDiffMedida[] = [
  { nome: 'comprimento', fichaMm: 4530, modeloMm: 4520, diferencaMm: -10, diferencaPct: -0.2 },
  { nome: 'largura', fichaMm: 1705, modeloMm: 1710, diferencaMm: 5, diferencaPct: 0.3 },
  { nome: 'altura', fichaMm: 1480, modeloMm: 1478, diferencaMm: -2, diferencaPct: -0.1 },
];

const NOTAS_BOAS = { silhueta: 8.5, vaosApoios: 8, volumes: 8.5, pecas: 8, materiais: 8 };

describe('revisao separada e controlador de refino autonomo', () => {
  it('CASO CRITICO: medidas quase exatas com frente e traseira desmontadas NAO aprovam', () => {
    const avaliacao = criterioAprovacaoMovel({
      medidas: MEDIDAS_EXATAS,
      avisosConferir: [],
      notas: { silhueta: 8, vaosApoios: 4, volumes: 7, pecas: 4, materiais: 8 },
      defeitos: [
        { gravidade: 'grave', grupo: 'pecas', descricao: 'frente e traseira desmontadas' },
      ],
    });
    expect(avaliacao.medidasOk).toBe(true);
    expect(avaliacao.aprovado).toBe(false);
    expect(avaliacao.semDefeitoGrave).toBe(false);
    expect(avaliacao.motivos.join(' ')).toContain('frente e traseira desmontadas');
  });

  it('revisao separada nao inclui historico de modelagem', () => {
    const msgs = montarMensagensRevisao({
      pedido: 'Sedã Executivo 2024',
      medidas: MEDIDAS_EXATAS,
      imagens: [{ mime: 'image/png', base64: 'iVBORw0KGgo=', caption: 'Lateral' }],
    });
    expect(msgs).toHaveLength(2);
    expect(msgs[0]!.role).toBe('system');
    expect(msgs[1]!.role).toBe('user');
    const parsed = parseRespostaRevisao(
      '{"notas":{"silhueta":8,"vaosApoios":9,"volumes":8,"pecas":5,"materiais":8},' +
      '"defeitos":[{"gravidade":"menor","grupo":"materiais","descricao":"brilho leve"},' +
      '{"gravidade":"grave","grupo":"pecas","descricao":"farol solto"}],"resumo":"Precisa ajuste"}',
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.defeitos[0]!.gravidade).toBe('grave');
    expect(parsed!.defeitos[1]!.gravidade).toBe('menor');
  });

  it('detecta piora e manda voltar a melhor versao (rollback)', () => {
    const ctrl = new ControladorRefinoMovel<{ versao: string }>({ maxRodadas: 8, maxCustoUsd: 5 });
    const r1 = ctrl.registrarRodada({
      familiaId: 'fam_1',
      snapshot: { versao: 'v1' },
      medidas: MEDIDAS_EXATAS,
      avisosConferir: [],
      notas: { silhueta: 7, vaosApoios: 7, volumes: 7, pecas: 7, materiais: 7 },
      defeitos: [{ gravidade: 'importante', grupo: 'pecas', descricao: 'para-choque alto' }],
      custoRodadaUsd: 0.05,
    });
    expect(r1.continuar).toBe(true);
    expect(r1.reverterPara).toBeUndefined();

    const r2 = ctrl.registrarRodada({
      familiaId: 'fam_1',
      snapshot: { versao: 'v2-pior' },
      medidas: MEDIDAS_EXATAS,
      avisosConferir: [],
      notas: { silhueta: 6, vaosApoios: 5, volumes: 6, pecas: 4, materiais: 7 },
      defeitos: [{ gravidade: 'grave', grupo: 'pecas', descricao: 'frente desmontada' }],
      custoRodadaUsd: 0.05,
    });
    expect(r2.reverterPara?.snapshot).toEqual({ versao: 'v1' });
    expect(r2.round.revertidoPara).toBe(1);
    expect(r2.continuar).toBe(false);
    expect(r2.motivoParada).toBe('1 rodada sem melhora');
    expect(ctrl.melhorVersao?.snapshot).toEqual({ versao: 'v1' });
  });

  it('aviso tipo medida com notas 9 NAO aprova e tolerancia informada e respeitada', () => {
    const reprovado = criterioAprovacaoMovel({
      medidas: [],
      avisosConferir: [{ tipo: 'medida', mensagem: 'altura do conjunto é 520 mm, mas o móvel pede 780 mm. Ajuste as peças.' }],
      notas: { silhueta: 9, vaosApoios: 9, volumes: 9, pecas: 9, materiais: 9 },
      defeitos: [],
    });
    expect(reprovado.aprovado).toBe(false);
    expect(reprovado.medidasOk).toBe(false);

    const comTolAceita = criterioAprovacaoMovel({
      medidas: [{ nome: 'altura', fichaMm: 1000, modeloMm: 1030, diferencaMm: 30, diferencaPct: 3 }],
      avisosConferir: [{ tipo: 'medida', mensagem: 'altura do conjunto é 1030 mm, mas o móvel pede 1000 mm.' }],
      notas: { silhueta: 9, vaosApoios: 9, volumes: 9, pecas: 9, materiais: 9 },
      defeitos: [],
      toleranciaPct: 5,
    });
    expect(comTolAceita.medidasOk).toBe(true);
    expect(comTolAceita.aprovado).toBe(true);

    const comTolRejeita = criterioAprovacaoMovel({
      medidas: [{ nome: 'altura', fichaMm: 1000, modeloMm: 1060, diferencaMm: 60, diferencaPct: 6 }],
      avisosConferir: [],
      notas: { silhueta: 9, vaosApoios: 9, volumes: 9, pecas: 9, materiais: 9 },
      defeitos: [],
      toleranciaPct: 5,
    });
    expect(comTolRejeita.medidasOk).toBe(false);
    expect(comTolRejeita.aprovado).toBe(false);
  });

  it('aplica limites de rapidez (2/3/3), decorridoMs, priorizarSilhueta e dispensa busca/revisao em mesa/estante comum', () => {
    expect(limitesPorTipoMovel('simples')).toEqual({ maxRodadas: 2, metaMinutos: 2 });
    expect(limitesPorTipoMovel('curvo')).toEqual({ maxRodadas: 3, metaMinutos: 5 });
    expect(limitesPorTipoMovel('complexo')).toEqual({ maxRodadas: 3, metaMinutos: 12 });

    expect(precisaBuscaOuRevisaoMovel('Crie uma mesa simples de escritório 160x80')).toBe(false);
    expect(precisaBuscaOuRevisaoMovel('Faça uma estante comum de madeira com 4 prateleiras')).toBe(false);
    expect(precisaBuscaOuRevisaoMovel('Mesa modelo Alfa 2024 com referência')).toBe(true);
    expect(precisaBuscaOuRevisaoMovel('Poltrona curva estofada')).toBe(true);

    let t = 1000;
    const ctrl = new ControladorRefinoMovel<string>({ tipoMovel: 'simples', agora: () => t });
    t = 13500;
    const r1 = ctrl.registrarRodada({
      familiaId: 'fam_m',
      snapshot: 'v1',
      medidas: MEDIDAS_EXATAS,
      avisosConferir: [],
      notas: { silhueta: 6, vaosApoios: 7, volumes: 7, pecas: 7, materiais: 8 },
      defeitos: [{ gravidade: 'importante', grupo: 'silhueta', descricao: 'proporção larga' }],
    });
    expect(r1.round.maxRodadas).toBe(2);
    expect(r1.round.decorridoMs).toBe(12500);
    expect(r1.round.priorizarSilhueta).toBe(true);
    expect(r1.continuar).toBe(true);

    t = 28000;
    const r2 = ctrl.registrarRodada({
      familiaId: 'fam_m',
      snapshot: 'v2',
      medidas: MEDIDAS_EXATAS,
      avisosConferir: [],
      notas: { silhueta: 7, vaosApoios: 7, volumes: 7, pecas: 7, materiais: 8 },
      defeitos: [],
    });
    expect(r2.continuar).toBe(false);
    expect(r2.round.decorridoMs).toBe(27000);
  });

  it('respeita limite de rodadas, limite de custo, parada e aceite pela pessoa', () => {
    const porRodada = new ControladorRefinoMovel<number>({ maxRodadas: 2, maxCustoUsd: 5 });
    porRodada.registrarRodada({ familiaId: 'f', snapshot: 1, medidas: MEDIDAS_EXATAS, avisosConferir: [], notas: { ...NOTAS_BOAS, pecas: 6 }, defeitos: [], custoRodadaUsd: 0.01 });
    const r2 = porRodada.registrarRodada({ familiaId: 'f', snapshot: 2, medidas: MEDIDAS_EXATAS, avisosConferir: [], notas: { ...NOTAS_BOAS, pecas: 7 }, defeitos: [], custoRodadaUsd: 0.01 });
    expect(r2.continuar).toBe(false);
    expect(r2.motivoParada).toContain('limite de 2 rodadas');

    const porCusto = new ControladorRefinoMovel<number>({ maxRodadas: 8, maxCustoUsd: 0.1 });
    const c1 = porCusto.registrarRodada({ familiaId: 'f', snapshot: 1, medidas: MEDIDAS_EXATAS, avisosConferir: [], notas: { ...NOTAS_BOAS, pecas: 6 }, defeitos: [], custoRodadaUsd: 0.12 });
    expect(c1.continuar).toBe(false);
    expect(c1.motivoParada).toContain('limite de custo');

    const parado = new ControladorRefinoMovel<number>({ maxRodadas: 8, maxCustoUsd: 5 });
    parado.parar();
    expect(parado.registrarRodada({ familiaId: 'f', snapshot: 1, medidas: MEDIDAS_EXATAS, avisosConferir: [], notas: NOTAS_BOAS, defeitos: [] }).motivoParada).toBe('parado pela pessoa');

    const aceito = new ControladorRefinoMovel<number>({ maxRodadas: 8, maxCustoUsd: 5 });
    aceito.aceitar();
    expect(aceito.registrarRodada({ familiaId: 'f', snapshot: 1, medidas: MEDIDAS_EXATAS, avisosConferir: [], notas: { ...NOTAS_BOAS, pecas: 6 }, defeitos: [] }).motivoParada).toBe('aceito pela pessoa');
  });

  it('calcula custo real ou estimado de forma transparente', () => {
    expect(estimarCustoChamada({ cost: 0.042 }, 1000, 100)).toEqual({ usd: 0.042, estimado: false });
    const est = estimarCustoChamada({ prompt_tokens: 1000, completion_tokens: 500 }, 0, 0);
    expect(est.estimado).toBe(true);
    expect(est.usd).toBeGreaterThan(0);
  });

  it('executarBuscaReferenciaNoProvedor cobre com busca, sem busca, erro e resposta sem fonte', async () => {
    const ac = new AbortController();
    const consent = new ControladorConsentimentoBusca();
    consent.definirAvisoAceito(true);
    const evs: ChatEvent[] = [];

    const semBusca = await executarBuscaReferenciaNoProvedor({
      pedido: { fabricante: 'Alfa', modelo: 'X1', tipoPeca: 'seda' },
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'llama3.2',
      providerLabel: 'Ollama',
      threadId: 't1',
      consentimento: consent,
      emit: (e) => evs.push(e),
      signal: ac.signal,
      chamarJson: async () => ({}),
    });
    expect(semBusca.resultado.motivo).toBe('sem_busca');

    const erro = await executarBuscaReferenciaNoProvedor({
      pedido: { fabricante: 'Alfa', modelo: 'X1', tipoPeca: 'seda' },
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
      providerLabel: 'OpenRouter',
      threadId: 't1',
      consentimento: consent,
      emit: (e) => evs.push(e),
      signal: ac.signal,
      chamarJson: async () => { throw new Error('HTTP 503'); },
    });
    expect(erro.resultado.motivo).toBe('erro');

    const semFonte = await executarBuscaReferenciaNoProvedor({
      pedido: { fabricante: 'Alfa', modelo: 'X1', tipoPeca: 'seda' },
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
      providerLabel: 'OpenRouter',
      threadId: 't1',
      consentimento: consent,
      emit: (e) => evs.push(e),
      signal: ac.signal,
      chamarJson: async () => ({ choices: [{ message: { content: 'Sem link encontrado.' } }] }),
    });
    expect(semFonte.resultado.semFontes).toBe(true);

    const comBusca = await executarBuscaReferenciaNoProvedor({
      pedido: { fabricante: 'Fabricante Alfa', modelo: 'X1', ano: '2024', tipoPeca: 'seda' },
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openai/gpt-4o-mini',
      providerLabel: 'OpenRouter',
      threadId: 't1',
      consentimento: consent,
      emit: (e) => evs.push(e),
      signal: ac.signal,
      chamarJson: async () => ({
        choices: [{ message: { content: 'ok', annotations: [{ type: 'url_citation', url_citation: { url: 'https://fabricantealfa.example/x1', title: 'Ficha X1' } }] } }],
      }),
    });
    expect(comBusca.resultado.disponivel).toBe(true);
    expect(comBusca.resultado.semFontes).toBe(false);
  });
});
