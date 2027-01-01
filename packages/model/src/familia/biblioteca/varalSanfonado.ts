import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { comForma, corpoLivre, CROMO, FINO, MEDIO } from './eletroFormas.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';
import { bloco, comprimento, derivado, enumerado, inteiro, nova } from './novosApoio.ts';
import { tuboReto, VARAL_CORES } from './varalApoio.ts';

/*
 * Varal de parede sanfonado: dois suportes em U na parede e, em cada um, uma pantográfica de barras chatas rebitadas que abre para a
 * frente; sete varetas ligam os dois lados, três nos cruzamentos, três nas juntas de baixo e uma na ponta.
 *
 * De ficha de loja: Secalux aço 1000 (altura 160, aberto 420, fechado 90, sete varetas); Secalux 800 × 160; Utimil alumínio 600 (altura
 * 165, aberto 425, fechado 80, sete varetas); Mor aço 1200 × 160, 420 aberto. A posição das varetas e o rasgo do suporte vêm das fotos
 * do Art Factory de alumínio. ESTIMATIVA: barra de 18 × 2,5, vareta de 8, suporte de 18 × 20. Medidas em mm; a parede fica em y = P.
 *
 * Pantográfica: a junta de cima é fixa no suporte e a de baixo corre no rasgo. Com o passo `d` entre juntas e a barra de comprimento
 * `barra` entre rebites, a altura aberta é a raiz de barra² − d²: por isso o varal abaixa quando abre.
 *
 * Categoria `loucas` (acessório de parede) de propósito: é ela que o programa encosta na parede pelo fundo; móvel de parede entra nela.
 */

type Ex = string;
/** Eixo dos rebites do suporte, a partir da parede, e meia largura da barra. */
const YW = '(P - 14)';
const R = 9;
/** Junta fixa de cima. */
const ZT = `(hInst + A - ${R + 1})`;
/** Face de dentro da pantográfica: as varetas vão de uma à outra. */
const X_BARRA = 7;

/** Barra chata de `barra · fator` entre rebites, no plano da pantográfica: nasce em (`y`, `z`) e vai para a frente, inclinada `sinal`. */
function barra(id: string, nome: string, lado: -1 | 1, camada: number, y: Ex, z: Ex, fator: Ex, sinal: -1 | 1, extra: Partial<Corpo>): Corpo {
  const x = lado < 0 ? String(X_BARRA + camada * 3) : `L - ${X_BARRA + camada * 3} - 2.5`;
  return corpoLivre(id, nome, {
    tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: `barra * ${fator} + ${2 * R}`, altura: String(2 * R), raioCanto: String(R - 0.2) }, comprimento: '2.5',
  }, [x, `${y} - passo * ${fator} / 2`, `${z} + ${sinal} * alto * ${fator} / 2`], 'estrutura', ['90', `${-sinal} * (180 - aBarra)`, '90'], extra);
}

function pantografica(s: string, lado: -1 | 1): Corpo[] {
  const nome = lado < 0 ? 'esquerda' : 'direita';
  const y = `${YW} - passo * (i - 1)`;
  const x = lado < 0 ? '8' : 'L - 8';
  const suporte: Ponto3 = [x, 'P', 'hInst'];
  const rebite = (id: string, yy: Ex, z: Ex, n: string): Corpo => corpoLivre(`${id}${s}`, 'Rebite', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '8', segmentos: '12' }, comprimento: '8', arredondarArestas: '1' }, [lado < 0 ? '5.8' : 'L - 13.8', yy, z], CROMO, ['0', '90', '0'], { ...FINO, repetir: n });
  return [
    corpoLivre(`suporte${s}`, `Suporte de parede, ${nome}`, { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['-8', '0'], ['8', '0'], ['8', '-22'], ['6.2', '-22'], ['6.2', '-1.8'], ['-6.2', '-1.8'], ['-6.2', '-22'], ['-8', '-22']] }, comprimento: 'A' }, suporte, 'estrutura'),
    corpoLivre(`parafuso${s}`, 'Suporte: parafusos', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '9', segmentos: '12' }, comprimento: '3', arredondarArestas: '1' }, [x, 'P - 1.8', 'hInst + A * (i == 1 ? 0.14 : 0.72)'], CROMO, ['90', '0', '0'], { ...FINO, repetir: '2' }),
    barra(`barraDesce${s}`, `Pantográfica ${nome}: barra que desce`, lado, 0, y, ZT, '1', -1, { repetir: '3' }),
    barra(`barraSobe${s}`, `Pantográfica ${nome}: barra que sobe`, lado, 1, y, `${ZT} - alto`, '1', 1, { repetir: '3' }),
    barra(`pontaDesce${s}`, `Pantográfica ${nome}: meia barra de cima`, lado, 0, `${YW} - passo * 3`, ZT, '0.5', -1, {}),
    barra(`pontaSobe${s}`, `Pantográfica ${nome}: meia barra de baixo`, lado, 1, `${YW} - passo * 3`, `${ZT} - alto`, '0.5', 1, {}),
    rebite('rebiteCima', `${YW} - passo * (i - 1)`, ZT, '4'),
    rebite('rebiteBaixo', `${YW} - passo * (i - 1)`, `${ZT} - alto`, '4'),
    rebite('rebiteMeio', `${YW} - passo * (i - 0.5)`, `${ZT} - alto / 2`, '4'),
  ];
}

const corpos = (): Corpo[] => {
  const x0 = String(X_BARRA + 5);
  const w = `L - ${2 * (X_BARRA + 5)}`;
  return [
    ...pantografica('E', -1), ...pantografica('D', 1),
    tuboReto('varetaMeio', 'Varetas dos cruzamentos e da ponta', 'x', x0, `${YW} - passo * (i - 0.5)`, `${ZT} - alto / 2`, w, '8', 'estrutura', { repetir: '4' }),
    tuboReto('varetaBaixo', 'Varetas das juntas de baixo', 'x', x0, `${YW} - passo * i`, `${ZT} - alto`, w, '8', 'estrutura', { ...MEDIO, repetir: '3' }),
  ];
};

/** Planta: as duas pantográficas de topo, em linha dupla, e as varetas; a da ponta é a própria linha da frente. */
function simbolos(): Simbolo2D[] {
  const y = (k: number): Ex => `${YW} - passo * ${k}`;
  const frente = `${YW} - passo * 3.5 - ${R}`;
  return [simboloPlantaMovel([['0', frente], ['L', frente], ['L', 'P'], ['0', 'P']], [
    ...['16', 'L - 16'].map((x) => linha(x, frente, x, 'P')),
    ...[0.5, 1, 1.5, 2, 2.5, 3].map((k) => linha('16', y(k), 'L - 16', y(k))),
  ])];
}

export const FAMILIA_VARAL_SANFONADO: Familia = comForma(nova({
  id: 'fam_varal_sanfonado',
  nome: 'Varal de parede sanfonado',
  categoria: 'loucas',
  etiqueta: 'louca',
  ifc: { classe: 'IFCFURNITURE' },
  hospedagem: 'parede',
  descricao: 'Varal sanfonado preso na parede: duas pantográficas de barra chata rebitada com sete varetas, aberto na medida escolhida ou fechado rente à parede. Nominal 1,00 m, 420 mm aberto e 90 mm fechado.',
  parametros: [
    comprimento('L', 'Largura', 1000, 500, 1400, 10),
    comprimento('A', 'Altura do suporte', 160, 150, 200, 5),
    comprimento('P', 'Profundidade aberto', 420, 340, 450, 5),
    comprimento('fechado', 'Profundidade fechado', 90, 80, 130, 5),
    comprimento('hInst', 'Altura de instalação (base do suporte)', 1600, 800, 2200, 10),
    inteiro('abertura', 'Abertura (%)', 100, 0, 100),
    enumerado('estrutura', 'Acabamento', 'comp_branco', VARAL_CORES),
    derivado('passo', 'Passo entre juntas', `(fechado + (P - fechado) * abertura / 100 - ${14 + R}) / 3.5`),
    derivado('barra', 'Barra entre rebites', `A - ${2 * R + 2}`),
    derivado('alto', 'Altura da sanfona aberta', 'sqrt(barra * barra - passo * passo)'),
    derivado('aBarra', 'Inclinação da barra', 'atan2(alto, passo)'),
  ],
  pecas: [bloco('nominal', 'Caixa nominal', '0', '0', 'hInst', 'L', 'P', 'A', 'mat_metal', { detalhe3d: ['grosso'] })],
  ferragens: [],
  tipos: [
    { id: 'aco100', nome: 'Sanfonado de aço, 1,00 m (160 × 420 aberto)', valores: { L: 1000, A: 160, P: 420, fechado: 90, estrutura: 'comp_branco' } },
    { id: 'aco80', nome: 'Sanfonado de aço, 0,80 m (160 × 420 aberto)', valores: { L: 800, A: 160, P: 420, fechado: 90, estrutura: 'comp_branco' } },
    { id: 'aco120', nome: 'Sanfonado de aço, 1,20 m (160 × 420 aberto)', valores: { L: 1200, A: 160, P: 420, fechado: 90, estrutura: 'comp_branco' } },
    { id: 'aluminio60', nome: 'Sanfonado de alumínio, 0,60 m (165 × 425 aberto)', valores: { L: 600, A: 165, P: 425, fechado: 80, estrutura: 'comp_aluminio' } },
  ],
  tipoPadrao: 'aco100',
}), corpos(), simbolos());
