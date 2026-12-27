/**
 * Exportador do banco de prova da prévia (ficha W38): o caminho da view Render sobre um projeto
 * de fixture (parede + piso + um componente).
 *
 * Os números são literais: a fixture monta exatamente uma parede, um piso e um componente da
 * biblioteca; o resumo conta as entidades da cena exportada, os materiais resolvidos, as luzes
 * (nenhuma) e os triângulos das malhas inline.
 */

import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FAMILIA_ARMARIO,
  applyCommand,
  createEmptyProject,
  makeFloor,
  makeWall,
  type Component,
  type Project,
} from '@hestia/model';
import {
  ARQUIVOS_EXPORTADOS,
  exportarCenaDoProjeto,
  exportarProjetoDoTexto,
  gravarExportacao,
} from './exportarCenaProjeto.ts';

const COMPONENTE: Component = {
  id: 'c1',
  kind: 'component',
  familyId: FAMILIA_ARMARIO.id,
  typeId: 'A80',
  levelId: 'lv_0',
  order: 1,
  x: 1,
  y: 1,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: 'c1',
};

/** Parede de 4 m + piso de 2 × 2 m + um armário da biblioteca. */
function projetoDaFixture(): Project {
  const p = createEmptyProject('banco-de-prova');
  applyCommand(p, { type: 'upsertFamily', family: structuredClone(FAMILIA_ARMARIO) });
  p.elements.w1 = {
    ...makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }),
    order: 1,
  };
  p.elements.f1 = {
    ...makeFloor({
      id: 'f1',
      typeId: 'ft_ceram',
      levelId: 'lv_0',
      boundary: [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }],
    }),
    order: 2,
  };
  p.elements.c1 = COMPONENTE;
  return p;
}

describe('exportarCenaDoProjeto', () => {
  it('parede + piso + componente saem com as contagens literais e o contrato do fio', () => {
    const e = exportarCenaDoProjeto(projetoDaFixture(), { revision: 7 });
    expect(e.resumo.entidades).toBe(3);
    expect(e.resumo.luzes).toBe(0);
    expect(e.resumo.materiais).toBe(80); // catálogo padrão (inclui a água da piscina, mat_agua, o asfalto e o piso de passeio) + pacote PBR 1K CC0 (móveis, esquadrias e fachadas)
    expect(e.resumo.triangulos).toBe(240); // a parede tem malha (antes saía vazia: níveis vinham do editor, não do projeto)
    expect(e.resumo.bytes).toBeGreaterThan(0);
    expect(e.cena.revision).toBe(7);
    expect(e.cena.contract).toBe('render-scene/1.2');
    expect(e.cena.entities.map((x) => x.id)).toEqual(['c1', 'f1', 'w1']);
    expect(e.settings.version).toBe(1);
    expect(e.settings.quality.preview).toBe('balanced');
    expect(e.settings.quality.maxFps).toBe(60);
    expect(e.camera.projection).toBe('perspective');
    expect(e.camera.up).toEqual({ x: 0, y: 0, z: 1 });
    expect(e.camera.far).toBe(1000);
  });

  it('duas exportações do mesmo projeto são idênticas (determinismo)', () => {
    const p = projetoDaFixture();
    const primeira = JSON.stringify(exportarCenaDoProjeto(p).cena);
    const segunda = JSON.stringify(exportarCenaDoProjeto(p).cena);
    expect(segunda).toBe(primeira);
  });

  it('a vista salva do projeto vence o enquadramento de abertura', () => {
    const p = projetoDaFixture();
    const pose = {
      projection: 'perspective' as const,
      target: { x: 3, y: 4, z: 1 },
      position: { x: 9, y: 9, z: 5 },
      up: { x: 0, y: 0, z: 1 },
      fovY: 0.7,
      orthoHeight: 0,
      near: 0.05,
      far: 500,
    };
    applyCommand(p, { type: 'setRender', patch: { views: [{ slot: 2, camera: pose }] } });
    const e = exportarCenaDoProjeto(p);
    expect(e.camera).toEqual(pose);
    expect(e.cena.camera).toEqual(pose);
  });

  it('o texto do projeto passa pelo mesmo carregamento do app (migrateProject)', () => {
    const p = projetoDaFixture();
    const e = exportarProjetoDoTexto(JSON.stringify(p));
    expect(e.resumo.entidades).toBe(3);
    expect(e.cena.projectName).toBe('banco-de-prova');
  });

  it('grava cena/settings/camera/resumo prontos para o banco de prova', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'hestia-exportar-'));
    const e = exportarCenaDoProjeto(projetoDaFixture());
    const escritos = await gravarExportacao(pasta, e);
    expect(escritos).toHaveLength(4);
    expect(ARQUIVOS_EXPORTADOS).toEqual(['cena.json', 'settings.json', 'camera.json', 'resumo.json']);
    const cena = JSON.parse(readFileSync(join(pasta, 'cena.json'), 'utf8')) as Record<string, unknown>;
    const settings = JSON.parse(readFileSync(join(pasta, 'settings.json'), 'utf8')) as Record<string, unknown>;
    const camera = JSON.parse(readFileSync(join(pasta, 'camera.json'), 'utf8')) as Record<string, unknown>;
    const resumo = JSON.parse(readFileSync(join(pasta, 'resumo.json'), 'utf8')) as Record<string, unknown>;
    expect(cena.t).toBe('scene.snapshot');
    expect((cena.snapshot as Record<string, unknown>).entities).toHaveLength(3);
    expect(settings.t).toBe('render.settings.set');
    expect(settings.settingsRev).toBe(1);
    expect(camera.t).toBe('camera.update');
    expect(camera.origin).toBe('hestia');
    expect(resumo.entidades).toBe(3);
  });
});
