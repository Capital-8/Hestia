/** Vegetação na view Render: cena que abre, enquadra e recebe clique; deltas com o motor aberto; falha visível. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, makePlanta, makeWall } from '@hestia/model';
import type { SceneSnapshot } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import { useRenderView } from '../../editor/renderView.ts';
import { IndicePickCena } from '../camera/pick.ts';
import { caixaDaCena, cameraInicial } from '../camera/orbit.ts';
import { exportarCenaParaGlb } from '../blender/glbCore.ts';
import type { BackendRender, RelogioSessao } from '../session/boot.ts';
import { CanalCena } from '../session/canalCena.ts';
import { RenderSessionStore } from '../session/store.ts';
import { AberturaQuente } from './aberturaQuente.ts';
import { montarCenaDoProjeto } from './cenaHost.ts';
import { IntegracaoRenderView } from './sessaoView.ts';

const plantar = (id: string, especieId: string, x: number, altura = 6): void => {
  editor.store.exec({ type: 'addPlanta', planta: makePlanta({ id, levelId: 'lv_0', especieId, at: { x, y: 8 }, altura, copa: 3 }) });
};

const cenaNaRevisao = (revision: number): SceneSnapshot =>
  montarCenaDoProjeto(editor.project, { camera: cameraInicial(null), revision, projectId: 'teste' });

beforeEach(() => {
  editor.load(createEmptyProject(), 'vegetacao.hestia.json');
  editor.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  useRenderView.setState({ gallery: false, state: 'idle', backend: 'absent', message: null });
});
afterEach(() => vi.restoreAllMocks());

describe('cena com plantas no app', () => {
  it('enquadra as plantas (sem o ativo na origem) e acerta o clique na caixa da espécie', () => {
    plantar('p1', 'ipe_amarelo', 40);
    const cena = cenaNaRevisao(1);
    const caixa = caixaDaCena(cena)!;
    expect(caixa.max.x).toBeGreaterThan(40);
    expect(caixa.max.z).toBeGreaterThan(5);
    const indice = new IndicePickCena();
    indice.atualizar(cena);
    const soParede = new IndicePickCena();
    soParede.atualizar({ revision: 1, entities: cena.entities.filter((e) => !e.kind.startsWith('vegetation')) });
    expect(indice.totalTriangulos()).toBe(soParede.totalTriangulos() + 12);
    expect(indice.raio({ x: 40, y: 8, z: 100 }, { x: 0, y: 0, z: -1 })?.entidadeId).toBe('veg:p1');
  });

  it('a exportação do modelo 3D leva um nó por planta, reaproveitando a malha', () => {
    plantar('p1', 'clusia', 8);
    plantar('p2', 'clusia', 16);
    const { resumo } = exportarCenaParaGlb(cenaNaRevisao(1));
    const sem = (() => {
      editor.store.exec({ type: 'deleteElements', ids: ['p1', 'p2'] });
      return exportarCenaParaGlb(cenaNaRevisao(2)).resumo;
    })();
    expect(resumo.nos).toBe(sem.nos + 2);
    expect(resumo.malhas).toBe(sem.malhas + 1);
  });

  it('com o motor aberto: primeira planta, outra igual, altura, apagar tudo e plantar de novo', () => {
    const enviados: Array<Record<string, unknown>> = [];
    let quadros = 0;
    const canal = new CanalCena({
      estado: () => 'preview',
      enviar: (m) => enviados.push(m),
      enviarBinario: () => { quadros += 1; return true; },
      notificar: () => undefined,
    });
    canal.substituir(cenaNaRevisao(1));
    canal.configurarBinario(true);
    let revisao = 1;
    const publicar = (): { blobs: number; upserts: string[] } => {
      const antes = quadros;
      revisao += 1;
      canal.definir(cenaNaRevisao(revisao));
      const msg = enviados.at(-1)!;
      canal.aoAck({ t: 'ack', ack: enviados.length });
      const lista = (msg.upserts ?? (msg.snapshot as SceneSnapshot).entities) as Array<{ id: string }>;
      return { blobs: quadros - antes, upserts: lista.map((e) => e.id) };
    };
    plantar('p1', 'clusia', 8);
    expect(publicar().blobs).toBeGreaterThan(0);
    plantar('p2', 'clusia', 16);
    expect(publicar()).toMatchObject({ blobs: 0 });
    editor.store.exec({ type: 'updatePlanta', id: 'p2', patch: { altura: 9 } });
    const altura = publicar();
    expect(altura.blobs).toBe(0);
    expect(altura.upserts.filter((id) => id.startsWith('veg:') || id.startsWith('asset_'))).toContain('veg:p2');
    editor.store.exec({ type: 'deleteElements', ids: ['p1', 'p2'] });
    publicar();
    // O motor soltou a malha junto com a última planta: ela precisa viajar de novo.
    plantar('p3', 'clusia', 8);
    expect(publicar().blobs).toBeGreaterThan(0);
  });
});

const relogio: RelogioSessao = {
  setTimeout: (fn) => setTimeout(fn, 0),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  agora: () => 0,
};
const backend = (): BackendRender => ({
  iniciar: async () => undefined,
  enviar: () => undefined,
  aoMensagem: () => () => undefined,
  aoFechar: () => () => undefined,
  hello: () => ({ protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'ws', features: [], largura: 1280, altura: 720, webgpu: null }),
  fechar: async () => undefined,
});
const assentar = async (): Promise<void> => {
  for (let i = 0; i < 60; i += 1) await Promise.resolve();
};

describe('falha ao montar a cena', () => {
  it.each([
    ['na montagem', () => vi.spyOn(AberturaQuente.prototype, 'cenaDaAbertura').mockImplementationOnce(() => { throw new Error('cena quebrada'); })],
    ['na sessão', () => vi.spyOn(RenderSessionStore.prototype, 'abrir').mockRejectedValueOnce(new Error('cena quebrada'))],
  ])('%s vira erro visível e "tentar de novo" abre', async (_quando, quebrar) => {
    quebrar();
    const store = new RenderSessionStore({ backend: backend(), relogio, perfil: 'desktop' });
    const integracao = new IntegracaoRenderView({ criarSessao: () => store, perfil: 'desktop' });
    integracao.abrir();
    await assentar();
    expect(useRenderView.getState().state).toBe('error');
    expect(useRenderView.getState().message).toBe('cena quebrada');
    integracao.tentarDeNovo();
    await assentar();
    expect(useRenderView.getState().state).toBe('preparing');
    integracao.destruir();
  });
});
