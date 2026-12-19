import { describe, expect, it } from 'vitest';
import { definicaoMaterialUnico } from '../catalogoMateriaisUnico.ts';
import { CATALOGO_PADRAO } from './catalogo.ts';
import { FAMILIA_ARMARIO } from './exemplos.ts';
import { MAPA_ACABAMENTOS, resolverMaterialVisualPeca } from './acabamentos.ts';
import { BIBLIOTECA_BASE, GERADORES_MOVEIS, familiaDaBiblioteca } from './biblioteca/index.ts';
import { resolverMaterialVisualCorpo } from './materiaisInstalacoes.ts';
import type { Familia, Peca } from './tipos.ts';

/*
 * Ficha de texturas e materiais dos móveis (0.2.9): os modelos (Armário, Cozinha, Guarda-roupa, Cama, Sofá, Cadeira,
 * Mesa etc.) usam materiais da biblioteca única — nenhum id inventado — em vez de cor lisa.
 */

const CATEGORIAS_MOVEIS = new Set(['marcenaria', 'mobiliario', 'decoracao']);
const MODELOS: readonly Familia[] = [
  FAMILIA_ARMARIO,
  ...BIBLIOTECA_BASE.filter((f) => CATEGORIAS_MOVEIS.has(f.categoria)),
  ...GERADORES_MOVEIS,
];
const CHAPAS = new Set(CATALOGO_PADRAO.chapas.map((c) => c.id));

function conferirMaterial(f: Familia, id: string | undefined, contexto: string): void {
  if (id === undefined) return;
  const parametro = f.parametros.find((p) => p.id === id);
  if (parametro !== undefined) {
    if (parametro.tipo === 'chapa') {
      expect(CHAPAS.has(String(parametro.padrao)), `${contexto}: chapa ${String(parametro.padrao)}`).toBe(true);
      return;
    }
    if (parametro.tipo === 'material') {
      expect(definicaoMaterialUnico(String(parametro.padrao)), `${contexto}: material padrão de ${id}`).toBeDefined();
      return;
    }
    return;
  }
  expect(definicaoMaterialUnico(id), `${contexto}: material inexistente ${id}`).toBeDefined();
}

describe('padrão dos modelos usa materiais da biblioteca única', () => {
  it('todos os ids de peça, face e corpo dos modelos de móveis são da biblioteca, de parâmetro de chapa/material ou do catálogo de chapas', () => {
    for (const f of MODELOS) {
      for (const p of f.parametros) {
        if (p.tipo === 'material') expect(definicaoMaterialUnico(String(p.padrao)), `${f.id}.${p.id}: ${String(p.padrao)}`).toBeDefined();
        if (p.tipo === 'chapa') expect(CHAPAS.has(String(p.padrao)), `${f.id}.${p.id}: chapa ${String(p.padrao)}`).toBe(true);
      }
      for (const p of f.pecas) {
        conferirMaterial(f, p.material, `${f.id}/${p.id}`);
        for (const face of Object.values(p.faces ?? {})) conferirMaterial(f, face?.material, `${f.id}/${p.id}/face`);
        const visual = resolverMaterialVisualPeca({ values: {} }, p.papel, p.material ?? undefined);
        expect(MAPA_ACABAMENTOS[visual] ?? definicaoMaterialUnico(visual), `${f.id}/${p.id}: visual ${visual}`).toBeDefined();
      }
      for (const c of f.corpos ?? []) {
        conferirMaterial(f, c.material, `${f.id}/${c.id}`);
        const visual = resolverMaterialVisualCorpo(c.material, {}, (id) => MAPA_ACABAMENTOS[id] !== undefined || definicaoMaterialUnico(id) !== undefined);
        expect(definicaoMaterialUnico(visual), `${f.id}/${c.id}: visual ${visual}`).toBeDefined();
      }
    }
  });

  it('armário, sofá, cadeira e mesa usam madeira, laca, tecido e metal do catálogo (não cor lisa)', () => {
    const armario = MODELOS.find((f) => f.id === FAMILIA_ARMARIO.id)!;
    const lat = armario.pecas.find((p) => p.id === 'latE')!;
    const porta = armario.pecas.find((p) => p.id === 'porta')!;
    const tampo = armario.pecas.find((p) => p.id === 'tampo')!;
    expect(resolverMaterialVisualPeca({ values: {} }, lat.papel, lat.material)).toBe('comp_corpo');
    expect(resolverMaterialVisualPeca({ values: {} }, porta.papel, porta.material)).toBe('comp_porta');
    expect(resolverMaterialVisualPeca({ values: {} }, tampo.papel, tampo.material)).toBe('comp_tampo');
    expect(definicaoMaterialUnico('comp_corpo')?.categoria).toBe('wood');
    expect(definicaoMaterialUnico('comp_porta')?.categoria).toBe('paint');
    expect(definicaoMaterialUnico('comp_tampo')?.categoria).toBe('stone');

    const sofa = familiaDaBiblioteca('fam_gerador_sofa')!;
    expect(sofa.parametros.find((p) => p.id === 'acab')?.padrao).toBe('comp_tecido_la');
    expect(sofa.parametros.find((p) => p.id === 'acabAlmofada')?.padrao).toBe('comp_tecido_camurca');
    expect(MAPA_ACABAMENTOS.comp_tecido_la?.grupo).toBe('tecido');

    const cadeira = familiaDaBiblioteca('fam_gerador_cadeira')!;
    expect(cadeira.parametros.find((p) => p.id === 'acab')?.padrao).toBe('comp_tecido_chenille');
    expect(cadeira.parametros.find((p) => p.id === 'acabPes')?.padrao).toBe('comp_carvalho');

    const mesa = familiaDaBiblioteca('fam_gerador_mesa')!;
    expect(mesa.parametros.find((p) => p.id === 'acab')?.padrao).toBe('comp_carvalho');
    expect(mesa.parametros.find((p) => p.id === 'acabPes')?.padrao).toBe('comp_nogueira');
    expect(mesa.parametros.find((p) => p.id === 'acabMetal')?.padrao).toBe('comp_aco_preto_fosco');
    expect(MAPA_ACABAMENTOS.comp_aco_preto_fosco?.grupo).toBe('metal');
    expect(MAPA_ACABAMENTOS.comp_carvalho?.grupo).toBe('madeira');

    const mesaSimples = familiaDaBiblioteca('fam_mesa')!;
    expect(mesaSimples.pecas.every((p: Peca) => p.material !== 'madeira_macica')).toBe(true);
    expect(mesaSimples.parametros.find((p) => p.id === 'materialPe')?.padrao).toBe('comp_carvalho');
  });
});
