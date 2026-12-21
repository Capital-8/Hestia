import { describe, expect, it } from 'vitest';
import { materialDoCatalogoUnico } from '../../catalogoMateriaisUnico.ts';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { familiaDaBiblioteca } from './index.ts';

/*
 * Ficha elet-soquete3 (0.3.1): a boca do soquete coincide com o plano e o eixo do sub-corpo da lâmpada, o bojo do
 * plafon é translúcido (a lâmpada aparece dentro), o pendente tem soquete visível, o forro modular recebe a T8 deitada
 * dentro do corpo e o topo nunca sobe acima da face superior do forro. Números literais escritos à mão; nada é
 * calculado pelo código testado.
 */

function ambiente(f: Familia, tipoId?: string): Env {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao)) ?? f.tipos[0];
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  for (let rodada = 0; rodada <= f.parametros.length + 2; rodada++) {
    let mudou = false;
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (!r.ok) continue;
      if (env[p.id] !== r.valor) mudou = true;
      env[p.id] = r.valor;
    }
    if (!mudou) break;
  }
  return env;
}

function numero(src: string, env: Env): number {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${src}`);
  return r.valor;
}

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const soquete = (f: Familia, tipoId?: string) => {
  const l = (f.ligacoes ?? []).find((x) => x.id === 'soquete' || x.sistema === 'Soquete');
  if (!l) throw new Error(`${f.id}: sem soquete`);
  const env = ambiente(f, tipoId);
  return {
    pos: l.posicao.map((s) => numero(s, env)),
    dir: l.direcao.map((s) => numero(s, env)),
    diametro: numero(l.diametro ?? '0', env),
    dentro: l.propriedades?.corpoParaDentro === '1',
  };
};

describe('elet-soquete3: materiais e geometria dos soquetes', () => {
  it('bojo translúcido branco existe no catálogo único, com opacidade < 1 e nome nos sete idiomas', () => {
    const m = materialDoCatalogoUnico('comp_bojo_translucido')!;
    expect(m.color).toBe('#f7f7f2');
    expect(m.opacity).toBeCloseTo(0.4, 6);
    expect(m.aparencia?.tipo).toBe('vidro');
    expect(materialDoCatalogoUnico('comp_bojo_translucido', 'en')?.name).toMatch(/Translucent/i);
    expect(materialDoCatalogoUnico('comp_bojo_translucido', 'es')?.name).toMatch(/translúcida/i);
    expect(materialDoCatalogoUnico('comp_bojo_translucido', 'de')?.name).toMatch(/lichtdurchlässig/i);
    expect(materialDoCatalogoUnico('comp_bojo_translucido', 'fr')?.name).toMatch(/translucide/i);
    expect(materialDoCatalogoUnico('comp_bojo_translucido', 'it')?.name).toMatch(/traslucida/i);
    expect(materialDoCatalogoUnico('comp_bojo_translucido', 'pl')?.name).toMatch(/półprzezroczysty/i);
  });

  it('plafons velho e novos usam o bojo translúcido e a lâmpada deitada dentro do volume', () => {
    const antigo = familia('fam_luz_plafon');
    expect(validarFamilia(antigo).filter((p) => p.nivel === 'erro')).toEqual([]);
    const difusor = antigo.pecas.find((p) => p.id === 'difusor')!;
    expect(difusor.material).toBe('comp_difusor_branco');
    expect(difusor.aparencia).toBe('comp_bojo_translucido');
    expect(soquete(antigo)).toMatchObject({ pos: [146, 200, 40], dir: [-1, 0, 0], diametro: 27, dentro: true });

    for (const id of ['fam_luminaria_plafon_redondo', 'fam_luminaria_plafon_quadrado']) {
      const f = familia(id);
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro'), id).toEqual([]);
      expect(f.corpos?.find((c) => c.id === 'corpo')?.material, id).toBe('comp_bojo_translucido');
      expect(soquete(f), id).toMatchObject({ pos: [96, 150, 2550], dir: [-1, 0, 0], diametro: 27, dentro: true });
    }
  });

  it('spots embutido, sobrepor e trilho põem a boca a 1 mm dos pinos do sub-corpo (hInst + A - 1), eixo para baixo', () => {
    expect(soquete(familia('fam_luminaria_spot_embutido'), 'dn20')).toMatchObject({ pos: [45, 45, 2561], dir: [0, 0, 1], diametro: 28, dentro: true });
    expect(soquete(familia('fam_luminaria_spot_sobrepor'), 'dn20')).toMatchObject({ pos: [45, 45, 2561], dir: [0, 0, 1], diametro: 28, dentro: true });
    expect(soquete(familia('fam_luminaria_spot_trilho'), 'dn20')).toMatchObject({ pos: [30, 30, 2589], dir: [0, 0, 1], diametro: 28, dentro: true });
    for (const id of ['fam_luminaria_spot_embutido', 'fam_luminaria_spot_sobrepor', 'fam_luminaria_spot_trilho']) {
      expect(familia(id).corpos?.some((c) => c.id === 'soquete'), id).toBe(true);
    }
  });

  it('arandela e pendente: boca no mesmo plano/eixo do sub-corpo A60 e lâmpada contida; pendente ganha soquete visível', () => {
    expect(soquete(familia('fam_luminaria_arandela'), 'dn20')).toMatchObject({ pos: [60, -50, 1908], dir: [0, 0, -1], diametro: 27, dentro: true });
    const pendente = familia('fam_luminaria_pendente');
    expect(validarFamilia(pendente).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(soquete(pendente, 'dn20')).toMatchObject({ pos: [150, 150, 1811], dir: [0, 0, -1], diametro: 27, dentro: true });
    expect(pendente.corpos?.find((c) => c.id === 'soquete')?.material).toBe('comp_pvc_branco_fosco');
    expect(pendente.corpos?.find((c) => c.id === 'cupula')?.material).toBe('comp_bojo_translucido');
    expect(pendente.corpos?.find((c) => c.id === 'difusor')?.material).toBe('comp_bojo_translucido');
  });

  it('calha T8 mantém bocais G13 nas duas pontas e o forro modular expõe bocal G13 horizontal dentro do corpo', () => {
    const calha = familia('fam_luminaria_calha_t8');
    const soq = (calha.ligacoes ?? []).filter((l) => l.sistema === 'Soquete' || l.id.startsWith('soquete'));
    const env = ambiente(calha, 't8_1x600');
    const pos = soq.map((l) => l.posicao.map((s) => numero(s, env))).filter((_, k) => k < 2);
    expect(pos).toHaveLength(2);
    expect(pos[0]![0]).toBeCloseTo(0, 6);
    expect(pos[0]![1]).toBeCloseTo(60, 6);
    expect(pos[0]![2]).toBeCloseTo(30.1, 6);
    expect(pos[1]![0]).toBeCloseTo(600, 6);
    expect(pos[1]![1]).toBeCloseTo(60, 6);
    expect(pos[1]![2]).toBeCloseTo(30.1, 6);
    const dirs = soq.map((l) => l.direcao.map((s) => numero(s, env))).filter((_, k) => k < 2);
    expect(dirs).toEqual([[-1, 0, 0], [1, 0, 0]]);

    const forro = familia('fam_luminaria_forro_modular');
    const soqForro = soquete(forro, 'mod600');
    expect(soqForro.pos[0]).toBeCloseTo(0, 6);
    expect(soqForro.pos[1]).toBeCloseTo(300, 6);
    expect(soqForro.pos[2]).toBeCloseTo(60.5, 6);
    expect(soqForro.dir).toEqual([-1, 0, 0]);
    expect(soqForro.diametro).toBeCloseTo(30, 6);
    expect(soqForro.dentro).toBe(false);
    expect(forro.montagemTeto).toEqual({ modo: 'sobreposta' });
  });
});
