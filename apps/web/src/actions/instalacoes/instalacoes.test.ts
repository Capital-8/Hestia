import { describe, expect, it } from 'vitest';
import { createActionRegistry, type ActionContext, type ActionResult } from '@hestia/action-api';
import {
  ProjectStore,
  createEmptyProject,
  makeRoom,
  makeWall,
  type Command,
  type Component,
  type Project,
} from '@hestia/model';
import { ligacoesAbertas } from '@hestia/tools';
import { diagnosticarRede } from '@hestia/engine';
import { isComponent } from '@hestia/model';
import { bibliotecaActions } from '../biblioteca/index.ts';
import { instalacoesActions } from './index.ts';

const registry = createActionRegistry([...instalacoesActions, ...bibliotecaActions]);

interface Ctx {
  readonly store: ProjectStore;
  run(id: string, params?: Record<string, unknown>): Promise<ActionResult>;
  apply(r: ActionResult): void;
}

function cenario(project: Project = createEmptyProject('banheiro')): Ctx {
  const store = new ProjectStore(project);
  let seq = 0;
  const aplicar = (r: ActionResult): void => {
    const comandos = (r.commands ?? []) as readonly Command[];
    if (comandos.length === 0) return;
    store.transaction('teste', () => {
      for (const c of comandos) store.exec(c);
    });
  };
  return {
    store,
    apply: aplicar,
    async run(id, params = {}) {
      const ctx: ActionContext = {
        sessionId: 'teste',
        pluginId: null,
        rev: 1,
        read: () => store.project as unknown as import('@hestia/action-api').ProjectSnapshot,
        newId: (prefixo) => `${prefixo}_${++seq}`,
      };
      return registry.run(id, params, ctx);
    },
  };
}

function paredes(c: Ctx, w = 2.4, h = 2.4): void {
  const pts = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  c.store.transaction('paredes', () => {
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % 4]!;
      c.store.exec({ type: 'addWall', wall: makeWall({ id: `w${i + 1}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }) });
    });
    c.store.exec({ type: 'addRoom', room: makeRoom({ id: 'r1', levelId: 'lv_0', name: 'Banho', number: '1', point: { x: w / 2, y: h / 2 } }) });
  });
}

const comp = (c: Ctx, id: string): Component => {
  const e = c.store.project.elements[id];
  if (!isComponent(e)) throw new Error(`não é componente: ${id}`);
  return e;
};

const abertasDe = (c: Ctx, id: string, dominio?: string) =>
  ligacoesAbertas(c.store.project).filter((l) => l.componentId === id && (dominio === undefined || l.lig.dominio === dominio));

describe('instalações: primeiras ações', () => {
  it('cria aparelhos, tubo entre portas, ponto, quadro e circuito', async () => {
    const c = cenario();
    paredes(c);
    const vaso = await c.run('aparelho.criar', { tipo: 'vaso', levelId: 'lv_0', x: 1.2, y: 1.0 });
    c.apply(vaso);
    expect(vaso.result).toMatchObject({ id: expect.stringMatching(/^cm_/) });
    const vasoId = (vaso.result as { id: string }).id;
    expect(comp(c, vasoId).familyId).toBe('fam_vaso_sanitario');

    const lav = await c.run('aparelho.criar', { tipo: 'lavatorio', levelId: 'lv_0', paredeId: 'w1', posicaoAoLongo: 1.2, lado: 'esquerda' });
    c.apply(lav);
    const lavId = (lav.result as { id: string }).id;
    expect(comp(c, lavId).familyId).toBe('fam_lavatorio');

    const tom = await c.run('ponto.criar', { tipo: 'tomada', levelId: 'lv_0', paredeId: 'w2', posicaoAoLongo: 1.0, lado: 'esquerda' });
    c.apply(tom);
    expect((tom.result as { id: string }).id).toMatch(/^cm_/);

    const qd = await c.run('quadro.criar', { levelId: 'lv_0', paredeId: 'w3', posicaoAoLongo: 1.0, lado: 'esquerda', posicoes: 8 });
    c.apply(qd);
    expect(qd.result).toMatchObject({ nome: 'QD1', alturaCentroMm: 1500 });
    const qdId = (qd.result as { id: string }).id;
    expect(comp(c, qdId).familyId).toBe('fam_quadro_distribuicao_eletrico');

    const circ = await c.run('circuito.criar', { nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: qdId, pontos: [{ componenteId: (tom.result as { id: string }).id, potenciaVA: 600 }] });
    c.apply(circ);
    expect(circ.result).toMatchObject({ id: 'cir_1', nome: 'C1', tipo: 'tomadas_uso_geral', tensao: 127, pontos: 1 });
  });

  it('liga vaso a prumada de esgoto com o motor do Tubo e devolve diagnóstico', async () => {
    const c = cenario();
    paredes(c);
    const vaso = await c.run('aparelho.criar', { tipo: 'vaso', levelId: 'lv_0', x: 1.2, y: 1.0 });
    c.apply(vaso);
    const vasoId = (vaso.result as { id: string }).id;
    const port = abertasDe(c, vasoId, 'esgoto')[0]!;
    const pr = await c.run('aparelho.criar', { tipo: 'prumada_esgoto', levelId: 'lv_0', x: port.lig.posicaoMundo[0] + 0.4, y: port.lig.posicaoMundo[1] + 0.4, z: 0 });
    c.apply(pr);
    const prId = (pr.result as { id: string }).id;
    const prPort = abertasDe(c, prId, 'esgoto').find((l) => Math.abs(l.lig.posicaoMundo[2] - port.lig.posicaoMundo[2]) < 1)!;
    const tubo = await c.run('tubo.criar', {
      dominio: 'esgoto',
      dn: 100,
      a: { x: port.lig.posicaoMundo[0], y: port.lig.posicaoMundo[1], z: port.lig.posicaoMundo[2] },
      b: { x: prPort.lig.posicaoMundo[0], y: prPort.lig.posicaoMundo[1], z: prPort.lig.posicaoMundo[2] },
    });
    c.apply(tubo);
    expect((tubo.result as { ids: string[] }).ids.length).toBeGreaterThan(0);
    expect((tubo.result as { diagnostico: unknown[] }).diagnostico).toBeInstanceOf(Array);
    expect(abertasDe(c, vasoId, 'esgoto')).toEqual([]);
  });


  it('traça os seis sistemas de tubo, eletroduto, duto e eletrocalha pelo motor das ferramentas', async () => {
    const c = cenario();
    const casos: Array<[string, Record<string, unknown>, number]> = [
      ['tubo.criar', { dominio: 'agua_fria', dn: 25, a: { x: 0, y: 0, z: 0.5 }, b: { x: 2, y: 0, z: 0.5 } }, 1],
      ['tubo.criar', { dominio: 'agua_quente', dn: 22, a: { x: 0, y: 1, z: 0.5 }, b: { x: 2, y: 1, z: 0.5 } }, 1],
      ['tubo.criar', { dominio: 'esgoto', dn: 100, a: { x: 0, y: 2, z: 0.5 }, b: { x: 2, y: 2, z: 0.5 }, declividade: 0 }, 1],
      ['tubo.criar', { dominio: 'ventilacao', dn: 50, a: { x: 0, y: 3, z: 0.5 }, b: { x: 2, y: 3, z: 0.5 } }, 1],
      ['tubo.criar', { dominio: 'pluvial', dn: 100, a: { x: 0, y: 4, z: 0.5 }, b: { x: 2, y: 4, z: 0.5 }, declividade: 0 }, 1],
      ['tubo.criar', { dominio: 'gas', dn: 20, a: { x: 0, y: 5, z: 0.5 }, b: { x: 2, y: 5, z: 0.5 } }, 1],
      ['eletroduto.criar', { dn: 20, a: { x: 0, y: 6, z: 0.5 }, b: { x: 2, y: 6, z: 0.5 } }, 1],
      ['duto.criar', { dominio: 'ar_insuflamento', dn: 200, a: { x: 0, y: 7, z: 2.7 }, b: { x: 2, y: 7, z: 2.7 } }, 1],
      ['duto.criar', { dominio: 'ar_retorno', largura: 300, altura: 200, a: { x: 0, y: 8, z: 2.7 }, b: { x: 2, y: 8, z: 2.7 } }, 1],
      ['eletrocalha.criar', { largura: 100, a: { x: 0, y: 9, z: 2.6 }, b: { x: 2, y: 9, z: 2.6 } }, 1],
    ];
    for (const [id, params, minimo] of casos) {
      const r = await c.run(id, params);
      c.apply(r);
      expect((r.result as { ids: string[] }).ids.length, `${id} ${String(params.dominio ?? '')}`).toBeGreaterThanOrEqual(minimo);
      expect((r.result as { diagnostico: unknown[] }).diagnostico, `${id} diagnóstico`).toBeInstanceOf(Array);
    }
  });

  it('recusa ligação impossível com erro claro (domínio/bitola incompatível)', async () => {
    const c = cenario();
    const vaso = await c.run('aparelho.criar', { tipo: 'vaso', levelId: 'lv_0', x: 1, y: 1 });
    c.apply(vaso);
    const vasoId = (vaso.result as { id: string }).id;
    const port = abertasDe(c, vasoId, 'esgoto')[0]!;
    // Água fria no ponto da porta de esgoto (DN 100): incompatível.
    await expect(
      c.run('tubo.criar', {
        dominio: 'agua_fria',
        dn: 25,
        a: { x: port.lig.posicaoMundo[0], y: port.lig.posicaoMundo[1], z: port.lig.posicaoMundo[2] },
        b: { x: port.lig.posicaoMundo[0] + 1, y: port.lig.posicaoMundo[1], z: port.lig.posicaoMundo[2] },
      }),
    ).rejects.toMatchObject({ code: 'invalid_params' });
  });

  it('banheiro completo: água fria/quente, esgoto e elétrica sem porta de serviço aberta; desfazer devolve o projeto', async () => {
    const c = cenario();
    paredes(c);
    const ids: Record<string, string> = {};
    const criar = async (chave: string, id: string, params: Record<string, unknown>): Promise<void> => {
      const r = await c.run(id, params);
      c.apply(r);
      ids[chave] = (r.result as { id: string }).id;
    };
    await criar('vaso', 'aparelho.criar', { tipo: 'vaso', levelId: 'lv_0', x: 1.0, y: 0.7 });
    await criar('lav', 'aparelho.criar', { tipo: 'lavatorio', levelId: 'lv_0', paredeId: 'w1', posicaoAoLongo: 1.1, lado: 'esquerda' });
    await criar('chu', 'aparelho.criar', { tipo: 'chuveiro', levelId: 'lv_0', paredeId: 'w2', posicaoAoLongo: 1.2, lado: 'esquerda' });

    const ligarPorta = async (fixtureId: string, dominio: string, dn: number, aliasPrumada: string): Promise<void> => {
      const port = abertasDe(c, fixtureId, dominio)[0];
      if (!port) return;
      const pos = port.lig.posicaoMundo;
      const rPr = await c.run('aparelho.criar', {
        tipo: aliasPrumada,
        levelId: 'lv_0',
        x: pos[0] + 0.35,
        y: pos[1] + 0.35,
        z: 0,
      });
      c.apply(rPr);
      const prId = (rPr.result as { id: string }).id;
      const prPorts = abertasDe(c, prId, dominio).sort(
        (a, b) => Math.abs(a.lig.posicaoMundo[2] - pos[2]) - Math.abs(b.lig.posicaoMundo[2] - pos[2]),
      );
      const prPort = prPorts[0]!;
      const rTubo = await c.run('tubo.criar', {
        dominio,
        dn,
        declividade: 0,
        a: { x: pos[0], y: pos[1], z: pos[2] },
        b: { x: prPort.lig.posicaoMundo[0], y: prPort.lig.posicaoMundo[1], z: prPort.lig.posicaoMundo[2] },
      });
      c.apply(rTubo);
    };

    await ligarPorta(ids.vaso!, 'esgoto', 100, 'prumada_esgoto');
    await ligarPorta(ids.vaso!, 'agua_fria', 25, 'prumada_af');
    await ligarPorta(ids.lav!, 'esgoto', 100, 'prumada_esgoto');
    await ligarPorta(ids.lav!, 'agua_fria', 25, 'prumada_af');
    await ligarPorta(ids.chu!, 'agua_fria', 25, 'prumada_af');
    await ligarPorta(ids.chu!, 'agua_quente', 22, 'prumada_aq');

    for (const id of [ids.vaso!, ids.lav!, ids.chu!]) {
      expect(abertasDe(c, id), `portas abertas de ${id}`).toEqual([]);
    }

    await criar('tomada', 'ponto.criar', { tipo: 'tomada', levelId: 'lv_0', paredeId: 'w3', posicaoAoLongo: 1.0, lado: 'esquerda' });
    await criar('interruptor', 'ponto.criar', { tipo: 'interruptor', levelId: 'lv_0', paredeId: 'w4', posicaoAoLongo: 1.0, lado: 'esquerda' });
    await criar('luz', 'ponto.criar', { tipo: 'luz', levelId: 'lv_0', x: 1.2, y: 1.2 });
    await criar('caixa', 'caixa.criar', { levelId: 'lv_0', paredeId: 'w3', posicaoAoLongo: 0.4, lado: 'esquerda' });
    await criar('quadro', 'quadro.criar', { levelId: 'lv_0', paredeId: 'w3', posicaoAoLongo: 2.0, lado: 'esquerda', posicoes: 8 });
    await criar('circuito', 'circuito.criar', {
      nome: 'C1',
      tipo: 'iluminacao',
      quadroId: ids.quadro!,
      pontos: [
        { componenteId: ids.luz!, potenciaVA: 60 },
        { componenteId: ids.interruptor!, potenciaVA: 0 },
        { componenteId: ids.tomada!, potenciaVA: 600 },
      ],
    });

    for (const id of [ids.tomada!, ids.interruptor!, ids.luz!]) {
      const port = abertasDe(c, id, 'eletroduto').find((l) => l.lig.id === 'eletroduto');
      expect(port, `porta de eletroduto de ${id}`).toBeDefined();
      const pos = port!.lig.posicaoMundo;
      const r = await c.run('eletroduto.criar', {
        dn: 20,
        a: { x: pos[0], y: pos[1], z: pos[2] },
        b: { x: pos[0] + 0.4, y: pos[1] + 0.2, z: pos[2] },
        conectar: true,
      });
      c.apply(r);
      expect(abertasDe(c, id, 'eletroduto').some((l) => l.lig.id === 'eletroduto'), `eletroduto de ${id}`).toBe(false);
    }

    expect(diagnosticarRede(c.store.project).some((d) => d.codigo === 'conexao_invalida')).toBe(false);

    // Desfazer: o último lote (um eletroduto) volta ao estado anterior num único passo.
    const antes = Object.keys(c.store.project.elements).length;
    const r = await c.run('eletroduto.criar', { dn: 20, a: { x: 0.1, y: 0.1, z: 2.2 }, b: { x: 0.9, y: 0.1, z: 2.2 } });
    c.apply(r);
    expect(Object.keys(c.store.project.elements).length).toBeGreaterThan(antes);
    c.store.undo();
    expect(Object.keys(c.store.project.elements).length).toBe(antes);
  });

  it('400 elementos criados pelas ações sem travar e preservando os existentes', async () => {
    const c = cenario();
    const t0 = performance.now();
    for (let i = 0; i < 400; i++) {
      const x = (i % 20) * 2;
      const y = 100 + Math.floor(i / 20) * 2;
      const r = await c.run('componente.inserir', { familyId: 'fam_vaso_sanitario', levelId: 'lv_0', x, y });
      c.apply(r);
    }
    const ms = performance.now() - t0;
    expect(Object.keys(c.store.project.elements).length).toBe(400);
    expect(ms).toBeLessThan(60_000);
  }, 120_000);
});
