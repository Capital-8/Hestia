import type { Corpo, Perfil, Ponto2 } from '../tiposCorpo.ts';
import { CE, corpo, CR, EL, PR } from './mepCorposComum.ts';
import { TANQUE_FACES, TANQUE_VERTICES } from './tanqueMalha.ts';

/*
 * Tanque de lavar roupa de louça com coluna: mesa traseira para a torneira, cuba de paredes inclinadas com esfregador moldado na
 * parede da frente, ladrão, válvula de 1 1/2" e coluna oca aberta atrás, por onde passam o sifão e o engate. O corpo recua atrás,
 * sob a mesa, e o ponto de água da parede fica nesse vão. Só dados e fórmulas da família.
 *
 * Produto seguido no desenho, visto em foto em 31/12/2026: Deca TQ.02 (costas planas com abas na parede, corpo que estreita mais na
 * frente e coluna fina, quase reta); a ideia e as medidas, com modelo próprio.
 * Medidas de ficha: Deca 60 × 50 cm de 40 litros, cuba com 330 mm de altura (loja, dez/2026); Deca TQ.02, torneira de mesa em furo
 * destacável, válvula DN 40 (1 1/2") e fixação na parede (manual do fabricante).
 * ESTIMATIVAS: espessura da louça (cerca de 20 mm), mesa de 110 mm, raios, inclinação das paredes, frisos e desenho da coluna.
 */

const ZC = '(A - cA)';
/** Centro da válvula em planta. */
const YV = '(P * 0.473)';
/** Cota do fundo da cuba junto da válvula. */
const ZF = '(A - cA * 0.92)';

const circ = (diametro: string, segmentos = '32'): Perfil => ({ tipo: 'circulo', diametro, segmentos });

/** Meia-cana da coluna em planta: costas abertas para a parede. `w` = largura, `d` = profundidade, `t` = parede. */
function meiaCana(w: string, d: string, t: string): Perfil {
  const p = (fu: string, fv: string): Ponto2 => [`(${w}) * ${fu}`, `(${d}) * ${fv}`];
  const q = (fu: string, fv: string): Ponto2 => [`((${w}) - 2 * ${t}) * ${fu}`, `${t} + ((${d}) - ${t}) * ${fv}`];
  return {
    tipo: 'contorno',
    externo: {
      tipo: 'pontos', cantos: [0, 8, 9, 17],
      pontos: [
        p('-0.5', '1'), p('-0.5', '0.5'), p('-0.485', '0.17'), p('-0.36', '0.035'), p('0', '0'), p('0.36', '0.035'), p('0.485', '0.17'), p('0.5', '0.5'), p('0.5', '1'),
        q('0.5', '1'), q('0.5', '0.5'), q('0.485', '0.17'), q('0.36', '0.035'), q('0', '0'), q('-0.36', '0.035'), q('-0.485', '0.17'), q('-0.5', '0.5'), q('-0.5', '1'),
      ],
    },
  };
}

function louca(): Corpo[] {
  return [
    corpo('cuba', 'Cuba, borda e mesa da torneira', 'corpo', {
      tipo: 'malhaEditavel', largura: 'L', profundidade: 'P', altura: 'cA', vertices: TANQUE_VERTICES, faces: TANQUE_FACES, subdivisao: 2,
    }, ['0', '0', ZC], CE),
    {
      // Frisos meio embutidos na parede inclinada da frente, que na malha vai de (0,16 P; 0,367 cA) a (0,056 P; 0,973 cA).
      ...corpo('esfregador', 'Friso do esfregador', 'corpo', { tipo: 'extrusao', perfil: circ('13', '20'), comprimento: 'L * 0.56', arredondarArestas: '6' },
        ['L * 0.22', 'P * (0.16 - 0.104 * (0.04 + 0.12 * i)) - 1.5', `${ZC} + cA * (0.367 + 0.606 * (0.04 + 0.12 * i))`], CE, ['90', '0', '90']),
      repetir: '6',
    },
    corpo('fundoLadrao', 'Fundo do ladrão', 'conexao', { tipo: 'extrusao', perfil: circ('22'), comprimento: '6' }, ['L / 2', 'P * 0.795 + 1.5', 'A - cA * 0.22'], PR, ['90', '0', '0']),
    corpo('ladrao', 'Roseta do ladrão', 'conexao', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: '27', segmentos: '32' }, espessura: '6', margem: '4.5', padrao: 'rasgos', passo: '6', abertura: '3', arredondarArestas: '0.8',
    }, ['L / 2', 'P * 0.795 + 0.5', 'A - cA * 0.22'], CR, ['90', '0', '0']),
    corpo('meiaCana', 'Coluna', 'corpo', {
      tipo: 'secoes',
      secoes: [
        { perfil: meiaCana('L * 0.30', 'P * 0.33', '14'), posicao: '0', desvio: ['0', 'P * 0.32'] },
        { perfil: meiaCana('L * 0.29', 'P * 0.32', '14'), posicao: `${ZC} * 0.5`, desvio: ['0', 'P * 0.33'] },
        { perfil: meiaCana('L * 0.315', 'P * 0.34', '14'), posicao: `${ZC} + 12`, desvio: ['0', 'P * 0.31'] },
      ],
    }, ['L / 2', '0', '0'], CE),
  ];
}

function valvulaESifao(): Corpo[] {
  const naColuna = `hEsg < ${ZC} - 30`;
  return [
    corpo('fundoValvula', 'Fundo da válvula', 'conexao', { tipo: 'extrusao', perfil: circ('50'), comprimento: '9' }, ['L / 2', YV, `${ZF} - 7`], PR),
    corpo('valvula', 'Crivo da válvula', 'conexao', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: '64', segmentos: '40' }, espessura: '10', margem: '13', padrao: 'rasgos', passo: '8', abertura: '4', travessas: '1', larguraTravessa: '5', arredondarArestas: '1.2',
    }, ['L / 2', YV, `${ZF} - 7`], CR),
    corpo('caudaValvula', 'Cauda da válvula', 'tubo', { tipo: 'extrusao', perfil: circ('42'), comprimento: '32' }, ['L / 2', YV, `${ZC} - 27`], EL),
    { ...corpo('copoSifao', 'Sifão copo', 'tubo', { tipo: 'extrusao', perfil: circ('62'), comprimento: '110', arredondarArestas: '8' }, ['L / 2', YV, 'max(5, hEsg - 80)'], EL), quando: naColuna },
    { ...corpo('subidaSifao', 'Tubo da válvula ao sifão', 'tubo', { tipo: 'extrusao', perfil: circ('38'), comprimento: `${ZC} - 20 - hEsg` }, ['L / 2', YV, 'hEsg'], EL), quando: naColuna },
    corpo('saidaSifao', 'Saída do sifão até a parede', 'tubo', { tipo: 'extrusao', perfil: circ('40'), comprimento: `${naColuna} ? P - ${YV} : 130` }, ['L / 2', `${naColuna} ? ${YV} : P - 130`, 'hEsg'], EL, ['-90', '0', '0']),
    corpo('canoplaEsgoto', 'Canopla do esgoto', 'conexao', { tipo: 'extrusao', perfil: circ('66'), comprimento: '8', arredondarArestas: '2' }, ['L / 2', 'P - 8.2', 'hEsg'], EL, ['-90', '0', '0']),
  ];
}

/** Torneira: de mesa, com engate até o ponto da parede; com o ponto acima do tanque, vira torneira de parede. */
function torneira(): Corpo[] {
  const yT = 'P - 54';
  const mesa = 'hAF < A + 30';
  const engate = 'hAF < A - 120';
  const parede = 'hAF >= A + 30';
  const eixoY: [string, string, string] = ['90', '0', '0'];
  const com = (quando: string, c: Corpo): Corpo => ({ ...c, quando });
  return [
    com(mesa, corpo('torCorpo', 'Corpo da torneira', 'conexao', {
      tipo: 'revolucao', angulo: '360', segmentos: '32',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['25', '0'], ['25', '4'], ['22', '7'], ['17', '10'], ['16', '16'], ['16', '62'], ['14', '66'], ['11', '68'], ['11', '80'], ['0', '80']] },
    }, ['L / 2', yT, 'A - 0.5'], CR)),
    com(mesa, corpo('torBica', 'Bica da torneira', 'tubo', {
      tipo: 'varredura', perfil: circ('18', '24'),
      caminho: { pontos: [['0', '0', '70'], ['0', '0', '178'], ['0', '-128', '178'], ['0', '-128', '114']], raios: ['60', '60'], segmentosPorCurva: '14' },
    }, ['L / 2', yT, 'A'], CR)),
    com(mesa, corpo('torArejador', 'Arejador', 'conexao', { tipo: 'extrusao', perfil: circ('24'), comprimento: '16', arredondarArestas: '1.5' }, ['L / 2', `${yT} - 128`, 'A + 102'], CR)),
    com(mesa, corpo('torCastelo', 'Castelo do registro', 'conexao', { tipo: 'extrusao', perfil: circ('21'), comprimento: '34', arredondarArestas: '2' }, ['L / 2 + 8', yT, 'A + 40'], CR, ['0', '90', '0'])),
    com(mesa, corpo('torAlavanca', 'Alavanca', 'conexao', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '11', altura: '8', raioCanto: '3.5' }, comprimento: '58', arredondarArestas: '3' }, ['L / 2 + 36', yT, 'A + 36'], CR, ['0', '14', '0'])),
    com(engate, corpo('registroAngular', 'Registro angular', 'conexao', { tipo: 'extrusao', perfil: circ('22'), comprimento: '40', arredondarArestas: '1' }, ['L / 2', 'P', 'hAF'], CR, eixoY)),
    com(engate, corpo('volanteRegistro', 'Volante do registro', 'conexao', { tipo: 'extrusao', perfil: circ('30'), comprimento: '14', arredondarArestas: '3' }, ['L / 2', 'P - 40', 'hAF'], CR, eixoY)),
    com(engate, corpo('canoplaAgua', 'Canopla do ponto de água', 'conexao', { tipo: 'extrusao', perfil: circ('52'), comprimento: '7', arredondarArestas: '2' }, ['L / 2', 'P - 0.2', 'hAF'], CR, eixoY)),
    com(engate, corpo('engate', 'Engate flexível', 'tubo', {
      tipo: 'varredura', perfil: circ('13', '16'),
      caminho: { suave: true, pontos: [['L / 2', 'P - 26', 'hAF + 6'], ['L / 2', 'P - 27', 'hAF + 30'], ['L / 2', 'P - 53', 'A - 66'], ['L / 2', yT, 'A - 38']] },
    }, ['0', '0', '0'], CR)),
    com(parede, corpo('torParede', 'Torneira de parede', 'conexao', {
      tipo: 'revolucao', angulo: '360', segmentos: '32',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['27', '0'], ['27', '4'], ['23', '8'], ['14', '10'], ['14', '62'], ['12', '66'], ['0', '66']] },
    }, ['L / 2', 'P', 'hAF'], CR, eixoY)),
    com(parede, corpo('torParedeBica', 'Bica da torneira de parede', 'tubo', {
      tipo: 'varredura', perfil: circ('18', '24'), caminho: { pontos: [['0', '-55', '0'], ['0', '-165', '0'], ['0', '-165', '-45']], raios: ['28'], segmentosPorCurva: '12' },
    }, ['L / 2', 'P', 'hAF'], CR)),
    com(parede, corpo('torParedeVolante', 'Volante da torneira de parede', 'conexao', { tipo: 'extrusao', perfil: circ('30'), comprimento: '26', arredondarArestas: '4' }, ['L / 2', 'P - 44', 'hAF + 10'], CR)),
  ];
}

/** Tanque de louça com coluna, válvula, sifão e torneira. */
export function corposTanqueLouca(): Corpo[] {
  return [...louca(), ...valvulaESifao(), ...torneira()];
}
