/**
 * L2b — luzes das luminárias no contrato de cena (`LUMINARIA §3`, `render-scene/1.3`).
 *
 * Os números esperados são literais: o spot de 1000 lm com cone externo de 30° dá
 * I = 1000 / (2π(1 − cos 15°)) = 4670,8379 cd; as poses usam a regra `R(rotação)·espelho·local + (x, y, z)` do modelo.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type FonteDeLuz, type Project } from '@hestia/model';
import { IDENTITY_MATRIX, type SceneLight, type SceneSnapshot } from '@hestia/plugin-api';
import { cameraInicial } from '../render/camera/orbit.ts';
import { montarCenaDoProjeto } from '../render/integracao/cenaHost.ts';
import { CanalCena } from '../render/session/canalCena.ts';
import { buildSceneContent } from './sceneExport.ts';
import {
  diffCenaComLuzes,
  diffLuzes,
  esquecerAvisosDeLuz,
  idDaLuz,
  luzesDaCena,
  type AvisoDeLuz,
} from './luzesDaCena.ts';

const FAMILIA = 'fam_luz_spot_embutir';
const BASE = familiaDaBiblioteca(FAMILIA)!;

/** Spot de catálogo: 1000 lm, feixe interno 15° e externo 30°, temperatura 4000 K por padrão. */
const spot = (mudancas: Partial<FonteDeLuz> = {}): FonteDeLuz => ({
  tipo: 'spot',
  cor: { modo: 'kelvin', kelvin: 4000 },
  fluxoLm: 1000,
  conesGraus: { interno: 15, externo: 30 },
  projetaSombra: true,
  ...mudancas,
});

/** Instância do spot em (2, 3, 2,7), sem rotação, na família da biblioteca. */
const componente = (mudancas: Partial<Component> = {}): Component => ({
  id: 'c1',
  kind: 'component',
  familyId: FAMILIA,
  typeId: null,
  levelId: 'lv_0',
  order: 1,
  x: 2,
  y: 3,
  z: 2.7,
  rotation: 0,
  mirrored: false,
  mark: 'c1',
  ...mudancas,
});

/** Projeto mínimo: a família da biblioteca com a luz pedida e as instâncias dadas. */
function projeto(luz: FonteDeLuz = spot(), componentes: Component[] = [componente()]): Project {
  const p = createEmptyProject('luzes');
  p.componentFamilies = { [FAMILIA]: { ...BASE, luz } };
  for (const c of componentes) p.elements[c.id] = c;
  return p;
}

beforeEach(() => esquecerAvisosDeLuz());

describe('luzesDaCena — montagem da luz', () => {
  it('spot de embutir 1000 lm, cones 15°/30°, instância em (2, 3, 2,7): pose, direção e cd', () => {
    const [luz] = luzesDaCena(projeto());
    expect(luz).toBeDefined();
    expect(luz!.id).toBe('luz:c1');
    expect(luz!.kind).toBe('spot');
    expect(luz!.unit).toBe('cd');
    expect(luz!.position).toEqual({ x: 2, y: 3, z: 2.7 });
    expect(luz!.direction).toEqual({ x: 0, y: 0, z: -1 });
    expect(luz!.innerConeDeg).toBe(15);
    expect(luz!.outerConeDeg).toBe(30);
    // 2π(1 − cos 15°) = 0,2140943 sr ⇒ 1000 / 0,2140943 = 4670,8379 cd
    expect(luz!.intensity).toBeCloseTo(4670.8379, 3);
    expect(luz!.castShadow).toBe(true);
    expect(luz!.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('girar a instância 90° leva o eixo local X para Y e o local (100, 0, 0) mm para (0, 0.1, 0)', () => {
    const [luz] = luzesDaCena(
      projeto(spot({ posicaoLocalMm: { x: 100, y: 0, z: 0 }, direcaoLocal: { x: 1, y: 0, z: 0 } }), [
        componente({ rotation: Math.PI / 2 }),
      ]),
    );
    expect(luz!.position.x).toBeCloseTo(2, 9);
    expect(luz!.position.y).toBeCloseTo(3.1, 9);
    expect(luz!.position.z).toBeCloseTo(2.7, 9);
    expect(luz!.direction!.x).toBeCloseTo(0, 9);
    expect(luz!.direction!.y).toBeCloseTo(1, 9);
    expect(luz!.direction!.z).toBeCloseTo(0, 9);
  });

  it('espelhar inverte o X local na posição e na direção', () => {
    const [luz] = luzesDaCena(
      projeto(spot({ posicaoLocalMm: { x: 100, y: 0, z: 0 }, direcaoLocal: { x: 1, y: 0, z: 0 } }), [
        componente({ mirrored: true }),
      ]),
    );
    expect(luz!.position.x).toBeCloseTo(1.9, 9);
    expect(luz!.position.y).toBeCloseTo(3, 9);
    expect(luz!.position.z).toBeCloseTo(2.7, 9);
    expect(luz!.direction!.x).toBeCloseTo(-1, 9);
    expect(luz!.direction!.y).toBeCloseTo(0, 9);
    expect(luz!.direction!.z).toBeCloseTo(0, 9);
  });

  it('fluxo 0 lm não gera luz (e não é erro de contrato)', () => {
    const avisos: AvisoDeLuz[] = [];
    expect(luzesDaCena(projeto(spot({ fluxoLm: 0 })), undefined, (a) => avisos.push(a))).toEqual([]);
    expect(avisos).toEqual([]);
  });

  it('valores da instância (fluxo e sombra) vencem os da família', () => {
    const [luz] = luzesDaCena(
      projeto(spot(), [componente({ values: { 'luz.fluxoLm': 500, 'luz.sombra': false } })]),
    );
    expect(luz!.intensity).toBeCloseTo(2335.419, 3); // metade de 4670,8379
    expect(luz!.castShadow).toBe(false);
  });

  it('luz desligada na instância não entra na cena e o dimmer de 0,5 entrega metade dos cd', () => {
    expect(luzesDaCena(projeto(spot(), [componente({ lightOn: false })]))).toEqual([]);
    const [meia] = luzesDaCena(projeto(spot(), [componente({ lightDimmer: 0.5 })]));
    expect(meia!.intensity).toBeCloseTo(2335.419, 3); // 4670,8379 / 2
  });
});

describe('luzesDaCena — visibilidade da vista (A5)', () => {
  it('luminária oculta por id, categoria desligada ou nível fora da vista não exporta luz', () => {
    expect(luzesDaCena(projeto(), { ocultos: new Set(['c1']) })).toEqual([]);
    expect(luzesDaCena(projeto(), { categoriasOcultas: new Set(['component']) })).toEqual([]);
    expect(luzesDaCena(projeto(), { niveisVisiveis: new Set(['lv_1']) })).toEqual([]);
    expect(luzesDaCena(projeto(), { niveisVisiveis: new Set(['lv_0']) })).toHaveLength(1);
  });
});

describe('luzesDaCena — contrato 1.3 e aviso', () => {
  it('luz recusada pelo validateSceneLight é descartada com aviso estruturado uma vez por sessão', () => {
    const avisos: AvisoDeLuz[] = [];
    // A família aceita cone externo até 180°, mas o contrato 1.3 só aceita 0…90° no spot.
    const invalido = projeto(spot({ conesGraus: { interno: 60, externo: 120 } }));
    expect(luzesDaCena(invalido, undefined, (a) => avisos.push(a))).toEqual([]);
    expect(luzesDaCena(invalido, undefined, (a) => avisos.push(a))).toEqual([]);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ codigo: 'luz_invalida', lightId: 'luz:c1', campo: 'lights.outerConeDeg' });
  });

  it('aviso com defeito nunca lança e a cena segue', () => {
    const invalido = projeto(spot({ conesGraus: { interno: 60, externo: 120 } }));
    expect(() => luzesDaCena(invalido, undefined, () => { throw new Error('coletor quebrado'); })).not.toThrow();
    expect(luzesDaCena(invalido, undefined, () => { throw new Error('coletor quebrado'); })).toEqual([]);
  });
});

describe('luzesDaCena — delta', () => {
  const luzesDe = (p: Project): SceneLight[] => luzesDaCena(p);

  it('mover a luminária gera só light.update dela', () => {
    const antes = luzesDe(projeto());
    const depois = luzesDe(projeto(spot(), [componente({ x: 5 })]));
    const ops = diffLuzes(antes, depois);
    expect(ops).toHaveLength(1);
    expect(ops[0]!.op).toBe('light.update');
    expect((ops[0] as { light: SceneLight }).light.id).toBe('luz:c1');
    expect((ops[0] as { light: SceneLight }).light.position).toEqual({ x: 5, y: 3, z: 2.7 });
  });

  it('apagar a luminária gera light.remove do id', () => {
    expect(diffLuzes(luzesDe(projeto()), [])).toEqual([{ op: 'light.remove', id: 'luz:c1' }]);
  });

  it('copiar a luminária gera só light.add da cópia', () => {
    const antes = luzesDe(projeto());
    const depois = luzesDe(projeto(spot(), [componente(), componente({ id: 'c2', x: 6 })]));
    expect(diffLuzes(antes, depois)).toEqual([
      { op: 'light.add', light: { ...depois[1]! } },
    ]);
    expect(depois[1]!.id).toBe('luz:c2');
  });

  it('editar a Fotometria de uma instância não toca nas outras', () => {
    const antes = luzesDe(projeto(spot(), [componente(), componente({ id: 'c2', x: 6 })]));
    const depois = luzesDe(
      projeto(spot(), [componente({ values: { 'luz.fluxoLm': 500 } }), componente({ id: 'c2', x: 6 })]),
    );
    const ops = diffLuzes(antes, depois);
    expect(ops.map((o) => o.op)).toEqual(['light.update']);
    expect((ops[0] as { light: SceneLight }).light.id).toBe('luz:c1');
  });

  it('sem mudança não gera operação; diffCenaComLuzes compõe com o diff genérico', () => {
    const conteudo = buildSceneContent(projeto(), null);
    expect(diffLuzes(conteudo.lights, conteudo.lights)).toEqual([]);
    expect(diffCenaComLuzes(conteudo, conteudo)).toEqual([]);
    const movido = buildSceneContent(projeto(spot(), [componente({ x: 5 })]), null);
    expect(diffCenaComLuzes(conteudo, movido).map((o) => o.op)).toEqual(['light.update']);
  });

  it('id estável: luz:<componentId> e o sufixo reservado para o segundo emissor', () => {
    expect(idDaLuz('sala/1')).toBe('luz:sala/1');
    expect(idDaLuz('sala/1', 1)).toBe('luz:sala/1:1');
  });
});

/** Snapshot mínimo para o canal de cena (sem geometria/materiais: a luz é o assunto). */
function snapshot(lights: SceneLight[], revision: number): SceneSnapshot {
  return {
    projectId: 'p',
    projectName: 'Luzes',
    revision,
    units: { length: 'm', angle: 'rad' },
    axes: { up: 'z', handedness: 'right', east: 'x', north: 'y' },
    contract: 'render-scene/1.3',
    sceneHash: { algo: 'sha256', value: '0'.repeat(64) },
    entities: [],
    materials: [],
    textures: [],
    lights,
    camera: cameraInicial(null),
    overrides: {},
  };
}

describe('delta no canal de cena do render', () => {
  it('mover a luminária manda scene.delta com só light.update; mudar a geometria vai como delta de entidade; salto de revisão volta ao snapshot', () => {
    const enviados: Array<Record<string, unknown>> = [];
    const canal = new CanalCena({
      estado: () => 'preview',
      enviar: (mensagem) => enviados.push(mensagem),
      notificar: () => undefined,
    });
    canal.substituir(snapshot(luzesDaCena(projeto()), 1));
    // A preparação da sessão publica o snapshot-base (o canal só diffa contra o que foi ao fio).
    canal.enviarSnapshot();
    expect(enviados.map((m) => m['t'])).toEqual(['scene.snapshot']);
    enviados.length = 0;

    const movido = luzesDaCena(projeto(spot(), [componente({ x: 5 })]));
    canal.definir(snapshot(movido, 2));
    expect(enviados.map((m) => m['t'])).toEqual(['scene.delta']);
    const delta = enviados[0]!['delta'] as { baseRevision: number; revision: number; ops: Array<{ op: string; light?: SceneLight }> };
    expect(delta.baseRevision).toBe(1);
    expect(delta.revision).toBe(2);
    expect(delta.ops.map((o) => o.op)).toEqual(['light.update']);
    expect(delta.ops[0]!.light!.position).toEqual({ x: 5, y: 3, z: 2.7 });

    const comParede = snapshot(movido, 3);
    comParede.entities = [
      { id: 'w1', kind: 'wall', transform: [...IDENTITY_MATRIX], mesh: null, visible: true },
    ];
    canal.definir(comParede);
    // Envio incremental: a geometria nova também vai como delta (entity.add), nunca como snapshot inteiro.
    expect(enviados.map((m) => m['t'])).toEqual(['scene.delta', 'scene.delta']);
    const deltaParede = enviados[1]!['delta'] as { ops: Array<{ op: string }> };
    expect(deltaParede.ops.map((o) => o.op)).toEqual(['entity.add']);

    // Salto da revisão local: o fio continua numerado pelo que o render aplicou (base 3 → 4), sem snapshot inteiro.
    canal.definir(snapshot(movido, 9));
    expect(enviados.map((m) => m['t'])).toEqual(['scene.delta', 'scene.delta', 'scene.delta']);
    const salto = enviados[2]!['delta'] as { baseRevision: number; revision: number };
    expect([salto.baseRevision, salto.revision]).toEqual([3, 4]);
  });
});

describe('exportação sem luminária e snapshot', () => {
  it('projeto sem luminária mantém a saída sem o campo lights (ouro inalterado)', () => {
    const vazio = createEmptyProject('sem-luz');
    expect('lights' in buildSceneContent(vazio, null)).toBe(false);
    expect('lights' in montarCenaDoProjeto(vazio, { camera: cameraInicial(null), revision: 1 })).toBe(false);
  });

  it('a cena do render sai com SceneSnapshot.lights preenchido', () => {
    const cena = montarCenaDoProjeto(projeto(), { camera: cameraInicial(null), revision: 1 });
    expect(cena.lights).toHaveLength(1);
    expect(cena.lights![0]!.id).toBe('luz:c1');
    expect(cena.lights![0]!.unit).toBe('cd');
    expect(cena.lights![0]!.intensity).toBeCloseTo(4670.8379, 3);
  });
});
