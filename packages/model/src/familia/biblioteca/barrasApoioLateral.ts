import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { ACAB, acabamento, aviso, conferirDiametro, diametroDoTubo, ENTRA, fixacaoRedonda, foraDe, peca, sextavado, tipoDeFixacao, tubo } from './barrasApoioFormas.ts';
import { comForma } from './eletroFormas.ts';
import { linha } from './moveisSimbolos.ts';
import { bloco, comprimento, derivado, enumerado, nova } from './novosApoio.ts';

/*
 * Barra de apoio lateral para bacia sem parede ao lado: presa na parede do fundo, corre ao lado da bacia. Dois tubos ligados por
 * uma curva de meia volta na ponta.
 *
 * Articulada. Referência: Deca Conforto 2315, 80 cm (802 mm de alcance, 250 mm de altura, 90 mm de largura) e 60 cm (605 × 250 × 90):
 * chapa de parede, tubo em laço com um montante perto da parede, articulação no tubo de cima. O tubo de baixo encosta na chapa e
 * recebe o peso; a barra sobe girando no pino. Da Levevida articulável: tubo de 31,75 mm, suporte em U de inox 304, parafuso
 * sextavado, chapa de 5 mm e trava na vertical. Estimativas: forma das abas, lugar do pino de trava (o mesmo furo do tubo serve às
 * duas posições), distância entre os tubos, montante e parafusos da chapa.
 *
 * Fixa. É a barra dupla presa na parede do fundo das Figuras 109 e 110 da norma, com duas canoplas como as da Deca 2373 (lateral de
 * 30 cm); o desenho com 80 cm de alcance é estimativa.
 *
 * Norma: ABNT NBR 9050:2020, itens 7.7.2.2.3 e 7.7.2.2.4.
 */

const ARTICULADA = 'modelo == "articulada"';
const FIXA = 'modelo == "fixa"';
const RECOLHIDA = `${ARTICULADA} && estado == "recolhida"`;
/** Do topo (ou da base) da chapa ao eixo do tubo. */
const BORDA = '35';
/** Da parede ao pino da articulação, e espessura da chapa de parede. */
const YP = '34';
const CHAPA = '5';
const INOX = 'comp_inox_escovado';

const PARA_DIREITA: Ponto3 = ['0', '90', '0'];
const X0 = 'L / 2';
const Z_PINO = `hInst + A - ${BORDA}`;
/** Quadro da barra: origem no pino e giro para cima ao recolher. */
const NO_PINO: Ponto3 = [X0, `P - ${YP}`, Z_PINO];
const GIRO: Ponto3 = ['-giro', '0', '0'];

/** Aba do suporte: chapa de 4 mm no plano y-z (u = z para baixo, v = y), da chapa de parede até meia-volta em torno do pino. */
function aba(id: string, nome: string, lado: 1 | -1, z: string, raio: number, avanco: string): Corpo {
  const fundo = `${avanco} - ${CHAPA} + 0.5`;
  const arco: Ponto2[] = [-90, -75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75, 90].map((g): Ponto2 => {
    const a = (g * Math.PI) / 180;
    return [String(Math.round(raio * Math.sin(a) * 100) / 100), String(-Math.round(raio * Math.cos(a) * 100) / 100)];
  });
  return peca(id, nome, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [[String(-raio), fundo], ...arco, [String(raio), fundo]] }, comprimento: '4', arredondarArestas: '0.6' },
    [lado === 1 ? `${X0} + D / 2 + 1` : `${X0} - D / 2 - 5`, `P - ${avanco}`, z], PARA_DIREITA, { quando: ARTICULADA });
}

/** Peça torneada no eixo x do quadro da barra, a `y` do pino (gira junto com ela). */
const noEixo = (id: string, nome: string, x: string, y: string, diametro: string, comprimentoX: string, material: string, aresta = '0.4', quando = ARTICULADA): Corpo =>
  peca(id, nome, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos: '24' }, comprimento: comprimentoX, arredondarArestas: aresta },
    [`${X0} + (${x})`, `P - ${YP} - (${y}) * cos(giro)`, `${Z_PINO} + (${y}) * sin(giro)`], PARA_DIREITA, { quando, material });

const cabeca = (id: string, nome: string, x: string, esp: string): Corpo =>
  peca(id, nome, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: sextavado(8.6) }, comprimento: esp, chanfrarArestas: '0.8' }, [`${X0} + (${x})`, `P - ${YP}`, Z_PINO], PARA_DIREITA, { quando: ARTICULADA, material: INOX });

function corposArticulada(): Corpo[] {
  const q = { quando: ARTICULADA };
  const trava = `${ARTICULADA} && trava == 1`;
  const yMontante = '-(alc * 0.15)';
  return [
    peca('chapa', 'Chapa de parede', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: '4' }, comprimento: CHAPA, arredondarArestas: '0.8' }, [X0, 'P', 'hInst + A / 2'], ['90', '0', '0'], q),
    peca('parafusosChapa', 'Parafuso sextavado da chapa', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: sextavado(6.9) }, comprimento: '5', chanfrarArestas: '0.7' },
      [`${X0} + ((i == 1 || i == 3) ? 1 : -1) * (L / 2 - 14)`, `P - ${CHAPA} + 0.1`, 'hInst + A / 2 + (i <= 2 ? 1 : -1) * A * 0.17'], ['90', '0', '0'], { ...q, material: INOX, repetir: '4' }),
    aba('abaCimaE', 'Aba esquerda da articulação', -1, Z_PINO, 26, YP),
    aba('abaCimaD', 'Aba direita da articulação', 1, Z_PINO, 26, YP),
    aba('abaBaixoE', 'Aba esquerda do apoio de baixo', -1, `hInst + ${BORDA}`, 20, '26'),
    aba('abaBaixoD', 'Aba direita do apoio de baixo', 1, `hInst + ${BORDA}`, 20, '26'),
    tubo('barra', 'Tubo de inox em laço', [['0', '14', '0'], ['0', '-alc', '0'], ['0', '-alc', '-eT'], ['0', `${YP} - ${CHAPA} - 0.1`, '-eT']], ['eT / 2 - 0.5', 'eT / 2 - 0.5'], q, NO_PINO, GIRO),
    tubo('montante', 'Montante entre os tubos', [['0', yMontante, '-D / 4'], ['0', yMontante, '-eT + D / 4']], [], q, NO_PINO, GIRO, 'D * 0.8'),
    noEixo('pino', 'Pino da articulação', '-(D / 2 + 6)', '0', '10', 'D + 12', INOX),
    cabeca('pinoCabeca', 'Cabeça sextavada do pino', '-(D / 2 + 11.2)', '6'),
    cabeca('pinoPorca', 'Porca do pino', 'D / 2 + 5.2', '8'),
    noEixo('trava', 'Pino da trava', '-(D / 2 + 9)', '18', '6', 'D + 20', INOX, '0.8', trava),
    noEixo('travaBotao', 'Botão da trava', 'D / 2 + 10.5', '18', '13', '6', 'comp_preto_fosco', '1.5', trava),
  ];
}

function corposFixa(): Corpo[] {
  const zC = 'hInst + A - L / 2';
  const zB = 'hInst + L / 2';
  const r = '(A - L) / 2 - 0.5';
  return [
    tubo('barraFixa', 'Tubo de inox em laço fixo', [[X0, `P - ${ENTRA}`, zC], [X0, 'D / 2', zC], [X0, 'D / 2', zB], [X0, `P - ${ENTRA}`, zB]], [r, r], { quando: FIXA }),
    ...fixacaoRedonda('a', 'de cima', X0, zC, 'L', 'P', FIXA),
    ...fixacaoRedonda('b', 'de baixo', X0, zB, 'L', 'P', FIXA),
  ];
}

const barraEmPlanta = (frente: string): Ponto2[] => [['L / 2 - D / 2', 'P - 12'], ['L / 2 - D / 2', `${frente} + D / 2`], ['L / 2 - D * 0.35', `${frente} + D * 0.15`], ['L / 2', frente], ['L / 2 + D * 0.35', `${frente} + D * 0.15`], ['L / 2 + D / 2', `${frente} + D / 2`], ['L / 2 + D / 2', 'P - 12']];

const SIMBOLOS: Simbolo2D[] = [
  {
    id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
    primitivos: [
      { tipo: 'mascara', pontos: barraEmPlanta('yFrente'), borda: true },
      { tipo: 'mascara', pontos: [['0', 'P - 12'], ['L', 'P - 12'], ['L', 'P'], ['0', 'P']], borda: true },
    ],
  },
  {
    id: 'plantaPino', nome: 'Planta: articulação', vistas: ['planta'], plano: 'xy', quando: ARTICULADA,
    primitivos: [linha('L / 2 - D / 2 - 10', `P - ${YP}`, 'L / 2 + D / 2 + 10', `P - ${YP}`)],
  },
];

export const FAMILIA_BARRA_APOIO_LATERAL: Familia = {
  ...comForma(nova({
    id: 'fam_barra_apoio_lateral',
    nome: 'Barra de apoio lateral',
    categoria: 'loucas',
    disciplina: 'arquitetura',
    descricao: 'Barra de apoio lateral dupla para bacia sem parede ao lado, presa na parede do fundo: articulada, que sobe e trava encostada na parede, ou fixa. `P` é o alcance, da parede à ponta, com a barra aberta. `hInst` é a base da chapa ou da canopla de baixo e `hEixo`, calculado, é a altura do eixo do tubo de cima: 750 mm pela NBR 9050:2020. Na planta, o eixo da barra fica a 400 mm do eixo da bacia (item 7.7.2.2.4). A ponta passa da frente da bacia pelo menos 200 mm na fixa e 100 mm na articulada; `frenteBacia` só serve para essa conferência. A norma manda preferir a fixa quando não há parede ao lado. Recolhida, a barra sobe além de `A`.',
    hospedagem: 'parede',
    etiqueta: 'louca',
    parametros: [
      comprimento('L', 'Largura da chapa (ou diâmetro da canopla)', 90, 80, 95, 1),
      comprimento('P', 'Alcance, da parede à ponta', 802, 550, 950, 1),
      comprimento('A', 'Altura da chapa', 250, 200, 320, 1),
      comprimento('hInst', 'Altura de instalação (base)', 535, 300, 900, 5),
      enumerado('modelo', 'Modelo', 'articulada', [['articulada', 'Articulada'], ['fixa', 'Fixa']]),
      enumerado('estado', 'Barra articulada', 'aberta', [['aberta', 'Aberta, em uso'], ['recolhida', 'Recolhida na parede']]),
      enumerado('comTrava', 'Trava da articulada', 'sim', [['sim', 'Com pino de trava'], ['nao', 'Sem trava']]),
      comprimento('frenteBacia', 'Da parede à frente da bacia, para conferir', 600, 400, 800, 5),
      diametroDoTubo(),
      tipoDeFixacao(),
      acabamento(),
      derivado('trava', 'Tem trava', 'comTrava == "sim" ? 1 : 0'),
      derivado('giro', 'Giro da barra', `${RECOLHIDA} ? 90 : 0`),
      derivado('eT', 'Distância entre os eixos dos tubos', `${ARTICULADA} ? A - 2 * ${BORDA} : A - L`),
      derivado('alc', 'Do pino ao eixo da ponta', `P - ${YP} - D / 2`),
      derivado('hEixo', 'Altura do eixo do tubo de cima', `${ARTICULADA} ? hInst + A - ${BORDA} : hInst + A - L / 2`),
      derivado('passa', 'Quanto a ponta passa da frente da bacia', 'P - frenteBacia'),
      derivado('pReal', 'Profundidade ocupada', `${RECOLHIDA} ? ${YP} + eT + D / 2 : P`),
      derivado('aReal', 'Altura ocupada', `${RECOLHIDA} ? A - ${BORDA} + alc + D / 2 : A`),
      derivado('yFrente', 'Frente da barra', 'P - pReal'),
    ],
    pecas: [{ ...bloco('nominal', 'Caixa nominal', '0', 'yFrente', 'hInst', 'L', 'pReal', 'aReal', ACAB), detalhe3d: ['grosso'] }],
    tipos: [
      { id: 'articulada80', nome: 'Articulada 80 cm, aberta', valores: { L: 90, P: 802, A: 250, hInst: 535, modelo: 'articulada', estado: 'aberta' } },
      { id: 'articulada80_recolhida', nome: 'Articulada 80 cm, recolhida', valores: { L: 90, P: 802, A: 250, hInst: 535, modelo: 'articulada', estado: 'recolhida' } },
      { id: 'articulada60', nome: 'Articulada 60 cm, aberta', valores: { L: 90, P: 605, A: 250, hInst: 535, modelo: 'articulada', estado: 'aberta' } },
      { id: 'fixa80', nome: 'Fixa 80 cm', valores: { L: 90, P: 802, A: 250, hInst: 545, modelo: 'fixa' } },
    ],
    tipoPadrao: 'articulada80',
    ifc: { classe: 'IFCFURNITURE' },
  }), [...corposArticulada(), ...corposFixa()], SIMBOLOS),
  verificacoes: [
    conferirDiametro(),
    aviso('alturaEixo', foraDe('hEixo', 750), 'Eixo do tubo de cima a {hEixo} mm do piso: junto à bacia são 750 mm (NBR 9050:2020, item 7.7.2.2; infantil, 600 mm).'),
    aviso('pontaFixa', `${FIXA} && passa < 199.5`, 'A ponta passa {passa} mm da frente da bacia: na barra fixa a NBR 9050:2020 pede no mínimo 200 mm (item 7.7.2.2.4).'),
    aviso('pontaArticulada', `${ARTICULADA} && passa < 99.5`, 'A ponta passa {passa} mm da frente da bacia: na barra articulada a NBR 9050:2020 pede no mínimo 100 mm (item 7.7.2.2.3).'),
  ],
};
