import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo } from '../tiposCorpo.ts';
import { bloco, nova } from './novosApoio.ts';
import { caixa } from './geradoresFormas.ts';
import { alca, calc, comCorposNo3d, contar, estofado, medida, numero, opcao } from './geradoresApoio.ts';

/*
 * Gerador de CORTINA (0.2.9), pendurada em trilho ou varão, aberta, meio aberta ou fechada, de um ou dos dois lados.
 * A folha é um pano que cai de verdade (`gerarCortinaCaida`, módulo `tecido.ts`): pregas macias que descem em leve diagonal,
 * mais fundas no alto e abertas na barra, com a barra ondulada pelo comprimento de tecido gasto em cada dobra. O comprimento de
 * pano (largura a cobrir × franzido) é constante: ao abrir, o mesmo pano se junta numa pilha menor e as pregas ficam mais fundas
 * (a amplitude vem de `amplitudeDePrega`: relação entre o pano por prega e a largura por prega) e a malha congelada se estica
 * com a largura da folha, a amplitude e a altura. "Refazer estofado" refaz as pregas com o número de pregas escolhido.
 * Medidas em mm. O material vem do catálogo único (`comp_tecido_voil`, `comp_tecido_blackout`, linho e afins); o voil é
 * marcado como translúcido pelo tipo (o render translúcido fica para depois).
 * Ferragem: trilho de alumínio em perfil C com tampas, patins e ganchos, ou varão com ponteiras, anéis e suportes de parede.
 */

const TIPOS: ReadonlyArray<readonly [string, string]> = [['voil', 'Voil (translúcida)'], ['linho', 'Linho'], ['blackout', 'Blackout (blecaute)']];
const LADOS: ReadonlyArray<readonly [string, string]> = [['dois', 'Duas folhas'], ['esquerda', 'Só esquerda'], ['direita', 'Só direita']];
const SUPORTES: ReadonlyArray<readonly [string, string]> = [['trilho', 'Trilho'], ['varao', 'Varão']];
const BARRAS: ReadonlyArray<readonly [string, string]> = [['piso', 'Até o piso'], ['peitoril', 'Até o peitoril']];
// Tecidos da biblioteca única de materiais; o tipo (voil, linho, blackout) só diz o quanto a cortina deixa passar luz.
const TECIDOS: ReadonlyArray<readonly [string, string]> = [
  ['comp_tecido_voil', 'Voil'],
  ['comp_tecido_linho', 'Linho'],
  ['comp_tecido_blackout', 'Blackout'],
  ['comp_tecido_algodao', 'Algodão'],
  ['comp_tecido_veludo', 'Veludo'],
];
const MAT = 'acabFerragem';
const PREGAS = 10;
// Ponto de partida da malha congelada (tipo padrão: voil meio aberta): largura da folha, profundidade (2 × amplitude + margem) e altura.
const INICIAL = { larguraM: 0.5133, profundidadeM: 0.1042, alturaM: 2.481, fofo: 0, cortina: true, pregas: PREGAS };

function parametros(): Parametro[] {
  return [
    medida('L', 'Largura da janela', 1400, 400, 4000),
    medida('A', 'Altura do trilho (do piso)', 2500, 1200, 3500),
    medida('P', 'Afastamento da parede', 90, 40, 250, 5),
    medida('transp', 'Transpasse de cada lado', 150, 0, 400, 10),
    opcao('tipo', 'Tipo de cortina (passagem de luz)', 'voil', TIPOS),
    opcao('lados', 'Folhas', 'dois', LADOS),
    opcao('suporte', 'Suporte', 'trilho', SUPORTES),
    opcao('barra', 'Barra', 'piso', BARRAS),
    medida('hPeit', 'Altura do peitoril', 900, 300, 1400),
    opcao('acab', 'Tecido (material)', 'comp_tecido_voil', TECIDOS),
    opcao('acabFerragem', 'Trilho / varão (metal)', 'comp_aluminio', [['comp_aluminio', 'Alumínio'], ['comp_grafite', 'Preto'], ['comp_cobre', 'Cobre'], ['comp_carvalho', 'Madeira clara']]),
    numero('abertura', 'Abertura (0 fechada, 1 aberta)', 0.5, 0, 1, 0.05),
    numero('franzido', 'Franzido (pano por vão)', 2.2, 1.2, 3.5, 0.1),
    contar('pregas', 'Número de pregas por folha', PREGAS, 4, 24),
    calc('W', 'Largura do suporte', 'L + 2 * transp'),
    calc('dois', 'Número de folhas', 'lados == "dois" ? 2 : 1'),
    calc('wFecha', 'Largura de cada folha fechada', 'dois == 2 ? W / 2 + 20 : W'),
    calc('wPilha', 'Pilha da folha toda aberta', 'wFecha * 0.29'),
    calc('wP', 'Largura da folha agora', 'wPilha + (wFecha - wPilha) * (1 - abertura)'),
    calc('pano', 'Comprimento de pano por folha', 'wFecha * franzido'),
    calc('porPrega', 'Largura por prega', 'wP / pregas'),
    calc('panoPrega', 'Pano por prega', 'pano / pregas'),
    calc('amp', 'Profundidade da prega', 'min(120, sqrt(max(0, panoPrega * panoPrega - porPrega * porPrega)) / 4)'),
    calc('ampP', 'Profundidade das pregas na pilha', 'min(110, wP * 0.5)'),
    calc('pilha', 'Pano recolhido (pilha)?', 'abertura >= 0.8 ? 1 : 0'),
    calc('zBarra', 'Cota da barra', 'barra == "piso" ? 15 : hPeit + 25'),
    // O pano pende 14 mm abaixo do trilho: ganchos e patins fazem a ponte.
    calc('zTopo', 'Topo do pano', 'A - 4'),
    calc('hPano', 'Altura do pano', 'zTopo - zBarra'),
    calc('yC', 'Plano do pano', 'P / 2'),
    calc('yR', 'Eixo do trilho ou varão', 'yC + 40'),
    calc('nPeca', 'Peças de ferragem por folha', 'pregas + 1'),
  ];
}

/** Folha de pano: malha congelada (pregas macias) esticada por largura da folha, amplitude e altura. */
function folha(id: string, nome: string, x0: string, quando: string, semente: number, pilha = false): Corpo {
  if (pilha) {
    // Pano recolhido: poucas pregas fundas, irregulares e sobrepostas (a malha da folha aberta teria dezenas de vincos finos).
    return estofado(id, nome, {
      largura: 'wP', profundidade: '2 * ampP + 12', altura: 'hPano', fofo: '0', cortina: '1', pregas: '5', semente: String(semente + 10),
    }, { larguraM: 0.2, profundidadeM: 0.232, alturaM: 2.481, fofo: 0, cortina: true, pregas: 5, semente: semente + 10 }, {
      material: 'acab', quando: `(${quando}) && pilha == 1`, quadro: { origem: [x0, 'yR - ampP - 6', 'zBarra'] },
    });
  }
  return estofado(id, nome, {
    largura: 'wP', profundidade: '2 * amp + 12', altura: 'hPano', fofo: '0', cortina: '1', pregas: 'pregas', semente: String(semente),
  }, { ...INICIAL, semente }, { material: 'acab', quando, quadro: { origem: [x0, 'yR - amp - 6', 'zBarra'] } });
}

/** Peças repetidas por prega (patim com gancho no trilho; anel no varão): `i` vai de 1 a `nPeca`. */
function porPrega(id: string, nome: string, x0: string, quando: string, tipo: 'trilho' | 'varao'): Corpo {
  const x = `(${x0}) + (i - 1) * wP / pregas`;
  if (tipo === 'trilho') {
    // Patim dentro do canal do trilho (A + 10 a A + 26) e gancho fino até o pano (A - 4).
    return {
      ...caixa(id, nome, x, 'yR', 'A - 4', '8', '8', '22', '3', '1.5', MAT, { quando, repetir: 'nPeca' }),
    };
  }
  return {
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: '42', diametroInterno: '30', segmentos: '24' }, comprimento: '8', arredondarArestas: '2' },
    quadro: { origem: [x, 'yR + 4', 'A + 14'], rotacao: ['90', '0', '0'] }, material: MAT, quando, repetir: 'nPeca',
  };
}

/** Suporte de parede: placa na parede e braço até o trilho (por cima do perfil) ou até o varão (por baixo, com anel de apoio). */
function suporte(n: string, x: string, quando: string, tipo: 'trilho' | 'varao'): Corpo[] {
  const q = (extra: string): string => `(${quando}) && ${extra}`;
  const sup = tipo === 'trilho' ? 'suporte == "trilho"' : 'suporte == "varao"';
  if (tipo === 'trilho') {
    return [
      caixa(`placa${n}`, `Placa do suporte ${n} (parede)`, x, '4', 'A + 14', '34', '8', '26', '3', '1.5', MAT, { quando: q(sup) }),
      caixa(`braco${n}`, `Braço do suporte ${n}`, x, 'yR / 2 + 4', 'A + 26', '16', 'yR - 8', '8', '2', '1.5', MAT, { quando: q(sup) }),
    ];
  }
  return [
    caixa(`placa${n}`, `Placa do suporte ${n} (parede)`, x, '4', 'A - 12', '44', '8', '52', '4', '2', MAT, { quando: q(sup) }),
    caixa(`braco${n}`, `Braço do suporte ${n}`, x, 'yR / 2 + 4', 'A - 6', '16', 'yR - 8', '10', '2', '1.5', MAT, { quando: q(sup) }),
    {
      id: `colar${n}`, nome: `Colar do suporte ${n} (abraça o varão)`, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: '40', diametroInterno: '28', segmentos: '24' }, comprimento: '16', arredondarArestas: '2' },
      quadro: { origem: [`(${x}) - 8`, 'yR', 'A + 14'], rotacao: ['0', '90', '0'] }, material: MAT, quando: q(sup),
    },
  ];
}

function corpos(): Corpo[] {
  const esq = 'lados != "direita"';
  const dir = 'lados != "esquerda"';
  const T = 'suporte == "trilho"';
  const V = 'suporte == "varao"';
  const out: Corpo[] = [
    folha('folhaEsq', 'Folha esquerda', '0', `(${esq}) && pilha == 0`, 1),
    folha('folhaDir', 'Folha direita', 'W - wP', `(${dir}) && pilha == 0`, 2),
    folha('pilhaEsq', 'Pilha esquerda (pano recolhido)', '0', esq, 1, true),
    folha('pilhaDir', 'Pilha direita (pano recolhido)', 'W - wP', dir, 2, true),
    // Trilho: perfil C (alma por cima, duas abas laterais com o canal para os patins) e tampas nas pontas.
    caixa('trilhoAlma', 'Trilho (alma)', 'W / 2', 'yR', 'A + 23', 'W', '30', '3', '1', '0.5', MAT, { quando: T }),
    caixa('trilhoAbaF', 'Trilho (aba da frente)', 'W / 2', 'yR - 13.5', 'A + 10', 'W', '3', '16', '1', '0.5', MAT, { quando: T }),
    caixa('trilhoAbaT', 'Trilho (aba de trás)', 'W / 2', 'yR + 13.5', 'A + 10', 'W', '3', '16', '1', '0.5', MAT, { quando: T }),
    caixa('trilhoTampaE', 'Tampa do trilho (esquerda)', '-3', 'yR', 'A + 10', '6', '30', '16', '2', '1', MAT, { quando: T }),
    caixa('trilhoTampaD', 'Tampa do trilho (direita)', 'W + 3', 'yR', 'A + 10', '6', '30', '16', '2', '1', MAT, { quando: T }),
    // Varão: tubo de 28 mm com ponteira em cada ponta.
    {
      id: 'varaoCorpo', nome: 'Varão', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '28', segmentos: '28' }, comprimento: 'W + 80' },
      quadro: { origem: ['-40', 'yR', 'A + 14'], rotacao: ['0', '90', '0'] }, material: MAT, quando: V,
    },
    {
      id: 'ponteiraE', nome: 'Ponteira esquerda', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '44', segmentos: '28' }, comprimento: '34', arredondarArestas: '15' },
      quadro: { origem: ['-74', 'yR', 'A + 14'], rotacao: ['0', '90', '0'] }, material: MAT, quando: V,
    },
    {
      id: 'ponteiraD', nome: 'Ponteira direita', papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '44', segmentos: '28' }, comprimento: '34', arredondarArestas: '15' },
      quadro: { origem: ['W + 40', 'yR', 'A + 14'], rotacao: ['0', '90', '0'] }, material: MAT, quando: V,
    },
    porPrega('patimEsq', 'Patim e gancho (esquerda)', '0', `${T} && ${esq}`, 'trilho'),
    porPrega('patimDir', 'Patim e gancho (direita)', 'W - wP', `${T} && ${dir}`, 'trilho'),
    porPrega('anelEsq', 'Anel (esquerda)', '0', `${V} && ${esq}`, 'varao'),
    porPrega('anelDir', 'Anel (direita)', 'W - wP', `${V} && ${dir}`, 'varao'),
  ];
  // Suportes: nas pontas (a 60 mm da tampa), um no meio acima de 1,6 m e dois no terço acima de 3 m.
  out.push(
    ...suporte('1', '60', 'W > 0', 'trilho'), ...suporte('1v', '60', 'W > 0', 'varao'),
    ...suporte('2', 'W - 60', 'W > 0', 'trilho'), ...suporte('2v', 'W - 60', 'W > 0', 'varao'),
    ...suporte('3', 'W / 2', 'W > 1600', 'trilho'), ...suporte('3v', 'W / 2', 'W > 1600', 'varao'),
    ...suporte('4', 'W / 3', 'W > 3000', 'trilho'), ...suporte('4v', 'W / 3', 'W > 3000', 'varao'),
    ...suporte('5', '2 * W / 3', 'W > 3000', 'trilho'), ...suporte('5v', '2 * W / 3', 'W > 3000', 'varao'),
  );
  return out;
}

function pecas(): Peca[] {
  return [
    bloco('suporte', 'Trilho ou varão', '0', 'yR - 15', 'A + 10', 'W', '30', '16', 'comp_aluminio'),
    bloco('panoE', 'Folha esquerda (pano)', '0', 'yR - 6', 'zBarra', 'wP', '12', 'hPano', 'acab', { quando: 'lados != "direita"' }),
    bloco('panoD', 'Folha direita (pano)', 'W - wP', 'yR - 6', 'zBarra', 'wP', '12', 'hPano', 'acab', { quando: 'lados != "esquerda"' }),
  ];
}

export const FAMILIA_GERADOR_CORTINA: Familia = comCorposNo3d(nova({
  id: 'fam_gerador_cortina',
  nome: 'Cortina',
  categoria: 'mobiliario',
  hospedagem: 'parede',
  descricao: 'Cortina pendurada em trilho ou varão, de uma ou duas folhas, aberta, meio aberta ou fechada (abertura de 0 a 1), com pregas calculadas pelo módulo de tecido (pano constante: abrindo, as pregas ficam mais fundas), barra até o piso ou o peitoril e largura da janela mais transpasse. Voil é translúcido.',
  parametros: parametros(),
  pecas: pecas(),
  corpos: corpos(),
  alcas: [alca('alcaAbertura', 'abertura', ['W / 2', 'yR', 'zBarra + hPano * 0.6'], 'x', 0.7, { sentido: -1, passo: 0.05 })],
  ferragens: [{ id: 'gancho', nome: 'Gancho de cortina', quantidade: '20' }],
  tipos: [
    { id: 'voil_aberta', nome: 'Voil meio aberta (duas folhas)', valores: { abertura: 0.5 } },
    { id: 'voil_fechada', nome: 'Voil fechada', valores: { abertura: 0 } },
    { id: 'linho_aberta', nome: 'Linho aberta (varão)', valores: { tipo: 'linho', acab: 'comp_tecido_linho', suporte: 'varao', abertura: 0.9, franzido: 2.4 } },
    { id: 'blackout_fechada', nome: 'Blackout fechada', valores: { tipo: 'blackout', acab: 'comp_tecido_blackout', abertura: 0, franzido: 2 } },
    { id: 'linho_peitoril', nome: 'Linho até o peitoril, uma folha', valores: { tipo: 'linho', acab: 'comp_tecido_linho', barra: 'peitoril', lados: 'esquerda', abertura: 0.3, A: 1500 } },
  ],
  tipoPadrao: 'voil_aberta',
}));

export const GERADORES_CORTINA: Familia[] = [FAMILIA_GERADOR_CORTINA];
