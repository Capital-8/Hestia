import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SCHEMA_VERSION } from '@hestia/model';
import { useChat } from './store.ts';
import { normalizarThread } from './persistence.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { PT_IA_MOVEIS_REF_031 } from '../editor/i18n/areas/iaMoveisRef031.ts';
import { useAgentUi } from '../session/store.ts';
import { ChatPanel } from '../ui/agent/ChatPanel.tsx';
import { OpcoesIA } from '../ui/agent/OpcoesIA.tsx';

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const usarSyncOriginal = reactReal.useSyncExternalStore;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) =>
    usarSyncOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});

afterAll(() => {
  reactReal.useSyncExternalStore = usarSyncOriginal;
});

const CHAT_INICIAL = useChat.getState();
const AGENTE_INICIAL = useAgentUi.getState();
const IDIOMAS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useChat.setState({ ...CHAT_INICIAL, modoNativo: true, painelAberto: true, info: { configured: true, model: 'openai/gpt-4o-mini', webSearchSupported: true } });
  useAgentUi.setState({ ...AGENTE_INICIAL, client: { status: 'ready', message: '', url: null } });
});

afterEach(() => {
  useChat.setState(CHAT_INICIAL);
  useAgentUi.setState(AGENTE_INICIAL);
});

describe('fluxo completo de moveis com referencias, etapas, refino e i18n', () => {
  it('mantem SCHEMA_VERSION inalterado e abre conversas antigas sem caption', () => {
    expect(SCHEMA_VERSION).toBe(37);
    const antiga = normalizarThread(
      {
        id: 't_old',
        projectId: 'p1',
        title: 'Antiga',
        updatedAt: 100,
        messages: [
          {
            id: 'm1',
            role: 'assistant',
            text: 'Pronto.',
            at: 100,
            images: [{ mime: 'image/png', base64: 'AAAA', width: 64, height: 64 }],
          },
        ],
      },
      'p1',
    );
    expect(antiga).not.toBeNull();
    expect(antiga!.messages[0]!.images![0]!.caption).toBeUndefined();
  });

  it('todas as chaves novas existem nos 7 idiomas', () => {
    const chaves = Object.keys(PT_IA_MOVEIS_REF_031);
    for (const lang of IDIOMAS) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const chave of chaves) expect(dic[chave]?.trim(), `${lang}.${chave}`).toBeTruthy();
    }
  });

  it('renderiza conversa completa com referencias, etapas, aviso de busca, legendas e refino no painel real', () => {
    useChat.setState({
      thread: {
        id: 't_movel',
        projectId: 'p1',
        title: 'Sedã Executivo 2024',
        updatedAt: 500,
        messages: [
          { id: 'm1', role: 'user', text: 'Modele um Sedã Executivo 2024', at: 100 },
          {
            id: 'm2',
            role: 'assistant',
            text: 'Referências coletadas e volume básico conferido.',
            at: 200,
            images: [
              { mime: 'image/png', base64: 'AAAA', width: 320, height: 240, caption: 'Etapa (b): Volume básico — lado' },
              { mime: 'image/png', base64: 'BBBB', width: 640, height: 240, caption: 'Etapa (d): Lado a lado — lateral' },
            ],
          },
        ],
      },
      consentimentoBusca: { consentId: 'c1', provider: 'OpenRouter', model: 'openai/gpt-4o-mini', query: 'Fabricante Alfa Executivo 2024 seda' },
      referencias: {
        cardId: 'card1',
        titulo: 'Fabricante Alfa Executivo 2024',
        itens: [
          { id: 'r1', title: 'Ficha Técnica Oficial', fabricante: 'Fabricante Alfa', modelo: 'Executivo', ano: '2024', url: 'https://fabricantealfa.example/executivo', selo: 'fabricante', semImagem: true, origem: 'busca' },
          { id: 'r2', title: 'Foto lateral enviada', selo: 'outra_fonte', thumbnail: { mime: 'image/png', base64: 'CCCC' }, origem: 'usuario' },
        ],
        medidasUsadas: { comprimento: 4530, largura: 1705, altura: 1480 },
      },
      etapaAtual: {
        stageId: 'e1',
        stage: 'volume',
        title: 'Volume geral ajustado',
        awaitingConfirm: true,
        diffsMm: [{ nome: 'comprimento', fichaMm: 4530, modeloMm: 4520, diferencaMm: -10, diferencaPct: -0.2 }],
      },
      rodadasRefino: [
        {
          rodada: 2,
          maxRodadas: 8,
          familiaId: 'fam_1',
          notas: { silhueta: 8, vaosApoios: 8, volumes: 8, pecas: 6, materiais: 8 },
          defeitos: [{ gravidade: 'grave', grupo: 'pecas', descricao: 'grade dianteira desalinhada' }],
          medidas: [{ nome: 'comprimento', fichaMm: 4530, modeloMm: 4520, diferencaMm: -10, diferencaPct: -0.2 }],
          aprovado: false,
          revertidoPara: 1,
          custoRodadaUsd: 0.015,
          custoAcumuladoUsd: 0.03,
          custoEstimado: true,
        },
      ],
    });

    const htmlPainel = renderToStaticMarkup(<ChatPanel />);
    expect(htmlPainel).toContain('Etapa (b): Volume básico — lado');
    expect(htmlPainel).toContain('Etapa (d): Lado a lado — lateral');
    expect(htmlPainel).toContain('do fabricante');
    expect(htmlPainel).toContain('outra fonte');
    expect(htmlPainel).toContain('Sem imagem');
    expect(htmlPainel).toContain('comprimento: 4530 mm');
    expect(htmlPainel).toContain('Primeira busca na internet');
    expect(htmlPainel).toContain('Confirmar e seguir');
    expect(htmlPainel).toContain('Voltou à versão 1 (melhor)');
    expect(htmlPainel).toContain('grade dianteira desalinhada');
    expect(htmlPainel).toContain('US$ 0.0300');

    const htmlOpcoes = renderToStaticMarkup(<OpcoesIA />);
    expect(htmlOpcoes).toContain('Pedir confirmação nas etapas');
    expect(htmlOpcoes).toContain('Busca na internet pelo provedor');
    expect(htmlOpcoes).toContain('Revisão visual em chamada separada');
  });

  it('separa Medida contra a foto e Nota da IA nos três estados (reprovada, aprovada, não conferida)', () => {
    const baseRound = {
      rodada: 1,
      maxRodadas: 3,
      familiaId: 'fam_1',
      notas: { silhueta: 9, vaosApoios: 9, volumes: 9, pecas: 9, materiais: 9 },
      defeitos: [],
      medidas: [],
      custoRodadaUsd: 0.01,
      custoAcumuladoUsd: 0.01,
      custoEstimado: false,
    };

    // Reprovada por forma
    useChat.setState({
      rodadasRefino: [{
        ...baseRound,
        aprovado: false,
        formaMedida: {
          status: 'reprovada',
          tamanhoMm: 820,
          limiteMedioPct: 2,
          limiteMaxPct: 4.5,
          errosFotos: [{ foto: 'frente', cameraConfiavel: true, medioMm: 60, maxMm: 140, tamanhoMm: 820, medioPct: 7.3, maxPct: 17.1 }],
          defeitosMedidos: [{ tipo: 'contorno', gravidade: 0.8, corpo: 'encosto', onde: 'em cima, foto "frente"', medida: 'até 140 mm', sugestao: 'ajuste a altura do encosto' }],
          motivo: 'foto "frente": contorno fora do limite',
        },
      }],
    });
    const htmlRep = renderToStaticMarkup(<ChatPanel />);
    expect(htmlRep).toContain('Medida contra a foto');
    expect(htmlRep).toContain('Nota da IA');
    expect(htmlRep).toContain('Forma reprovada');
    expect(htmlRep).toContain('encosto');
    expect(htmlRep).toContain('ajuste a altura do encosto');
    expect(htmlRep).not.toContain('>Aprovado<');

    // Aprovada
    useChat.setState({
      rodadasRefino: [{
        ...baseRound,
        aprovado: true,
        motivoParada: 'aprovado nos critérios de qualidade e medidas',
        formaMedida: {
          status: 'aprovada',
          tamanhoMm: 820,
          limiteMedioPct: 2,
          limiteMaxPct: 4.5,
          errosFotos: [{ foto: 'frente', cameraConfiavel: true, medioMm: 8, maxMm: 16, tamanhoMm: 820, medioPct: 1.0, maxPct: 2.0 }],
          defeitosMedidos: [],
        },
      }],
    });
    const htmlApr = renderToStaticMarkup(<ChatPanel />);
    expect(htmlApr).toContain('Medida contra a foto');
    expect(htmlApr).toContain('Nota da IA');
    expect(htmlApr).toContain('Forma aprovada');
    expect(htmlApr).toContain('>Aprovado<');

    // Não conferida
    useChat.setState({
      rodadasRefino: [{
        ...baseRound,
        aprovado: false,
        formaMedida: {
          status: 'nao_conferida',
          tamanhoMm: 820,
          limiteMedioPct: 2,
          limiteMaxPct: 4.5,
          errosFotos: [{ foto: 'frente', cameraConfiavel: false, medioMm: null, maxMm: null, motivo: 'silhueta não traçada na foto de referência' }],
          defeitosMedidos: [],
          motivo: 'silhueta não traçada na foto de referência',
        },
      }],
    });
    const htmlNao = renderToStaticMarkup(<ChatPanel />);
    expect(htmlNao).toContain('Medida contra a foto');
    expect(htmlNao).toContain('Nota da IA');
    expect(htmlNao).toContain('Forma não conferida');
    expect(htmlNao).toContain('silhueta não traçada na foto de referência');
    expect(htmlNao).not.toContain('>Aprovado<');
  });
});
