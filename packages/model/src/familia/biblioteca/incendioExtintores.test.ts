import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Peca, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import { INCENDIO_EXTINTORES } from './incendioExtintores.ts';

/*
 * Ficha M90: extintores de pó químico (ABC), CO2 e água pressurizada. Este teste fica no modelo (sem o motor): confere o
 * cadastro, a validação, a ausência de ligações, a classe IFC, a altura da alça (derivada de hBase + H, com os números da
 * ficha escritos de forma literal), a geometria do cilindro e da cabeça e o símbolo de planta (círculo com a sigla).
 */

const IDS = ['fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_extintor_agua'];

/** Altura do cilindro (H, mm) de cada tipo, literal da tabela da ficha. */
const ALTURA_H: Readonly<Record<string, number>> = { pqs4: 445, pqs6: 590, pqs12: 600, co2_4: 470, co2_6: 620, agua10: 600 };

/** Sigla que sai no símbolo de planta de cada família. */
const SIGLA: Readonly<Record<string, string>> = { fam_inc_extintor_pqs: 'PQS', fam_inc_extintor_co2: 'CO2', fam_inc_extintor_agua: 'AP' };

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

const porId = (id: string): Familia => {
  const f = INCENDIO_EXTINTORES.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const peca = (f: Familia, id: string): Peca => {
  const p = f.pecas.find((x) => x.id === id);
  if (!p) throw new Error(`peça ausente: ${f.id}.${id}`);
  return p;
};

describe('extintores (ficha M90): cadastro', () => {
  it('são 3 famílias com os ids da ficha, nesta ordem', () => {
    expect(INCENDIO_EXTINTORES.map((f) => f.id)).toEqual(IDS);
  });

  it('as 3 estão registradas em BIBLIOTECA_MEP', () => {
    const ids = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const id of IDS) expect(ids.has(id)).toBe(true);
  });

  for (const f of INCENDIO_EXTINTORES) {
    it(`${f.id}: valida sem erro, equipamento de hidrossanitário, sem ligações, IFC de extintor`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.categoria).toBe('equipamento');
      expect(f.disciplina).toBe('hidrossanitario');
      // A etiqueta 'equipamento' entra em `nova` e sai nos conectores (a `Familia` não guarda a etiqueta).
      expect(f.conectores?.every((c) => c.etiqueta === 'equipamento')).toBe(true);
      expect(f.hospedagem).toBe('nivel');
      expect(f.ligacoes).toEqual([]);
      expect(f.ifc?.classe).toBe('IFCFIRESUPPRESSIONTERMINAL');
      expect(f.tipos.length).toBeGreaterThan(0);
      expect(f.tipoPadrao).toBe(f.tipos[0]?.id);
    });

    it(`${f.id}: parâmetros de instância D, H e hBase e derivado hAlca`, () => {
      const d = f.parametros.find((p) => p.id === 'D');
      const h = f.parametros.find((p) => p.id === 'H');
      const hBase = f.parametros.find((p) => p.id === 'hBase');
      const hAlca = f.parametros.find((p) => p.id === 'hAlca');
      expect(d?.tipo).toBe('comprimento');
      expect(d?.escopo).toBe('instancia');
      expect(h?.tipo).toBe('comprimento');
      expect(hBase?.padrao).toBe(150);
      expect(hAlca?.formula).toBe('hBase + H');
    });
  }
});

describe('extintores (ficha M90): altura da alça por tipo', () => {
  for (const f of INCENDIO_EXTINTORES) {
    for (const tipo of f.tipos) {
      it(`${f.id} tipo ${tipo.id}: fórmulas numéricas e hAlca = 150 + H`, () => {
        const env = ambiente(f, tipo.id);
        for (const p of f.parametros) {
          if (p.formula === undefined) continue;
          const r = tentar(p.formula, env);
          expect(r.ok && typeof r.valor === 'number' && Number.isFinite(r.valor), `${f.id}/${tipo.id}: ${p.id}`).toBe(true);
        }
        const altura = ALTURA_H[tipo.id];
        expect(altura).toBeDefined();
        expect(numero('hAlca', env)).toBe(150 + (altura ?? NaN));
      });
    }
  }

  it('pqs6: hBase 150 e H 590 dão a alça em 740', () => {
    const env = ambiente(porId('fam_inc_extintor_pqs'), 'pqs6');
    expect(numero('D', env)).toBe(137);
    expect(numero('H', env)).toBe(590);
    expect(numero('hBase', env)).toBe(150);
    expect(numero('hAlca', env)).toBe(740);
  });

  it('pqs6: hBase 1200 e H 590 dão a alça em 1790 (aviso da M94 acima de 1600)', () => {
    const env = ambiente(porId('fam_inc_extintor_pqs'), 'pqs6', { hBase: 1200 });
    expect(numero('hAlca', env)).toBe(1790);
  });
});

describe('extintores (ficha M90): peças e símbolo', () => {
  it('pqs6: cilindro de 137 × 137 × 490 a partir de z = 150 e cabeça de 68,5 × 68,5 × 100 no topo', () => {
    const f = porId('fam_inc_extintor_pqs');
    const env = ambiente(f, 'pqs6');

    const cilindro = peca(f, 'cilindro');
    expect(cilindro.origem.map((e) => numero(e, env))).toEqual([0, 0, 150]);
    expect(cilindro.tamanho.map((e) => numero(e, env))).toEqual([137, 137]);
    expect(numero(cilindro.espessura, env)).toBe(490);
    expect(cilindro.material).toBe('mat_metal');
    expect(cilindro.contorno?.tipo).toBe('poligono');

    const cabeca = peca(f, 'cabeca');
    expect(cabeca.origem.map((e) => numero(e, env))).toEqual([34.25, 34.25, 640]);
    expect(cabeca.tamanho.map((e) => numero(e, env))).toEqual([68.5, 68.5]);
    expect(numero(cabeca.espessura, env)).toBe(100);
    expect(cabeca.material).toBe('mat_preto');
  });

  for (const f of INCENDIO_EXTINTORES) {
    it(`${f.id}: símbolo de planta é um círculo com a sigla ${SIGLA[f.id]}`, () => {
      const env = ambiente(f, f.tipoPadrao ?? '');
      const simbolo = f.simbolos?.[0];
      if (!simbolo) throw new Error(`${f.id} sem símbolo`);
      expect(simbolo.substituiGeometria).toBe(true);
      expect(simbolo.vistas).toEqual(['planta']);
      expect(simbolo.plano).toBe('xy');

      const circulo = simbolo.primitivos.find((p) => p.tipo === 'circulo');
      if (!circulo || circulo.tipo !== 'circulo') throw new Error(`${f.id} sem círculo`);
      const d = numero('D', env);
      expect(circulo.centro.map((e) => numero(e, env))).toEqual([d / 2, d / 2]);
      expect(numero(circulo.raio, env)).toBe(d / 2);

      const texto = simbolo.primitivos.find((p) => p.tipo === 'texto');
      if (!texto || texto.tipo !== 'texto') throw new Error(`${f.id} sem texto`);
      const r = tentar(texto.texto, env);
      expect(r.ok && r.valor).toBe(SIGLA[f.id]);
      expect(texto.posicao.map((e) => numero(e, env))).toEqual([d / 2, d / 2]);
      expect(numero(texto.altura, env)).toBe(d * 0.35);
    });
  }
});
