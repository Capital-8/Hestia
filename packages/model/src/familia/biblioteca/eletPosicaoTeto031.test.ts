import { describe, expect, it } from 'vitest';
import { createEmptyProject } from '../../defaults.ts';
import { materialDoCatalogoUnico } from '../../catalogoMateriaisUnico.ts';
import { migrateProject } from '../../migrate.ts';
import { FAMILIAS_ORIGEM_CENTRO } from '../../origemCentro.ts';
import { tentar, type Env } from '../expressao.ts';
import type { Component } from '../../types.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Ficha elet-posicao-teto (0.3.1): ponto de inserção no centro das peças elétricas de forro/teto, soquete nas luminárias que
 * aceitam lâmpada, difusor opalino fechando o plafon redondo e leitura de projeto antigo sem deslocar posição salva.
 * Números e ids são literais; nenhum valor de referência é calculado pelo código testado.
 */

function ambiente(f: Familia, tipoId?: string): Env {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao)) ?? f.tipos[0];
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  for (let r = 0; r <= f.parametros.length; r++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const x = tentar(p.formula, env);
      if (x.ok) env[p.id] = x.valor;
    }
  }
  return env;
}

function num(src: string, env: Env): number {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${src}`);
  return r.valor;
}

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

describe('elet-posicao-teto: origem no centro e soquete', () => {
  it('as peças de forro/teto listadas têm origem no centro; a lâmpada avulsa continua no centro', () => {
    const esperadas = [
      'fam_luz_plafon',
      'fam_luminaria_plafon_redondo',
      'fam_luminaria_plafon_quadrado',
      'fam_luminaria_painel_led_redondo',
      'fam_luminaria_painel_led_quadrado',
      'fam_luminaria_painel_led_retangular',
      'fam_luminaria_forro_modular',
      'fam_caixa_octogonal',
      'fam_caixa_luminaria',
      'fam_luminaria_ponto_luz_teto',
    ];
    expect([...FAMILIAS_ORIGEM_CENTRO].sort()).toEqual([...esperadas].sort());
    for (const id of esperadas) expect(familia(id).origem, id).toBe('centro');
    expect(familia('fam_lampada').origem).toBe('centro');
    for (const id of ['fam_luminaria_spot_embutido', 'fam_luminaria_linear', 'fam_caixa_4x2']) {
      expect(familia(id).origem, id).toBe('canto');
    }
  });

  it('luminárias que aceitam lâmpada expõem soquete de entrada com posição, direção e diâmetro válidos', () => {
    const hospedeiras = [
      'fam_luz_plafon',
      'fam_luminaria_plafon_redondo',
      'fam_luminaria_plafon_quadrado',
      'fam_luminaria_spot_embutido',
      'fam_luminaria_spot_sobrepor',
      'fam_luminaria_spot_trilho',
      'fam_luminaria_pendente',
      'fam_luminaria_arandela',
      'fam_luminaria_linear',
      'fam_luminaria_calha_t8',
      'fam_luminaria_forro_modular',
    ];
    for (const id of hospedeiras) {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro'), id).toEqual([]);
      const soquete = (f.ligacoes ?? []).find((l) => l.id === 'soquete');
      expect(soquete, `${id}.soquete`).toBeDefined();
      expect(soquete!.nome, id).toBe('Soquete');
      expect(soquete!.fluxo, id).toBe('entrada');
      expect(soquete!.sistema, id).toBe('Soquete');
      expect(soquete!.secao, id).toBe('redonda');
      const env = ambiente(f);
      const pos = soquete!.posicao.map((s) => num(s, env));
      const dir = soquete!.direcao.map((s) => num(s, env));
      expect(pos.every(Number.isFinite), `${id}.soquete.posicao`).toBe(true);
      expect(Math.hypot(dir[0]!, dir[1]!, dir[2]!), `${id}.soquete.direcao`).toBeCloseTo(1, 9);
      expect(num(soquete!.diametro ?? '0', env), `${id}.soquete.diametro`).toBeGreaterThan(0);
    }
    // A lâmpada avulsa mantém a ligação correspondente na base.
    const lampada = familia('fam_lampada');
    const lig = (lampada.ligacoes ?? []).find((l) => l.id === 'soquete');
    expect(lig?.fluxo).toBe('entrada');
    expect(lig?.sistema).toBe('Soquete');
    for (const tipo of lampada.tipos) {
      const env = ambiente(lampada, tipo.id);
      expect(num(lig?.diametro ?? '0', env), tipo.id).toBeGreaterThan(0);
    }
  });

  it('plafon redondo: o difusor opalino fecha a face inferior com material opaco aceso (sem disco preto)', () => {
    const f = familia('fam_luz_plafon');
    const difusor = f.pecas.find((p) => p.id === 'difusor');
    expect(difusor?.material).toBe('comp_difusor_branco');
    const material = materialDoCatalogoUnico('comp_difusor_branco');
    expect(material?.opacity).toBe(1);
    expect(material?.aparencia?.emissivo?.forca).toBeGreaterThan(0);
    expect(difusor?.origem[2]).toBe('0');
    const base = f.pecas.find((p) => p.id === 'base');
    expect(base?.origem[2]).toBe('A - 10');
  });

  it('projeto antigo: migrar para origem no centro não desloca a posição salva dos componentes', () => {
    const ids = ['fam_luz_plafon', 'fam_luminaria_painel_led_redondo', 'fam_caixa_octogonal'];
    const velho = createEmptyProject('antigo-origem-canto');
    velho.componentFamilies = Object.fromEntries(
      ids.map((id) => [id, { ...structuredClone(familia(id)), origem: 'canto' as const }]),
    );
    const componentes: Component[] = [
      { id: 'c1', kind: 'component', familyId: ids[0]!, typeId: null, levelId: 'lv_0', order: 1, x: 1.5, y: 3, z: 2.4775, rotation: 0, mirrored: false, mark: '' },
      { id: 'c2', kind: 'component', familyId: ids[1]!, typeId: 'dn20', levelId: 'lv_0', order: 2, x: 2.5, y: 3, z: 0.0575, rotation: 0, mirrored: false, mark: '' },
      { id: 'c3', kind: 'component', familyId: ids[2]!, typeId: 'dn20', levelId: 'lv_0', order: 3, x: 1.5, y: 1.5, z: 2.5575, rotation: 0, mirrored: true, mark: '' },
    ];
    for (const c of componentes) velho.elements[c.id] = c;
    const migrado = migrateProject(JSON.parse(JSON.stringify(velho)));
    for (const id of ids) expect(migrado.componentFamilies?.[id]?.origem, id).toBe('centro');
    for (const antes of componentes) {
      const depois = migrado.elements[antes.id] as Component;
      expect(depois.x, antes.id).toBe(antes.x);
      expect(depois.y, antes.id).toBe(antes.y);
      expect(depois.z, antes.id).toBe(antes.z);
      expect(depois.rotation, antes.id).toBe(antes.rotation);
      expect(depois.mirrored, antes.id).toBe(antes.mirrored);
    }
  });
});
