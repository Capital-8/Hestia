import { criarCorpoPadrao, FAMILIA_FORMATO, FAMILIA_VERSAO, validarFamilia, type Corpo, type Familia, type FormaCorpo, type Laco } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { dentroDoLaco, type Pt } from './corposLaco.ts';
import { resolverFamilia } from './resolver.ts';

function familia(corpos: Corpo[], L = '600'): Familia {
  return {
    formato: FAMILIA_FORMATO, versao: FAMILIA_VERSAO, id: 'fam_formas', nome: 'Formas', categoria: 'movel', unidade: 'mm',
    hospedagem: 'nivel', origem: 'centro', parametros: [{ id: 'L', nome: 'Largura', tipo: 'comprimento', padrao: L }],
    tipos: [], planos: [], pecas: [], aninhados: [], ferragens: [], corpos,
  } as unknown as Familia;
}

const corpo = (forma: FormaCorpo, id = 'c'): Corpo => ({ id, nome: id, papel: 'corpo', forma, quadro: { origem: ['0', '0', '0'] } });

function resolver(f: Familia) {
  const res = resolverFamilia(f);
  const corpos = res.corpos ?? [];
  const malha = malhaDosCorpos(corpos);
  return { res, corpos, malha, erros: [...res.erros.map((e) => e.mensagem), ...malha.erros] };
}

/** Arestas sem par depois de soldar por posição (0 = fechada). */
function abertas(positions: number[], indices: number[]): number {
  const chave = (i: number): string => [0, 1, 2].map((e) => Math.round(positions[i * 3 + e]! * 2e5)).join(',');
  const usos = new Map<string, number>();
  for (let t = 0; t < indices.length; t += 3) {
    const v = [0, 1, 2].map((k) => chave(indices[t + k]!));
    for (let k = 0; k < 3; k++) {
      const a = v[k]!, b = v[(k + 1) % 3]!;
      if (a !== b) usos.set(a < b ? `${a}|${b}` : `${b}|${a}`, (usos.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...usos.values()].filter((n) => n !== 0).length;
}

function volume(p: number[], ind: number[]): number {
  let s = 0;
  for (let t = 0; t < ind.length; t += 3) {
    const [a, b, c] = [ind[t]! * 3, ind[t + 1]! * 3, ind[t + 2]! * 3];
    s += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) + p[a + 1]! * (p[b + 2]! * p[c]! - p[b]! * p[c + 2]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return s / 6;
}

function caixa(p: number[]) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  p.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3]!, v); max[i % 3] = Math.max(max[i % 3]!, v); });
  return { min, max };
}

const secoes: FormaCorpo = {
  tipo: 'secoes',
  secoes: [
    { perfil: { tipo: 'circulo', diametro: '200' }, posicao: '0' },
    { perfil: { tipo: 'retangulo', largura: 'L', altura: '300', raio: '60' }, posicao: '150' },
    { perfil: { tipo: 'poligono', pontos: [['-100', '-80'], ['100', '-80'], ['0', '90']] }, posicao: '400' },
  ],
};

describe('forma "secoes"', () => {
  it('liga perfis com números de pontos diferentes numa malha fechada, para fora', () => {
    const { malha, erros } = resolver(familia([corpo(secoes)]));
    expect(erros).toEqual([]);
    expect(abertas(malha.solidas.positions, malha.solidas.indices)).toBe(0);
    expect(volume(malha.solidas.positions, malha.solidas.indices)).toBeGreaterThan(0.01);
    for (let i = 0; i < malha.solidas.normals.length; i += 3) {
      expect(Math.hypot(malha.solidas.normals[i]!, malha.solidas.normals[i + 1]!, malha.solidas.normals[i + 2]!)).toBeCloseTo(1, 5);
    }
  });

  it('acompanha o parâmetro e não ultrapassa as seções', () => {
    for (const L of [400, 900]) {
      const c = caixa(resolver(familia([corpo(secoes)], String(L))).malha.solidas.positions);
      expect(c.max[0]! - c.min[0]!).toBeCloseTo(L / 1000, 3);
      expect(c.max[2]! - c.min[2]!).toBeCloseTo(0.4, 6);
    }
  });

  it('ponta arredondada encolhe dentro do comprimento e continua fechada', () => {
    const r = resolver(familia([corpo({ ...secoes, arredondarInicio: '40', arredondarFim: '30' } as FormaCorpo)]));
    expect(r.erros).toEqual([]);
    expect(abertas(r.malha.solidas.positions, r.malha.solidas.indices)).toBe(0);
    expect(caixa(r.malha.solidas.positions).max[2]).toBeCloseTo(0.4, 6);
  });

  it('segue um caminho e recusa posições fora de ordem e perfil oco', () => {
    const curvo: FormaCorpo = {
      tipo: 'secoes',
      secoes: [{ perfil: { tipo: 'circulo', diametro: '80' }, posicao: '0' }, { perfil: { tipo: 'circulo', diametro: '40' }, posicao: '100' }],
      caminho: { pontos: [['0', '0', '0'], ['0', '0', '300'], ['300', '0', '300']], raios: ['100'] },
    };
    const r = resolver(familia([corpo(curvo)]));
    expect(r.erros).toEqual([]);
    expect(abertas(r.malha.solidas.positions, r.malha.solidas.indices)).toBe(0);
    expect(caixa(r.malha.solidas.positions).max[0]).toBeCloseTo(0.3, 3);
    const ruim = { ...curvo, caminho: undefined, secoes: [curvo.tipo === 'secoes' ? curvo.secoes[1]! : null!, curvo.tipo === 'secoes' ? curvo.secoes[0]! : null!] } as FormaCorpo;
    expect(resolver(familia([corpo(ruim)])).erros[0]).toContain('depois da anterior');
    const oco: FormaCorpo = { tipo: 'secoes', secoes: [{ perfil: { tipo: 'anel', diametroExterno: '80', diametroInterno: '40' }, posicao: '0' }, { perfil: { tipo: 'circulo', diametro: '40' }, posicao: '100' }] };
    expect(validarFamilia(familia([corpo(oco)])).map((p) => p.mensagem).join()).toContain('não aceitam furos');
  });
});

describe('perfil "contorno"', () => {
  const chapa = (furos: Laco[]): FormaCorpo => ({
    tipo: 'extrusao', comprimento: '18', arredondarArestas: '3',
    perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: [['-200', '-200'], ['200', '-200'], ['220', '100'], ['0', '220'], ['-220', '100']], cantos: [0, 1] }, furos },
  });
  const dois: Laco[] = [{ tipo: 'circulo', diametro: '80' }, { tipo: 'retangulo', centro: ['0', '-120'], largura: 'L/3', altura: '40', raio: '20' }];

  it('extruda com vários furos, fechada, e o arredondamento alarga o furo na face', () => {
    const r = resolver(familia([corpo(chapa(dois))]));
    expect(r.erros).toEqual([]);
    expect(abertas(r.malha.solidas.positions, r.malha.solidas.indices)).toBe(0);
    const p = r.malha.solidas.positions;
    let naFace = Infinity, noMeio = Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const d = Math.hypot(p[i]!, p[i + 1]!);
      if (p[i + 2]! < 1e-6) naFace = Math.min(naFace, d);
      if (Math.abs(p[i + 2]! - 0.003) < 1e-6) noMeio = Math.min(noMeio, d);
    }
    expect(naFace).toBeCloseTo(0.043, 4);
    expect(noMeio).toBeCloseTo(0.04, 4);
  });

  it('recusa furo fora do contorno e furos sobrepostos', () => {
    expect(resolver(familia([corpo(chapa([{ tipo: 'circulo', centro: ['300', '0'], diametro: '80' }]))])).erros[0]).toContain('sai do contorno');
    expect(resolver(familia([corpo(chapa([{ tipo: 'circulo', diametro: '80' }, { tipo: 'circulo', centro: ['30', '0'], diametro: '80' }]))])).erros[0]).toContain('sobrepõem');
  });
});

type Grelha = Extract<FormaCorpo, { tipo: 'grelha' }>;
const grelha = (extra: Partial<Grelha>): Grelha => ({
  tipo: 'grelha', contorno: { tipo: 'retangulo', largura: 'L', altura: '300', raio: '90' }, espessura: '20', margem: '20', padrao: 'rasgos', passo: '30', abertura: '18', ...extra,
});

describe('forma "grelha"', () => {
  it.each(['rasgos', 'furos', 'furosAlongados'] as const)('%s: placa fechada com as aberturas dentro da margem', (padrao) => {
    const r = resolver(familia([corpo(grelha({ padrao, alternado: true, travessas: '2' }))]));
    expect(r.erros).toEqual([]);
    expect(abertas(r.malha.solidas.positions, r.malha.solidas.indices)).toBe(0);
    const forma = r.corpos[0]!.forma;
    if (forma.tipo !== 'extrusao') throw new Error('esperava extrusão');
    expect(forma.perfil.furos.length).toBeGreaterThan(5);
    for (const f of forma.perfil.furos) {
      for (let i = 0; i < f.length; i += 2) {
        expect(Math.abs(f[i]!)).toBeLessThanOrEqual(0.3 - 0.02 + 1e-5);
        expect(Math.abs(f[i + 1]!)).toBeLessThanOrEqual(0.15 - 0.02 + 1e-5);
      }
    }
  });

  it('por padrão descarta o furo que não cabe inteiro; "cortados" acrescenta os parciais', () => {
    const contar = (bordas?: 'cortados'): number => {
      const f = resolver(familia([corpo(grelha({ padrao: 'furos', ...(bordas ? { bordas } : {}) }))])).corpos[0]!.forma;
      return f.tipo === 'extrusao' ? f.perfil.furos.length : 0;
    };
    expect(contar('cortados')).toBeGreaterThan(contar());
  });

  const aletas = (extra: Partial<Grelha> = {}) => {
    const r = resolver(familia([corpo(grelha({ padrao: 'aletas', passo: '34', abertura: '22', inclinacao: '35', ...extra }))]));
    expect(r.erros).toEqual([]);
    const f = r.corpos[0]!.forma;
    if (f.tipo !== 'aletas') throw new Error('esperava aletas');
    return { ...r, f };
  };
  const pts = (l: number[]): Pt[] => Array.from({ length: l.length / 2 }, (_, i): Pt => [l[i * 2]!, l[i * 2 + 1]!]);

  it('toda lâmina termina dentro da moldura, seguindo o contorno também nos cantos redondos', () => {
    const { f, malha } = aletas();
    const limite = pts(f.limite[0]!);
    const util = pts(f.moldura.furos[0]!);
    const p = malha.solidas.positions;
    const e = f.espessura;
    // Vértices das lâminas: os das cotas rebaixadas.
    const pontas = new Map<number, { min: number; max: number }>();
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i + 2]! - e * 0.06) > 1e-6) continue;
      const q: Pt = [p[i]!, p[i + 1]!];
      expect(dentroDoLaco([q[0] * 0.999, q[1] * 0.999], limite)).toBe(true);
      const linha = Math.round(q[1] * 1e4);
      const v = pontas.get(linha) ?? { min: Infinity, max: -Infinity };
      pontas.set(linha, { min: Math.min(v.min, q[0]), max: Math.max(v.max, q[0]) });
    }
    expect(pontas.size).toBeGreaterThan(6);
    // Em cada altura, as duas pontas passam da área aberta: entram na moldura (sem vão no canto).
    for (const [linha, v] of pontas) {
      expect(dentroDoLaco([v.min, linha / 1e4], util)).toBe(false);
      expect(dentroDoLaco([v.max, linha / 1e4], util)).toBe(false);
    }
    expect(abertas(p, malha.solidas.indices)).toBe(0);
  });

  it('com travessas as lâminas continuam inteiras e há montante real que as sustenta', () => {
    const sem = aletas().f;
    const com = aletas({ travessas: '2', larguraTravessa: '14' }).f;
    expect(com.laminas).toEqual(sem.laminas);
    expect(com.montantes).toHaveLength(2);
    for (const m of com.montantes) {
      const ys = pts(m).map((q) => q[1]);
      expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0.26);
    }
  });

  it('o montante entra na moldura, passa à frente das lâminas e elas o atravessam sem interrupção', () => {
    const { f, malha } = aletas({ travessas: '1', larguraTravessa: '14' });
    const util = pts(f.moldura.furos[0]!);
    for (const q of pts(f.montantes[0]!)) expect(dentroDoLaco(q, util)).toBe(false);
    const p = malha.solidas.positions;
    let frenteMontante = 0, frenteLamina = 0;
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i + 2]! - f.espessura * 0.975) < 1e-6) frenteMontante++;
      if (Math.abs(p[i + 2]! - f.espessura * 0.94) < 1e-6) {
        frenteLamina++;
        // Nenhuma ponta de lâmina perto do montante: ela só termina na moldura.
        expect(Math.abs(p[i]!)).toBeGreaterThan(0.05);
      }
    }
    expect(frenteMontante).toBeGreaterThan(0);
    expect(frenteLamina).toBeGreaterThan(0);
  });

  it('recusa passo menor que a abertura e margem que não deixa área', () => {
    expect(resolver(familia([corpo(grelha({ passo: '10' }))])).erros[0]).toContain('maior que a abertura');
    expect(resolver(familia([corpo(grelha({ margem: '200' }))])).erros[0]).toContain('margem');
  });
});

describe('percurso suave e fechado', () => {
  const friso = (suave: boolean): FormaCorpo => ({
    tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '10' },
    caminho: { pontos: [['-100', '0', '-100'], ['100', '0', '-100'], ['100', '0', '100'], ['-100', '0', '100']], fechado: true, ...(suave ? { suave: true } : { raios: ['20', '20'] }) },
  });

  it.each([true, false])('fecha o anel sem tampas (suave=%s)', (suave) => {
    const r = resolver(familia([corpo(friso(suave))]));
    expect(r.erros).toEqual([]);
    expect(abertas(r.malha.solidas.positions, r.malha.solidas.indices)).toBe(0);
  });

  it('arredonda os quatro cantos de um percurso fechado, inclusive o primeiro', () => {
    const f = friso(false);
    if (f.tipo !== 'varredura') throw new Error('esperava varredura');
    f.caminho.raios = ['20', '20', '20', '20'];
    const forma = resolver(familia([corpo(f)])).corpos[0]!.forma;
    if (forma.tipo !== 'varredura') throw new Error('esperava varredura');
    const p = forma.caminho.pontos;
    for (const [x, z] of [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1], [-0.1, 0.1]]) {
      let perto = Infinity;
      for (let i = 0; i < p.length; i += 3) perto = Math.min(perto, Math.hypot(p[i]! - x!, p[i + 2]! - z!));
      expect(perto).toBeGreaterThan(0.007);
    }
  });

  it('a validação aceita um raio por vértice no percurso fechado e recusa no aberto', () => {
    const forma = (fechado: boolean): FormaCorpo => ({
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '12' },
      caminho: { pontos: [['0', '0', '0'], ['200', '0', '0'], ['200', '0', '300'], ['0', '0', '300']], raios: ['40', '40', '40', '40'], ...(fechado ? { fechado } : {}) },
    });
    const doCaminho = (fechado: boolean) => validarFamilia(familia([corpo(forma(fechado))])).filter((p) => p.onde.includes('raios'));
    expect(doCaminho(true)).toEqual([]);
    expect(doCaminho(false)).toHaveLength(1);
  });

  it('como vazio, abre um sulco que reduz o volume da frente', () => {
    const frente = corpo({ tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '400', altura: '400' }, comprimento: '20' }, 'frente');
    frente.quadro = { origem: ['0', '0', '0'], rotacao: ['90', '0', '0'] };
    const inteiro = resolver(familia([frente])).malha.solidas;
    const sulcado = resolver(familia([frente, { ...corpo(friso(true), 'sulco'), vazio: true, quadro: { origem: ['0', '-20', '0'] } }])).malha.solidas;
    expect(volume(sulcado.positions, sulcado.indices)).toBeLessThan(volume(inteiro.positions, inteiro.indices) - 1e-6);
  });
});

describe('curva suave por poucos pontos', () => {
  const erroDaElipse = (pontos: number[], passo: number, a: number, b: number, v: number): number => {
    let maior = 0;
    for (let i = 0; i < pontos.length; i += passo) maior = Math.max(maior, Math.abs(Math.hypot(pontos[i]! / a, pontos[i + v]! / b) - 1));
    return maior;
  };

  it.each([[100, 100], [160, 90]])('quatro pontos dão círculo/elipse %i × %i no contorno e no percurso', (a, b) => {
    const xy: [string, string][] = [[`${a}`, '0'], ['0', `${b}`], [`-${a}`, '0'], ['0', `-${b}`]];
    const chapa: FormaCorpo = { tipo: 'extrusao', comprimento: '10', perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: xy } } };
    const f = resolver(familia([corpo(chapa)])).corpos[0]!.forma;
    if (f.tipo !== 'extrusao') throw new Error('esperava extrusão');
    expect(erroDaElipse(f.perfil.externo, 2, a / 1000, b / 1000, 1)).toBeLessThan(0.002);
    const anel: FormaCorpo = { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '8' }, caminho: { pontos: xy.map(([x, z]) => [x, '0', z]), suave: true, fechado: true } };
    const g = resolver(familia([corpo(anel)])).corpos[0]!.forma;
    if (g.tipo !== 'varredura') throw new Error('esperava varredura');
    expect(erroDaElipse(g.caminho.pontos, 3, a / 1000, b / 1000, 2)).toBeLessThan(0.002);
    expect(g.caminho.pontos.length / 3).toBeGreaterThan(64);
  });
});

describe('corpos padrão das formas novas', () => {
  it.each(['secoes', 'grelha'] as const)('%s resolve sem avisos', (tipo) => {
    const f = familia([criarCorpoPadrao(tipo, 'c', { movel: true })]);
    expect(validarFamilia(f).filter((p) => p.onde.startsWith('corpos'))).toEqual([]);
    expect(resolver(f).erros).toEqual([]);
  });
});
