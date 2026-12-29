import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Peca, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import { INCENDIO_SUPORTES } from './incendioSuportes.ts';

/* 0.3.0: suporte de extintor de parede e de piso. Todos os números de referência são literais. */

function ambiente(f: Familia, tipoId: string, extra: Record<string, Valor> = {}): Env {
  const tipo = f.tipos.find((t) => t.id === tipoId);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = extra[p.id] ?? tipo?.valores[p.id] ?? p.padrao;
  for (let rodada = 0; rodada <= f.parametros.length; rodada++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (r.ok) env[p.id] = r.valor;
    }
  }
  return env;
}

function numero(src: string, env: Env): number {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number') throw new Error(`fórmula não numérica: ${src}`);
  return r.valor;
}

const porId = (id: string): Familia => {
  const f = INCENDIO_SUPORTES.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const peca = (f: Familia, id: string): Peca => {
  const p = f.pecas.find((x) => x.id === id);
  if (!p) throw new Error(`peça ausente: ${f.id}.${id}`);
  return p;
};

describe('suporte de extintor (0.3.0): cadastro', () => {
  it('é uma família registrada na BIBLIOTECA_MEP, com os tipos parede e piso', () => {
    expect(INCENDIO_SUPORTES.map((f) => f.id)).toEqual(['fam_inc_suporte_extintor']);
    expect(BIBLIOTECA_MEP.some((f) => f.id === 'fam_inc_suporte_extintor')).toBe(true);
    const f = porId('fam_inc_suporte_extintor');
    expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(f.categoria).toBe('equipamento');
    expect(f.disciplina).toBe('hidrossanitario');
    expect(f.hospedagem).toBe('parede');
    expect(f.ifc?.classe).toBe('IFCBUILDINGELEMENTPROXY');
    expect(f.ligacoes).toEqual([]);
    expect(f.tipos.map((t) => t.id)).toEqual(['parede', 'piso']);
    expect(f.tipoPadrao).toBe('parede');
  });

  it('parâmetros de instância L, A, P e hInst, fixação parede/piso e hInst padrão 1000', () => {
    const f = porId('fam_inc_suporte_extintor');
    expect(f.parametros.find((p) => p.id === 'fixacao')?.opcoes?.map((o) => o.valor)).toEqual(['parede', 'piso']);
    for (const id of ['L', 'A', 'P', 'hInst'] as const) {
      expect(f.parametros.find((p) => p.id === id)?.tipo).toBe('comprimento');
      expect(f.parametros.find((p) => p.id === id)?.escopo).toBe('instancia');
    }
    expect(f.parametros.find((p) => p.id === 'hInst')?.padrao).toBe(1000);
    expect(f.tipos.map((t) => t.valores)).toEqual([
      { fixacao: 'parede', L: 300, A: 200, P: 250, hInst: 1000 },
      { fixacao: 'piso', L: 300, A: 200, P: 350, hInst: 1000 },
    ]);
  });

  it('parede: chapa de fixação e prateleira na altura hInst; base e poste só no tipo piso', () => {
    const f = porId('fam_inc_suporte_extintor');
    const envParede = ambiente(f, 'parede');
    const envPiso = ambiente(f, 'piso');

    const chapa = peca(f, 'chapaFundo');
    expect(chapa.origem.map((e) => numero(e, envParede))).toEqual([0, -10, 1000]);
    expect(chapa.tamanho.map((e) => numero(e, envParede))).toEqual([300, 10]);
    expect(numero(chapa.espessura, envParede)).toBe(200);

    const prateleira = peca(f, 'prateleira');
    expect(prateleira.origem.map((e) => numero(e, envParede))).toEqual([0, -250, 1000]);
    expect(prateleira.tamanho.map((e) => numero(e, envParede))).toEqual([300, 250]);
    expect(numero(prateleira.espessura, envParede)).toBe(10);

    const base = peca(f, 'basePiso');
    const poste = peca(f, 'poste');
    const baseParede = tentar(base.quando ?? 'false', envParede);
    const basePiso = tentar(base.quando ?? 'false', envPiso);
    const posteParede = tentar(poste.quando ?? 'false', envParede);
    const postePiso = tentar(poste.quando ?? 'false', envPiso);
    expect(baseParede.ok && baseParede.valor).toBe(false);
    expect(basePiso.ok && basePiso.valor).toBe(true);
    expect(posteParede.ok && posteParede.valor).toBe(false);
    expect(postePiso.ok && postePiso.valor).toBe(true);
    expect(base.origem.map((e) => numero(e, envPiso))).toEqual([0, 0, 0]);
    expect(base.tamanho.map((e) => numero(e, envPiso))).toEqual([300, 350]);
    expect(poste.origem.map((e) => numero(e, envPiso))).toEqual([130, 290, 20]);
    expect(poste.tamanho.map((e) => numero(e, envPiso))).toEqual([40, 40]);
    expect(numero(poste.espessura, envPiso)).toBe(980);
  });

  it('orientação na parede: face da parede em y = 0 e peça para a sala (y < 0); o piso mantém frente em y = 0 e fundo em y = P', () => {
    const f = porId('fam_inc_suporte_extintor');
    const envParede = ambiente(f, 'parede');
    const envPiso = ambiente(f, 'piso');

    const chapa = peca(f, 'chapaFundo');
    const prateleira = peca(f, 'prateleira');
    const aba = peca(f, 'aba');
    // Parede: L 300, P 250; face da parede em y = 0; a chapa ocupa y = -10..0, a prateleira -250..0 e a aba -250..-240 (sala).
    expect(chapa.origem.map((e) => numero(e, envParede))).toEqual([0, -10, 1000]);
    expect(prateleira.origem.map((e) => numero(e, envParede))).toEqual([0, -250, 1000]);
    expect(aba.origem.map((e) => numero(e, envParede))).toEqual([0, -250, 1010]);
    expect(aba.tamanho.map((e) => numero(e, envParede))).toEqual([300, 10]);
    // Piso: L 300, P 350; a chapa continua na parede (y = 340..350) e a aba na frente (y = 0..10).
    expect(chapa.origem.map((e) => numero(e, envPiso))).toEqual([0, 340, 1000]);
    expect(prateleira.origem.map((e) => numero(e, envPiso))).toEqual([0, 0, 1000]);
    expect(prateleira.tamanho.map((e) => numero(e, envPiso))).toEqual([300, 350]);
    expect(aba.origem.map((e) => numero(e, envPiso))).toEqual([0, 0, 1010]);
    // Base no piso de y = 0..350 e poste junto à parede (y = 290..330) subindo até a prateleira (z = 20..1000).
    const base = peca(f, 'basePiso');
    const poste = peca(f, 'poste');
    expect(base.origem.map((e) => numero(e, envPiso))).toEqual([0, 0, 0]);
    expect(base.tamanho.map((e) => numero(e, envPiso))).toEqual([300, 350]);
    expect(poste.origem.map((e) => numero(e, envPiso))).toEqual([130, 290, 20]);
    expect(poste.tamanho.map((e) => numero(e, envPiso))).toEqual([40, 40]);
    expect(numero(poste.espessura, envPiso)).toBe(980);
  });

  it('corpos 3D: os mesmos cinco corpos cinza nos dois tipos e base/poste só no piso', () => {
    const f = porId('fam_inc_suporte_extintor');
    const porCorpo = new Map((f.corpos ?? []).map((c) => [c.id, c]));
    for (const id of ['chapaParede', 'apoio', 'abaApoio', 'maoFrancesa', 'cinta', 'gancho']) {
      expect(porCorpo.get(id)?.quando, id).toBeUndefined();
    }
    expect(porCorpo.get('basePisoCorpo')?.quando).toBe('fixacao == "piso"');
    expect(porCorpo.get('posteCorpo')?.quando).toBe('fixacao == "piso"');
    expect(porCorpo.get('basePisoCorpo')?.material).toBe('mat_cinza_quadro');
    expect(porCorpo.get('posteCorpo')?.material).toBe('mat_cinza_quadro');
  });

  it('símbolo de planta é o retângulo com a sigla SE', () => {
    const f = porId('fam_inc_suporte_extintor');
    const env = ambiente(f, 'parede');
    const simbolo = f.simbolos?.[0];
    if (!simbolo) throw new Error('suporte sem símbolo');
    expect(simbolo.substituiGeometria).toBe(true);
    const texto = simbolo.primitivos.find((p) => p.tipo === 'texto');
    if (!texto || texto.tipo !== 'texto') throw new Error('suporte sem texto');
    const r = tentar(texto.texto, env);
    expect(r.ok && r.valor).toBe('SE');
    expect(numero(texto.altura, env)).toBe(75);
  });
});
