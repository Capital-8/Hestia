import type { Familia, Parametro, Tipo, Valor } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';

import {
  corpo,
  derivado,
  dimLivre,
  familiaReal,
  inteiroParam,
  ligEletrocalha,
  numeroParam,
  retangulo,
  simboloCaixa,
  simboloPlanta,
  anel,
} from './eletricaReais031Apoio.ts';
import {
  ALTURA_TRAVESSA,
  LARGURA_TRAVESSA,
  corposCruzCalha,
  corposCurvaCalha,
  corposTeCalha,
  corposTeLeito,
  perfilTrilhoReta,
  travessasCurvasLeito,
  trilhoCurvoLeito,
} from './eletricaCalhaForma.ts';

/*
 * Eletrocalhas e leito de cabos reais (ficha elet-duto-real). Perfis de chapa dobrada em U aberto em cima, com perfurações
 * reais representadas por vãos na parede (postes repetidos entre duas faixas contínuas) e fundo em faixas vazadas; leito de
 * cabos em escada: trilhos laterais em C e travessas regulares. Eixos e orientação: ver `eletricaCalhaForma.ts`. Dimensões padrão: 50×50, 100×50, 150×50 e 200×100 mm (largura P × altura A). Valores típicos
 * de mercado (conferir); a geometria é própria e paramétrica.
 */

const IFC_RETA = { classe: 'IFCCABLECARRIERSEGMENT', tipoPredefinido: 'CABLELADDERSEGMENT' } as const;
const IFC_CURVA = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'BEND' } as const;
const IFC_TE = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'TEE' } as const;
const IFC_CRUZ = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'CROSS' } as const;
const IFC_TAMPA = { classe: 'IFCCABLECARRIERSEGMENT', tipoPredefinido: 'CABLETRAYSEGMENT' } as const;
const IFC_SUPORTE = { classe: 'IFCCABLECARRIERFITTING', tipoPredefinido: 'NOTDEFINED' } as const;
const MAT = 'mat_aco_galvanizado';
/** Boca de tê e de cruzamento: as barras retas terminam na própria boca (recuo = distância do centro), não no centro da peça. */
const PONTA: Partial<Ligacao> = { encaixe: { tipo: 'ponta', aceitaMesmoTipo: true } };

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

/** Eletrocalha reta perfilada (U de chapa dobrada), com paredes vazadas e fundo em faixas vazadas. */
export const FAMILIA_ELETROCALHA_RETA_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_perfurada_reta',
  nome: 'Eletrocalha perfilada reta',
  descricao: 'Eletrocalha reta de chapa dobrada em U, padrão 50×50, 100×50, 150×50 e 200×100 mm (largura P × altura A), comprimento L livre. Paredes com passagens vazadas reais (postes repetidos entre duas faixas contínuas), aba de reforço e fundo em faixas. Ligação retangular de eletrocalha nas duas pontas. Valor típico de mercado (conferir).',
  parametros: [
    ...parametrosCalha(),
    derivado('segZ', 'Módulo da aba perfurada', 'L / (2 * nPerf - 1)'),
    inteiroParam('nPerf', 'Quantidade de trechos da aba', 5, 2, 24, 'tipo'),
  ],
  corpos: [
    // Convenção da reta: largura no Y, altura no X, fundo em +X (ver `eletricaCalhaForma.ts`). Parede = faixa inferior e faixa
    // superior contínuas, com postes repetidos entre elas (os vãos são as perfurações); aba de reforço no topo.
    corpo('bandaInfEsq', 'Faixa inferior da parede esquerda', 'corpo', { tipo: 'extrusao', perfil: retangulo('A / 4', 'e'), comprimento: 'L' }, ['A / 2 - A / 8', '-(P / 2) + e / 2', '0'], MAT),
    corpo('bandaInfDir', 'Faixa inferior da parede direita', 'corpo', { tipo: 'extrusao', perfil: retangulo('A / 4', 'e'), comprimento: 'L' }, ['A / 2 - A / 8', 'P / 2 - e / 2', '0'], MAT),
    corpo('bandaSupEsq', 'Faixa superior da parede esquerda', 'corpo', { tipo: 'extrusao', perfil: retangulo('A / 4', 'e'), comprimento: 'L' }, ['-A / 2 + A / 8', '-(P / 2) + e / 2', '0'], MAT),
    corpo('bandaSupDir', 'Faixa superior da parede direita', 'corpo', { tipo: 'extrusao', perfil: retangulo('A / 4', 'e'), comprimento: 'L' }, ['-A / 2 + A / 8', 'P / 2 - e / 2', '0'], MAT),
    corpo('ladoEsq', 'Poste da parede esquerda', 'corpo', { tipo: 'extrusao', perfil: retangulo('A / 2', 'e'), comprimento: 'segZ' }, ['0', '-(P / 2) + e / 2', '(i - 1) * 2 * segZ'], MAT, undefined, { repetir: 'nPerf' }),
    corpo('ladoDir', 'Poste da parede direita', 'corpo', { tipo: 'extrusao', perfil: retangulo('A / 2', 'e'), comprimento: 'segZ' }, ['0', 'P / 2 - e / 2', '(i - 1) * 2 * segZ'], MAT, undefined, { repetir: 'nPerf' }),
    corpo('abaEsq', 'Aba de reforço esquerda', 'corpo', { tipo: 'extrusao', perfil: retangulo('e', 'min(10, P / 6)'), comprimento: 'L' }, ['-A / 2 + e / 2', '-(P / 2) + min(10, P / 6) / 2', '0'], MAT),
    corpo('abaDir', 'Aba de reforço direita', 'corpo', { tipo: 'extrusao', perfil: retangulo('e', 'min(10, P / 6)'), comprimento: 'L' }, ['-A / 2 + e / 2', 'P / 2 - min(10, P / 6) / 2', '0'], MAT),
    corpo('fundoEsq', 'Faixa do fundo esquerda', 'corpo', { tipo: 'extrusao', perfil: retangulo('e', 'P / 4'), comprimento: 'L' }, ['A / 2 - e / 2', '-(3 * P / 8)', '0'], MAT),
    corpo('fundoMeio', 'Faixa do fundo central', 'corpo', { tipo: 'extrusao', perfil: retangulo('e', 'P / 4'), comprimento: 'L' }, ['A / 2 - e / 2', '0', '0'], MAT),
    corpo('fundoDir', 'Faixa do fundo direita', 'corpo', { tipo: 'extrusao', perfil: retangulo('e', 'P / 4'), comprimento: 'L' }, ['A / 2 - e / 2', '3 * P / 8', '0'], MAT),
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

/** Curva 90° de eletrocalha perfilada: revolução do perfil U (com aba) sobre arco de raio Rc = 2 P. */
export const FAMILIA_ELETROCALHA_CURVA_REAL: Familia = familiaReal({
  id: 'fam_eletrocalha_perfurada_curva',
  nome: 'Curva 90° de eletrocalha perfilada',
  descricao: 'Curva de 90° de eletrocalha perfilada em U, padrão 50×50, 100×50, 150×50 e 200×100 mm, raio Rc = 2 P. Ponta A na origem (sai para −Z) e ponta B em (Rc, 0, Rc) (sai para +X). Ligação retangular de eletrocalha nas duas pontas. Valor típico de mercado (conferir).',
  parametros: [
    derivado('Rc', 'Raio de curva', '2 * P'),
    ...parametrosCalha({ lPadrao: 250 }),
  ],
  corpos: corposCurvaCalha(MAT, 90),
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
  corpos: corposTeCalha(MAT),
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0 - Ce'], ['0', '0', '-1'], PONTA),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'Ce'], ['0', '0', '1'], PONTA),
    ligEletrocalha('c', 'Ramal C', ['Ce', '0', '0'], ['1', '0', '0'], PONTA),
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
  corpos: corposCruzCalha(MAT),
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0 - Ce'], ['0', '0', '-1'], PONTA),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'Ce'], ['0', '0', '1'], PONTA),
    ligEletrocalha('c', 'Ponta C', ['0 - Ce', '0', '0'], ['-1', '0', '0'], PONTA),
    ligEletrocalha('d', 'Ponta D', ['Ce', '0', '0'], ['1', '0', '0'], PONTA),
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
  descricao: 'Leito de cabos reto com trilhos laterais de chapa e travessas repetidas, padrão 50×50, 100×50, 150×50 e 200×100 mm, comprimento L livre. Escada: dois trilhos em C e travessas regulares (no mínimo `nTrav`, mais em trecho longo); as aberturas entre as travessas são reais; duas pontas de ligação retangular de eletrocalha. Valor típico de mercado (conferir).',
  parametros: [
    ...parametrosCalha(),
    inteiroParam('nTrav', 'Quantidade de travessas', 5, 2, 16, 'tipo'),
    // Número efetivo: o `nTrav` é o mínimo; em trecho longo a escada ganha travessas para o passo não passar de ~400 mm.
    derivado('nT', 'Travessas no trecho', 'max(nTrav, ceil(L / 400))'),
    derivado('passo', 'Passo entre travessas', 'L / nT'),
    derivado('larguraTrav', 'Largura da travessa', LARGURA_TRAVESSA),
  ],
  corpos: [
    // Convenção da reta: largura no Y, altura no X, fundo em +X. Trilhos em C (aberto para dentro) e travessas no fundo, uma no
    // meio de cada módulo do trecho (o passo continua o mesmo através da emenda de duas peças).
    corpo('trilhoEsq', 'Trilho lateral esquerdo', 'corpo', { tipo: 'extrusao', perfil: perfilTrilhoReta(-1), comprimento: 'L' }, ['0', '0', '0'], MAT),
    corpo('trilhoDir', 'Trilho lateral direito', 'corpo', { tipo: 'extrusao', perfil: perfilTrilhoReta(1), comprimento: 'L' }, ['0', '0', '0'], MAT),
    corpo('travessa', 'Travessa do leito', 'corpo', { tipo: 'extrusao', perfil: retangulo(ALTURA_TRAVESSA, 'P - 2 * e'), comprimento: 'larguraTrav' }, ['A / 2 - A / 10', '0', '(i - 0.5) * passo - larguraTrav / 2'], MAT, undefined, { repetir: 'nT' }),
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

/** Leito de cabos em curva de 90°: dois trilhos em C por revolução e travessas radiais regulares. */
export const FAMILIA_LEITO_CABOS_CURVA: Familia = familiaReal({
  id: 'fam_leito_cabos_curva',
  nome: 'Curva 90° de leito de cabos',
  descricao: 'Curva de 90° de leito de cabos, padrão 50×50, 100×50, 150×50 e 200×100 mm, raio Rc = 2 P, com dois trilhos curvos e travessas. Ponta A na origem e ponta B em (Rc, 0, Rc). Duas ligações retangulares de eletrocalha. Valor típico de mercado (conferir).',
  parametros: [
    derivado('Rc', 'Raio de curva', '2 * P'),
    ...parametrosCalha({ lPadrao: 250 }),
  ],
  corpos: [
    trilhoCurvoLeito('trilhoEsq', 'Trilho externo', -1, MAT, 90),
    trilhoCurvoLeito('trilhoDir', 'Trilho interno', 1, MAT, 90),
    travessasCurvasLeito(MAT, 90, 3),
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

/** Curva 45° de eletrocalha perfilada (ficha 031): revolução do perfil U (com aba) sobre arco de 45°, raio Rc = 2 P. */
export const FAMILIA_ELETROCALHA_PERFURADA_CURVA45: Familia = familiaReal({
  id: 'fam_eletrocalha_perfurada_curva45',
  nome: 'Curva 45° de eletrocalha perfilada',
  descricao: 'Curva de 45° de eletrocalha perfilada em U, padrão 50×50, 100×50, 150×50 e 200×100 mm, raio Rc = 2 P. Ponta A na origem (sai para −Z) e ponta B desviada 45°. Valor típico de mercado (conferir).',
  parametros: [derivado('Rc', 'Raio de curva', '2 * P'), derivado('T45', 'Tangente da curva de 45°', 'Rc * tan(22.5)'), ...parametrosCalha({ lPadrao: 250 })],
  corpos: corposCurvaCalha(MAT, 45),
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0'], ['0', '0', '-1']),
    ligEletrocalha('b', 'Ponta B', ['T45 * sin(45)', '0', 'T45 + T45 * cos(45)'], ['sin(45)', '0', 'cos(45)']),
  ],
  ifc: IFC_CURVA,
  tipos: tiposCalha((d) => ({ L: 2.5 * d.P, e: 1.5 })),
  tipoPadrao: 'c100x50',
  simbolos: [simboloCaixa('0', '-P / 2', 'L', 'P / 2')],
});

/** Curva 45° do leito de cabos (ficha 031): dois trilhos em C por revolução sobre arco de 45°, raio Rc = 2 P, e travessas radiais. */
export const FAMILIA_LEITO_CABOS_CURVA45: Familia = familiaReal({
  id: 'fam_leito_cabos_curva45',
  nome: 'Curva 45° de leito de cabos',
  descricao: 'Curva de 45° de leito de cabos, padrão 50×50, 100×50, 150×50 e 200×100 mm, raio Rc = 2 P, com dois trilhos curvos e travessas radiais. Ponta A na origem e ponta B desviada 45°. Valor típico de mercado (conferir).',
  parametros: [derivado('Rc', 'Raio de curva', '2 * P'), derivado('T45', 'Tangente da curva de 45°', 'Rc * tan(22.5)'), ...parametrosCalha({ lPadrao: 250 })],
  corpos: [
    trilhoCurvoLeito('trilhoEsq', 'Trilho externo', -1, MAT, 45),
    trilhoCurvoLeito('trilhoDir', 'Trilho interno', 1, MAT, 45),
    travessasCurvasLeito(MAT, 45, 2),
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
  parametros: [
    derivado('Ce', 'Distância do centro à ponta', '2 * P'),
    // Travessas regulares (~400 mm): número par no principal (nenhuma no centro, que é a boca do ramal) e módulos do ramal.
    derivado('nP', 'Travessas no principal', 'max(2, 2 * ceil(Ce / 400))'),
    derivado('nR', 'Travessas no ramal', 'max(1, ceil((Ce - P / 2) / 400))'),
    ...parametrosCalha({ lPadrao: 400 }),
  ],
  corpos: corposTeLeito(MAT),
  ligacoes: [
    ligEletrocalha('a', 'Ponta A', ['0', '0', '0 - Ce'], ['0', '0', '-1'], PONTA),
    ligEletrocalha('b', 'Ponta B', ['0', '0', 'Ce'], ['0', '0', '1'], PONTA),
    ligEletrocalha('c', 'Ramal C', ['Ce', '0', '0'], ['1', '0', '0'], PONTA),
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
