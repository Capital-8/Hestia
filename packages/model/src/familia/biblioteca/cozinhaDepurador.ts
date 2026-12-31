import type { Familia } from '../tipos.ts';
import type { Corpo, Ponto2 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { filtros, LUZ_ACESA, molduraDeitada, MODULOS, risco, simboloSuspenso, tracejado } from './eletroCoifaForma.ts';
import { acabamentoEletro, CINZA, comForma, corpoLivre, CROMO, disco, FINO, frente, gabinete, LED, MEDIO, moldura, PRETO } from './eletroFormas.ts';
import { retanguloSuave } from './moveisSimbolos.ts';
import { bloco, comprimento, nova, placaY } from './novosApoio.ts';

/*
 * Depurador de ar slim, de parede ou sob armário: gabinete baixo de chapa dobrada, visor basculante de quina arredondada na frente,
 * grade de saída do ar acima dele e, por baixo, os filtros de tela em módulos e a lâmpada. O ar volta para a cozinha (não há duto).
 * De ficha técnica: 600 ou 800 × 480 × 85 mm. Visor, grade, teclas e módulos do filtro são estimativas.
 */

const IN = 'mat_metal';
const EL = 'mat_eletro';
const PR = 'mat_preto';

/** Altura do visor; o que sobra em cima é a grade de saída do ar. */
const HV = '(A - 32)';
const Y_GAB = '30';

/** Perfil lateral do visor (u = fundo, v = altura): face reta para as teclas, quina de cima bem redonda e pega embaixo. */
const PERFIL_VISOR: Ponto2[] = [
  ['2', '9'], ['3.6', '4'], ['9', '1'], ['28', '1'], ['28', HV], ['17', HV], ['11', `${HV} - 1.2`], ['6', `${HV} - 4.6`], ['3', `${HV} - 9.6`], ['2', `${HV} - 15`],
];

function corposDepurador(): Corpo[] {
  const dGab = `(P - ${Y_GAB})`;
  const teclas = 'L - 150';
  const zt = `(${HV} - 6) / 2`;
  return [
    gabinete('gabinete', 'Gabinete de chapa', '0', Y_GAB, '14', 'L', dGab, 'A - 14', '5', '2', 'acab'),
    molduraDeitada('aba', 'Aba do gabinete', '0', Y_GAB, '1', 'L', dGab, '2', '16', '5', '0', 'acab'),
    molduraDeitada('abaVirada', 'Borda dobrada para dentro', '0', Y_GAB, '0', 'L', dGab, '14', '2', '5', '0.6', 'acab'),
    corpoLivre('visorFrente', 'Visor basculante', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: PERFIL_VISOR }, comprimento: 'L', arredondarArestas: '1' }, ['0', '0', '0'], 'acab', ['90', '0', '90']),
    // Saída do ar: moldura na frente do gabinete, fundo escuro e aletas deitadas.
    moldura('gradeMoldura', 'Grade de saída: moldura', '0', `${HV} + 2`, 'L', `A - ${HV} - 2`, '5', '31', '9', '3', '1', 'acab'),
    frente('gradeFundo', 'Grade de saída: fundo', '4', `${HV} + 5`, 'L - 8', `A - ${HV} - 8`, '30.5', '2', '0', '0', PRETO),
    gabinete('gradeAletas', 'Grade de saída: aletas', '4', '23', `${HV} + 2 + (A - ${HV} - 2) * i / 5 - 0.9`, 'L - 8', '6', '1.8', '0.5', '0.4', 'acab', { ...MEDIO, repetir: '4' }),
    gabinete('gradeMontantes', 'Grade de saída: montantes', 'L * i / 6 - 1.5', '24', `${HV} + 4`, '3', '6', `A - ${HV} - 6`, '0.5', '0', 'acab', { ...MEDIO, repetir: '5' }),
    // Teclas deslizantes: velocidade e luz.
    frente('teclado', 'Rebaixo das teclas', teclas, `${zt} - 6`, '120', '18', '2.6', '1', '4', '0.3', PRETO),
    ...[['velocidade', 'Tecla de velocidade', 8, 62], ['luzTecla', 'Tecla da luz', 80, 32]].flatMap(([id, nome, x, w]) => [
      frente(`${id}Trilho`, `${nome}: trilho`, `${teclas} + ${x}`, `${zt} + 1`, String(w), '4', '1.8', '0.5', '1.9', '0', CROMO, FINO),
      frente(String(id), String(nome), `${teclas} + ${Number(x) + 4}`, `${zt} - 3`, '16', '12', '2', '1.9', '2', '0.7', CROMO, MEDIO),
    ]),
    disco('indicador', 'Luz indicadora', `${teclas} - 10`, `${zt} + 3`, '2.4', '4', '1.4', '0.4', LED, FINO),
    ...filtros('18', `${Y_GAB} + 88`, '4', 'L - 36', `${dGab} - 106`, true),
    molduraDeitada('lampadaAro', 'Lâmpada: aro', 'L / 2 - 75', `${Y_GAB} + 20`, '8', '150', '58', '6', '7', '8', '1.5', CINZA),
    gabinete('lampada', 'Lâmpada: lente', 'L / 2 - 71', `${Y_GAB} + 24`, '9.5', '142', '50', '6', '5', '1.5', LUZ_ACESA),
  ];
}

/** Planta tracejada (fica acima do corte): linha do visor e divisão dos filtros. */
const simbolosDepurador = (): Simbolo2D[] => [
  simboloSuspenso([
    risco(['0', Y_GAB], ['L', Y_GAB]),
    tracejado(retanguloSuave('18', `${Y_GAB} + 88`, 'L - 36', `P - ${Y_GAB} - 106`, '4')),
    risco([`18 + (L - 36) / ${MODULOS}`, `${Y_GAB} + 88`], [`18 + (L - 36) / ${MODULOS}`, 'P - 18']),
    risco([`L - 18 - (L - 36) / ${MODULOS}`, `${Y_GAB} + 88`], [`L - 18 - (L - 36) / ${MODULOS}`, 'P - 18']),
  ]),
];

export const FAMILIA_DEPURADOR: Familia = comForma(nova({
  id: 'fam_depurador',
  nome: 'Depurador de ar',
  categoria: 'equipamento',
  ifc: { classe: 'IFCELECTRICAPPLIANCE' },
  descricao: 'Depurador de ar slim, de parede ou sob armário, com visor basculante, filtros metálicos, lâmpada e grade de saída na frente. Recircula o ar da cozinha, sem duto para fora. Nominal 0,60 ou 0,80 × 0,48 × 0,085 m; a base fica de 0,65 a 0,80 m acima do fogão.',
  hospedagem: 'parede',
  parametros: [
    comprimento('L', 'Largura', 600, 600, 800),
    comprimento('A', 'Altura', 85, 80, 150, 5),
    comprimento('P', 'Profundidade', 480, 450, 500),
    acabamentoEletro(),
  ],
  pecas: [
    bloco('filtro', 'Filtro metálico', '18', '30', '0', 'L - 36', 'P - 48', '8', IN),
    bloco('corpo', 'Gabinete', '0', '30', '8', 'L', 'P - 30', 'A - 8', EL),
    placaY('visor', 'Visor basculante', 'painel', '0', '0', '0', 'L', 'A - 32', '30', EL),
    placaY('grade', 'Grade de saída do ar', 'painel', '0', '20', 'A - 32', 'L', '32', '10', PR),
  ],
  ferragens: [],
  tipos: [
    { id: 'depurador60', nome: 'Depurador slim 60 cm (600 × 480 × 85)', valores: { L: 600, P: 480, A: 85 } },
    { id: 'depurador80', nome: 'Depurador slim 80 cm (800 × 480 × 85)', valores: { L: 800, P: 480, A: 85 } },
  ],
  tipoPadrao: 'depurador60',
}), corposDepurador(), simbolosDepurador());

export const DEPURADORES: Familia[] = [FAMILIA_DEPURADOR];
