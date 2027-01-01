import type { Familia, Parametro } from '../tipos.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { acabamentoEletro, comForma } from './eletroFormas.ts';
import { corposExaustor, NA_PAREDE, noTeto } from './exaustorBanheiroCorpos.ts';
import { ligacaoArRedonda, retanguloPlanta } from './hvacApoio.ts';
import { bloco, comprimento, derivado, enumerado, nova } from './novosApoio.ts';

/*
 * Exaustor axial de banheiro, em duas famílias com o mesmo desenho: de parede e de forro.
 *
 * Referências: Ventisol EXB 100 e EXB 150 (boca redonda com lâminas; o manual dá grade de 150 ou 200 mm, saliência de 30 ou 32 mm,
 * bocal de 56 mm de comprimento e diâmetro 100 ou 150 mm, 75 ou 186 m3/h e 10 ou 22 W) e Tramontina BA100 e BA150 (lâminas de
 * lado a lado e aletas de retenção; 155,8 ou 209,5 mm, saliência 22,9 ou 24 mm, bocal de 68,1 ou 82,5 mm, 75 ou 180 m3/h e 15 ou 25 W;
 * o bocal real tem 98,4 ou 144,5 mm e entra em duto de 100 ou 150 mm). Altura mínima de instalação de 2,30 m: os dois manuais.
 * São estimativas pelos desenhos e fotos: abertura da capa, número e espessura das lâminas, hélice, motor, braços e ponto do cabo.
 *
 * Parede: o plano da parede é y = 0, como nos pontos embutidos (o programa encosta y = 0 na face e o resto entra na parede): a capa
 * avança para y negativo e o bocal entra até y = P - sal. Forro: a ponta das lâminas é z = 0 e o forro fica a 30 mm dela.
 */

/** Quanto a capa do modelo de forro desce (mm). É fixo porque o encaixe no forro (`montagemTeto`) não lê parâmetro. */
const SAL_TETO = 30;

const comuns = (alt: string): Parametro[] => [
  enumerado('grade', 'Grade frontal', 'circular', [['circular', 'Boca redonda com lâminas'], ['lamelas', 'Lâminas de lado a lado']]),
  acabamentoEletro(),
  { id: 'vazao', nome: 'Vazão (m³/h)', tipo: 'numero', escopo: 'tipo', padrao: 75, min: 0, max: 1000, passo: 1, grupo: 'Desempenho' }, // units-ok: rótulo fixo do parâmetro
  { id: 'potencia', nome: 'Potência (W)', tipo: 'numero', escopo: 'tipo', padrao: 10, min: 0, max: 200, passo: 1, grupo: 'Desempenho' },
  derivado('ladoMenor', 'Menor lado da grade', `min(L, ${alt})`),
  derivado('dE', 'Diâmetro do bocal (limitado pela grade)', 'min(dB, ladoMenor * 0.8)'),
  derivado('dBoca', 'Abertura da capa', 'ladoMenor * (grade == "circular" ? 0.76 : 0.64)'),
  derivado('passoLam', 'Passo das lâminas', `grade == "circular" ? dBoca / 13.4 : ${alt} * 0.052`),
  derivado('avancoPa', 'Meio avanço da pá da hélice', 'min(dE * 0.1, prof * 0.2)'),
  derivado('saiCabo', 'Comprimento do cabo para dentro', 'min(40, prof * 0.7)'),
];

const ligacaoForca = (posicao: Ligacao['posicao'], direcao: Ligacao['direcao']): Ligacao => ({
  id: 'forca', nome: 'Ponto de força', dominio: 'eletrica_forca', sistema: 'Elétrica', secao: 'redonda', posicao, direcao, diametro: '20', fluxo: 'entrada', propriedades: { potencia: 'potencia' },
});
/** Chegada do eletroduto, ao lado do ponto de força (Ø20, convenção da biblioteca). */
const ligacaoEletroduto = (posicao: Ligacao['posicao'], direcao: Ligacao['direcao']): Ligacao => ({
  id: 'eletroduto', nome: 'Eletroduto de alimentação', dominio: 'eletroduto', sistema: 'Elétrica', secao: 'redonda', posicao, direcao, diametro: '20', fluxo: 'entrada',
});
const PROP_AR = { propriedades: { vazao: 'vazao' } };

/** Seta aberta de saída do ar, ao longo de +Y. */
const seta = (x: string, y0: string, y1: string, aba: string): Primitivo2D[] => [
  { tipo: 'linha', de: [x, y0], ate: [x, y1] },
  { tipo: 'polilinha', pontos: [[`${x} - ${aba}`, `${y1} - ${aba} * 1.4`], [x, y1], [`${x} + ${aba}`, `${y1} - ${aba} * 1.4`]] },
];

const plantaParede: Simbolo2D = {
  id: 'planta', nome: 'Planta do exaustor de parede', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
  primitivos: [
    retanguloPlanta('0', '-sal', 'L', '0'),
    retanguloPlanta('L / 2 - dE / 2', '0', 'L / 2 + dE / 2', 'prof'),
    ...seta('L / 2', '4', 'prof - 6', 'dE * 0.1'),
  ],
};

const plantaTeto: Simbolo2D = {
  id: 'planta', nome: 'Planta do exaustor de forro', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
  primitivos: [
    retanguloPlanta('0', '0', 'L', 'P'),
    { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'dBoca / 2' },
    { tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: 'dE * 0.22' },
    // Três pás da hélice, em arco do cubo à borda da boca.
    ...[90, 210, 330].map((g): Primitivo2D => ({
      tipo: 'polilinha', fechada: true,
      pontos: [[g - 24, 0.195], [g - 30, 0.34], [g - 22, 0.46], [g + 4, 0.46], [g + 10, 0.34], [g + 8, 0.195]].map(([a, r]): [string, string] => [`L / 2 + dBoca * ${r} * cos(${a})`, `P / 2 + dBoca * ${r} * sin(${a})`]),
    })),
  ],
};

const CABE = {
  id: 'bocal', severidade: 'aviso' as const, condicao: 'dB > ladoMenor * 0.8', mensagem: 'O duto é grande demais para esta grade: o bocal foi desenhado menor.',
};

export const FAMILIA_EXAUSTOR_BANHEIRO: Familia = {
  ...comForma(nova({
    id: 'fam_exaustor_banheiro',
    nome: 'Exaustor de banheiro (parede)',
    categoria: 'equipamento',
    disciplina: 'hvac',
    ifc: { classe: 'IFCELECTRICAPPLIANCE', tipoPredefinido: 'USERDEFINED' },
    descricao: 'Exaustor axial de banheiro para furo na parede, com capa de lâminas, hélice, motor e bocal para duto de 100 ou 150 mm. O bocal entra na parede; só a capa aparece no cômodo. Saída de ar na ponta do bocal e ponto de força atrás da capa. Instalar a 2,30 m ou mais do piso. Vazão e potência vêm da ficha de cada tipo.',
    hospedagem: 'parede',
    conectores: [],
    parametros: [
      comprimento('L', 'Largura da grade', 150, 130, 300),
      comprimento('A', 'Altura da grade', 150, 130, 300),
      comprimento('P', 'Profundidade total (capa e bocal)', 86, 80, 250),
      comprimento('sal', 'Saliência da capa no cômodo', 30, 20, 40),
      comprimento('dB', 'Diâmetro do duto', 100, 95, 200),
      comprimento('hInst', 'Altura de instalação (piso à base)', 2300, 0, 3500, 10),
      derivado('prof', 'Comprimento do bocal', 'P - sal'),
      ...comuns('A'),
    ],
    pecas: [bloco('nominal', 'Caixa nominal', '0', '-sal', 'hInst', 'L', 'P', 'A', 'mat_eletro', { detalhe3d: ['grosso'] })],
    tipos: [
      { id: 'd100', nome: 'Duto 100, grade 150 × 150', valores: { L: 150, A: 150, P: 86, sal: 30, dB: 100, grade: 'circular', vazao: 75, potencia: 10 } },
      { id: 'd150', nome: 'Duto 150, grade 200 × 200', valores: { L: 200, A: 200, P: 88, sal: 32, dB: 150, grade: 'circular', vazao: 186, potencia: 22 } },
      { id: 'd100r', nome: 'Duto 100 com retenção, grade 156 × 156', valores: { L: 155.8, A: 155.8, P: 91, sal: 22.9, dB: 100, grade: 'lamelas', vazao: 75, potencia: 15 } },
      { id: 'd150r', nome: 'Duto 150 com retenção, grade 210 × 210', valores: { L: 209.5, A: 209.5, P: 106.5, sal: 24, dB: 150, grade: 'lamelas', vazao: 180, potencia: 25 } },
    ],
    tipoPadrao: 'd100',
  }), corposExaustor(NA_PAREDE), [plantaParede]),
  ligacoes: [
    { ...ligacaoArRedonda('ar', 'Saída de ar (duto)', 'ar_retorno', 'saida', ['L / 2', 'prof', 'hInst + A / 2'], ['0', '1', '0'], 'dE'), ...PROP_AR },
    ligacaoForca(['L * 0.2', 'saiCabo', 'hInst + A * 0.13'], ['0', '1', '0']),
    ligacaoEletroduto(['L * 0.2 + 12', 'saiCabo', 'hInst + A * 0.13'], ['0', '1', '0']),
  ],
  verificacoes: [CABE],
};

export const FAMILIA_EXAUSTOR_BANHEIRO_TETO: Familia = {
  ...comForma(nova({
    id: 'fam_exaustor_banheiro_teto',
    nome: 'Exaustor de banheiro (forro)',
    categoria: 'equipamento',
    disciplina: 'hvac',
    ifc: { classe: 'IFCELECTRICAPPLIANCE', tipoPredefinido: 'USERDEFINED' },
    descricao: 'O mesmo exaustor axial de banheiro, para furo no forro: a capa de lâminas desce 30 mm abaixo do forro e o bocal de 100 ou 150 mm sobe para o duto. Saída de ar na ponta do bocal e ponto de força acima do forro. Instalar a 2,30 m ou mais do piso. Vazão e potência vêm da ficha de cada tipo.',
    conectores: [],
    parametros: [
      comprimento('L', 'Largura da grade', 150, 130, 300),
      comprimento('P', 'Comprimento da grade', 150, 130, 300),
      comprimento('A', 'Altura total (capa e bocal)', 86, 80, 250),
      comprimento('dB', 'Diâmetro do duto', 100, 95, 200),
      derivado('prof', 'Comprimento do bocal', `A - ${SAL_TETO}`),
      ...comuns('P'),
    ],
    pecas: [bloco('nominal', 'Caixa nominal', '0', '0', '0', 'L', 'P', 'A', 'mat_eletro', { detalhe3d: ['grosso'] })],
    tipos: [
      { id: 'd100', nome: 'Duto 100, grade 150 × 150', valores: { L: 150, P: 150, A: 86, dB: 100, grade: 'circular', vazao: 75, potencia: 10 } },
      { id: 'd150', nome: 'Duto 150, grade 200 × 200', valores: { L: 200, P: 200, A: 86, dB: 150, grade: 'circular', vazao: 186, potencia: 22 } },
    ],
    tipoPadrao: 'd100',
  }), corposExaustor(noTeto(SAL_TETO)), [plantaTeto]),
  montagemTeto: { modo: 'embutida', espessuraMm: SAL_TETO },
  ligacoes: [
    { ...ligacaoArRedonda('ar', 'Saída de ar (duto)', 'ar_retorno', 'saida', ['L / 2', 'P / 2', 'A'], ['0', '0', '1'], 'dE'), ...PROP_AR },
    ligacaoForca(['L * 0.2', 'P * 0.87', `${SAL_TETO} + saiCabo`], ['0', '0', '1']),
    ligacaoEletroduto(['L * 0.2 + 12', 'P * 0.87', `${SAL_TETO} + saiCabo`], ['0', '0', '1']),
  ],
  verificacoes: [CABE],
};

export const EXAUSTORES_BANHEIRO: Familia[] = [FAMILIA_EXAUSTOR_BANHEIRO, FAMILIA_EXAUSTOR_BANHEIRO_TETO];
