/**
 * Regressão: quando `agendarCena()` (ex.: chegada do catálogo) cancela a primeira montagem
 * fria assíncrona antes de `store.abrir()`, `publicarCenaMontada()` tem de disparar
 * `store.abrir()` com a cena mais nova, em vez de deixar a sessão travada em `idle`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import type { SceneSnapshot } from '@hestia/plugin-api';

const estadoMock = vi.hoisted(() => {
  let resolverPrimeira: ((c: SceneSnapshot) => void) | null = null;
  let recusarPrimeira: ((e: unknown) => void) | null = null;
  let resolverSegunda: ((c: SceneSnapshot) => void) | null = null;
  let chamadas = 0;
  let avisoCatalogo: (() => void) | null = null;
  return {
    reset() {
      resolverPrimeira = null;
      resolverSegunda = null;
      chamadas = 0;
      avisoCatalogo = null;
    },
    get chamadas() { return chamadas; },
    dispararCatalogo() { avisoCatalogo?.(); },
    registrarCatalogo(cb: () => void) { avisoCatalogo = cb; return () => { avisoCatalogo = null; }; },
    montarAsync(cenaBase: SceneSnapshot): Promise<SceneSnapshot> {
      chamadas += 1;
      if (chamadas === 1) return new Promise((r, x) => { resolverPrimeira = r; recusarPrimeira = x; });
      if (chamadas === 2) return new Promise((r) => { resolverSegunda = r; });
      return Promise.resolve(cenaBase);
    },
    resolver1(c: SceneSnapshot) { resolverPrimeira?.(c); },
    recusar1(e: unknown) { recusarPrimeira?.(e); },
    resolver2(c: SceneSnapshot) { resolverSegunda?.(c); },
  };
});

vi.mock('./cenaHost.ts', async (orig) => {
  const real = await orig<typeof import('./cenaHost.ts')>();
  return {
    ...real,
    cenaEmWorkerDisponivel: () => true,
    montarCenaDoProjetoAsync: (_p: unknown, o: { revision: number }) =>
      estadoMock.montarAsync({ revision: o.revision, entities: [], materials: [], textures: [], lights: [] } as unknown as SceneSnapshot),
  };
});

vi.mock('../../editor/texturasOnline.ts', async (orig) => {
  const real = await orig<typeof import('../../editor/texturasOnline.ts')>();
  return {
    ...real,
    aoCarregarCatalogo: (cb: () => void) => estadoMock.registrarCatalogo(cb),
  };
});

import { ResolucaoCancelada } from '@hestia/engine/src/worker/protocolo.ts';
import { editor } from '../../editor/controller.ts';
import { IntegracaoRenderView } from './sessaoView.ts';
import type { RenderSessionStore } from '../session/store.ts';

describe('sessaoView — corrida entre abertura fria e agendarCena', () => {
  beforeEach(() => {
    estadoMock.reset();
    editor.load(createEmptyProject(), 'corrida.hestia.json');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('chama store.abrir exatamente uma vez mesmo se o catálogo cancelar a 1ª montagem', async () => {
    const abrir = vi.fn().mockResolvedValue(undefined);
    const definirCena = vi.fn();
    const storeFake = {
      assinar: () => () => {},
      definirModo: () => {},
      cameraAtual: () => null,
      estado: () => 'idle',
      abrir,
      definirCena,
      fechar: () => Promise.resolve(),
      pausar: () => {},
      retomar: () => {},
    } as unknown as RenderSessionStore;

    const integracao = new IntegracaoRenderView({ criarSessao: () => storeFake, perfil: 'desktop', intervaloCenaMs: 0 });
    integracao.abrir();
    expect(estadoMock.chamadas).toBe(1);

    // Simula chegada do catálogo antes da 1ª montagem concluir.
    estadoMock.dispararCatalogo();
    await new Promise((r) => setTimeout(r, 80));
    expect(estadoMock.chamadas).toBe(2);

    // Resolve a 1ª (cancelada) e depois a 2ª (vigente).
    estadoMock.resolver1({ revision: 1, entities: [], materials: [], textures: [], lights: [] } as unknown as SceneSnapshot);
    await new Promise((r) => setTimeout(r, 20));
    expect(abrir).toHaveBeenCalledTimes(0);

    estadoMock.resolver2({ revision: 2, entities: [], materials: [], textures: [], lights: [] } as unknown as SceneSnapshot);
    await new Promise((r) => setTimeout(r, 20));
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(definirCena).toHaveBeenCalledTimes(0);

    integracao.fechar();
  });

  it('montagem fria cancelada por outro pedido ao worker é refeita e o render abre', async () => {
    const abrir = vi.fn().mockResolvedValue(undefined);
    const storeFake = {
      assinar: () => () => {},
      definirModo: () => {},
      cameraAtual: () => null,
      estado: () => 'idle',
      abrir,
      definirCena: vi.fn(),
      fechar: () => Promise.resolve(),
      pausar: () => {},
      retomar: () => {},
    } as unknown as RenderSessionStore;
    const integracao = new IntegracaoRenderView({ criarSessao: () => storeFake, perfil: 'desktop', intervaloCenaMs: 0 });
    integracao.abrir();
    estadoMock.recusar1(new ResolucaoCancelada('cancelado'));
    await new Promise((r) => setTimeout(r, 80));
    expect(estadoMock.chamadas).toBe(2);
    estadoMock.resolver2({ revision: 2, entities: [], materials: [], textures: [], lights: [] } as unknown as SceneSnapshot);
    await new Promise((r) => setTimeout(r, 20));
    expect(abrir).toHaveBeenCalledTimes(1);
    integracao.fechar();
  });
});
