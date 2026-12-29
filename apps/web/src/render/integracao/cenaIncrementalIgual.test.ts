/**
 * A cena montada de forma INCREMENTAL (cache por entidade e `ModelScene` reaproveitada entre edições) tem de ser IGUAL à
 * montada do zero: entidades, ids, malhas (buffers e hash), materiais, texturas e luzes. Sequências de edições variadas
 * sobre a casa vitrine: mover, apagar, desfazer, trocar material, visibilidade, pavimento.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrateProject, type Project } from '@hestia/model';
import type { SceneSnapshot } from '@hestia/plugin-api';
import { buildSceneContent } from '../../plugins/sceneExport.ts';
import { cameraInicial } from '../camera/orbit.ts';
import { estatisticasCacheExtracaoCena, limparCacheCenaHost, montarCenaDoProjeto, montarCenaDoProjetoAsync } from './cenaHost.ts';
import { ClienteCena } from './cenaWorker.ts';
import { criarWorkerCenaSimulado } from './cenaWorkerSimulado.helper.ts';
import { ExtratorDeGeometria } from './geometriaCena.ts';

const CAMERA = cameraInicial(null);
const RAIZ = resolve(__dirname, '../../../../..');

let base: Project;

beforeAll(() => {
  base = migrateProject(JSON.parse(readFileSync(resolve(RAIZ, 'modelos/casa-vitrine.hestia.json'), 'utf8')));
});

/** Ids (e partes) em que duas cenas diferem; vazio = iguais. Compara por JSON de cada parte para o diagnóstico ser curto. */
function diferencas(a: SceneSnapshot, b: SceneSnapshot): string[] {
  const out: string[] = [];
  const j = (v: unknown): string => JSON.stringify(v);
  const porId = new Map(b.entities.map((e) => [e.id, e] as const));
  if (a.entities.length !== b.entities.length) out.push(`entidades ${a.entities.length} != ${b.entities.length}`);
  for (const e of a.entities) {
    const o = porId.get(e.id);
    if (!o) out.push(`entidade ${e.id} só no incremental`);
    else if (j(e) !== j(o)) out.push(`entidade ${e.id}`);
  }
  if (j(a.entities.map((e) => e.id)) !== j(b.entities.map((e) => e.id))) out.push('ordem das entidades');
  if (j(a.materials) !== j(b.materials)) out.push('materiais');
  if (j(a.textures) !== j(b.textures)) out.push('texturas');
  if (j(a.lights ?? null) !== j(b.lights ?? null)) out.push('luzes');
  if (j(a.terrain) !== j(b.terrain)) out.push('terreno');
  return out;
}

const montar = (p: Project, revision: number): SceneSnapshot => montarCenaDoProjeto(p, { camera: CAMERA, revision });

/**
 * Monta do zero num worker simulado NOVO (extrator, `ModelScene` e cache sem história): independe do estado incremental da
 * thread principal, e ainda passa a geometria por buffers transferidos e reidratados.
 */
async function doZero(p: Project): Promise<SceneSnapshot> {
  const cliente = new ClienteCena({ criarWorker: () => criarWorkerCenaSimulado() });
  return montarCenaDoProjetoAsync(p, { camera: CAMERA, revision: 1 }, cliente);
}

const comElemento = (p: Project, id: string, patch: Record<string, unknown>): Project =>
  ({ ...p, elements: { ...p.elements, [id]: { ...(p.elements as Record<string, object>)[id], ...patch } } }) as unknown as Project;
const semElemento = (p: Project, id: string): Project => {
  const { [id]: _removido, ...resto } = p.elements as Record<string, unknown>;
  return { ...p, elements: resto } as unknown as Project;
};

describe('cena incremental igual à montada do zero (casa vitrine)', () => {
  it('sequência de edições (mover, apagar, desfazer, material, pavimento) fica idêntica em cada passo', async () => {
    const els = base.elements as Record<string, { kind: string; id: string; levelId?: string; a?: { x: number; y: number }; b?: { x: number; y: number }; hostId?: string; wallId?: string }>;
    const paredes = Object.values(els).filter((e) => e.kind === 'wall');
    const parede = paredes[0]!;
    const comAbertura = new Set(Object.values(els).map((e) => e.wallId ?? e.hostId).filter(Boolean));
    const semAbertura = paredes.find((w) => !comAbertura.has(w.id) && w.id !== parede.id)!;
    const porta = Object.values(els).find((e) => e.kind === 'door')!;
    const material = Object.keys(base.materials)[0]!;
    const componente = Object.values(els).find((e) => e.kind === 'component')!;

    limparCacheCenaHost();
    const passos: Array<[string, Project]> = [];
    const p0 = base;
    passos.push(['inicial', p0]);
    const p1 = comElemento(p0, parede.id, { b: { x: parede.b!.x, y: parede.b!.y + 0.5 } });
    passos.push(['mover ponta da parede', p1]);
    const p2 = semElemento(p1, semAbertura.id);
    passos.push(['apagar parede sem abertura', p2]);
    passos.push(['apagar porta', semElemento(p2, porta.id)]);
    passos.push(['desfazer (volta ao projeto de antes, mesma referência)', p1]);
    passos.push(['desfazer tudo', p0]);
    const matTrocado = { ...p0, materials: { ...p0.materials, [material]: { ...p0.materials[material]!, color: '#12ab34' } } } as Project;
    passos.push(['trocar a cor de um material', matTrocado]);
    passos.push(['mover componente', comElemento(matTrocado, componente.id, { x: (componente as unknown as { x: number }).x + 0.4 })]);
    const lv = p0.levels.map((l, i) => (i === 1 ? { ...l, elevation: l.elevation + 0.1 } : l));
    passos.push(['mudar a cota de um pavimento', { ...p0, levels: lv } as Project]);
    const outroNivel = p0.levels[1]!.id;
    passos.push(['levar parede para outro pavimento', comElemento(p0, semAbertura.id, { levelId: outroNivel })]);
    passos.push(['só o bloco render muda', { ...p0, render: { ...(p0 as unknown as { render?: object }).render } } as Project]);

    const falhas: string[] = [];
    for (const [i, [nome, p]] of passos.entries()) {
      const inc = montar(p, i + 1);
      const zero = await doZero(p);
      for (const d of diferencas(inc, zero)) falhas.push(`${nome}: ${d}`);
    }
    expect(falhas).toEqual([]);
  }, 600_000);

  it('o cache por entidade é aproveitado ao editar uma parede (a causa era a chave pelo uuid do lote)', () => {
    limparCacheCenaHost();
    const els = base.elements as Record<string, { kind: string; id: string; b?: { x: number; y: number } }>;
    const parede = Object.values(els).find((e) => e.kind === 'wall')!;
    const antes = montar(base, 1);
    const e0 = estatisticasCacheExtracaoCena();
    const editado = comElemento(base, parede.id, { b: { x: parede.b!.x, y: parede.b!.y + 0.5 } });
    const depois = montar(editado, 2);
    const e1 = estatisticasCacheExtracaoCena();
    const faltas = e1.faltas - e0.faltas;
    const acertos = e1.acertos - e0.acertos;
    // A edição de uma parede refaz a própria parede e os dependentes (aberturas, pisos, lajes do pavimento); o resto vem do cache.
    expect(acertos).toBeGreaterThan(faltas * 2);
    expect(antes.entities.length).toBe(depois.entities.length);
  }, 120_000);
});

describe('extrator (o que roda no worker) igual à montagem do zero, com visibilidade', () => {
  it('ocultar/mostrar elementos e editar em sequência dá o mesmo conteúdo que um extrator novo', () => {
    const els = base.elements as Record<string, { kind: string; id: string; b?: { x: number; y: number } }>;
    const paredes = Object.values(els).filter((e) => e.kind === 'wall');
    const componentes = Object.values(els).filter((e) => e.kind === 'component');
    const conteudo = (p: Project, ocultos: string[], ex: ExtratorDeGeometria): SceneSnapshot['entities'] =>
      buildSceneContent(p, null, { catalogo: null, base: '' }, false, {}, { ocultos: new Set(ocultos) }, undefined, ex.extrair(p, ocultos)).entities;
    const incremental = new ExtratorDeGeometria();
    const passos: Array<[string, Project, string[]]> = [
      ['inicial', base, []],
      ['ocultar duas paredes', base, [paredes[0]!.id, paredes[1]!.id]],
      ['ocultar um componente', base, [paredes[0]!.id, componentes[0]!.id]],
      ['mostrar tudo de novo', base, []],
      ['mover parede com outra oculta', comElemento(base, paredes[2]!.id, { b: { x: paredes[2]!.b!.x + 0.5, y: paredes[2]!.b!.y } }), [paredes[0]!.id]],
    ];
    const falhas: string[] = [];
    for (const [nome, p, ocultos] of passos) {
      const inc = conteudo(p, ocultos, incremental);
      const zero = conteudo(p, ocultos, new ExtratorDeGeometria());
      if (JSON.stringify(inc) !== JSON.stringify(zero)) falhas.push(nome);
    }
    expect(falhas).toEqual([]);
    expect(incremental.estatisticas().acertos).toBeGreaterThan(0);
  }, 600_000);
});
