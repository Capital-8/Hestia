/**
 * O caminho REAL do render com o worker de cena: `IntegracaoRenderView` (sessaoView) + `AberturaQuente` montando a cena pelo
 * cliente do worker (aqui o servidor real do worker, simulado no mesmo processo, com clonagem e buffers transferidos).
 * Edições em sequência rápida, desfazer e troca de projeto: a ÚLTIMA cena publicada tem de ser a do último estado do
 * projeto (igual à montada do zero), e nenhum pedido velho pode sobrescrevê-la.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, migrateProject, type Project } from '@hestia/model';
import type { SceneSnapshot } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import { capacidadesPadrao, useRenderView } from '../../editor/renderView.ts';
import { DEFAULT_OPTIONS, useUi } from '../../editor/state.ts';
import { backendDoSupervisor, type BackendRender, type RelogioSessao } from '../session/boot.ts';
import { RenderSessionStore } from '../session/store.ts';
import { SupervisorRender, type Conector, type PortaRender, type ProntoSidecar, type Relogio, type StatusSidecar } from '../supervisor.ts';
import type { Transporte } from '../transport.ts';
import { cameraInicial } from '../camera/orbit.ts';
import { definirClienteDaCena, limparCacheCenaHost, montarCenaDoProjeto } from './cenaHost.ts';
import { ClienteCena } from './cenaWorker.ts';
import { criarWorkerCenaSimulado } from './cenaWorkerSimulado.helper.ts';
import { IntegracaoRenderView, type JanelaEventos } from './sessaoView.ts';

const RAIZ = resolve(__dirname, '../../../../..');

class RelogioFalso implements RelogioSessao, Relogio {
  setTimeout(fn: () => void, ms: number): unknown {
    return setTimeout(fn, ms);
  }
  clearTimeout(id: unknown): void {
    clearTimeout(id as ReturnType<typeof setTimeout>);
  }
  agora(): number {
    return Date.now();
  }
}

class PortaFalsa implements PortaRender {
  emDesktop(): boolean {
    return true;
  }
  async iniciar(): Promise<ProntoSidecar> {
    return { pid: 1, porta: 9001, protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'ws' };
  }
  assinar = async (): Promise<string> => 'prova-hmac';
  async parar(): Promise<void> {}
  async status(): Promise<StatusSidecar> {
    return { rodando: true, porta: null, saida: null, stderr: [] };
  }
  async quadroPrevia(): Promise<Uint8Array | null> {
    return null;
  }
  async pastaSaidaPadrao(): Promise<string | null> {
    return null;
  }
}

const conector: Conector = async ({ aoFechar }) => {
  let aberto = true;
  return {
    hello: { protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'ws', nonce: '', features: ['mesh.inline', 'material.metalness'], largura: 1920, altura: 1080, webgpu: null, versaoBackend: 'teste' },
    get aberto() {
      return aberto;
    },
    enviar() {},
    bye() {
      aberto = false;
      aoFechar({ codigo: 1000, motivo: 'view_closed', limpo: true });
    },
    fechar() {
      aberto = false;
    },
  } satisfies Transporte;
};

const janela: JanelaEventos = { addEventListener() {}, removeEventListener() {} };

/** Sessão real que guarda as cenas publicadas, na ordem. */
class SessaoRegistrada extends RenderSessionStore {
  publicadas: SceneSnapshot[] = [];
  /** Toda cena que chegou ao render: a que abriu a sessão e as que vieram depois. */
  recebidas: SceneSnapshot[] = [];
  aberturas = 0;
  override abrir(opcoes: Parameters<RenderSessionStore['abrir']>[0]): Promise<void> {
    this.aberturas += 1;
    this.recebidas.push(opcoes.cena);
    return super.abrir(opcoes);
  }
  override definirCena(cena: SceneSnapshot): void {
    this.publicadas.push(cena);
    this.recebidas.push(cena);
    super.definirCena(cena);
  }
}

const esperar = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function esperarAte(cond: () => boolean, limiteMs = 120_000): Promise<void> {
  const ini = Date.now();
  while (!cond()) {
    if (Date.now() - ini > limiteMs) throw new Error('tempo esgotado esperando a cena');
    await esperar(25);
  }
}

/** O que importa de uma cena para comparar: entidades (ids, visibilidade, malha) e materiais, sem a revisão/câmera. */
const conteudo = (c: SceneSnapshot): string => createHash('sha1').update(JSON.stringify({ e: c.entities.map((x) => [x.id, x.kind, x.visible, x.mesh?.hash ?? null]), l: c.lights ?? null })).digest('hex');

let base: Project;
let integracao: IntegracaoRenderView | null = null;
let sessao: SessaoRegistrada | null = null;
let cliente: ClienteCena | null = null;

beforeAll(() => {
  base = migrateProject(JSON.parse(readFileSync(resolve(RAIZ, 'modelos/casa-vitrine.hestia.json'), 'utf8')));
});

beforeEach(() => {
  limparCacheCenaHost();
  useUi.setState({ options: DEFAULT_OPTIONS, openViews: [] });
  useRenderView.setState({ gallery: false, navMode: 'orbit', paused: false, state: 'idle', backend: 'absent', message: null, elements: null, capacidades: capacidadesPadrao('desktop'), actions: null });
  cliente = new ClienteCena({ criarWorker: () => criarWorkerCenaSimulado({ latenciaMs: 5 }) });
  definirClienteDaCena(cliente);
  editor.load(base, 'casa.hestia.json');
  const supervisor = new SupervisorRender({ porta: new PortaFalsa(), conector, relogio: new RelogioFalso(), viewId: 'render-worker-app' });
  const backend: BackendRender = backendDoSupervisor(supervisor);
  integracao = new IntegracaoRenderView({
    perfil: 'desktop',
    janela,
    intervaloCenaMs: 0,
    intervaloPersistenciaMs: 0,
    criarSessao: () => (sessao = new SessaoRegistrada({ backend, relogio: new RelogioFalso(), perfil: 'desktop' })),
  });
});

afterEach(() => {
  integracao?.destruir();
  integracao = null;
  definirClienteDaCena(null);
  cliente = null;
});

const paredes = (): Array<{ id: string; a: { x: number; y: number }; b: { x: number; y: number } }> =>
  Object.values(editor.project.elements).filter((e) => e.kind === 'wall') as never;

describe('render com worker de cena: a última cena publicada é a do último estado', () => {
  it('editar 3 paredes em sequência rápida e desfazer tudo', async () => {
    integracao!.abrir();
    await esperarAte(() => sessao !== null && sessao.publicadas.length >= 1);
    expect(cliente!.disponivel).toBe(true);
    const alvo = paredes().slice(0, 3);
    alvo.forEach((w, i) => editor.store.exec({ type: 'updateElements', ids: [w.id], patch: { b: { x: w.b.x, y: w.b.y + 0.3 * (i + 1) } } }));
    const aposEdicoes = editor.project;
    const emVoo = sessao!.publicadas.length;
    // Desfaz as 3 edições antes de o worker terminar a primeira: os pedidos velhos têm de ser descartados.
    editor.undo();
    editor.undo();
    editor.undo();
    expect(editor.project).not.toBe(aposEdicoes);
    const final = editor.project;
    await esperarAte(() => sessao!.publicadas.length > emVoo);
    await esperar(1500);
    const ultima = sessao!.publicadas[sessao!.publicadas.length - 1]!;
    const doZero = montarCenaDoProjeto(final, { camera: cameraInicial(null), revision: 1 });
    expect(conteudo(ultima)).toBe(conteudo(doZero));
    // Nenhuma cena publicada depois da última pode ter conteúdo de um estado intermediário editado.
    const editado = montarCenaDoProjeto(aposEdicoes, { camera: cameraInicial(null), revision: 2 });
    expect(conteudo(ultima)).not.toBe(conteudo(editado));
    // As revisões publicadas crescem: nenhuma resposta velha entrou depois de uma nova.
    const revs = sessao!.publicadas.map((c) => c.revision);
    expect(revs).toEqual([...revs].sort((x, y) => x - y));
  }, 600_000);

  it('trocar de projeto durante a montagem: nada do projeto velho é publicado depois; a view reaberta publica o novo', async () => {
    integracao!.abrir();
    await esperarAte(() => sessao !== null && sessao.publicadas.length >= 1);
    const w = paredes()[0]!;
    editor.store.exec({ type: 'updateElements', ids: [w.id], patch: { b: { x: w.b.x, y: w.b.y + 0.5 } } });
    const outro = createEmptyProject();
    outro.name = 'outro-projeto';
    editor.load(outro, 'outro.hestia.json');
    const sessaoVelha = sessao!;
    const aoTrocar = sessaoVelha.recebidas.length;
    // O pedido velho ainda estava no worker: depois de um tempo de sobra nada novo pode ter sido publicado por ele.
    await esperar(5000);
    expect(sessaoVelha.recebidas.length).toBe(aoTrocar);
    const aberturasAntes = sessaoVelha.aberturas;
    // A view reaberta com o projeto novo, e uma edição nele, publicam a cena do projeto novo.
    integracao!.abrir();
    const aoReabrir = sessao!.recebidas.length;
    editor.store.exec({ type: 'addWall', wall: makeWall({ id: 'wn', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
    const final = editor.project;
    await esperarAte(() => sessao!.recebidas.length > aoReabrir);
    await esperar(2000);
    const ultima = sessao!.recebidas[sessao!.recebidas.length - 1]!;
    // Editar logo ao reabrir não pode deixar o render sem abrir (cena entregue a uma sessão fechada).
    expect(sessao).toBe(sessaoVelha);
    expect(sessao!.aberturas).toBe(aberturasAntes + 1);
    const doZero = montarCenaDoProjeto(final, { camera: cameraInicial(null), revision: 1 });
    expect(ultima.entities.map((e) => e.id).sort()).toEqual(doZero.entities.map((e) => e.id).sort());
    expect(ultima.entities.length).toBeLessThan(20);
  }, 600_000);
});
