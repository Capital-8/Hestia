import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Peca, Valor } from '../tipos.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import { INCENDIO_GAS } from './incendioGas.ts';

/* 0.3.0: abrigo de gás (central de botijões) e ventilação permanente. Todos os números de referência são literais. */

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
  const f = INCENDIO_GAS.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const peca = (f: Familia, id: string): Peca => {
  const p = f.pecas.find((x) => x.id === id);
  if (!p) throw new Error(`peça ausente: ${f.id}.${id}`);
  return p;
};

describe('abrigo de gás (0.3.0): cadastro', () => {
  it('são 2 famílias novas, na ordem, registradas na BIBLIOTECA_MEP', () => {
    expect(INCENDIO_GAS.map((f) => f.id)).toEqual(['fam_inc_abrigo_gas', 'fam_inc_ventilacao_permanente']);
    const ids = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const f of INCENDIO_GAS) expect(ids.has(f.id), f.id).toBe(true);
  });

  for (const f of INCENDIO_GAS) {
    it(`${f.id}: valida sem erro, equipamento de hidrossanitário, IFC proxy`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.categoria).toBe('equipamento');
      expect(f.disciplina).toBe('hidrossanitario');
      expect(f.ifc?.classe).toBe('IFCBUILDINGELEMENTPROXY');
    });
  }

  it('abrigo de gás: 3 tipos (1, 2 e 4 botijões) com L, A e P literais, ligações de gás e registro', () => {
    const f = porId('fam_inc_abrigo_gas');
    expect(f.hospedagem).toBe('nivel');
    expect(f.tipos.map((t) => t.id)).toEqual(['gas1', 'gas2', 'gas4']);
    expect(f.tipoPadrao).toBe('gas2');
    expect(f.tipos.map((t) => t.valores)).toEqual([
      { botijoes: '1', DN: 20, L: 500, A: 900, P: 450, hReg: 800 },
      { botijoes: '2', DN: 20, L: 900, A: 900, P: 450, hReg: 800 },
      { botijoes: '4', DN: 20, L: 1600, A: 900, P: 450, hReg: 800 },
    ]);
    expect(f.parametros.find((p) => p.id === 'botijoes')?.opcoes?.map((o) => o.valor)).toEqual(['1', '2', '4']);
    expect(f.parametros.find((p) => p.id === 'DN')?.opcoes?.map((o) => o.valor)).toEqual([15, 20, 25]);
    expect(f.parametros.find((p) => p.id === 'hReg')?.padrao).toBe(800);
    for (const id of ['L', 'A', 'P'] as const) {
      expect(f.parametros.find((p) => p.id === id)?.tipo).toBe('comprimento');
      expect(f.parametros.find((p) => p.id === id)?.escopo).toBe('instancia');
    }
    expect((f.ligacoes ?? []).map((l) => [l.id, l.dominio, l.fluxo, l.diametro])).toEqual([
      ['entrada', 'gas', 'entrada', 'DN'],
      ['saida', 'gas', 'saida', 'DN'],
    ]);
  });

  it('abrigo de gás gas2: caixa 900 × 450 × 900, duas portas ventiladas, registro em (820, -40, 800) e símbolo AG', () => {
    const f = porId('fam_inc_abrigo_gas');
    const env = ambiente(f, 'gas2');
    expect(numero('DN', env)).toBe(20);
    expect(numero('L', env)).toBe(900);
    expect(numero('A', env)).toBe(900);
    expect(numero('P', env)).toBe(450);
    expect(numero('hReg', env)).toBe(800);

    const caixa = peca(f, 'caixa');
    expect(caixa.origem.map((e) => numero(e, env))).toEqual([0, 0, 0]);
    expect(caixa.tamanho.map((e) => numero(e, env))).toEqual([900, 450]);
    expect(numero(caixa.espessura, env)).toBe(900);
    const portaEsq = peca(f, 'portaEsq');
    expect(portaEsq.origem.map((e) => numero(e, env))).toEqual([0, -10, 0]);
    expect(portaEsq.tamanho.map((e) => numero(e, env))).toEqual([445, 10]);
    expect(numero(portaEsq.espessura, env)).toBe(900);
    const portaDir = peca(f, 'portaDir');
    expect(portaDir.origem.map((e) => numero(e, env))).toEqual([455, -10, 0]);
    expect(portaDir.tamanho.map((e) => numero(e, env))).toEqual([445, 10]);
    expect(peca(f, 'venezianaEsq').repetir).toBe('3');
    expect(peca(f, 'venezianaDir').repetir).toBe('3');
    const registro = peca(f, 'registro');
    expect(registro.origem.map((e) => numero(e, env))).toEqual([820, -40, 800]);
    expect(registro.tamanho.map((e) => numero(e, env))).toEqual([60, 60]);
    expect(numero(registro.espessura, env)).toBe(80);

    const entrada = f.ligacoes?.find((l) => l.id === 'entrada');
    const saida = f.ligacoes?.find((l) => l.id === 'saida');
    if (!entrada || !saida) throw new Error('abrigo sem ligações de gás');
    expect(entrada.posicao.map((e) => numero(e, env))).toEqual([900, 112.5, 800]);
    expect(entrada.direcao.map((e) => numero(e, env))).toEqual([1, 0, 0]);
    expect(saida.posicao.map((e) => numero(e, env))).toEqual([900, 337.5, 800]);
    expect(saida.direcao.map((e) => numero(e, env))).toEqual([1, 0, 0]);

    const simbolo = f.simbolos?.[0];
    if (!simbolo) throw new Error('abrigo sem símbolo');
    expect(simbolo.substituiGeometria).toBe(true);
    const texto = simbolo.primitivos.find((p) => p.tipo === 'texto');
    if (!texto || texto.tipo !== 'texto') throw new Error('abrigo sem texto');
    const r = tentar(texto.texto, env);
    expect(r.ok && r.valor).toBe('AG');
    expect(numero(texto.altura, env)).toBe(135);
  });

  it('abrigo de gás: todos os tipos avaliam as fórmulas sem erro', () => {
    const f = porId('fam_inc_abrigo_gas');
    for (const tipo of f.tipos) {
      const env = ambiente(f, tipo.id);
      for (const p of f.parametros) {
        if (p.formula === undefined) continue;
        expect(tentar(p.formula, env).ok, `${tipo.id}: ${p.id}`).toBe(true);
      }
    }
  });
});

describe('ventilação permanente (0.3.0): cadastro e área livre', () => {
  it('ventilação permanente: par ou única, L/A/P editáveis, área livre calculada e símbolo VP', () => {
    const f = porId('fam_inc_ventilacao_permanente');
    expect(f.hospedagem).toBe('parede');
    expect(f.tipos.map((t) => t.id)).toEqual(['par', 'unica']);
    expect(f.tipoPadrao).toBe('par');
    expect(f.ligacoes).toEqual([]);
    expect(f.parametros.find((p) => p.id === 'modo')?.opcoes?.map((o) => o.valor)).toEqual(['par', 'unica']);
    expect(f.parametros.find((p) => p.id === 'areaLivre')?.formula).toBe('(modo == "par" ? 2 : 1) * L * A / 100');
    for (const id of ['L', 'A', 'P'] as const) {
      expect(f.parametros.find((p) => p.id === id)?.tipo).toBe('comprimento');
      expect(f.parametros.find((p) => p.id === id)?.escopo).toBe('instancia');
    }
    const simbolo = f.simbolos?.[0];
    if (!simbolo) throw new Error('ventilação sem símbolo');
    const texto = simbolo.primitivos.find((p) => p.tipo === 'texto');
    if (!texto || texto.tipo !== 'texto') throw new Error('ventilação sem texto');
    const r = tentar(texto.texto, ambiente(f, 'par'));
    expect(r.ok && r.valor).toBe('VP');
  });

  it('área livre: par 100 × 100 dá 200 cm²; única 100 × 100 dá 100 cm²; editar L e A recalcula', () => {
    const f = porId('fam_inc_ventilacao_permanente');
    expect(numero('areaLivre', ambiente(f, 'par'))).toBe(200);
    expect(numero('areaLivre', ambiente(f, 'unica'))).toBe(100);
    expect(numero('areaLivre', ambiente(f, 'par', { L: 200, A: 150 }))).toBe(600);
    expect(numero('areaLivre', ambiente(f, 'unica', { L: 200, A: 150 }))).toBe(300);
  });

  it('peças: abertura inferior sempre; superior só no modo par, nas alturas hInf e hSup', () => {
    const f = porId('fam_inc_ventilacao_permanente');
    const envPar = ambiente(f, 'par');
    const envUnica = ambiente(f, 'unica');
    const inferior = peca(f, 'inferior');
    expect(inferior.origem.map((e) => numero(e, envPar))).toEqual([0, 0, 300]);
    expect(inferior.tamanho.map((e) => numero(e, envPar))).toEqual([100, 30]);
    expect(numero(inferior.espessura, envPar)).toBe(100);
    const superior = peca(f, 'superior');
    expect(superior.origem.map((e) => numero(e, envPar))).toEqual([0, 0, 2100]);
    expect(superior.tamanho.map((e) => numero(e, envPar))).toEqual([100, 30]);
    const par = tentar(superior.quando ?? 'false', envPar);
    const unica = tentar(superior.quando ?? 'false', envUnica);
    expect(par.ok && par.valor).toBe(true);
    expect(unica.ok && unica.valor).toBe(false);
  });
});
