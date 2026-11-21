import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrateProject, type Project } from '@hestia/model';
import { portableRenderOf } from './ifcHestia.ts';
import { exportIfc } from './ifcExport.ts';
import type { IfcGeometry } from './ifcTypes.ts';
import { importIfc } from '../ifcImport/index.ts';

const fixture = (path: string): unknown => JSON.parse(readFileSync(new URL(`../../../../tests/render/contract/${path}`, import.meta.url), 'utf8'));

const GEO: IfcGeometry = { walls: [], openings: [], floors: [], slabs: [], roofs: [], stairs: [] };

const fullProject = (): Project => migrateProject(fixture('fixtures/project.render.full.json'));
const legacyProject = (): Project => migrateProject(fixture('fixtures/project.render.legacy-v30.json'));

describe('IFC — RenderJSON portátil no Pset_Hestia_Project (T-V1-057/T-R16)', () => {
  it('exporta o subconjunto portátil sem output.dir', () => {
    const p = fullProject();
    const text = exportIfc(p, GEO);
    expect(text).toContain('RenderJSON');
    const hestiaLine = text
      .split('\n')
      .find((line) => line.includes('IFCPROPERTYSINGLEVALUE') && line.includes("'RenderJSON'"));
    expect(hestiaLine).toBeDefined();
    // O texto STEP escapa as aspas do JSON; o caminho de máquina não pode aparecer.
    expect(text).not.toContain('/home/user/proj/Renderizacoes');
    expect(text).toContain('casa_20261121_3840x2160');
  });

  it('sanitiza caminhos absolutos no subconjunto portátil: basename, basenamePattern e skybox.file (M2)', () => {
    const p = fullProject();
    p.render!.output.basename = '/etc/passwd';
    p.render!.output.basenamePattern = 'C:\\Users\\u\\<projeto>_<data>';
    p.render!.atmosphere.sky.skybox.file = '/etc/segredo.hdr';
    const portable = portableRenderOf(p.render!);
    expect(portable.output.basename).toBeUndefined();
    expect(portable.output.basenamePattern).toBeUndefined();
    expect(portable.output.dir).toBeUndefined();
    expect(portable.atmosphere.sky.skybox.file).toBeNull();
    // O caminho relativo válido do fixture continua viajando.
    expect(portableRenderOf(fullProject().render!).atmosphere.sky.skybox.file).toBe('hdri/praca.hdr');
    const text = exportIfc(p, GEO);
    expect(text).not.toContain('passwd');
    expect(text).not.toContain('<projeto>');
    expect(text).not.toContain('segredo.hdr');
    const imported = importIfc(text, undefined, undefined, 'pt').project;
    expect(imported.render!.output.basename).toBeUndefined();
    expect(imported.render!.output.basenamePattern).toBeUndefined();
    expect(imported.render!.output.dir).toBeUndefined();
    expect(imported.render!.atmosphere.sky.skybox.file).toBeNull();
  });

  it('import devolve o subconjunto e nunca restaura output.dir', () => {
    const p = fullProject();
    const text = exportIfc(p, GEO);
    const imported = importIfc(text, undefined, undefined, 'pt').project;
    expect(imported.render).toBeDefined();
    const esperado = fixture('fixtures/project.render.ifc.json');
    expect(imported.render).toEqual(esperado);
    expect(imported.render).toEqual(portableRenderOf(p.render!));
    expect(imported.render!.output.dir).toBeUndefined();
    // Desconhecidos continuam viajando no pset privado.
    expect((imported.render as unknown as Record<string, unknown>).futureBlock).toEqual({ foo: 1 });
    expect(((imported.render!.atmosphere as unknown as Record<string, unknown>).futureAtmosphereField)).toBe(123);
  });

  it('IFC de projeto sem render não inventa o bloco', () => {
    const p = legacyProject();
    const text = exportIfc(p, GEO);
    expect(text).not.toContain('RenderJSON');
    const imported = importIfc(text, undefined, undefined, 'pt').project;
    expect(imported.render).toBeUndefined();
  });

  it('RenderJSON de versão futura é preservado cru (leitura tolerante também no IFC)', () => {
    const p = fullProject();
    p.render = { ...p.render!, version: 2 as unknown as 1 };
    const text = exportIfc(p, GEO);
    const imported = importIfc(text, undefined, undefined, 'pt').project;
    expect(imported.render!.version).toBe(2);
  });
});
