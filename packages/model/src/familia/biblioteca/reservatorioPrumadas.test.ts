import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import { RESERVATORIO_PRUMADAS } from './reservatorioPrumadas.ts';

/*
 * Ficha M42: caixa d'água cilíndrica e sete marcadores de prumada. Este teste fica no modelo (sem o motor): confere a validação,
 * o cadastro na biblioteca MEP, os corpos, as cinco ligações da caixa (a de incêndio é condicional), o volume em litros e, em
 * cada marcador, as duas ligações opostas com o DN do tipo. Os números são os da ficha, escritos de forma literal.
 */

type V = readonly [number, number, number];

const IDS = [
  'fam_caixa_dagua',
  'fam_prumada_af',
  'fam_prumada_aq',
  'fam_prumada_esgoto',
  'fam_prumada_vent',
  'fam_prumada_pluvial',
  'fam_prumada_gas',
  'fam_prumada_inc',
];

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
  const f = RESERVATORIO_PRUMADAS.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const ligacao = (f: Familia, id: string): Ligacao => {
  const l = f.ligacoes?.find((x) => x.id === id);
  if (!l) throw new Error(`ligação ausente: ${f.id}.${id}`);
  return l;
};

const corpo = (f: Familia, id: string): Corpo => {
  const c = f.corpos?.find((x) => x.id === id);
  if (!c) throw new Error(`corpo ausente: ${f.id}.${id}`);
  return c;
};

const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe("caixa d'água e prumadas (ficha M42): cadastro", () => {
  it('são 8 famílias com os ids da ficha, nesta ordem', () => {
    expect(RESERVATORIO_PRUMADAS.map((f) => f.id)).toEqual(IDS);
  });

  it('as 8 estão registradas em BIBLIOTECA_MEP', () => {
    const ids = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const f of RESERVATORIO_PRUMADAS) expect(ids.has(f.id), f.id).toBe(true);
  });

  it('só os marcadores usam o prefixo fam_prumada_ (são 7)', () => {
    const comPrefixo = RESERVATORIO_PRUMADAS.filter((f) => f.id.startsWith('fam_prumada_'));
    expect(comPrefixo.map((f) => f.id)).toEqual(IDS.filter((id) => id.startsWith('fam_prumada_')));
    expect(comPrefixo).toHaveLength(7);
  });

  for (const f of RESERVATORIO_PRUMADAS) {
    it(`${f.id}: valida sem erro, hidrossanitário e com ligações`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.disciplina).toBe('hidrossanitario');
      expect((f.ligacoes ?? []).length).toBeGreaterThan(0);
    });

    it(`${f.id}: toda fórmula numérica, em todos os tipos, resolve finita e positiva`, () => {
      for (const tipo of f.tipos) {
        const env = ambiente(f, tipo.id);
        for (const p of f.parametros) {
          if (p.formula === undefined) continue;
          const r = tentar(p.formula, env);
          expect(r.ok && typeof r.valor === 'number' && Number.isFinite(r.valor), `${f.id}/${tipo.id}: ${p.id}`).toBe(true);
          expect(r.ok && typeof r.valor === 'number' ? r.valor : 0, `${f.id}/${tipo.id}: ${p.id}`).toBeGreaterThan(0);
        }
      }
    });
  }
});

describe("caixa d'água (ficha M42): corpos e tipo", () => {
  const f = porId('fam_caixa_dagua');

  it('é reservatório hidrossanitário com IFC de tanque e um tipo padrão cx1000', () => {
    expect(f.categoria).toBe('reservatorio');
    expect(f.ifc?.classe).toBe('IFCTANK');
    expect(f.tipoPadrao).toBe('cx1000');
    expect(f.tipos.map((t) => t.id)).toEqual(['cx310', 'cx500', 'cx1000', 'cx2000']);
  });

  it('os quatro tipos têm as dimensões da ficha (L = P)', () => {
    const dimensoes = f.tipos.map((t) => [t.valores['L'], t.valores['P'], t.valores['H'], t.valores['A']]);
    expect(dimensoes).toEqual([
      [900, 900, 490, 530],
      [1100, 1100, 530, 570],
      [1400, 1400, 650, 690],
      [1800, 1800, 790, 830],
    ]);
    for (const t of f.tipos) expect(t.valores['L'], `${t.id}: L = P`).toBe(t.valores['P']);
  });

  it('tem o corpo cilíndrico (papel corpo, diâmetro L, altura H) e a boca no topo (papel tampa, 40 mm)', () => {
    const principal = corpo(f, 'corpo');
    expect(principal.papel).toBe('corpo');
    expect(principal.forma).toEqual({ tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'L' }, comprimento: 'H' });
    expect(principal.quadro.origem).toEqual(['L / 2', 'P / 2', '0']);

    const boca = corpo(f, 'boca');
    expect(boca.papel).toBe('tampa');
    expect(boca.forma).toEqual({ tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'L * 0.4' }, comprimento: '40' });
    expect(boca.quadro.origem).toEqual(['L / 2', 'P / 2', 'H']);
  });

  it('a altura total é a do corpo mais os 40 mm da boca, em todos os tipos', () => {
    for (const tipo of f.tipos) {
      const env = ambiente(f, tipo.id);
      expect(numero('A', env) - numero('H', env), tipo.id).toBe(40);
    }
  });

  it('o volume do tipo cx1000 fica entre 990 e 1010 litros (cilindro de Ø1400 × 650)', () => {
    const env = ambiente(f, 'cx1000');
    const vol = numero('Vol', env);
    expect(vol).toBeGreaterThanOrEqual(990);
    expect(vol).toBeLessThanOrEqual(1010);
    // Confronto analítico com as literais do tipo (Ø1400, H = 650).
    const analitico = (Math.PI * (1400 / 2) * (1400 / 2) * 650) / 1e6;
    expect(Math.abs(vol - analitico)).toBeLessThanOrEqual(0.01 * analitico);
  });

  it('o volume é conferido pela geometria do cilindro em todos os tipos (±1 %)', () => {
    for (const tipo of f.tipos) {
      const env = ambiente(f, tipo.id);
      const L = Number(tipo.valores['L']);
      const H = Number(tipo.valores['H']);
      const analitico = (Math.PI * (L / 2) * (L / 2) * H) / 1e6;
      expect(Math.abs(numero('Vol', env) - analitico), tipo.id).toBeLessThanOrEqual(0.01 * analitico);
    }
  });

  it('preserva as cinco ligações originais e inclui pontos extras (topo, fundo e faces), todos com sistema preenchido e seção redonda', () => {
    const l = f.ligacoes ?? [];
    expect(l.slice(0, 5).map((x) => x.id)).toEqual(['entrada', 'saida', 'extravasor', 'limpeza', 'incendio']);
    expect(l.map((x) => x.id)).toEqual([
      'entrada',
      'saida',
      'extravasor',
      'limpeza',
      'incendio',
      'entrada_topo',
      'entrada_esq',
      'saida_fundo',
      'saida_frente',
      'saida_tras',
      'limpeza_fundo',
    ]);
    for (const x of l) {
      expect(typeof x.sistema === 'string' && x.sistema !== '', x.id).toBe(true);
      expect(x.secao).toBe('redonda');
      expect(numero(x.diametro ?? '0', ambiente(f, 'cx1000')), x.id).toBeGreaterThan(0);
    }
  });

  it('cx1000: entrada (1400, 950, 530) DN 25, saída (1400, 450, 120) DN 32 e as duas para +X', () => {
    const env = ambiente(f, 'cx1000');
    const entrada = ligacao(f, 'entrada');
    expect(vetor(entrada.posicao, env)).toEqual([1400, 950, 530]);
    expect(numero(entrada.diametro ?? '0', env)).toBe(25);
    expect([entrada.dominio, entrada.sistema, entrada.fluxo]).toEqual(['agua_fria', 'Água fria', 'entrada']);
    expect(vetor(entrada.direcao, env)).toEqual([1, 0, 0]);

    const saida = ligacao(f, 'saida');
    expect(vetor(saida.posicao, env)).toEqual([1400, 450, 120]);
    expect(numero(saida.diametro ?? '0', env)).toBe(32);
    expect([saida.dominio, saida.sistema, saida.fluxo]).toEqual(['agua_fria', 'Água fria', 'saida']);
    expect(vetor(saida.direcao, env)).toEqual([1, 0, 0]);
  });

  it('cx1000: extravasor (1400, 700, 590) e limpeza (1400, 600, 30), ambos DN 50 pluvial', () => {
    const env = ambiente(f, 'cx1000');
    const extravasor = ligacao(f, 'extravasor');
    expect(vetor(extravasor.posicao, env)).toEqual([1400, 700, 590]);
    expect(numero(extravasor.diametro ?? '0', env)).toBe(50);
    expect([extravasor.dominio, extravasor.sistema, extravasor.fluxo]).toEqual(['pluvial', 'Extravasor', 'saida']);

    const limpeza = ligacao(f, 'limpeza');
    expect(vetor(limpeza.posicao, env)).toEqual([1400, 600, 30]);
    expect(numero(limpeza.diametro ?? '0', env)).toBe(50);
    expect([limpeza.dominio, limpeza.sistema, limpeza.fluxo]).toEqual(['pluvial', 'Limpeza', 'saida']);
  });

  it('cx1000: saída de incêndio em (0, 700, 120), DN 65, apontando para −X', () => {
    const env = ambiente(f, 'cx1000');
    const incendio = ligacao(f, 'incendio');
    expect(vetor(incendio.posicao, env)).toEqual([0, 700, 120]);
    expect(numero(incendio.diametro ?? '0', env)).toBe(65);
    expect([incendio.dominio, incendio.sistema, incendio.fluxo]).toEqual(['incendio', 'Incêndio', 'saida']);
    expect(vetor(incendio.direcao, env)).toEqual([-1, 0, 0]);
  });

  it('a ligação de incêndio é condicional à reserva (0 desliga, 5000 liga)', () => {
    const incendio = ligacao(f, 'incendio');
    expect(incendio.quando).toBe('reservaIncendioL > 0');

    const semReserva = ambiente(f, 'cx1000');
    const r0 = tentar(incendio.quando ?? '', semReserva);
    expect(r0.ok && r0.valor).toBe(false);

    const comReserva = ambiente(f, 'cx1000', { reservaIncendioL: 5000 });
    const r1 = tentar(incendio.quando ?? '', comReserva);
    expect(r1.ok && r1.valor).toBe(true);
  });

  it('a reserva técnica é parâmetro de instância, em litros, no grupo Incêndio', () => {
    const reserva = f.parametros.find((p) => p.id === 'reservaIncendioL');
    expect(reserva?.tipo).toBe('numero');
    expect(reserva?.escopo).toBe('instancia');
    expect([reserva?.padrao, reserva?.min, reserva?.max, reserva?.passo, reserva?.grupo]).toEqual([0, 0, 100000, 100, 'Incêndio']);
  });

  it('a verificação de erro dispara só quando L e P diferem', () => {
    const v = (f.verificacoes ?? []).find((x) => x.id === 'diametroIgual');
    expect(v?.severidade).toBe('erro');
    expect(v?.mensagem).toBe('Caixa circular: P deve ser igual a L.');

    const igual = ambiente(f, 'cx1000');
    const rIgual = tentar(v?.condicao ?? '', igual);
    expect(rIgual.ok && rIgual.valor).toBe(false);

    const diferente = ambiente(f, 'cx1000', { P: 1100 });
    const rDiferente = tentar(v?.condicao ?? '', diferente);
    expect(rDiferente.ok && rDiferente.valor).toBe(true);
  });

  it('o símbolo de planta é um círculo de diâmetro L com o círculo interno de 20 % de L', () => {
    const simbolo = f.simbolos?.[0];
    expect(simbolo?.vistas).toEqual(['planta']);
    expect(simbolo?.plano).toBe('xy');
    expect(simbolo?.substituiGeometria).toBe(true);
    expect(simbolo?.primitivos).toEqual([
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'L / 2' },
      { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'L * 0.2' },
    ]);
  });
});

describe('marcadores de prumada (ficha M42)', () => {
  const ESPERADOS: ReadonlyArray<readonly [string, string, string, readonly number[], number, string]> = [
    ['fam_prumada_af', 'agua_fria', 'Água fria', [20, 25, 32, 40, 50], 25, 'mat_pvc'],
    ['fam_prumada_aq', 'agua_quente', 'Água quente', [15, 22, 28, 35, 42], 22, 'mat_pvc'],
    ['fam_prumada_esgoto', 'esgoto', 'Esgoto primário', [50, 75, 100, 150], 100, 'mat_pvc'],
    ['fam_prumada_vent', 'ventilacao', 'Ventilação', [40, 50, 75], 50, 'mat_pvc'],
    ['fam_prumada_pluvial', 'pluvial', 'Pluvial', [75, 100, 150], 100, 'mat_pvc'],
    ['fam_prumada_gas', 'gas', 'Gás', [16, 20, 25], 20, 'mat_metal'],
    ['fam_prumada_inc', 'incendio', 'Incêndio', [25, 50, 65, 75, 100], 65, 'mat_metal'],
  ];

  it('cada marcador é conexão de tubo hidrossanitária com IFC de conexão', () => {
    for (const [id] of ESPERADOS) {
      const f = porId(id);
      expect(f.categoria, id).toBe('conexao_tubo');
      expect(f.disciplina, id).toBe('hidrossanitario');
      expect(f.ifc?.classe, id).toBe('IFCPIPEFITTING');
    }
  });

  it('cada marcador tem o DN padrão, os DNs e o sistema da tabela da ficha', () => {
    for (const [id, dominio, sistema, dns, dnPadrao] of ESPERADOS) {
      const f = porId(id);
      const dn = f.parametros.find((p) => p.id === 'DN');
      expect(dn?.tipo, id).toBe('enum');
      expect(dn?.escopo, id).toBe('tipo');
      expect(dn?.opcoes?.map((o) => o.valor), id).toEqual(dns);
      expect(f.tipos.map((t) => t.valores['DN']), id).toEqual(dns);
      expect(f.tipoPadrao, id).toBe(`dn${dnPadrao}`);
      for (const tipo of f.tipos) {
        for (const l of f.ligacoes ?? []) {
          expect(l.dominio, `${id}/${tipo.id}.${l.id}`).toBe(dominio);
          expect(l.sistema, `${id}/${tipo.id}.${l.id}`).toBe(sistema);
        }
      }
    }
  });

  it('cada marcador tem exatamente duas ligações opostas: base (0,0,−1) e topo (0,0,1)', () => {
    for (const [id] of ESPERADOS) {
      const f = porId(id);
      const l = f.ligacoes ?? [];
      expect(l.map((x) => x.id), id).toEqual(['base', 'topo']);
      for (const tipo of f.tipos) {
        const env = ambiente(f, tipo.id);
        const base = ligacao(f, 'base');
        const topo = ligacao(f, 'topo');
        expect(vetor(base.direcao, env), `${id}/${tipo.id}.base`).toEqual([0, 0, -1]);
        expect(vetor(topo.direcao, env), `${id}/${tipo.id}.topo`).toEqual([0, 0, 1]);
        expect(dot(vetor(base.direcao, env), vetor(topo.direcao, env)), `${id}/${tipo.id}`).toBe(-1);

        const pb = vetor(base.posicao, env);
        const pt = vetor(topo.posicao, env);
        expect([pt[0], pt[1]], `${id}/${tipo.id}: mesmo eixo`).toEqual([pb[0], pb[1]]);
        expect(pt[2] - pb[2], `${id}/${tipo.id}: altura do trecho`).toBe(numero('A', env));

        const dn = Number(tipo.valores['DN']);
        expect(numero(base.diametro ?? '0', env), `${id}/${tipo.id}.base`).toBe(dn);
        expect(numero(topo.diametro ?? '0', env), `${id}/${tipo.id}.topo`).toBe(dn);
      }
    }
  });

  it('fam_prumada_af DN 25: base (12,5; 12,5; 0) e topo (12,5; 12,5; 1000), diâmetro 25 em água fria', () => {
    const f = porId('fam_prumada_af');
    expect(f.tipos.map((t) => t.id)).toEqual(['dn20', 'dn25', 'dn32', 'dn40', 'dn50']);
    const env = ambiente(f, 'dn25');

    const base = ligacao(f, 'base');
    expect(vetor(base.posicao, env)).toEqual([12.5, 12.5, 0]);
    expect(numero(base.diametro ?? '0', env)).toBe(25);
    expect([base.dominio, base.sistema, base.fluxo]).toEqual(['agua_fria', 'Água fria', 'ambos']);

    const topo = ligacao(f, 'topo');
    expect(vetor(topo.posicao, env)).toEqual([12.5, 12.5, 1000]);
    expect(numero(topo.diametro ?? '0', env)).toBe(25);
    expect([topo.dominio, topo.sistema, topo.fluxo]).toEqual(['agua_fria', 'Água fria', 'ambos']);
  });

  it('o corpo de cada marcador é um anel DN × (DN − 3) de altura A, com o material da tabela', () => {
    for (const [id, , , , , material] of ESPERADOS) {
      const f = porId(id);
      const tubo = corpo(f, 'tubo');
      expect(tubo.papel, id).toBe('tubo');
      expect(tubo.material, id).toBe(material);
      expect(tubo.forma, id).toEqual({ tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: 'DN', diametroInterno: 'DN - 3' }, comprimento: 'A' });
      expect(tubo.quadro.origem, id).toEqual(['L / 2', 'P / 2', '0']);
    }
  });

  it('o trecho padrão tem 1000 mm de altura, com a faixa 100–6000 e passo 10', () => {
    for (const [id] of ESPERADOS) {
      const f = porId(id);
      const a = f.parametros.find((p) => p.id === 'A');
      expect([a?.padrao, a?.min, a?.max, a?.passo], id).toEqual([1000, 100, 6000, 10]);
      for (const tipo of f.tipos) expect(ambiente(f, tipo.id)['A'], `${id}/${tipo.id}`).toBe(1000);
    }
  });
});
