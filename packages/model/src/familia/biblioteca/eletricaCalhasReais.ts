import type { Familia, Parametro, Tipo, Valor } from '../tipos.ts';

import {
  corpo,
  derivado,
  dimLivre,
  familiaReal,
  inteiroParam,
  ligEletrocalha,
  numeroParam,
  perfilU,
  perfilUVarredura,
  retangulo,
  simboloCaixa,
  simboloPlanta,
  anel,
} from './eletricaReais031Apoio.ts';

/*
 * Eletrocalhas e leito de cabos reais (ficha elet-duto-real). Perfis de chapa dobrada em U, com perfurações reais
 * representadas por trechos de aba repetidos (`repetir`) e fundo em faixas vazadas; leito de cabos com trilhos laterais
 * e travessas repetidas. Dimensões padrão: 50×50, 100×50, 150×50 e 200×100 mm (largura P × altura A). Valores típicos
 * de mercado (conferir); a geometria é própria e paramétrica.
 */

const IFC_RETA = { classe: 'IFCCABLECARRIERSEGMENT', tipoPredefinido: 'CABLELADDERSEGMENT' } as const;
const IFC_CURVA = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'BEND' } as const;
const IFC_TE = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'TEE' } as const;
const IFC_CRUZ = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'CROSS' } as const;
const IFC_TAMPA = { classe: 'IFCCABLECARRIERSEGMENT', tipoPredefinido: 'CABLETRAYSEGMENT' } as const;
const IFC_SUPORTE = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'NOTDEFINED' } as const;
const MAT = 'mat_aco_galvanizado';

/** Dimensões padrão da eletrocalha (mm): largura P × altura A. */
export const CALHA_DIMENSOES: ReadonlyArray<{ id: string; nome: string; P: number; A: number }> = [
  { id: 'c50x50', nome: '50 × 50 mm', P: 50, A: 50 },
  { id: 'c100x50', nome: '100 × 50 mm', P: 100, A: 50 },
  { id: 'c150x50', nome: '150 × 50 mm', P: 150, A: 50 },
  { id: 'c200x100', nome: '200 × 100 mm', P: 200, A: 100 },
];

function compTipo(id: string, nome: string, padrao: number): Parametro {
  return dimLivre(id, nome, padrao);
}

function tiposCalha(extra: (d: { P: number; A: number }) => Record<string, Valor>): Tipo[] {
  return CALHA_DIMENSOES.map((d) => ({ id: d.id, nome: d.nome, valores: { P: d.P, A: d.A, ...extra(d) } }));
}

function parametrosCalha(opcoes: { lPadrao?: number } = {}): Parametro[] {
  return [
    dimLivre('L', 'Comprimento', opcoes.lPadrao ?? 2000, 50, 6000),
    dimLivre('A', 'Altura', 50),
    dimLivre('P', 'Largura', 100),
    numeroParam('e', 'Espessura da chapa (mm)', 1.5, 0.5, 6, 0.1, 'tipo', 'Dimensões'),
  ];
}

/** Eletrocalha reta perfilada (U de chapa dobrada), com abas laterais e fundo em faixas vazadas. */
export const FAMILIA_ELETROCALHA_RETA_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_perfurada_reta',
  nome: 'Eletrocalha perfilada reta',
  descricao: 'Eletrocalha reta de chapa dobrada em U, padrão 50×50, 100×50, 150×50 e 200×100 mm (largura P × altura A), comprimento L livre. Abas laterais com passagens vazadas reais (trechos repetidos) e fundo em faixas. Ligação retangular de eletrocalha nas duas pontas. Valor típico de mercado (conferir).',
  parametros: [
    ...parametrosCalha(),
    derivado('segZ', 'Módulo da aba perfurada', 'L / (2 * nPerf - 1)'),
    inteiroParam('nPerf', 'Quantidade de trechos da aba', 5, 2, 24, 'tipo'),
  ],
  corpos: [
    corpo('ladoEsq', 'Aba lateral esquerda', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'e', altura: 'A' }, comprimento: 'segZ' }, ['-(P / 2) + e / 2', '0', '(i - 1) * 2 * segZ'], MAT, undefined, { repetir: 'nPerf' }),
    corpo('ladoDir', 'Aba lateral direita', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'e', altura: 'A' }, comprimento: 'segZ' }, ['P / 2 - e / 2', '0', '(i - 1) * 2 * segZ'], MAT, undefined, { repetir: 'nPerf' }),
    corpo('fundoEsq', 'Faixa do fundo esquerda', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P / 5', altura: 'e' }, comprimento: 'L' }, ['-P / 3', '-A / 2 + e / 2', '0'], MAT),
    corpo('fundoMeio', 'Faixa do fundo central', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P / 5', altura: 'e' }, comprimento: 'L' }, ['0', '-A / 2 + e / 2', '0'], MAT),
    corpo('fundoDir', 'Faixa do fundo direita', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P / 5', altura: 'e' }, comprimento: 'L' }, ['P / 3', '-A / 2 + e / 2', '0'], MAT),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'L'], ['0', '0', '1']),
  ],
  ifc: IFC_RETA,
  tipos: tiposCalha(() => ({ L: 2000, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('-P / 2', '-A / 2', 'P / 2', 'A / 2')],
});

/** Curva 90° de eletrocalha perfilada: varredura do perfil U sobre arco de raio Rc = 2 P. */
export const FAMILIA_ELETROCALHA_CURVA_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_perfurada_curva',
  nome: 'Curva 90° de eletrocalha perfilada',
  descricao: 'Curva de 90° de eletrocalha perfilada em U, padrão 50×50, 100×50, 150×50 e 200×100 mm, raio Rc = 2 P. Ponta A na origem (sai para −Z) e ponta B em (Rc, 0, Rc) (sai para +X). Ligação retangular de eletrocalha nas duas pontas. Valor típico de mercado (conferir).',
  parametros: [
    derivado('Rc', 'Raio de curva', '2 * P'),
    ...parametrosCalha({ lPadrao: 250 }),
  ],
  corpos: [
    corpo(
      'curva',
      'Curva da eletrocalha',
      'conexao',
      {
        tipo: 'varredura',
        perfil: perfilUVarredura('P', 'A', 'e'),
        caminho: { pontos: [['0', '0', '0'], ['0', '0', 'Rc'], ['Rc', '0', 'Rc']], raios: ['Rc'], segmentosPorCurva: '8' },
      },
      ['0', '0', '0'],
      MAT,
    ),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['Rc', '0', 'Rc'], ['1', '0', '0']),
  ],
  ifc: IFC_CURVA,
  tipos: tiposCalha((d) => ({ L: 2.5 * d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('0', '-P / 2', 'L', 'P / 2')],
});

/** Tê de eletrocalha perfilada: principal ao longo de Z (pontas A e B) e ramal em +X (ponta C), U aberto em cima. */
export const FAMILIA_ELETROCALHA_TE_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_perfurada_te',
  nome: 'Tê de eletrocalha perfilada',
  descricao: 'Tê de eletrocalha perfilada em U, padrão 50×50, 100×50, 150×50 e 200×100 mm: principal ao longo de Z (pontas A e B) e ramal em +X (ponta C). Três ligações retangulares de eletrocalha. Valor típico de mercado (conferir).',
  parametros: [
    derivado('Ce', 'Distância do centro à ponta', '2 * P'),
    ...parametrosCalha({ lPadrao: 400 }),
  ],
  corpos: [
    corpo('principal', 'Principal', 'conexao', { tipo: 'extrusao', perfil: perfilU('P', 'A', 'e'), comprimento: '2 * Ce' }, ['0', '0', '0 - Ce'], MAT),
    corpo('ramal', 'Ramal', 'conexao', { tipo: 'extrusao', perfil: perfilU('P', 'A', 'e'), comprimento: 'Ce' }, ['0', '0', '0'], MAT, ['0', '90', '0']),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0 - Ce'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'Ce'], ['0', '0', '1']),
    ligEletrocalha('c', 'Ramal C', ['Ce', '0', '0'], ['1', '0', '0']),
  ],
  ifc: IFC_TE,
  tipos: tiposCalha((d) => ({ L: 4 * d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('0', '-P / 2', 'L', 'P / 2')],
});

/** Cruzamento de eletrocalha perfilada: quatro pontas (A/B em Z, C/D em X), U aberto em cima. */
export const FAMILIA_ELETROCALHA_CRUZAMENTO_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_perfurada_cruzamento',
  nome: 'Cruzamento de eletrocalha perfilada',
  descricao: 'Cruzamento de eletrocalha perfilada em U, padrão 50×50, 100×50, 150×50 e 200×100 mm: corrida em Z (pontas A e B) e travessa em X (pontas C e D), com quatro ligações retangulares de eletrocalha. Valor típico de mercado (conferir).',
  parametros: [
    derivado('Ce', 'Distância do centro à ponta', '2 * P'),
    ...parametrosCalha({ lPadrao: 400 }),
  ],
  corpos: [
    corpo('corridaZ', 'Corrida em Z', 'conexao', { tipo: 'extrusao', perfil: perfilU('P', 'A', 'e'), comprimento: '2 * Ce' }, ['0', '0', '0 - Ce'], MAT),
    corpo('corridaX', 'Travessa em X', 'conexao', { tipo: 'extrusao', perfil: perfilU('P', 'A', 'e'), comprimento: '2 * Ce' }, ['0 - Ce', '0', '0'], MAT, ['0', '90', '0']),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0 - Ce'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'Ce'], ['0', '0', '1']),
    ligEletrocalha('c', 'Ponta C', ['0 - Ce', '0', '0'], ['-1', '0', '0']),
    ligEletrocalha('d', 'Ponta D', ['Ce', '0', '0'], ['1', '0', '0']),
  ],
  ifc: IFC_CRUZ,
  tipos: tiposCalha((d) => ({ L: 4 * d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('0 - P', '-P', 'P', 'P')],
});

/** Tampa de eletrocalha perfilada: chapa plana com abas rebaixadas e duas pontas de ligação. */
export const FAMILIA_ELETROCALHA_TAMPA_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_tampa',
  nome: 'Tampa de eletrocalha perfilada',
  descricao: 'Tampa de eletrocalha perfilada, padrão 50×50, 100×50, 150×50 e 200×100 mm: chapa plana com abas laterais rebaixadas e comprimento L livre. Duas pontas de ligação retangular de eletrocalha. Valor típico de mercado (conferir).',
  parametros: [...parametrosCalha({ lPadrao: 2000 }), derivado('borda', 'Altura da aba da tampa', 'min(12, A / 3)')],
  corpos: [
    corpo('chapa', 'Chapa da tampa', 'tampa', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P', altura: 'e' }, comprimento: 'L' }, ['0', '0', '0'], MAT),
    corpo('abaEsq', 'Aba lateral esquerda', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'e', altura: 'borda' }, comprimento: 'L' }, ['-(P / 2) + e / 2', 'borda / 2', '0'], MAT),
    corpo('abaDir', 'Aba lateral direita', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'e', altura: 'borda' }, comprimento: 'L' }, ['P / 2 - e / 2', 'borda / 2', '0'], MAT),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'L'], ['0', '0', '1']),
  ],
  ifc: IFC_TAMPA,
  tipos: tiposCalha(() => ({ L: 2000, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('-P / 2', '-e / 2 - borda', 'P / 2', 'e / 2')],
});

/** Suporte de parede em cantoneira para eletrocalha (altura de instalação padrão 2,00 m). */
export const FAMILIA_ELETROCALHA_SUPORTE_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_suporte',
  nome: 'Suporte de parede para eletrocalha',
  descricao: 'Suporte em cantoneira para eletrocalha, padrão 50×50, 100×50, 150×50 e 200×100 mm: base de fixação na parede e braço horizontal com altura de instalação padrão hInst = 2000 mm. Duas ligações retangulares de eletrocalha. Valor típico de mercado (conferir).',
  hospedagem: 'parede',
  parametros: [
    compTipo('A', 'Altura do suporte', 100),
    compTipo('P', 'Largura do suporte', 100),
    numeroParam('e', 'Espessura da chapa (mm)', 2, 1, 6, 0.5, 'tipo', 'Dimensões'),
    derivado('Bra', 'Comprimento do braço', 'P * 0.8'),
    dimLivre('hInst', 'Altura de instalação (piso → base)', 2000, 0, 3000),
    dimLivre('L', 'Largura', 100),
  ],
  corpos: [
    corpo('base', 'Base na parede', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P', altura: 'A' }, comprimento: 'e' }, ['0', '0', 'hInst + A / 2'], MAT, ['90', '0', '0']),
    corpo('braco', 'Braço horizontal', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P', altura: 'e' }, comprimento: 'Bra' }, ['0', '0', 'hInst + A'], MAT, ['90', '0', '0']),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Apoio A', ['0', '0 - Bra / 2', 'hInst + A'], ['0', '0', '1']),
    ligEletrocalha('b', 'Apoio B', ['0', '0 - Bra / 2', 'hInst'], ['0', '0', '-1']),
  ],
  ifc: IFC_SUPORTE,
  tipos: tiposCalha((d) => ({ L: d.P, A: Math.max(50, d.P), P: d.P, e: 2 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('-P / 2', '-Bra', 'P / 2', '0')],
});

/** Tirante de suspensão da eletrocalha: haste vertical e porca de fixação, preso ao forro (`montagemTeto`). */
export const FAMILIA_ELETROCALHA_TIRANTE_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_tirante',
  nome: 'Tirante de suspensão para eletrocalha',
  descricao: 'Tirante de suspensão para eletrocalha, padrão 50×50, 100×50, 150×50 e 200×100 mm: haste vertical com porca e gancho, nascendo com o topo rente ao forro (montagem no teto, eixo vertical). Duas ligações retangulares de eletrocalha. Valor típico de mercado (conferir).',
  montagemTeto: { modo: 'sobreposta' },
  parametros: [
    compTipo('A', 'Comprimento da haste', 300),
    compTipo('P', 'Largura do suporte', 100),
    numeroParam('e', 'Espessura da chapa (mm)', 1.5, 0.5, 6, 0.1, 'tipo', 'Dimensões'),
    derivado('Diam', 'Diâmetro da haste', '8'),
    dimLivre('L', 'Largura', 100),
  ],
  corpos: [
    corpo('haste', 'Haste de suspensão', 'corpo', { tipo: 'extrusao', perfil: anel('Diam', 'Diam - 2', '10'), comprimento: 'A - 12' }, ['0', '0', '0'], MAT),
    corpo('porca', 'Porca e arruela', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P / 4', altura: 'P / 4' }, comprimento: '6' }, ['0', '0', 'A - 12'], MAT),
    corpo('gancho', 'Gancho de apoio', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'P / 3', altura: 'e' }, comprimento: '6' }, ['0', '0', 'A - 6'], MAT),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Apoio inferior', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Apoio superior', ['0', '0', 'A'], ['0', '0', '1']),
  ],
  ifc: IFC_SUPORTE,
  tipos: tiposCalha((d) => ({ L: d.P, A: 300, P: d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloPlanta('Tirante (planta)', [{ tipo: 'circulo', centro: ['0', '0'], raio: 'max(P / 8, 6)' }])],
});

/** Leito de cabos reto: trilhos laterais e travessas repetidas (aberturas reais entre as travessas). */
export const FAMILIA_LEITO_CABOS_RETA: Familia = familiaReal({
  id: 'fam_leito_cabos_reta',
  nome: 'Leito de cabos reto',
  descricao: 'Leito de cabos reto com trilhos laterais de chapa e travessas repetidas, padrão 50×50, 100×50, 150×50 e 200×100 mm, comprimento L livre. As aberturas entre as travessas são reais; duas pontas de ligação retangular de eletrocalha. Valor típico de mercado (conferir).',
  parametros: [
    ...parametrosCalha(),
    inteiroParam('nTrav', 'Quantidade de travessas', 5, 2, 16, 'tipo'),
    derivado('passo', 'Passo entre travessas', '(L - 2 * e) / (nTrav - 1)'),
    derivado('larguraTrav', 'Largura da travessa', '2 * e'),
  ],
  corpos: [
    corpo('trilhoEsq', 'Trilho lateral esquerdo', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'e', altura: 'A' }, comprimento: 'L' }, ['-(P / 2) + e / 2', '0', '0'], MAT),
    corpo('trilhoDir', 'Trilho lateral direito', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'e', altura: 'A' }, comprimento: 'L' }, ['P / 2 - e / 2', '0', '0'], MAT),
    corpo('travessa', 'Travessa do leito', 'corpo', { tipo: 'extrusao', perfil: retangulo('P - e', 'A / 5'), comprimento: '4 * e' }, ['0', '-A / 2 + A / 10', 'e + (i - 1) * passo'], MAT, undefined, { repetir: 'nTrav' }),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'L'], ['0', '0', '1']),
  ],
  ifc: IFC_RETA,
  tipos: tiposCalha(() => ({ L: 2000, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('-P / 2', '-A / 2', 'P / 2', 'A / 2')],
});

/** Leito de cabos em curva de 90°: trilhos curvos e travessas radiais (varredura de perfil retangular). */
export const FAMILIA_LEITO_CABOS_CURVA: Familia = familiaReal({
  id: 'fam_leito_cabos_curva',
  nome: 'Curva 90° de leito de cabos',
  descricao: 'Curva de 90° de leito de cabos, padrão 50×50, 100×50, 150×50 e 200×100 mm, raio Rc = 2 P, com dois trilhos curvos e travessas. Ponta A na origem e ponta B em (Rc, 0, Rc). Duas ligações retangulares de eletrocalha. Valor típico de mercado (conferir).',
  parametros: [
    derivado('Rc', 'Raio de curva', '2 * P'),
    ...parametrosCalha({ lPadrao: 250 }),
  ],
  corpos: [
    corpo(
      'trilhoEsq',
      'Trilho externo',
      'corpo',
      { tipo: 'varredura', perfil: { tipo: 'retangulo', largura: 'A', altura: 'e' }, caminho: { pontos: [['0', '0', '0'], ['0', '0', 'Rc'], ['Rc', '0', 'Rc']], raios: ['Rc'], segmentosPorCurva: '8' } },
      ['-(P / 2) + e / 2', '0', '0'],
      MAT,
    ),
    corpo(
      'trilhoDir',
      'Trilho interno',
      'corpo',
      { tipo: 'varredura', perfil: { tipo: 'retangulo', largura: 'A', altura: 'e' }, caminho: { pontos: [['0', '0', '0'], ['0', '0', 'Rc'], ['Rc', '0', 'Rc']], raios: ['Rc'], segmentosPorCurva: '8' } },
      ['P / 2 - e / 2', '0', '0'],
      MAT,
    ),
    // Travessas radiais (9 posições, de 0° a 90° em passos de 11,25°): centradas no arco, girada em torno de Y, entre as
    // laterais (comprimento P − e, até a linha de centro dos trilhos) e com altura de A/5 (espessura legível).
    corpo(
      'travessa',
      'Travessa do leito',
      'corpo',
      { tipo: 'extrusao', perfil: retangulo('P - e', 'A / 5'), comprimento: '4 * e' },
      ['Rc - Rc * cos((i - 1) * 11.25) - 2 * e * sin((i - 1) * 11.25)', '-A / 2 + A / 10', 'Rc * sin((i - 1) * 11.25) - 2 * e * cos((i - 1) * 11.25)'],
      MAT,
      ['0', '(i - 1) * 11.25', '0'],
      { repetir: '9' },
    ),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['Rc', '0', 'Rc'], ['1', '0', '0']),
  ],
  ifc: IFC_CURVA,
  tipos: tiposCalha((d) => ({ L: 2.5 * d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('0', '-P / 2', 'L', 'P / 2')],
});

/** Curva 45° de eletrocalha perfilada (ficha 031): varredura do perfil U sobre arco de 45°, raio Rc = 2 P. */
export const FAMILIA_ELETROCALHA_PERFURADA_CURVA45: Familia = familiaReal({
  id: 'fam_eletrocalha_perfurada_curva45',
  nome: 'Curva 45° de eletrocalha perfilada',
  descricao: 'Curva de 45° de eletrocalha perfilada em U, padrão 50×50, 100×50, 150×50 e 200×100 mm, raio Rc = 2 P. Ponta A na origem (sai para −Z) e ponta B desviada 45°. Valor típico de mercado (conferir).',
  parametros: [derivado('Rc', 'Raio de curva', '2 * P'), derivado('T45', 'Tangente da curva de 45°', 'Rc * tan(22.5)'), ...parametrosCalha({ lPadrao: 250 })],
  corpos: [
    corpo(
      'curva',
      'Curva da eletrocalha',
      'conexao',
      {
        tipo: 'varredura',
        perfil: perfilU('P', 'A', 'e'),
        caminho: { pontos: [['0', '0', '0'], ['0', '0', 'T45'], ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)']], raios: ['Rc'], segmentosPorCurva: '8' },
      },
      ['0', '0', '0'],
      MAT,
    ),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)'], ['sin(45)', '0', 'cos(45)']),
  ],
  ifc: IFC_CURVA,
  tipos: tiposCalha((d) => ({ L: 2.5 * d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('0', '-P / 2', 'L', 'P / 2')],
});

/** Curva 45° do leito de cabos (ficha 031): dois trilhos curvos sobre arco de 45°, raio Rc = 2 P. */
export const FAMILIA_LEITO_CABOS_CURVA45: Familia = familiaReal({
  id: 'fam_leito_cabos_curva45',
  nome: 'Curva 45° de leito de cabos',
  descricao: 'Curva de 45° de leito de cabos, padrão 50×50, 100×50, 150×50 e 200×100 mm, raio Rc = 2 P, com dois trilhos curvos. Ponta A na origem e ponta B desviada 45°. Valor típico de mercado (conferir).',
  parametros: [derivado('Rc', 'Raio de curva', '2 * P'), derivado('T45', 'Tangente da curva de 45°', 'Rc * tan(22.5)'), ...parametrosCalha({ lPadrao: 250 })],
  corpos: [
    corpo(
      'trilhoEsq',
      'Trilho externo',
      'corpo',
      { tipo: 'varredura', perfil: { tipo: 'retangulo', largura: 'A', altura: 'e' }, caminho: { pontos: [['0', '0', '0'], ['0', '0', 'T45'], ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)']], raios: ['Rc'], segmentosPorCurva: '8' } },
      ['-(P / 2) + e / 2', '0', '0'],
      MAT,
    ),
    corpo(
      'trilhoDir',
      'Trilho interno',
      'corpo',
      { tipo: 'varredura', perfil: { tipo: 'retangulo', largura: 'A', altura: 'e' }, caminho: { pontos: [['0', '0', '0'], ['0', '0', 'T45'], ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)']], raios: ['Rc'], segmentosPorCurva: '8' } },
      ['P / 2 - e / 2', '0', '0'],
      MAT,
    ),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)'], ['sin(45)', '0', 'cos(45)']),
  ],
  ifc: IFC_CURVA,
  tipos: tiposCalha((d) => ({ L: 2.5 * d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('0', '-P / 2', 'L', 'P / 2')],
});

/** Tê de leito de cabos (ficha 031): principal ao longo de Z (pontas A e B) e ramal em +X (ponta C), com trilhos e travessas. */
export const FAMILIA_LEITO_CABOS_TE: Familia = familiaReal({
  id: 'fam_leito_cabos_te',
  nome: 'Tê de leito de cabos',
  descricao: 'Tê de leito de cabos, padrão 50×50, 100×50, 150×50 e 200×100 mm: principal ao longo de Z (pontas A e B) e ramal em +X (ponta C), cada ramo com dois trilhos e travessas repetidas. Três ligações retangulares de eletrocalha. Valor típico de mercado (conferir).',
  parametros: [derivado('Ce', 'Distância do centro à ponta', '2 * P'), ...parametrosCalha({ lPadrao: 400 })],
  corpos: [
    corpo('trilhoEsqP', 'Trilho do principal (esquerdo)', 'corpo', { tipo: 'extrusao', perfil: retangulo('e', 'A'), comprimento: '2 * Ce' }, ['-(P / 2) + e / 2', '0', '0 - Ce'], MAT),
    corpo('trilhoDirP', 'Trilho do principal (direito)', 'corpo', { tipo: 'extrusao', perfil: retangulo('e', 'A'), comprimento: '2 * Ce' }, ['P / 2 - e / 2', '0', '0 - Ce'], MAT),
    corpo('travessaP', 'Travessa do principal', 'corpo', { tipo: 'extrusao', perfil: retangulo('P - e', 'A / 5'), comprimento: '4 * e' }, ['0', '-A / 2 + A / 10', '0 - Ce + e + (i - 1) * (2 * Ce - 4 * e) / 8'], MAT, undefined, { repetir: '9' }),
    corpo('trilhoEsqR', 'Trilho do ramal (esquerdo)', 'conexao', { tipo: 'extrusao', perfil: retangulo('e', 'A'), comprimento: 'Ce' }, ['0', '0', '-(P / 2) + e / 2'], MAT, ['0', '90', '0']),
    corpo('trilhoDirR', 'Trilho do ramal (direito)', 'conexao', { tipo: 'extrusao', perfil: retangulo('e', 'A'), comprimento: 'Ce' }, ['0', '0', 'P / 2 - e / 2'], MAT, ['0', '90', '0']),
    corpo('travessaR', 'Travessa do ramal', 'conexao', { tipo: 'extrusao', perfil: retangulo('P - e', 'A / 5'), comprimento: '4 * e' }, ['e + (i - 1) * (Ce - 4 * e) / 8', '-A / 2 + A / 10', '0'], MAT, ['0', '90', '0'], { repetir: '9' }),
  ],
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0 - Ce'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'Ce'], ['0', '0', '1']),
    ligEletrocalha('c', 'Ramal C', ['Ce', '0', '0'], ['1', '0', '0']),
  ],
  ifc: IFC_TE,
  tipos: tiposCalha((d) => ({ L: 4 * d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('0', '-P / 2', 'L', 'P / 2')],
});

/** Eletrocalhas e leitos de cabos reais (registrados na biblioteca MEP). */
export const CALHAS_REAIS: Familia[] = [
  FAMILIA_ELETROCALHA_RETA_REAL,
  FAMILIA_ELETROCALHA_CURVA_REAL,
  FAMILIA_ELETROCALHA_TE_REAL,
  FAMILIA_ELETROCALHA_PERFURADA_CURVA45,
  FAMILIA_ELETROCALHA_CRUZAMENTO_REAL,
  FAMILIA_ELETROCALHA_TAMPA_REAL,
  FAMILIA_ELETROCALHA_SUPORTE_REAL,
  FAMILIA_ELETROCALHA_TIRANTE_REAL,
  FAMILIA_LEITO_CABOS_RETA,
  FAMILIA_LEITO_CABOS_CURVA,
  FAMILIA_LEITO_CABOS_CURVA45,
  FAMILIA_LEITO_CABOS_TE,
];
