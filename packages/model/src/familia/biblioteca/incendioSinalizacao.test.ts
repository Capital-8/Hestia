import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Peca, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import { INCENDIO_SINALIZACAO } from './incendioSinalizacao.ts';

/*
 * Ficha M93: sinalização de emergência (placas de saída, extintor, hidrante, alarme e seta). Este teste fica no modelo (sem o
 * motor): confere o cadastro, a validação, a ausência de ligações, a classe IFC, a geometria da chapa e o símbolo de planta.
 * Todas as posições e dimensões de referência são literais da tabela da ficha.
 */

const IDS = ['fam_inc_placa_saida', 'fam_inc_placa_extintor', 'fam_inc_placa_hidrante', 'fam_inc_placa_alarme', 'fam_inc_placa_seta'];

/** Largura e altura padrão (mm) de cada família, literal da ficha. */
const DIMENSOES: Readonly<Record<string, readonly [number, number]>> = {
  fam_inc_placa_saida: [300, 150],
  fam_inc_placa_extintor: [200, 200],
  fam_inc_placa_hidrante: [200, 200],
  fam_inc_placa_alarme: [200, 280],
  fam_inc_placa_seta: [300, 150],
};

/** Altura da base padrão (mm), literal da ficha. */
const H_INST: Readonly<Record<string, number>> = {
  fam_inc_placa_saida: 1800,
  fam_inc_placa_extintor: 1800,
  fam_inc_placa_hidrante: 1800,
  fam_inc_placa_alarme: 1800,
  fam_inc_placa_seta: 1800,
};

/** Texto que sai no símbolo de planta. */
const TEXTO: Readonly<Record<string, string>> = {
  fam_inc_placa_saida: 'SAÍDA',
  fam_inc_placa_extintor: 'EXT',
  fam_inc_placa_hidrante: 'HID',
  fam_inc_placa_alarme: 'ALM',
  fam_inc_placa_seta: '→',
};

/** Tipos de cada família, na ordem e com os valores literais da ficha: [id, L, A]. */
const TIPOS: Readonly<Record<string, ReadonlyArray<readonly [string, number, number]>>> = {
  fam_inc_placa_saida: [['p300', 300, 150], ['p400', 400, 200]],
  fam_inc_placa_extintor: [['padrao', 200, 200]],
  fam_inc_placa_hidrante: [['padrao', 200, 200]],
  fam_inc_placa_alarme: [['padrao', 200, 280]],
  fam_inc_placa_seta: [['p300', 300, 150]],
};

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
  const f = INCENDIO_SINALIZACAO.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const peca = (f: Familia, id: string): Peca => {
  const p = f.pecas.find((x) => x.id === id);
  if (!p) throw new Error(`peça ausente: ${f.id}.${id}`);
  return p;
};

describe('sinalização de emergência (ficha M93): cadastro', () => {
  it('são 5 famílias com os ids da ficha, nesta ordem', () => {
    expect(INCENDIO_SINALIZACAO.map((f) => f.id)).toEqual(IDS);
  });

  it('as 5 estão registradas em BIBLIOTECA_MEP, sem id repetido', () => {
    const ids = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const id of IDS) expect(ids.has(id), id).toBe(true);
    expect(ids.size).toBe(BIBLIOTECA_MEP.length);
  });

  for (const f of INCENDIO_SINALIZACAO) {
    it(`${f.id}: valida sem erro, equipamento de hidrossanitário, de parede, ligação condicional à placa iluminada e IFC proxy`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.categoria).toBe('equipamento');
      expect(f.disciplina).toBe('hidrossanitario');
      // A etiqueta 'equipamento' entra em `nova` e sai nos conectores (a `Familia` não guarda a etiqueta).
      expect(f.conectores?.every((c) => c.etiqueta === 'equipamento')).toBe(true);
      expect(f.hospedagem).toBe('parede');
      expect((f.ligacoes ?? []).map((l) => l.id)).toEqual(['forca', 'eletroduto']);
      expect(f.ligacoes?.every((l) => l.quando === 'tecnologia == "iluminada"')).toBe(true);
      expect(f.ligacoes?.map((l) => l.dominio)).toEqual(['eletrica_forca', 'eletroduto']);
      expect(f.ligacoes?.map((l) => l.fluxo)).toEqual(['entrada', 'ambos']);
      expect(f.ifc?.classe).toBe('IFCBUILDINGELEMENTPROXY');
    });
  }
});

describe('sinalização de emergência (ficha M93): parâmetros e tipos', () => {
  for (const f of INCENDIO_SINALIZACAO) {
    it(`${f.id}: parâmetros L, A, P (espessura 15, 5–50, 1) e hInst (0–3000, 10)`, () => {
      const dimensoes = DIMENSOES[f.id];
      if (!dimensoes) throw new Error(`sem dimensões para ${f.id}`);
      const l = f.parametros.find((p) => p.id === 'L');
      const a = f.parametros.find((p) => p.id === 'A');
      const p = f.parametros.find((p) => p.id === 'P');
      const h = f.parametros.find((p) => p.id === 'hInst');
      expect(l?.tipo).toBe('comprimento');
      expect(l?.escopo).toBe('instancia');
      expect(l?.padrao).toBe(dimensoes[0]);
      expect(a?.tipo).toBe('comprimento');
      expect(a?.escopo).toBe('instancia');
      expect(a?.padrao).toBe(dimensoes[1]);
      expect(p?.nome).toBe('Espessura');
      expect(p?.padrao).toBe(15);
      expect(p?.min).toBe(5);
      expect(p?.max).toBe(50);
      expect(p?.passo).toBe(1);
      expect(h?.tipo).toBe('comprimento');
      expect(h?.escopo).toBe('instancia');
      expect(h?.padrao).toBe(H_INST[f.id]);
      expect(h?.min).toBe(0);
      expect(h?.max).toBe(3000);
      expect(h?.passo).toBe(10);
    });

    it(`${f.id}: tipos com L e A literais da ficha`, () => {
      const esperado = TIPOS[f.id];
      if (!esperado) throw new Error(`sem tipos para ${f.id}`);
      expect(f.tipos.map((t) => [t.id, t.valores['L'], t.valores['A']])).toEqual(esperado.map((t) => [...t]));
      expect(f.tipoPadrao).toBe(f.tipos[0]?.id);
    });
  }

  it('fam_inc_placa_saida p300: hInst 1800, A 150 e topo da placa em 1950', () => {
    const env = ambiente(porId('fam_inc_placa_saida'), 'p300');
    expect(numero('L', env)).toBe(300);
    expect(numero('A', env)).toBe(150);
    expect(numero('P', env)).toBe(15);
    expect(numero('hInst', env)).toBe(1800);
    expect(numero('hInst', env) + numero('A', env)).toBe(1950);
  });

  it('fam_inc_placa_saida p400: 400 × 200 na mesma altura de instalação', () => {
    const env = ambiente(porId('fam_inc_placa_saida'), 'p400');
    expect(numero('L', env)).toBe(400);
    expect(numero('A', env)).toBe(200);
    expect(numero('hInst', env)).toBe(1800);
    expect(numero('hInst', env) + numero('A', env)).toBe(2000);
  });

  it('fam_inc_placa_seta p300: 300 × 150 com a base em 1800', () => {
    const env = ambiente(porId('fam_inc_placa_seta'), 'p300');
    expect(numero('L', env)).toBe(300);
    expect(numero('A', env)).toBe(150);
    expect(numero('hInst', env)).toBe(1800);
    expect(numero('hInst', env) + numero('A', env)).toBe(1950);
  });
});

describe('sinalização de emergência (ficha M93): peça e símbolo', () => {
  it('fam_inc_placa_saida p300: chapa fotoluminescente 300 × 3 × 150 em z = 1800, material preto', () => {
    const f = porId('fam_inc_placa_saida');
    const env = ambiente(f, 'p300');
    const placa = peca(f, 'placa');
    expect(placa.origem.map((e) => numero(e, env))).toEqual([0, 0, 1800]);
    expect(placa.tamanho.map((e) => numero(e, env))).toEqual([300, 3]);
    expect(numero(placa.espessura, env)).toBe(150);
    expect(placa.material).toBe('mat_preto');
  });

  for (const f of INCENDIO_SINALIZACAO) {
    it(`${f.id}: símbolo de planta é o retângulo L × Eface com o texto ${TEXTO[f.id]}`, () => {
      const env = ambiente(f, f.tipoPadrao ?? '');
      const simbolo = f.simbolos?.[0];
      if (!simbolo) throw new Error(`${f.id} sem símbolo`);
      expect(simbolo.substituiGeometria).toBe(true);
      expect(simbolo.vistas).toEqual(['planta']);
      expect(simbolo.plano).toBe('xy');

      const l = numero('L', env);
      const p = numero('Eface', env);
      const retangulo = simbolo.primitivos.find((x) => x.tipo === 'polilinha');
      if (!retangulo || retangulo.tipo !== 'polilinha') throw new Error(`${f.id} sem retângulo`);
      expect(retangulo.fechada).toBe(true);
      expect(retangulo.pontos.map(([x, y]) => [numero(x, env), numero(y, env)])).toEqual([
        [0, 0],
        [l, 0],
        [l, p],
        [0, p],
      ]);

      const texto = simbolo.primitivos.find((x) => x.tipo === 'texto');
      if (!texto || texto.tipo !== 'texto') throw new Error(`${f.id} sem texto`);
      const r = tentar(texto.texto, env);
      expect(r.ok && r.valor).toBe(TEXTO[f.id]);
      expect(texto.posicao.map((e) => numero(e, env))).toEqual([l / 2, p / 2]);
      expect(numero(texto.altura, env)).toBe(9);
    });
  }
});
