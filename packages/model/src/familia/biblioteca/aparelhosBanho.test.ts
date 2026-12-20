import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Peca, Valor } from '../tipos.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { validarFamilia } from '../validar.ts';
import { APARELHOS_BANHO } from './aparelhosBanho.ts';
import { BIBLIOTECA_MEP } from './index.ts';

/*
 * Ficha M41: chuveiro elétrico, chuveiro com misturador e torneira de jardim. Este teste fica no modelo (sem o motor): confere a
 * validação, o cadastro na biblioteca MEP, as fórmulas, as peças sólidas e as pontas de cada tipo (posição, direção +y, DN,
 * domínio, sistema e fluxo). Os números são os da ficha, escritos de forma literal.
 */

type V = readonly [number, number, number];

/** Ambiente de um tipo: valores do tipo (ou padrão), `extra` por cima, e as fórmulas calculadas até estabilizar. */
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

function vetor(p: Ponto3, env: Env): V {
  const [x = NaN, y = NaN, z = NaN] = p.map((s) => numero(s, env));
  return [x, y, z];
}

const porId = (id: string): Familia => {
  const f = APARELHOS_BANHO.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const ligacao = (f: Familia, id: string): Ligacao => {
  const l = f.ligacoes?.find((x) => x.id === id);
  if (!l) throw new Error(`ligação ausente: ${f.id}.${id}`);
  return l;
};

/** Volume (mm³) da peça pela sua extensão nos três eixos (o contorno não muda o sinal do volume). */
function volumeDaPeca(p: Peca, env: Env): number {
  const a = numero(p.tamanho[0] ?? '0', env);
  const b = numero(p.tamanho[1] ?? '0', env);
  const e = numero(p.espessura, env);
  return p.eixo === 'x' ? e * a * b : p.eixo === 'y' ? a * e * b : a * b * e;
}

describe('aparelhos de banho (ficha M41): cadastro', () => {
  it('são 3 famílias com os ids da ficha, nesta ordem', () => {
    expect(APARELHOS_BANHO.map((f) => f.id)).toEqual(['fam_chuveiro_eletrico', 'fam_chuveiro_misturador', 'fam_torneira_jardim']);
  });

  it('as 3 estão registradas em BIBLIOTECA_MEP', () => {
    const ids = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const f of APARELHOS_BANHO) expect(ids.has(f.id), f.id).toBe(true);
  });

  for (const f of APARELHOS_BANHO) {
    it(`${f.id}: valida sem erro, louça de parede hidrossanitária com terminal sanitário`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.categoria).toBe('loucas');
      expect(f.disciplina).toBe('hidrossanitario');
      expect(f.hospedagem).toBe('parede');
      expect((f.conectores ?? []).length).toBeGreaterThan(0);
      expect((f.conectores ?? []).every((c) => c.etiqueta === 'louca')).toBe(true);
      expect(f.ifc?.classe).toBe('IFCSANITARYTERMINAL');
      expect((f.ligacoes ?? []).length).toBeGreaterThan(0);
    });

    it(`${f.id}: toda ligação tem sistema preenchido e aponta para a parede (+y, y = P)`, () => {
      for (const tipo of f.tipos) {
        const env = ambiente(f, tipo.id);
        const P = numero('P', env);
        for (const l of f.ligacoes ?? []) {
          expect(typeof l.sistema === 'string' && l.sistema !== '', `${f.id}.${l.id}: sistema`).toBe(true);
          const posicao = vetor(l.posicao, env);
          const direcao = vetor(l.direcao, env);
          expect(posicao[1], `${f.id}/${tipo.id}.${l.id}: y = P`).toBe(P);
          expect(direcao).toEqual([0, 1, 0]);
          expect(Math.hypot(...direcao), `${f.id}.${l.id}: direção normalizada`).toBeCloseTo(1, 9);
          expect(numero(l.diametro ?? '0', env), `${f.id}.${l.id}: DN`).toBeGreaterThan(0);
        }
      }
    });

    it(`${f.id}: símbolo de planta substitui a geometria`, () => {
      expect((f.simbolos ?? []).length).toBe(1);
      const s = f.simbolos?.[0];
      expect(s?.vistas).toEqual(['planta']);
      expect(s?.plano).toBe('xy');
      expect(s?.substituiGeometria).toBe(true);
      expect((s?.primitivos ?? []).length).toBeGreaterThanOrEqual(1);
    });
  }
});

describe('aparelhos de banho (ficha M41): por tipo', () => {
  for (const f of APARELHOS_BANHO) {
    for (const tipo of f.tipos) {
      it(`${f.id} tipo ${tipo.id}: fórmulas numéricas e peças sólidas (volume positivo)`, () => {
        const env = ambiente(f, tipo.id);
        for (const p of f.parametros) {
          if (p.formula === undefined) continue;
          const r = tentar(p.formula, env);
          expect(r.ok && typeof r.valor === 'number' && Number.isFinite(r.valor), `${f.id}/${tipo.id}: ${p.id}`).toBe(true);
        }
        expect(f.pecas.length).toBeGreaterThan(0);
        for (const peca of f.pecas) {
          expect(peca.vazio, `${f.id}/${tipo.id}.${peca.id}: vazio`).not.toBe(true);
          expect(typeof peca.material === 'string' && peca.material !== '', `${f.id}/${tipo.id}.${peca.id}: material`).toBe(true);
          expect(volumeDaPeca(peca, env), `${f.id}/${tipo.id}.${peca.id}: volume`).toBeGreaterThan(0);
        }
      });

      it(`${f.id} tipo ${tipo.id}: valores do tipo e cotas coerentes`, () => {
        const env = ambiente(f, tipo.id);
        expect(numero('L', env)).toBe(Number(tipo.valores['L']));
        expect(numero('P', env)).toBe(Number(tipo.valores['P']));
        expect(numero('A', env)).toBe(Number(tipo.valores['A']));
        expect(numero('hInst', env)).toBe(Number(tipo.valores['hInst']));
        // A crina e o braço ficam acima do piso e o ponto de força abaixo do braço.
        expect(numero('hInst', env)).toBeGreaterThan(0);
        for (const l of f.ligacoes ?? []) expect(vetor(l.posicao, env)[2]).toBeGreaterThan(0);
      });
    }
  }
});

describe('aparelhos de banho (ficha M41): números da ficha', () => {
  it('chuveiro elétrico padrão: água fria (80, 300, 2112) DN 20 e força (80, 300, 2144) DN 20', () => {
    const f = porId('fam_chuveiro_eletrico');
    expect(f.pecas.map((p) => p.id)).toEqual(['braco', 'crina', 'corpo']);
    const env = ambiente(f, 'padrao');

    const fria = ligacao(f, 'agua_fria');
    expect(vetor(fria.posicao, env)).toEqual([80, 300, 2112]);
    expect(numero(fria.diametro ?? '0', env)).toBe(20);
    expect([fria.dominio, fria.sistema, fria.fluxo]).toEqual(['agua_fria', 'Água fria', 'entrada']);

    const forca = ligacao(f, 'forca');
    expect(vetor(forca.posicao, env)).toEqual([80, 300, 2144]);
    expect(numero(forca.diametro ?? '0', env)).toBe(20);
    expect([forca.dominio, forca.sistema, forca.fluxo]).toEqual(['eletrica_forca', 'Elétrica', 'entrada']);

    expect(numero('L', env)).toBe(160);
    expect(numero('P', env)).toBe(300);
    expect(numero('A', env)).toBe(30);
    expect(numero('hInst', env)).toBe(2100);
  });

  it('chuveiro com misturador padrão: água fria (5, 300, 2112) DN 20 e água quente (155, 300, 2112) DN 22', () => {
    const f = porId('fam_chuveiro_misturador');
    expect(f.pecas.map((p) => p.id)).toEqual(['braco', 'crina']);
    const env = ambiente(f, 'padrao');

    const fria = ligacao(f, 'agua_fria');
    expect(vetor(fria.posicao, env)).toEqual([5, 300, 2112]);
    expect(numero(fria.diametro ?? '0', env)).toBe(20);
    expect([fria.dominio, fria.sistema, fria.fluxo]).toEqual(['agua_fria', 'Água fria', 'entrada']);

    const quente = ligacao(f, 'agua_quente');
    expect(vetor(quente.posicao, env)).toEqual([155, 300, 2112]);
    expect(numero(quente.diametro ?? '0', env)).toBe(22);
    expect([quente.dominio, quente.sistema, quente.fluxo]).toEqual(['agua_quente', 'Água quente', 'entrada']);
  });

  it('chuveiro com misturador grande: as duas entradas ficam em 35 e 185 no mesmo y e cota', () => {
    const f = porId('fam_chuveiro_misturador');
    const env = ambiente(f, 'grande');
    expect(vetor(ligacao(f, 'agua_fria').posicao, env)).toEqual([35, 380, 2112]);
    expect(vetor(ligacao(f, 'agua_quente').posicao, env)).toEqual([185, 380, 2112]);
  });

  it('chuveiro com misturador no limite L = 120: a água fria fica em x = −15 e a quente em x = 135', () => {
    const f = porId('fam_chuveiro_misturador');
    const env = ambiente(f, 'padrao', { L: 120 });
    expect(vetor(ligacao(f, 'agua_fria').posicao, env)).toEqual([-15, 300, 2112]);
    expect(vetor(ligacao(f, 'agua_quente').posicao, env)).toEqual([135, 300, 2112]);
  });

  it('faixas dos chuveiros: L 120–250 passo 5, P 200–450 passo 10, hInst 1800–2400 passo 10', () => {
    for (const id of ['fam_chuveiro_eletrico', 'fam_chuveiro_misturador']) {
      const f = porId(id);
      const faixa = (parametro: string) => {
        const p = f.parametros.find((x) => x.id === parametro);
        return [p?.min, p?.max, p?.passo];
      };
      expect(faixa('L'), `${id}.L`).toEqual([120, 250, 5]);
      expect(faixa('P'), `${id}.P`).toEqual([200, 450, 10]);
      expect(faixa('hInst'), `${id}.hInst`).toEqual([1800, 2400, 10]);
    }
  });

  it('torneira de jardim: 1 ligação de água fria em (30, 120, 615) DN 20', () => {
    const f = porId('fam_torneira_jardim');
    expect(f.tipos.map((t) => t.id)).toEqual(['padrao']);
    expect(f.pecas.map((p) => p.id)).toEqual(['corpo']);
    expect((f.ligacoes ?? []).length).toBe(1);
    const env = ambiente(f, 'padrao');

    const fria = ligacao(f, 'agua_fria');
    expect(vetor(fria.posicao, env)).toEqual([30, 120, 615]);
    expect(numero(fria.diametro ?? '0', env)).toBe(20);
    expect([fria.dominio, fria.sistema, fria.fluxo]).toEqual(['agua_fria', 'Água fria', 'entrada']);
    expect(numero('L', env)).toBe(60);
    expect(numero('P', env)).toBe(120);
    expect(numero('A', env)).toBe(80);
    expect(numero('hInst', env)).toBe(600);
  });
});
