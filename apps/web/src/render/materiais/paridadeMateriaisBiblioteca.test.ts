/**
 * Teste obrigatório do Bloco 3: verifica que TODOS os materiais da biblioteca (materiais do projeto
 * + `MATERIAIS_DE_COMPONENTE`) obedecem às mesmas regras canônicas de `@hestia/model` em:
 *   1. `glossDoContratoCanonico` / `rugosidadeDoContratoCanonica` / `metalDoMaterial`
 *   2. `resolverMaterial` (`apps/web/src/plugins/resolverMaterial.ts`)
 *   3. `converterMaterialParaScene` (`apps/web/src/render/materiais/paraSceneMaterial.ts`)
 *   4. `parametrosMaterial` (`apps/web/src/ui/dialogs/materials/sceneMaterial.ts`)
 *   5. Fórmula exata do `MaterialGpu::from_material` em Rust (`roughness = max(1 - gloss, 0.045)`).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  definicoesPorFonte,
  glossDoContratoCanonico,
  metalDoMaterial,
  migrateProject,
  rugosidadeDoContratoCanonica,
  type Material,
} from '@hestia/model';
import { APARENCIA_VIDRO, MATERIAIS_DE_COMPONENTE } from '@hestia/render';
import { resolverMaterial, type ContextoMaterial } from '../../plugins/resolverMaterial.ts';
import { parametrosMaterial } from '../../ui/dialogs/materials/sceneMaterial.ts';
import { converterMaterialParaScene } from './paraSceneMaterial.ts';

const RAIZ = resolve(__dirname, '../../../../..');
const ROUGHNESS_FLOOR = 0.045;

describe('paridade de materiais da biblioteca (Bloco 3)', () => {
  it('todos os materiais de casa-vitrine e MATERIAIS_DE_COMPONENTE batem com as regras canônicas e com MaterialGpu', () => {
    const projeto = migrateProject(
      JSON.parse(readFileSync(resolve(RAIZ, 'modelos/casa-vitrine.hestia.json'), 'utf8')) as never,
    );
    const ctx: ContextoMaterial = {
      materiais: projeto.materials,
      componentes: MATERIAIS_DE_COMPONENTE,
      vidro: APARENCIA_VIDRO,
      assets: {},
      catalogo: null,
      base: '',
      procedurais: false,
    };

    const todos: Array<{ origem: 'projeto' | 'componente'; mat: Material }> = [
      ...Object.values(projeto.materials).map((mat) => ({ origem: 'projeto' as const, mat })),
      ...Object.values(MATERIAIS_DE_COMPONENTE).map((mat) => ({ origem: 'componente' as const, mat })),
    ];
    expect(todos.length).toBeGreaterThan(50);

    for (const { origem, mat } of todos) {
      const glossEsp = glossDoContratoCanonico(mat.gloss, mat.aparencia?.rugosidade);
      const roughEsp = rugosidadeDoContratoCanonica(mat.gloss, mat.aparencia?.rugosidade);
      const metalEsp = metalDoMaterial(mat);
      const roughGpu = Math.max(1 - glossEsp, ROUGHNESS_FLOOR);

      // 1) Resolvedor único
      const r = resolverMaterial(ctx, { tipo: origem, materialId: mat.id });
      expect(r, `${origem}:${mat.id}`).not.toBeNull();
      expect(r!.scene.gloss, `${origem}:${mat.id} gloss`).toBeCloseTo(glossEsp, 4);
      expect(r!.scene.metalness ?? 0, `${origem}:${mat.id} metalness`).toBeCloseTo(metalEsp, 4);
      expect(r!.scene.opacity, `${origem}:${mat.id} opacity`).toBeCloseTo(mat.opacity, 4);
      if (mat.opacity < 1) expect(r!.scene.alphaMode, `${origem}:${mat.id} alphaMode`).toBe('blend');
      // Equivalência exata com MaterialGpu::from_material
      expect(Math.max(1 - r!.scene.gloss, ROUGHNESS_FLOOR)).toBeCloseTo(roughGpu, 4);

      // 2) Prévia de miniatura (`sceneMaterial.ts`)
      const thumb = parametrosMaterial(mat);
      expect(thumb.roughness, `${origem}:${mat.id} thumb roughness`).toBeCloseTo(roughEsp, 4);
      expect(thumb.metalness, `${origem}:${mat.id} thumb metalness`).toBeCloseTo(metalEsp, 4);
      expect(thumb.transparent, `${origem}:${mat.id} thumb transparent`).toBe(mat.opacity < 0.999);

      // 3) Caminho rápido de edição (`paraSceneMaterial.ts`) só para materiais de projeto
      if (origem === 'projeto') {
        const bundle = converterMaterialParaScene(projeto, mat, { desktop: false });
        expect(bundle, `${origem}:${mat.id} bundle`).not.toBeNull();
        expect(bundle!.material.opacity, `${origem}:${mat.id} bundle opacity`).toBeCloseTo(mat.opacity, 4);
        if (!mat.aparencia?.rugosidadeInverter && mat.aparencia?.rugosidade === undefined && !mat.aparencia?.espessuraMm) {
          expect(bundle!.material.gloss, `${origem}:${mat.id} bundle gloss`).toBeCloseTo(glossEsp, 4);
          expect(bundle!.material.metalness ?? 0, `${origem}:${mat.id} bundle metalness`).toBeCloseTo(metalEsp, 4);
        }
      }
    }
  });

  it('todos os materiais comp_placa_* constam em MATERIAIS_DE_COMPONENTE com aparência canônica (Bloco 4.3)', () => {
    const placas = definicoesPorFonte('placa');
    expect(placas.length).toBe(7);
    const esperados = [
      ...placas.map((d) => d.id),
      'comp_placa_branca_fosca',
    ];
    for (const id of esperados) {
      const mat = MATERIAIS_DE_COMPONENTE[id];
      expect(mat, `${id} ausente em MATERIAIS_DE_COMPONENTE`).toBeDefined();
      expect(mat!.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(mat!.opacity).toBeGreaterThan(0);
    }
  });
});
