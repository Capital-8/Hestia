import type { Familia, Parametro } from '../tipos.ts';
import type { Corpo, FormaCorpo, PapelCorpo, Ponto3, Perfil } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import { corpoEletrico, deEletrico, dimensao, ESPESSURA_CAIXA, familiaEletrica, ligacaoEletrica, parametroDnEletrico, tiposDn } from './eletricaApoio.ts';
import { simboloCaixaEsquematico } from './mepSimbolosEletrica.ts';
import { comprimento, derivado } from './novosApoio.ts';
import { parametroOrientacaoCaixa } from './eletricaEncaixe.ts';

/*
 * Caixas de embutir e de passagem (ficha elet-caixas). A convenção continua a das caixas antigas: X largura, Y profundidade,
 * Z altura. As caixas de embutir têm a frente aberta em y = 0 e o fundo em y = P; as de sobrepor têm o fundo em y = 0 e o
 * corpo para −Y, para encostarem a face da parede pela frente ou pelo fundo conforme o tipo. Medidas típicas de mercado
 * (conferir), sempre editáveis nos parâmetros L, A e P. Os knockouts são discos finos sobre as faces reais e cada um tem a
 * sua ligação de eletroduto no mesmo centro, apontando para fora. A parede externa é a mesma `parede` retangular oca da
 * ficha F5 (o teste de volume existente continua valendo); a conicidade leve é acrescentada por quatro cunhas internas.
 */

const FACE: Ponto3 = ['-90', '0', '0'];
const RX90: Ponto3 = ['90', '0', '0'];
const RX180: Ponto3 = ['180', '0', '0'];
const RY_POS: Ponto3 = ['0', '90', '0'];
const RY_NEG: Ponto3 = ['0', '-90', '0'];

const AMARELO = 'comp_pvc_amarelo_opaco';
const LARANJA = 'comp_pvc_laranja_opaco';
const BRANCO = 'comp_pvc_branco_fosco';
const CROMADO = 'comp_cromado';

function corpoCx(id: string, nome: string, papel: PapelCorpo, forma: FormaCorpo, origem: Ponto3, material: string, rotacao?: Ponto3): Corpo {
  return { ...corpoEletrico(id, nome, papel, forma, { origem, ...(rotacao ? { rotacao } : {}) }), material };
}

/** Parede da caixa retangular: anel retangular de L × A, comprimento `comp`, a partir de `y0`. */
function paredeRetangular(comp: string, y0: string, material = AMARELO): Corpo {
  const perfil: Perfil = { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: 'e' };
  return corpoCx('parede', 'Parede', 'corpo', { tipo: 'extrusao', perfil, comprimento: comp }, ['L / 2', y0, 'hInst + A / 2'], material, FACE);
}

/** Fundo (ou tampa) retangular de L × A e espessura `comp`, a partir de `y0`. */
function placaRetangular(id: string, nome: string, papel: 'corpo' | 'tampa', y0: string, comp: string, material: string, largura = 'L', altura = 'A', raioCanto = '3'): Corpo {
  return corpoCx(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura, altura, raioCanto }, comprimento: comp }, ['L / 2', y0, 'hInst + A / 2'], material, FACE);
}

/** Cunhas internas que dão leve conicidade às paredes (iguais em 4×2 e 4×4, editáveis por `conicidade`). */
function paredesConicas(material: string): Corpo[] {
  const lado: Perfil = { tipo: 'poligono', pontos: [['e', '0'], ['e', 'P - e'], ['e + conicidade', 'P - e']] };
  const ladoDir: Perfil = { tipo: 'poligono', pontos: [['L - e', '0'], ['L - e - conicidade', 'P - e'], ['L - e', 'P - e']] };
  const transversal: Perfil = { tipo: 'poligono', pontos: [['0', '0'], ['0', 'P - e'], ['conicidade', 'P - e']] };
  return [
    corpoCx('paredeConicaEsq', 'Parede cônica esquerda', 'corpo', { tipo: 'extrusao', perfil: lado, comprimento: 'A' }, ['0', '0', 'hInst'], material),
    corpoCx('paredeConicaDir', 'Parede cônica direita', 'corpo', { tipo: 'extrusao', perfil: ladoDir, comprimento: 'A' }, ['0', '0', 'hInst'], material),
    corpoCx('paredeConicaSup', 'Parede cônica superior', 'corpo', { tipo: 'extrusao', perfil: transversal, comprimento: 'L' }, ['0', '0', 'hInst + A - e'], material, RY_POS),
    corpoCx('paredeConicaInf', 'Parede cônica inferior', 'corpo', { tipo: 'extrusao', perfil: transversal, comprimento: 'L' }, ['L', '0', 'hInst + e'], material, RY_NEG),
  ];
}

/**
 * Orelhas de fixação com furo passante (anel), separadas por `dFix`. Em `eixo = 'z'` (caixa 4×2 em pé) ficam no eixo
 * vertical, coincidindo com os parafusos da placa 4×2; em `eixo = 'x'` (caixa 4×4) ficam no eixo horizontal.
 */
function orelhasFixacao(material: string, yBase: string, rotacao: Ponto3, zBase = 'hInst', eixo: 'x' | 'z' = 'x'): Corpo[] {
  const perfil = (): Perfil => ({ tipo: 'anel', diametroExterno: '12', diametroInterno: 'dFuro', segmentos: '12' });
  const p1: Ponto3 = eixo === 'z' ? ['L / 2', yBase, `${zBase} + A / 2 - dFix / 2`] : ['L / 2 - dFix / 2', yBase, `${zBase} + A / 2`];
  const p2: Ponto3 = eixo === 'z' ? ['L / 2', yBase, `${zBase} + A / 2 + dFix / 2`] : ['L / 2 + dFix / 2', yBase, `${zBase} + A / 2`];
  return [
    corpoCx('orelhaEsq', 'Orelha de fixação esquerda', 'generico', { tipo: 'extrusao', perfil: perfil(), comprimento: '4' }, p1, material, rotacao),
    corpoCx('orelhaDir', 'Orelha de fixação direita', 'generico', { tipo: 'extrusao', perfil: perfil(), comprimento: '4' }, p2, material, rotacao),
  ];
}

/** Duas orelhas internas com furo, presas às paredes curtas (esquerda e direita), com o furo paralelo à profundidade. */
function orelhasInternas(material: string): Corpo[] {
  const perfil: Perfil = { tipo: 'anel', diametroExterno: '14', diametroInterno: 'dFuro', segmentos: '12' };
  return [
    corpoCx('orelhaInternaEsq', 'Orelha interna esquerda', 'generico', { tipo: 'extrusao', perfil, comprimento: '4' }, ['e + 4', '4', 'hInst + A / 2'], material, FACE),
    corpoCx('orelhaInternaDir', 'Orelha interna direita', 'generico', { tipo: 'extrusao', perfil, comprimento: '4' }, ['L - e - 4', '4', 'hInst + A / 2'], material, FACE),
  ];
}

/** Disco rebaixado de knockout (pré-marcado), no centro do furo, sobre a face indicada. */
function nocaute(id: string, nome: string, diametro: string, origem: Ponto3, rotacao: Ponto3 | undefined, material: string): Corpo {
  return corpoCx(id, nome, 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos: '12' }, comprimento: '0.5' }, origem, material, rotacao);
}

/** Aro saliente do knockout (o disco fica 0,8 mm mais baixo: relevo rebaixado, nunca anel plano). */
function nocauteAro(id: string, nome: string, diametro: string, origem: Ponto3, rotacao: Ponto3 | undefined, material: string): Corpo {
  return corpoCx(`${id}_aro`, `${nome} (aro em relevo)`, 'generico', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: `(${diametro}) + 3`, diametroInterno: `(${diametro}) + 1.2`, segmentos: '12' }, comprimento: '1' }, origem, material, rotacao);
}

/** Parâmetro numérico de instância, editável (valor típico de mercado, conferir). */
function medidaInstancia(id: string, nome: string, padrao: number, min: number, max: number, passo: number, grupo = 'Fixação'): Parametro {
  return { id, nome, tipo: 'numero', escopo: 'instancia', padrao, min, max, passo, grupo };
}

/** Diâmetro interno útil: verificação de eletroduto que não cabe na caixa. */
const CABE = [{ id: 'diametroCabe', severidade: 'erro' as const, condicao: 'De > L - 2 * e', mensagem: 'Eletroduto de DN {DN} não cabe na caixa de {L} mm' }];

/** Entradas laterais (−X e +X) a meia altura e meia profundidade, a partir de `y` (legado a/b). */
function ligacoesLaterais(y = 'P / 2'): Ligacao[] {
  return [ligacaoEletrica('a', 'Entrada esquerda', 'eletroduto', ['0', y, 'A / 2'], ['-1', '0', '0']), ligacaoEletrica('b', 'Entrada direita', 'eletroduto', ['L', y, 'A / 2'], ['1', '0', '0'])];
}

/** a..e atuais (mesmos ids, nomes, posições e direções dos projetos antigos); `y` desloca as laterais no eixo de profundidade. */
function ligacoesDaCaixa(y = 'P / 2', yFundo = 'P', zBase = 'hInst'): Ligacao[] {
  const z = (expr: string): string => (zBase === '0' ? expr : `${zBase} + ${expr}`);
  return [
    ...ligacoesLaterais(y).map((l) => ({ ...l, posicao: [l.posicao[0], l.posicao[1], z('A / 2')] as Ponto3 })),
    ligacaoEletrica('c', 'Entrada superior', 'eletroduto', ['L / 2', y, z('A')], ['0', '0', '1']),
    ligacaoEletrica('d', 'Entrada inferior', 'eletroduto', ['L / 2', y, zBase], ['0', '0', '-1']),
    ligacaoEletrica('e', 'Entrada de fundo', 'eletroduto', ['L / 2', yFundo, z('A / 2')], ['0', '1', '0']),
  ];
}

/**
 * Knockouts extras de 1/2" (20 mm) e 1" (32 mm), sem sobrepor o de 3/4" do centro (a..e) nem sair da face: o aro ocupa
 * 11,5 mm de raio no de 1/2", 14 mm no de 3/4" e 17,5 mm no de 1". Na 4×2 o topo e a base (50 × 50 mm) só comportam o
 * central; no fundo (50 × 100 mm) eles ficam um abaixo e outro acima. Na 4×4 ficam dos lados do central.
 */
interface NocauteExtra { id: string; nome: string; face: 'c' | 'd' | 'e'; x: string; z?: string; diametro: string }

const EXTRAS_4X2: readonly NocauteExtra[] = [
  { id: 'e12', nome: 'Entrada de fundo inferior (1/2 polegada)', face: 'e', x: 'L / 2', z: 'max(11.5, A * 0.2)', diametro: '20' },
  { id: 'e1', nome: 'Entrada de fundo superior (1 polegada)', face: 'e', x: 'L / 2', z: 'A - 17.5', diametro: '32' },
];

const ESQ_4X4 = 'max(11.5, L * 0.18)';
const DIR_4X4 = 'min(L - 17.5, L * 0.825)';
const EXTRAS_4X4: readonly NocauteExtra[] = [
  { id: 'c12', nome: 'Entrada superior esquerda (1/2 polegada)', face: 'c', x: ESQ_4X4, diametro: '20' },
  { id: 'c1', nome: 'Entrada superior direita (1 polegada)', face: 'c', x: DIR_4X4, diametro: '32' },
  { id: 'd12', nome: 'Entrada inferior esquerda (1/2 polegada)', face: 'd', x: ESQ_4X4, diametro: '20' },
  { id: 'd1', nome: 'Entrada inferior direita (1 polegada)', face: 'd', x: DIR_4X4, diametro: '32' },
  { id: 'e12', nome: 'Entrada de fundo esquerda (1/2 polegada)', face: 'e', x: ESQ_4X4, diametro: '20' },
  { id: 'e1', nome: 'Entrada de fundo direita (1 polegada)', face: 'e', x: DIR_4X4, diametro: '32' },
];

/** Cota do knockout de fundo: a meia altura, salvo quando ele tem lugar próprio na altura. */
const zDoFundo = (k: NocauteExtra): string => `hInst + ${k.z ?? 'A / 2'}`;

function ligacoesExtras(extras: readonly NocauteExtra[]): Ligacao[] {
  return extras.map((k) => {
    if (k.face === 'c') return ligacaoEletrica(k.id, k.nome, 'eletroduto', [k.x, 'P / 2', 'hInst + A'], ['0', '0', '1'], { diametro: k.diametro });
    if (k.face === 'd') return ligacaoEletrica(k.id, k.nome, 'eletroduto', [k.x, 'P / 2', 'hInst'], ['0', '0', '-1'], { diametro: k.diametro });
    return ligacaoEletrica(k.id, k.nome, 'eletroduto', [k.x, 'P', zDoFundo(k)], ['0', '1', '0'], { diametro: k.diametro });
  });
}

function corposNocautes(material: string, extras: readonly NocauteExtra[]): Corpo[] {
  const pares: Array<{ id: string; nome: string; diametro: string; pos: Ponto3; rot?: Ponto3 }> = [
    { id: 'nocaute_a', nome: 'Nocaute esquerdo (3/4 polegada)', diametro: '25', pos: ['0', 'P / 2', 'hInst + A / 2'], rot: RY_NEG },
    { id: 'nocaute_b', nome: 'Nocaute direito (3/4 polegada)', diametro: '25', pos: ['L', 'P / 2', 'hInst + A / 2'], rot: RY_POS },
    { id: 'nocaute_c', nome: 'Nocaute superior central (3/4 polegada)', diametro: '25', pos: ['L / 2', 'P / 2', 'hInst + A'], rot: RX180 },
    { id: 'nocaute_d', nome: 'Nocaute inferior central (3/4 polegada)', diametro: '25', pos: ['L / 2', 'P / 2', 'hInst'] },
    { id: 'nocaute_e', nome: 'Nocaute de fundo central (3/4 polegada)', diametro: '25', pos: ['L / 2', 'P', 'hInst + A / 2'], rot: FACE },
    // O nocaute inferior fica com o disco para dentro do envelope (sem rotação), como na altura hInst.
    // 2º knockout de cada lado menor (esquerda e direita): o central a/b mantém a ligação antiga.
    { id: 'nocaute_a2', nome: 'Nocaute esquerdo adicional (1/2 polegada)', diametro: '20', pos: ['0', 'P / 2', 'hInst + A * 0.2'], rot: RY_NEG },
    { id: 'nocaute_b2', nome: 'Nocaute direito adicional (1/2 polegada)', diametro: '20', pos: ['L', 'P / 2', 'hInst + A * 0.2'], rot: RY_POS },
  ];
  const c: Corpo[] = [];
  for (const p of pares) {
    c.push(nocaute(p.id, p.nome, p.diametro, p.pos, p.rot, material), nocauteAro(p.id, p.nome, p.diametro, p.pos, p.rot, material));
  }
  for (const k of extras) {
    if (k.face === 'c') {
      const pos: Ponto3 = [k.x, 'P / 2', 'hInst + A'];
      c.push(nocaute(`nocaute_${k.id}`, `Nocaute superior ${k.diametro} mm`, k.diametro, pos, RX180, material), nocauteAro(`nocaute_${k.id}`, `Nocaute superior ${k.diametro} mm`, k.diametro, pos, RX180, material));
    } else if (k.face === 'd') {
      const pos: Ponto3 = [k.x, 'P / 2', 'hInst'];
      c.push(nocaute(`nocaute_${k.id}`, `Nocaute inferior ${k.diametro} mm`, k.diametro, pos, undefined, material), nocauteAro(`nocaute_${k.id}`, `Nocaute inferior ${k.diametro} mm`, k.diametro, pos, undefined, material));
    } else {
      const pos: Ponto3 = [k.x, 'P', zDoFundo(k)];
      c.push(nocaute(`nocaute_${k.id}`, `Nocaute de fundo ${k.diametro} mm`, k.diametro, pos, FACE, material), nocauteAro(`nocaute_${k.id}`, `Nocaute de fundo ${k.diametro} mm`, k.diametro, pos, FACE, material));
    }
  }
  return c;
}

/** Vão declarativo na parede (embutir): abre o furo do hospedeiro sem recortar os sólidos da caixa. */
function vazioParedeRetangular(material: string): Corpo {
  const vazio = corpoCx('vazioInterno', 'Vão na parede (embutir)', 'generico', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'A' }, comprimento: 'P' }, ['L / 2', '0', 'hInst + A / 2'], material, FACE);
  return { ...vazio, vazio: true, vazioHospedeiro: true };
}

function corposCaixaRetangular(material: string, extras: readonly NocauteExtra[], eixoOrelhas: 'x' | 'z' = 'x'): Corpo[] {
  const espRebordo = 'min(6, min(L, A) * 0.09)';
  const rebordo = corpoCx('rebordo', 'Rebordo frontal reforçado', 'corpo', {
    tipo: 'extrusao',
    perfil: { tipo: 'retanguloOco', largura: 'L - 2 * e', altura: 'A - 2 * e', espessura: espRebordo },
    comprimento: 'min(5, P / 8)',
  }, ['L / 2', '0', 'hInst + A / 2'], material, FACE);
  return [
    paredeRetangular('P - e', '0', material),
    rebordo,
    placaRetangular('fundo', 'Fundo', 'corpo', 'P - e', 'e', material),
    ...paredesConicas(material),
    ...orelhasFixacao(material, 'P - e', RX90, 'hInst', eixoOrelhas),
    ...orelhasInternas(material),
    ...corposNocautes(material, extras),
    vazioParedeRetangular(material),
  ];
}

const PARAMETROS_RETANGULARES = (L: number, A: number, P: number, dns: readonly number[], hInstPadrao: number): Parametro[] => [
  parametroDnEletrico(dns, 20),
  deEletrico(),
  dimensao('L', 'Largura', L),
  dimensao('A', 'Altura', A),
  dimensao('P', 'Profundidade', P),
  { ...comprimento('hInst', 'Altura de instalação (piso → fundo)', hInstPadrao, 0, 4000, 10), grupo: 'Fixação' },
  derivado('e', 'Espessura da parede', ESPESSURA_CAIXA),
  parametroOrientacaoCaixa,
  medidaInstancia('conicidade', 'Conicidade da parede (mm)', 1, 0.2, 5, 0.2, 'Geometria'),
  medidaInstancia('dFix', 'Distância entre furos de fixação (mm), CONFERIR', 60, 30, 120, 1),
  medidaInstancia('dFuro', 'Diâmetro do furo de fixação (mm)', 4.5, 2, 10, 0.5),
];

const CAIXA_4X2 = familiaEletrica({
  id: 'fam_caixa_4x2',
  nome: 'Caixa de embutir 4×2',
  categoria: 'dispositivo_eletrico',
  descricao: 'Caixa de embutir 4×2 polegadas em PVC amarelo opaco (50 × 100 × 50 mm típicos em pé, conferir): parede com leve conicidade, rebordo frontal reforçado, fundo, orelhas de fixação com furo alinhadas aos parafusos da placa 4×2, duas orelhas internas e knockouts em relevo, sem sobreposição: 3/4 polegada no topo, na base e nas laterais (com 1/2 polegada abaixo), e 1/2, 3/4 e 1 polegada no fundo. Face aberta em y = 0; altura de instalação padrão de 0,30 m; entradas de eletroduto exatamente nos furos. A orientação é parâmetro da caixa: em pé por padrão (4×2 em retrato) ou deitada (girada 90° para calha).',
  hospedagem: 'parede',
  parametros: PARAMETROS_RETANGULARES(50, 100, 50, [20, 25], 300),
  corpos: corposCaixaRetangular(AMARELO, EXTRAS_4X2, 'z'),
  ligacoes: [...ligacoesDaCaixa(), ...ligacoesExtras(EXTRAS_4X2)],
  simbolos: [simboloCaixaEsquematico('4x2')],
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: tiposDn([20, 25], () => ({ L: 50, A: 100, P: 50, hInst: 300 })),
  tipoPadrao: 'dn20',
  verificacoes: CABE,
});

const CAIXA_4X4 = familiaEletrica({
  id: 'fam_caixa_4x4',
  nome: 'Caixa de embutir 4×4',
  categoria: 'dispositivo_eletrico',
  descricao: 'Caixa de embutir 4×4 polegadas em PVC laranja opaco (100 × 100 × 50 mm típicos, conferir): parede com leve conicidade, rebordo frontal reforçado, fundo, orelhas de fixação com furo, duas orelhas internas e knockouts em relevo de 1/2, 3/4 e 1 polegada no topo, na base, nas laterais e no fundo. Face aberta em y = 0; altura de instalação padrão de 1,10 m; entradas de eletroduto exatamente nos furos. A orientação é parâmetro da caixa: em pé por padrão ou deitada (girada 90°).',
  hospedagem: 'parede',
  parametros: PARAMETROS_RETANGULARES(100, 100, 50, [20, 25, 32, 40], 1100),
  corpos: corposCaixaRetangular(LARANJA, EXTRAS_4X4),
  ligacoes: [...ligacoesDaCaixa(), ...ligacoesExtras(EXTRAS_4X4)],
  simbolos: [simboloCaixaEsquematico('4x4')],
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: tiposDn([20, 25, 32, 40], () => ({ L: 100, A: 100, P: 50, hInst: 1100 })),
  tipoPadrao: 'dn20',
  verificacoes: CABE,
});

/** Octogonal: anel de 8 lados (sem CSG), fundo, tampa, orelhas, furo central de fixação e knockouts nas cinco faces úteis. */
function corposOctogonal(): Corpo[] {
  const M = AMARELO;
  const anel8 = (): Perfil => ({ tipo: 'anel', diametroExterno: 'L', diametroInterno: 'L - 2 * e', segmentos: '8' });
  const disco8 = (id: string, nome: string, papel: PapelCorpo, y0: string): Corpo => corpoCx(id, nome, papel, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'L', segmentos: '8' }, comprimento: 'e' }, ['L / 2', y0, 'A / 2'], M, FACE);
  const nocautes: ReadonlyArray<{ id: string; nome: string; pos: Ponto3; rot?: Ponto3 }> = [
    { id: 'a', nome: 'Nocaute esquerdo (3/4 polegada)', pos: ['0', 'P / 2', 'A / 2'], rot: RY_NEG },
    { id: 'b', nome: 'Nocaute direito (3/4 polegada)', pos: ['L', 'P / 2', 'A / 2'], rot: RY_POS },
    { id: 'c', nome: 'Nocaute superior (3/4 polegada)', pos: ['L / 2', 'P / 2', 'A'] },
    { id: 'd', nome: 'Nocaute inferior (3/4 polegada)', pos: ['L / 2', 'P / 2', '0'], rot: RX180 },
    { id: 'e', nome: 'Nocaute de fundo (3/4 polegada)', pos: ['L / 2', 'P', 'A / 2'], rot: FACE },
  ];
  return [
    corpoCx('parede', 'Corpo octogonal', 'corpo', { tipo: 'extrusao', perfil: anel8(), comprimento: 'P - 2 * e' }, ['L / 2', 'e', 'A / 2'], M, FACE),
    disco8('fundo', 'Fundo', 'corpo', 'P - e'),
    disco8('tampa', 'Tampa', 'tampa', '0'),
    ...orelhasFixacao(M, 'P - e', RX90, '0'),
    corpoCx('furoFixacao', 'Furo central de fixação', 'generico', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: '12', diametroInterno: 'dFuro', segmentos: '12' }, comprimento: '1' }, ['L / 2', 'P', 'A / 2'], M, FACE),
    ...nocautes.flatMap((k) => [
      nocaute(`nocaute_${k.id}`, k.nome, '25', k.pos, k.rot, M),
      nocauteAro(`nocaute_${k.id}`, k.nome, '25', k.pos, k.rot, M),
    ]),
    { ...corpoCx('vazioInterno', 'Vão na parede (embutir)', 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: 'L', segmentos: '8' }, comprimento: 'P' }, ['L / 2', '0', 'A / 2'], M, FACE), vazio: true, vazioHospedeiro: true },
  ];
}

const CAIXA_OCTOGONAL: Familia = {
  ...familiaEletrica({
    id: 'fam_caixa_octogonal',
    nome: 'Caixa octogonal de embutir',
    categoria: 'dispositivo_eletrico',
    descricao: 'Caixa octogonal de 4 polegadas para teto ou parede (diâmetro L = A = 100 mm e profundidade P = 50 mm típicos, conferir): corpo octogonal de 8 lados, fundo, tampa, orelhas com furo, furo central de fixação e knockouts em relevo nas laterais, no topo, na base e no fundo. Entradas de eletroduto nas cinco faces úteis.',
    hospedagem: 'parede',
    parametros: [parametroDnEletrico([20, 25], 20), deEletrico(), dimensao('L', 'Diâmetro', 100), dimensao('A', 'Altura', 100), dimensao('P', 'Profundidade', 50), derivado('e', 'Espessura da parede', ESPESSURA_CAIXA), medidaInstancia('dFix', 'Distância entre furos de fixação (mm), CONFERIR', 60, 30, 120, 1), medidaInstancia('dFuro', 'Diâmetro do furo de fixação (mm)', 4.5, 2, 10, 0.5)],
    corpos: corposOctogonal(),
    ligacoes: ligacoesDaCaixa('P / 2', 'P', '0'),
    simbolos: [simboloCaixaEsquematico('octogonal')],
    ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
    tipos: tiposDn([20, 25], () => ({ L: 100, A: 100, P: 50 })),
    tipoPadrao: 'dn20',
    verificacoes: CABE,
  }),
  // Caixa de teto: embutida no forro, com a boca para baixo e a face inferior rente à face do forro; origem no centro.
  origem: 'centro',
  montagemTeto: { modo: 'embutida', espessuraMm: 0 },
  aberturaVertical: {},
};

/** Caixa de passagem de sobrepor: fundo em y = 0 (face da parede) e corpo para −Y; tampa, parafusos e buchas. */
function corposPassagemSobrepor(): Corpo[] {
  const raio = 'min(16, min(L, A) * 0.12)';
  const saida: Corpo[] = [
    placaRetangular('tampa', 'Tampa', 'tampa', '-P', 'e', BRANCO, 'L', 'A', raio),
    corpoCx('parede', 'Corpo da caixa', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: 'e', raioCanto: raio }, comprimento: 'P - 2 * e' }, ['L / 2', '-P + e', 'hInst + A / 2'], BRANCO, FACE),
    placaRetangular('fundo', 'Fundo', 'corpo', '-e', 'e', BRANCO, 'L', 'A', raio),
  ];
  // Dois parafusos de 1/4 de volta, nas laterais da tampa (a meia altura), com fenda visível.
  for (const [k, px] of [['p1', 'min(14, L * 0.14)'], ['p2', 'L - min(14, L * 0.14)']] as const) {
    saida.push(
      corpoCx(k, `Parafuso ${k} de 1/4 de volta`, 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '10', segmentos: '12' }, comprimento: '2' }, [px, '-P', 'hInst + A / 2'], CROMADO, FACE),
      corpoCx(`${k}_fenda`, `Fenda do parafuso ${k}`, 'generico', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '6', altura: '1.2', raioCanto: '0.5' }, comprimento: '0.6' }, [px, '-P', 'hInst + A / 2'], BRANCO, FACE),
    );
  }
  const furo = 'dEntrada > 0 ? dEntrada : De';
  const entradas: Array<{ id: string; nome: string; pos: Ponto3; rot?: Ponto3 }> = [
    { id: 'bucha_esq', nome: 'Entrada esquerda em relevo', pos: ['0', '-P / 2', 'hInst + A / 2'], rot: RY_POS },
    { id: 'bucha_dir', nome: 'Entrada direita em relevo', pos: ['L', '-P / 2', 'hInst + A / 2'], rot: RY_NEG },
    { id: 'bucha_topo', nome: 'Entrada superior em relevo', pos: ['L / 2', '-P / 2', 'hInst + A'], rot: RX180 },
    { id: 'bucha_base', nome: 'Entrada inferior em relevo', pos: ['L / 2', '-P / 2', 'hInst'] },
    { id: 'bucha_fundo', nome: 'Entrada de fundo em relevo', pos: ['L / 2', '0', 'hInst + A / 2'], rot: RX90 },
  ];
  for (const e of entradas) {
    saida.push(
      corpoCx(e.id, e.nome, 'generico', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: furo, segmentos: '12' }, comprimento: '0.5' }, e.pos, BRANCO, e.rot),
      corpoCx(`${e.id}_aro`, `${e.nome} (aro em relevo)`, 'generico', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: `(${furo}) + 3`, diametroInterno: `(${furo}) + 1.2`, segmentos: '12' }, comprimento: '1' }, e.pos, BRANCO, e.rot),
    );
  }
  return saida;
}

const CAIXA_PASSAGEM = familiaEletrica({
  id: 'fam_caixa_passagem',
  nome: 'Caixa de passagem',
  categoria: 'dispositivo_eletrico',
  descricao: 'Caixa de passagem quadrada de sobrepor (100, 150 ou 200 mm, profundidade 60 mm típica, conferir): fundo na face da parede em y = 0, corpo para −Y, cantos arredondados, tampa branca com dois parafusos de 1/4 de volta e entradas em relevo nas laterais e no fundo. Altura de instalação padrão de 2,00 m.',
  hospedagem: 'parede',
  parametros: [
    parametroDnEletrico([20, 25, 32, 40, 50], 25),
    deEletrico(),
    { id: 'dEntrada', nome: 'Diâmetro da entrada (mm, 0 = De do tipo)', tipo: 'numero', escopo: 'instancia', padrao: 0, min: 0, max: 100, passo: 1, grupo: 'Bitola' },
    dimensao('L', 'Largura', 150),
    dimensao('A', 'Altura', 150),
    dimensao('P', 'Profundidade', 60),
    { ...comprimento('hInst', 'Altura de instalação (piso → fundo)', 2000, 0, 4000, 10), grupo: 'Fixação' },
    derivado('e', 'Espessura da parede', ESPESSURA_CAIXA),
  ],
  corpos: corposPassagemSobrepor(),
  ligacoes: ligacoesDaCaixa('-P / 2', '0').map((l) => ({ ...l, diametro: 'dEntrada > 0 ? dEntrada : De' })),
  simbolos: [simboloCaixaEsquematico('passagem')],
  ifc: { classe: 'IFCJUNCTIONBOX', tipoPredefinido: 'POWER' },
  tipos: [
    ...tiposDn([20, 25, 32, 40, 50], () => ({ L: 150, A: 150, P: 60, hInst: 2000 })),
    { id: 'cp100', nome: '100 × 100 × 60 (DN 25)', valores: { DN: 25, L: 100, A: 100, P: 60, hInst: 2000 } },
    { id: 'cp150', nome: '150 × 150 × 60 (DN 25)', valores: { DN: 25, L: 150, A: 150, P: 60, hInst: 2000 } },
    { id: 'cp200', nome: '200 × 200 × 60 (DN 25)', valores: { DN: 25, L: 200, A: 200, P: 60, hInst: 2000 } },
  ],
  tipoPadrao: 'dn25',
  verificacoes: CABE,
});

/** Id da caixa de passagem de ângulo: entrada reta e saída no ângulo `ang` (graus, positivo à esquerda), inserida nas mudanças de direção sem curva no tipo. */
export const ID_CAIXA_PASSAGEM_ANGULO = 'fam_caixa_passagem_angulo';

const CAIXA_PASSAGEM_ANGULO: Familia = {
  ...CAIXA_PASSAGEM,
  id: ID_CAIXA_PASSAGEM_ANGULO,
  nome: 'Caixa de passagem de ângulo',
  descricao: 'Caixa de passagem (150 × 150 mm, conferir) para mudança de direção: o eletroduto chega reto pela entrada esquerda e sai reto pela saída, que forma o ângulo `ang` com a direção de chegada. É um elemento comum: edite o ângulo, mova ou remova.',
  parametros: [...CAIXA_PASSAGEM.parametros, { id: 'ang', nome: 'Ângulo da saída (graus, + à esquerda)', tipo: 'numero', escopo: 'instancia', padrao: 0, min: -150, max: 150, passo: 1, grupo: 'Geometria' }],
  ligacoes: [
    { ...ligacaoEletrica('a', 'Entrada', 'eletroduto', ['0', '-P / 2', 'hInst + A / 2'], ['-1', '0', '0']), diametro: 'De' },
    { ...ligacaoEletrica('b', 'Saída no ângulo', 'eletroduto', ['L / 2 + cos(ang) * L / 2', '-P / 2 + sin(ang) * L / 2', 'hInst + A / 2'], ['cos(ang)', 'sin(ang)', '0']), diametro: 'De' },
  ],
};

/** Caixas de embutir e de passagem do ramo elétrico (ficha F5; geometria real da ficha elet-caixas). */
export const CAIXAS_ELETRICAS: Familia[] = [CAIXA_4X2, CAIXA_4X4, CAIXA_OCTOGONAL, CAIXA_PASSAGEM, CAIXA_PASSAGEM_ANGULO];
