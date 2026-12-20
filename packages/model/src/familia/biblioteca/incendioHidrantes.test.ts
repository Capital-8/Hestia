import { describe, expect, it } from 'vitest';
import { tentar, type Env } from '../expressao.ts';
import type { Familia, Valor } from '../tipos.ts';
import type { Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { validarFamilia } from '../validar.ts';
import { BIBLIOTECA_MEP } from './index.ts';
import { INCENDIO_HIDRANTES } from './incendioHidrantes.ts';
import { FAMILIA_TUBO_AGUA_FRIA } from './tuboAguaFria.ts';

/*
 * Ficha M91: hidrantes (abrigo, mangotinho e registro de recalque) e chuveiro automático pendente. Este teste fica no modelo
 * (sem o motor): confere o cadastro, a validação, o domínio e o sistema de cada ligação, os números literais de posição e de
 * DN dos tipos padrão, as peças e os símbolos de planta (retângulo com a sigla e círculo com as diagonais do chuveiro).
 */

const IDS = ['fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho', 'fam_inc_hidrante_recalque', 'fam_inc_sprinkler_pendente'];

/** Tipos de cada família que têm símbolo de texto, com a sigla literal que sai no símbolo. */
const SIGLA: Readonly<Record<string, string>> = {
  fam_inc_hidrante_abrigo: 'H',
  fam_inc_hidrante_mangotinho: 'M',
  fam_inc_hidrante_recalque: 'RR',
};

/** Opções de DN de cada família (literal da ficha). */
const OPCOES_DN: Readonly<Record<string, readonly number[]>> = {
  fam_inc_hidrante_abrigo: [40, 65],
  fam_inc_hidrante_mangotinho: [25, 32],
  fam_inc_hidrante_recalque: [65, 75],
  fam_inc_sprinkler_pendente: [25],
};

/** Quantas ligações cada família tem (a biblioteca exige 2; o chuveiro automático tem 1). */
const LIGACOES: Readonly<Record<string, number>> = {
  fam_inc_hidrante_abrigo: 2,
  fam_inc_hidrante_mangotinho: 2,
  fam_inc_hidrante_recalque: 2,
  fam_inc_sprinkler_pendente: 1,
};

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
  const f = INCENDIO_HIDRANTES.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

const ligacao = (f: Familia, id: string): Ligacao => {
  const l = f.ligacoes?.find((x) => x.id === id);
  if (!l) throw new Error(`ligação ausente: ${f.id}.${id}`);
  return l;
};

/** Regra C4 (domínio): ligação sem `aceita` só casa com o próprio domínio. */
const dominiosAceitos = (l: Ligacao): readonly string[] => l.aceita ?? [l.dominio];

describe('hidrantes e chuveiro automático (ficha M91): cadastro', () => {
  it('são 4 famílias com os ids da ficha, nesta ordem', () => {
    expect(INCENDIO_HIDRANTES.map((f) => f.id)).toEqual(IDS);
  });

  it('as 4 estão registradas em BIBLIOTECA_MEP', () => {
    const ids = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const id of IDS) expect(ids.has(id)).toBe(true);
  });

  for (const f of INCENDIO_HIDRANTES) {
    it(`${f.id}: valida sem erro, equipamento de hidrossanitário, IFC de terminal de incêndio`, () => {
      expect(validarFamilia(f).filter((p) => p.nivel === 'erro')).toEqual([]);
      expect(f.categoria).toBe('equipamento');
      expect(f.disciplina).toBe('hidrossanitario');
      // A etiqueta 'equipamento' entra em `nova` e sai nos conectores (a `Familia` não guarda a etiqueta).
      expect(f.conectores?.every((c) => c.etiqueta === 'equipamento')).toBe(true);
      expect(f.ifc?.classe).toBe('IFCFIRESUPPRESSIONTERMINAL');
      expect(f.tipos.length).toBeGreaterThan(0);
      expect(f.tipoPadrao).toBe(f.tipos[0]?.id);
    });

    it(`${f.id}: todas as ligações no domínio incêndio, sistema "Incêndio", com o DN do tipo`, () => {
      const ligacoes = f.ligacoes ?? [];
      expect(ligacoes.length).toBe(LIGACOES[f.id]);
      for (const l of ligacoes) {
        expect(l.dominio).toBe('incendio');
        expect(l.sistema).toBe('Incêndio');
        expect(l.secao).toBe('redonda');
        expect(l.diametro).toBe('DN');
        expect(['entrada', 'saida', 'ambos']).toContain(l.fluxo);
      }
    });

    it(`${f.id}: DN é enum de escopo tipo com as opções da ficha`, () => {
      const dn = f.parametros.find((p) => p.id === 'DN');
      expect(dn?.tipo).toBe('enum');
      expect(dn?.escopo).toBe('tipo');
      expect(dn?.opcoes?.map((o) => o.valor)).toEqual(OPCOES_DN[f.id]);
      for (const tipo of f.tipos) expect(OPCOES_DN[f.id]).toContain(tipo.valores['DN']);
    });

    for (const tipo of f.tipos) {
      it(`${f.id} tipo ${tipo.id}: fórmulas numéricas e ligações com DN positivo`, () => {
        const env = ambiente(f, tipo.id);
        for (const p of f.parametros) {
          if (p.formula === undefined) continue;
          const r = tentar(p.formula, env);
          expect(r.ok && typeof r.valor === 'number' && Number.isFinite(r.valor), `${f.id}/${tipo.id}: ${p.id}`).toBe(true);
        }
        const dn = Number(tipo.valores['DN']);
        for (const l of f.ligacoes ?? []) {
          expect(numero(l.diametro ?? '0', env), `${f.id}/${l.id}`).toBe(dn);
        }
      });
    }
  }
});

describe('hidrantes e chuveiro automático (ficha M91): números dos tipos padrão', () => {
  it('abrigo hid_65: entrada em (200, 0, 1300) DN 65 e passagem em (400, 0, 1300)', () => {
    const f = porId('fam_inc_hidrante_abrigo');
    const env = ambiente(f, 'hid_65');

    expect(numero('DN', env)).toBe(65);
    expect(numero('L', env)).toBe(600);
    expect(numero('A', env)).toBe(900);
    expect(numero('P', env)).toBe(200);
    expect(numero('hInst', env)).toBe(700);
    expect(numero('hReg', env)).toBe(1300);

    const entrada = ligacao(f, 'entrada');
    expect(vetor(entrada.posicao, env)).toEqual([200, 0, 1300]);
    expect(vetor(entrada.direcao, env)).toEqual([0, 1, 0]);
    expect(entrada.fluxo).toBe('entrada');
    expect(numero(entrada.diametro ?? '0', env)).toBe(65);

    const passagem = ligacao(f, 'passagem');
    expect(vetor(passagem.posicao, env)).toEqual([400, 0, 1300]);
    expect(vetor(passagem.direcao, env)).toEqual([0, 1, 0]);
    expect(passagem.fluxo).toBe('saida');
    expect(numero(passagem.diametro ?? '0', env)).toBe(65);
  });

  it('abrigo: caixa de 600 × 200 × 900 encostada na parede (y = −200..0) e porta de 600 × 10 × 900 à frente', () => {
    const f = porId('fam_inc_hidrante_abrigo');
    const env = ambiente(f, 'hid_65');

    const caixa = f.pecas.find((p) => p.id === 'caixa');
    if (!caixa) throw new Error('abrigo sem caixa');
    expect(caixa.origem.map((e) => numero(e, env))).toEqual([0, -200, 700]);
    expect(caixa.tamanho.map((e) => numero(e, env))).toEqual([600, 200]);
    expect(numero(caixa.espessura, env)).toBe(900);
    expect(caixa.material).toBe('mat_metal');

    const porta = f.pecas.find((p) => p.id === 'porta');
    if (!porta) throw new Error('abrigo sem porta');
    expect(porta.origem.map((e) => numero(e, env))).toEqual([0, -210, 700]);
    expect(porta.tamanho.map((e) => numero(e, env))).toEqual([600, 10]);
    expect(numero(porta.espessura, env)).toBe(900);
    expect(porta.material).toBe('mat_metal');
  });

  it('mangotinho mgt25: entrada em (170, 0, 1200) DN 25 e passagem em (330, 0, 1200)', () => {
    const f = porId('fam_inc_hidrante_mangotinho');
    const env = ambiente(f, 'mgt25');

    expect(numero('DN', env)).toBe(25);
    expect(numero('L', env)).toBe(500);
    expect(numero('A', env)).toBe(700);
    expect(numero('P', env)).toBe(250);
    expect(numero('hReg', env)).toBe(1200);

    expect(vetor(ligacao(f, 'entrada').posicao, env)).toEqual([170, 0, 1200]);
    expect(vetor(ligacao(f, 'passagem').posicao, env)).toEqual([330, 0, 1200]);
    expect(numero(ligacao(f, 'entrada').diametro ?? '0', env)).toBe(25);
    expect(ligacao(f, 'passagem').fluxo).toBe('saida');
  });

  it('mangotinho: carretel de 250 × 125 × 350 em (125, −187,5, 975), dentro da caixa na sala', () => {
    const f = porId('fam_inc_hidrante_mangotinho');
    const env = ambiente(f, 'mgt25');

    const carretel = f.pecas.find((p) => p.id === 'carretel');
    if (!carretel) throw new Error('mangotinho sem carretel');
    expect(carretel.origem.map((e) => numero(e, env))).toEqual([125, -187.5, 975]);
    expect(carretel.tamanho.map((e) => numero(e, env))).toEqual([250, 125]);
    expect(numero(carretel.espessura, env)).toBe(350);
    expect(carretel.material).toBe('mat_preto');
    expect(carretel.contorno?.tipo).toBe('poligono');
  });

  it('recalque rec65: rua em (200, 0, 200) para −Y e rede em (200, 300, 200) para +Y', () => {
    const f = porId('fam_inc_hidrante_recalque');
    const env = ambiente(f, 'rec65');

    expect(numero('DN', env)).toBe(65);
    expect(numero('L', env)).toBe(400);
    expect(numero('P', env)).toBe(300);
    expect(numero('A', env)).toBe(400);

    const rua = ligacao(f, 'rua');
    expect(vetor(rua.posicao, env)).toEqual([200, 0, 200]);
    expect(vetor(rua.direcao, env)).toEqual([0, -1, 0]);
    expect(rua.fluxo).toBe('entrada');
    expect(numero(rua.diametro ?? '0', env)).toBe(65);

    const rede = ligacao(f, 'rede');
    expect(vetor(rede.posicao, env)).toEqual([200, 300, 200]);
    expect(vetor(rede.direcao, env)).toEqual([0, 1, 0]);
    expect(rede.fluxo).toBe('saida');
  });

  it('chuveiro spk25: entrada em (30, 30, 2390) para +Z, DN 25', () => {
    const f = porId('fam_inc_sprinkler_pendente');
    const env = ambiente(f, 'spk25');

    expect(numero('L', env)).toBe(60);
    expect(numero('P', env)).toBe(60);
    expect(numero('A', env)).toBe(90);
    expect(numero('hInst', env)).toBe(2300);

    const entrada = ligacao(f, 'entrada');
    expect(vetor(entrada.posicao, env)).toEqual([30, 30, 2390]);
    expect(vetor(entrada.direcao, env)).toEqual([0, 0, 1]);
    expect(entrada.fluxo).toBe('entrada');
    expect(numero(entrada.diametro ?? '0', env)).toBe(25);
  });

  it('chuveiro: corpo de 30 × 30 × 82 em (15, 15, 2308) e defletor de 60 × 60 × 8 em (0, 0, 2300)', () => {
    const f = porId('fam_inc_sprinkler_pendente');
    const env = ambiente(f, 'spk25');

    const corpo = f.pecas.find((p) => p.id === 'corpo');
    if (!corpo) throw new Error('chuveiro sem corpo');
    expect(corpo.origem.map((e) => numero(e, env))).toEqual([15, 15, 2308]);
    expect(corpo.tamanho.map((e) => numero(e, env))).toEqual([30, 30]);
    expect(numero(corpo.espessura, env)).toBe(82);
    expect(corpo.contorno?.tipo).toBe('poligono');

    const defletor = f.pecas.find((p) => p.id === 'deflector');
    if (!defletor) throw new Error('chuveiro sem defletor');
    expect(defletor.origem.map((e) => numero(e, env))).toEqual([0, 0, 2300]);
    expect(defletor.tamanho.map((e) => numero(e, env))).toEqual([60, 60]);
    expect(numero(defletor.espessura, env)).toBe(8);
    expect(defletor.contorno?.tipo).toBe('poligono');
  });
});

describe('hidrantes e chuveiro automático (ficha M91): símbolo de planta', () => {
  for (const f of INCENDIO_HIDRANTES.filter((x) => x.id !== 'fam_inc_sprinkler_pendente')) {
    it(`${f.id}: retângulo L × P com o texto ${SIGLA[f.id]} no centro`, () => {
      const env = ambiente(f, f.tipoPadrao ?? '');
      const simbolo = f.simbolos?.[0];
      if (!simbolo) throw new Error(`${f.id} sem símbolo`);
      expect(simbolo.substituiGeometria).toBe(true);
      expect(simbolo.vistas).toEqual(['planta']);
      expect(simbolo.plano).toBe('xy');

      const retangulo = simbolo.primitivos.find((p) => p.tipo === 'polilinha');
      if (!retangulo || retangulo.tipo !== 'polilinha') throw new Error(`${f.id} sem retângulo`);
      expect(retangulo.fechada).toBe(true);
      // Peça de parede tem o corpo em y = −P..0; o registro de recalque (piso/caixa) ocupa y = 0..P.
      const sinalY = f.hospedagem === 'parede' ? -1 : 1;
      const cantos = retangulo.pontos.map(([x, y]) => [numero(x, env), numero(y, env)]);
      expect(cantos).toEqual([
        [0, 0],
        [numero('L', env), 0],
        [numero('L', env), sinalY * numero('P', env)],
        [0, sinalY * numero('P', env)],
      ]);

      const texto = simbolo.primitivos.find((p) => p.tipo === 'texto');
      if (!texto || texto.tipo !== 'texto') throw new Error(`${f.id} sem texto`);
      const r = tentar(texto.texto, env);
      expect(r.ok && r.valor).toBe(SIGLA[f.id]);
      expect(texto.posicao.map((e) => numero(e, env))).toEqual([numero('L', env) / 2, (sinalY * numero('P', env)) / 2]);
    });
  }

  it('abrigo: altura do texto H é 0,8 × P', () => {
    const f = porId('fam_inc_hidrante_abrigo');
    const env = ambiente(f, 'hid_65');
    const texto = f.simbolos?.[0]?.primitivos.find((p) => p.tipo === 'texto');
    if (!texto || texto.tipo !== 'texto') throw new Error('abrigo sem texto');
    expect(numero(texto.altura, env)).toBeCloseTo(160, 9);
  });

  it('chuveiro: círculo de raio L / 2 em (30, 30) e duas diagonais', () => {
    const f = porId('fam_inc_sprinkler_pendente');
    const env = ambiente(f, 'spk25');
    const simbolo = f.simbolos?.[0];
    if (!simbolo) throw new Error('chuveiro sem símbolo');

    const circulo = simbolo.primitivos.find((p) => p.tipo === 'circulo');
    if (!circulo || circulo.tipo !== 'circulo') throw new Error('chuveiro sem círculo');
    expect(circulo.centro.map((e) => numero(e, env))).toEqual([30, 30]);
    expect(numero(circulo.raio, env)).toBe(30);

    const linhas = simbolo.primitivos.filter((p) => p.tipo === 'linha');
    expect(linhas).toHaveLength(2);
    const diagonais = linhas.map((l) => {
      if (l.tipo !== 'linha') throw new Error('primitivo não é linha');
      return [...l.de.map((e) => numero(e, env)), ...l.ate.map((e) => numero(e, env))];
    });
    expect(diagonais).toEqual([
      [0, 0, 60, 60],
      [0, 60, 60, 0],
    ]);
  });
});

describe('hidrantes e chuveiro automático (ficha M91): incompatibilidade com água fria (C4)', () => {
  it('as ligações de incêndio só aceitam incêndio; o tubo de água fria só aceita água fria', () => {
    const aguaFria = FAMILIA_TUBO_AGUA_FRIA;
    const tuboAgua = aguaFria.ligacoes ?? [];
    expect(tuboAgua.length).toBeGreaterThan(0);
    for (const l of tuboAgua) expect(dominiosAceitos(l)).toContain('agua_fria');

    for (const f of INCENDIO_HIDRANTES) {
      for (const l of f.ligacoes ?? []) {
        expect(dominiosAceitos(l)).toEqual(['incendio']);
        expect(dominiosAceitos(l)).not.toContain('agua_fria');
        for (const t of tuboAgua) expect(dominiosAceitos(t)).not.toContain(l.dominio);
      }
    }
  });
});
