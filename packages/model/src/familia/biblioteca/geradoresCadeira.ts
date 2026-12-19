import type { Familia, Parametro, Peca } from '../tipos.ts';
import type { Corpo, Perfil } from '../tiposCorpo.ts';
import { bloco, nova, placaX } from './novosApoio.ts';
import { caixa, pernaQuadrada } from './geradoresFormas.ts';
import {
  acabamento, CHENILLE, alca, comCorposNo3d, OPCOES_ESTRUTURA, angulo, calc, comVeio, estofado, MADEIRA, medida, numero, opcao, simNao, veio,
} from './geradoresApoio.ts';

/*
 * Gerador de CADEIRA e BANQUETA (0.2.9), montado como marcenaria de verdade:
 * - perna dianteira: peça única, quadrada e afunilada para baixo (ou torneada, com bloco quadrado no alto onde entram o
 *   avental e as travessas); perna traseira: uma só peça contínua do piso ao topo do encosto, reta até o assento e
 *   inclinada acima dele;
 * - avental (saia) de 18 × 60 mm encaixado entre as pernas, no topo delas, na mesma cota; travessas de 22 × 22 mm mais
 *   embaixo, com as pontas na face da perna (espiga e encaixe: a espiga fica dentro da perna);
 * - assento apoiado sobre o avental, recortado em volta dos montantes; estofado = base de compensado + almofada;
 * - encosto entre os montantes: travessas inclinadas coladas ao fundo dos montantes, com painel ou ripas encaixados.
 * As peças ficam na lista (medidas reais de corte); o 3D mostra os corpos (cantos arredondados), nas mesmas cotas.
 */

const ASSENTOS: ReadonlyArray<readonly [string, string]> = [['madeira', 'Madeira'], ['estofado', 'Estofado']];
const ENCOSTOS: ReadonlyArray<readonly [string, string]> = [['reto', 'Reto'], ['curvo', 'Curvo'], ['vazado', 'Vazado']];
const PERNAS: ReadonlyArray<readonly [string, string]> = [['retas', 'Retas'], ['torneadas', 'Torneadas'], ['emX', 'Em X']];

type Q = { quando?: string };

function parametros(banqueta: boolean): Parametro[] {
  return [
    medida('L', 'Largura', banqueta ? 380 : 450, 300, banqueta ? 480 : 620),
    medida('A', 'Altura total', banqueta ? 650 : 900, banqueta ? 550 : 760, banqueta ? 800 : 1100),
    medida('P', 'Profundidade', banqueta ? 380 : 460, 300, banqueta ? 480 : 620),
    medida('hA', 'Altura do assento', banqueta ? 650 : 450, 380, banqueta ? 800 : 520),
    opcao('assento', 'Assento', 'madeira', ASSENTOS),
    ...(banqueta ? [] : [opcao('encosto', 'Encosto', 'reto', ENCOSTOS)]),
    opcao('pernas', 'Pernas', 'retas', PERNAS),
    ...(banqueta ? [] : [simNao('bracos', 'Braços', false)]),
    acabamento('acab', 'Estofado (tecido ou couro)', CHENILLE),
    opcao('acabPes', 'Material da estrutura (pernas)', MADEIRA, OPCOES_ESTRUTURA),
    veio(),
    numero('fofo', 'Fofura do estofado', 0.55, 0, 1, 0.05),
    ...(banqueta ? [] : [angulo('inclinacaoEncosto', 'Inclinação do encosto', 6, -5, 25), medida('curvaEncosto', 'Curva do encosto', 70, 0, 160, 5)]),
    medida('raioQuina', 'Raio das quinas', 20, 0, 80, 5),
    calc('ePerna', 'Espessura da perna', '40'),
    calc('rPerna', 'Raio máximo da perna torneada', 'ePerna / 2'),
    calc('hS', 'Altura do assento acabado', banqueta ? 'A' : 'hA'),
    calc('ePlano', 'Espessura do assento (madeira) ou base + almofada', 'assento == "madeira" ? 25 : 63'),
    calc('zAssento', 'Topo das pernas e do avental', 'hS - ePlano'),
    calc('zEncosto', 'Base do encosto', 'zAssento'),
    calc('bow', 'Curva do encosto para trás', banqueta ? '0' : 'encosto == "curvo" ? curvaEncosto * 0.5 : 0'),
    calc('dR', 'Recuo do topo dos montantes', banqueta ? '0' : 'min((A - zAssento) * tan(inclinacaoEncosto), P * 0.28)'),
    calc('iEf', 'Inclinação efetiva dos montantes', banqueta ? '0' : 'atan2(dR, A - zAssento)'),
    calc('tI', 'Tangente da inclinação', 'tan(iEf)'),
    calc('cI', 'Cosseno da inclinação', 'cos(iEf)'),
    calc('sI', 'Seno da inclinação', 'sin(iEf)'),
    calc('ybR', 'Fundo das pernas traseiras', 'P - bow - dR'),
    calc('ybF', 'Frente das pernas traseiras', 'ybR - ePerna'),
    calc('rq', 'Raio das quinas do assento', 'clamp(raioQuina, 2, 60)'),
    calc('zS1', 'Cota da travessa inferior', 'round(zAssento * 0.28 / 5) * 5'),
    calc('zS2', 'Cota da segunda travessa', 'round(zAssento * 0.58 / 5) * 5'),
    ...(banqueta ? [] : [calc('hEnc', 'Altura útil do encosto', 'A - hS - 40')]),
  ];
}

/** Peça (lista de corte) + corpo (3D) de uma travessa/avental retangular, na mesma cota. */
function par(
  pecas: Peca[], corpos: Corpo[],
  id: string, nome: string, x: string, y: string, z: string, dx: string, dy: string, dz: string, extra: Q = {},
): void {
  pecas.push(bloco(id, nome, x, y, z, dx, dy, dz, 'acabPes', extra));
  corpos.push(caixa(`${id}Corpo`, nome, `(${x}) + (${dx}) / 2`, `(${y}) + (${dy}) / 2`, z, dx, dy, dz, '2', '1.5', 'acabPes', extra.quando === undefined ? {} : { quando: extra.quando }));
}

function arco(cx: string, cy: string, r: string, de: number, ate: number, n = 6): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (let k = 0; k <= n; k++) {
    const a = de + ((ate - de) * k) / n;
    out.push([`${cx} + ${r} * cos(${a})`, `${cy} + ${r} * sin(${a})`]);
  }
  return out;
}

/** Contorno do assento: frente arredondada, recortes em volta dos montantes traseiros (e dos dianteiros com braços). */
function contornoAssento(bracos: boolean): Array<[string, string]> {
  const front: Array<[string, string]> = bracos
    ? [['0', 'ePerna'], ['ePerna', 'ePerna'], ['ePerna', '0'], ['L - ePerna', '0'], ['L - ePerna', 'ePerna'], ['L', 'ePerna']]
    : [...arco('rq', 'rq', 'rq', 180, 270), ...arco('L - rq', 'rq', 'rq', 270, 360)];
  return [
    ...front,
    ['L', 'ybF'], ['L - ePerna', 'ybF'], ['L - ePerna', 'ybR'], ['ePerna', 'ybR'], ['ePerna', 'ybF'], ['0', 'ybF'],
  ];
}

function contornoBanqueta(): Array<[string, string]> {
  return [
    ...arco('rq', 'rq', 'rq', 180, 270), ...arco('L - rq', 'rq', 'rq', 270, 360),
    ...arco('L - rq', 'P - rq', 'rq', 0, 90), ...arco('rq', 'P - rq', 'rq', 90, 180),
  ];
}

/**
 * Contorno da peça de assento da cadeira, acompanhando o corpo 3D: com braços, recorta as quatro pernas nos cantos
 * dianteiros; sem braços, mantém o arco arredondado na frente. Os vértices das pontas são os mesmos em ambos os modos
 * (os extras dos arcos ficam colineares na aresta do recorte), para o contorno ter lista fixa de pontos.
 */
function contornoAssentoPeca(): Array<[string, string]> {
  const arcoE = arco('rq', 'rq', 'rq', 180, 270);
  const arcoD = arco('L - rq', 'rq', 'rq', 270, 360);
  const pontos: Array<[string, string]> = [];
  for (let k = 0; k <= 6; k++) {
    const [fu, fv] = arcoE[k]!;
    let tu: string;
    let tv: string;
    if (k <= 3) {
      const f = k / 3;
      tu = f === 0 ? '0' : f === 1 ? 'ePerna' : `ePerna * ${f}`;
      tv = 'ePerna';
    } else {
      const f = (k - 3) / 3;
      tu = 'ePerna';
      tv = f === 0 ? 'ePerna' : f === 1 ? '0' : `ePerna * ${1 - f}`;
    }
    pontos.push([`(bracos ? (${tu}) : (${fu}))`, `(bracos ? (${tv}) : (${fv}))`]);
  }
  for (let k = 0; k <= 6; k++) {
    const [fu, fv] = arcoD[k]!;
    let tu: string;
    let tv: string;
    if (k <= 3) {
      const f = k / 3;
      tu = 'L - ePerna';
      tv = f === 0 ? '0' : f === 1 ? 'ePerna' : `ePerna * ${f}`;
    } else {
      const f = (k - 3) / 3;
      tv = 'ePerna';
      tu = f === 0 ? 'L - ePerna' : f === 1 ? 'L' : `L - ePerna + ePerna * ${f}`;
    }
    pontos.push([`(bracos ? (${tu}) : (${fu}))`, `(bracos ? (${tv}) : (${fv}))`]);
  }
  pontos.push(['L', 'ybF'], ['L - ePerna', 'ybF'], ['L - ePerna', 'ybR'], ['ePerna', 'ybR'], ['ePerna', 'ybF'], ['0', 'ybF']);
  return pontos;
}

const yBk = (z: string): string => `(ybR + ((${z}) - zAssento) * tI)`;

/** Travessa inclinada do encosto, colada ao fundo dos montantes; `off` afasta do fundo, `t` é a espessura. */
function ripaInclinada(pecas: Peca[], corpos: Corpo[], id: string, nome: string, zb: string, hv: string, t: string, off: string, quando: string): void {
  pecas.push(bloco(id, nome, 'ePerna', `${yBk(zb)} - (${off} + ${t}) * cI`, `(${zb}) + (${off} + ${t}) * sI`, 'L - 2 * ePerna', t, `(${hv}) / cI`, 'acabPes', {
    inclinacao: '-iEf', veio: 'a', quando,
  }));
  corpos.push({
    id: `${id}Corpo`, nome, papel: 'corpo',
    forma: {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L - 2 * ePerna', altura: t, raioCanto: `min(2, (${t}) / 2 - 0.5)` },
      comprimento: `(${hv}) / cI`, arredondarArestas: '1.2',
    },
    quadro: { origem: ['L / 2', `${yBk(zb)} - (${off} + (${t}) / 2) * cI`, `(${zb}) + (${off} + (${t}) / 2) * sI`], rotacao: ['-iEf', '0', '0'] },
    material: 'acabPes', quando,
  });
}

function perfilTorneado(): Perfil {
  return {
    tipo: 'poligono',
    pontos: [
      ['1', '0'], ['11', '0'], ['13', '14'], ['11', '34'], ['11', 'zS1 - 24'], ['14', 'zS1 - 12'], ['16', 'zS1 - 6'], ['16', 'zS1 + 28'],
      ['14', 'zS1 + 34'], ['12', 'zS1 + 46'], ['12', 'zAssento - 170'], ['17', 'zAssento - 140'], ['15', 'zAssento - 120'],
      ['rPerna', 'zAssento - 96'], ['rPerna', 'zAssento - 90'], ['1', 'zAssento - 90'],
    ],
  };
}

function montar(banqueta: boolean): { pecas: Peca[]; corpos: Corpo[] } {
  const pecas: Peca[] = [];
  const corpos: Corpo[] = [];
  const R = 'pernas == "retas"';
  const T = 'pernas == "torneadas"';
  const X = 'pernas == "emX"';
  const semX = 'pernas != "emX"';

  // --- Assento -------------------------------------------------------------------------------------------------
  const prof = banqueta ? 'P' : 'ybR';
  const contornoAssento3d = banqueta ? { tipo: 'retangulo', raioCanto: 'rq' } as const : { tipo: 'poligono', pontos: contornoAssentoPeca() } as const;
  pecas.push(
    bloco('assentoMadeira', 'Assento de madeira', '0', '0', 'zAssento', 'L', prof, '25', 'acabPes', {
      quando: 'assento == "madeira"', contorno: contornoAssento3d, veio: 'a',
    }),
    bloco('assentoBase', 'Base do assento estofado (compensado 18)', '0', '0', 'zAssento', 'L', prof, '18', 'acabPes', {
      quando: 'assento == "estofado"', contorno: contornoAssento3d, veio: 'livre',
    }),
  );
  const cAss = (id: string, nome: string, bracos: boolean, q: string, esp: string): Corpo => ({
    id, nome, papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: banqueta ? contornoBanqueta() : contornoAssento(bracos) }, comprimento: esp, arredondarArestas: '3' },
    quadro: { origem: ['0', '0', 'zAssento'] }, material: 'acabPes', quando: q,
  });
  if (banqueta) {
    corpos.push(cAss('assentoMadeiraCorpo', 'Assento de madeira', false, 'assento == "madeira"', '25'));
    corpos.push(cAss('assentoBaseCorpo', 'Base do assento estofado (compensado)', false, 'assento == "estofado"', '18'));
  } else {
    corpos.push(cAss('assentoMadeiraCorpo', 'Assento de madeira', false, 'assento == "madeira" && !bracos', '25'));
    corpos.push(cAss('assentoMadeiraBracosCorpo', 'Assento de madeira (recortado nas pernas)', true, 'assento == "madeira" && bracos', '25'));
    corpos.push(cAss('assentoBaseCorpo', 'Base do assento estofado (compensado)', false, 'assento == "estofado" && !bracos', '18'));
    corpos.push(cAss('assentoBaseBracosCorpo', 'Base do assento estofado (recortada nas pernas)', true, 'assento == "estofado" && bracos', '18'));
  }

  // --- Pernas dianteiras (e traseiras da banqueta) --------------------------------------------------------------
  const cantos: Array<[string, string, string, string]> = banqueta
    ? [['1', 'frontal esquerda', 'ePerna / 2', 'ePerna / 2'], ['2', 'frontal direita', 'L - ePerna / 2', 'ePerna / 2'], ['3', 'traseira esquerda', 'ePerna / 2', 'P - ePerna / 2'], ['4', 'traseira direita', 'L - ePerna / 2', 'P - ePerna / 2']]
    : [['1', 'frontal esquerda', 'ePerna / 2', 'ePerna / 2'], ['2', 'frontal direita', 'L - ePerna / 2', 'ePerna / 2']];
  for (const [n, nome, cx, cy] of cantos) {
    const x0 = n === '1' || n === '3' ? '0' : 'L - ePerna';
    const y0 = n === '1' || n === '2' ? '0' : 'P - ePerna';
    const alta = !banqueta && (n === '1' || n === '2');
    const altura = alta ? 'zAssento + (bracos ? hS + 170 - zAssento : 0)' : 'zAssento';
    pecas.push(bloco(`perna${n}`, `Perna ${nome}`, x0, y0, '0', 'ePerna', 'ePerna', altura, 'acabPes', { quando: semX, veio: 'a' }));
    corpos.push(pernaQuadrada(`pernaR${n}`, `Perna ${nome} afunilada`, cx, cy, '0', 'ePerna', '28', 'zAssento', 'acabPes', { quando: R })); // units-ok: nome de parâmetro com interpolação
    corpos.push({
      id: `pernaT${n}`, nome: `Perna torneada ${nome}`, papel: 'corpo',
      forma: { tipo: 'revolucao', perfil: perfilTorneado(), angulo: '360', segmentos: '28' },
      quadro: { origem: [cx, cy, '0'] }, material: 'acabPes', quando: T,
    });
    corpos.push(caixa(`blocoT${n}`, `Bloco quadrado da perna ${nome}`, cx, cy, 'zAssento - 90', 'ePerna', 'ePerna', '90', '2', '1.5', 'acabPes', { quando: T }));
    if (alta) {
      corpos.push(caixa(`pernaAlta${n}`, `Prolongamento da perna ${nome} (apoio do braço)`, cx, cy, 'zAssento', 'ePerna', 'ePerna', 'hS + 170 - zAssento', '2', '1.5', 'acabPes', { quando: `${semX} && bracos` }));
    }
  }

  // --- Pernas traseiras da cadeira: uma peça contínua do piso ao topo do encosto ----------------------------------
  if (!banqueta) {
    const topoF = 'P - bow - ePerna';
    const topoR = 'P - bow';
    const poligonoR: Array<[string, string]> = [
      ['ybF + 6', '0'], ['ybR - 6', '0'], ['ybR', 'zAssento'], [topoR, 'A'], [topoF, 'A'], ['ybF', 'zAssento'],
    ];
    const poligonoUp: Array<[string, string]> = [['ybF', 'zAssento'], ['ybR', 'zAssento'], [topoR, 'A'], [topoF, 'A']];
    for (const [n, nome, x] of [['3', 'esquerda', '0'], ['4', 'direita', 'L - ePerna']] as const) {
      // Uma única peça contínua (perna + montante), cortada de uma prancha: o contorno é o perfil lateral dobrado.
      pecas.push(
        placaX(`perna${n}`, `Perna traseira ${nome} contínua com o montante (peça única)`, 'bloco', x, '0', '0', 'P', 'A', 'ePerna', 'acabPes', {
          quando: R, veio: 'a', contorno: { tipo: 'poligono', pontos: poligonoR },
        }),
        placaX(`montante${n === '3' ? 'E' : 'D'}`, `Montante ${nome} (sobre o bloco da perna torneada ou o trilho)`, 'bloco', x, '0', '0', 'P', 'A', 'ePerna', 'acabPes', {
          quando: 'pernas != "retas"', veio: 'a', contorno: { tipo: 'poligono', pontos: poligonoUp },
        }),
        bloco(`pernaTorn${n}`, `Perna traseira ${nome} torneada (bloco quadrado + torneado)`, x, 'ybF', '0', 'ePerna', 'ePerna', 'zAssento', 'acabPes', { quando: T, veio: 'a' }),
      );
      corpos.push({
        id: `pernaTras${n}`, nome: `Perna traseira ${nome} contínua com o montante`, papel: 'corpo',
        forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: poligonoR }, comprimento: 'ePerna', arredondarArestas: '1.5' },
        quadro: { origem: [x, '0', '0'], rotacao: ['90', '0', '90'] }, material: 'acabPes', quando: R,
      });
      corpos.push({
        id: `pernaTornTras${n}`, nome: `Perna traseira ${nome} torneada`, papel: 'corpo',
        forma: { tipo: 'revolucao', perfil: perfilTorneado(), angulo: '360', segmentos: '28' },
        quadro: { origem: [`${x} + ePerna / 2`, 'ybF + ePerna / 2', '0'] }, material: 'acabPes', quando: T,
      });
      corpos.push(caixa(`blocoTras${n}`, `Bloco quadrado da perna traseira ${nome}`, `${x} + ePerna / 2`, 'ybF + ePerna / 2', 'zAssento - 90', 'ePerna', 'ePerna', '90', '2', '1.5', 'acabPes', { quando: T }));
      corpos.push({
        id: `montanteCorpo${n}`, nome: `Montante ${nome}`, papel: 'corpo',
        forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: poligonoUp }, comprimento: 'ePerna', arredondarArestas: '1.5' },
        quadro: { origem: [x, '0', '0'], rotacao: ['90', '0', '90'] }, material: 'acabPes', quando: 'pernas != "retas"',
      });
    }
  }

  // --- Avental (saia) no topo das pernas, na mesma cota ----------------------------------------------------------
  const zAv = 'zAssento - 60';
  const yTrasAv = banqueta ? 'P' : 'ybR';
  par(pecas, corpos, 'avental', 'Avental frontal', 'ePerna', '0', zAv, 'L - 2 * ePerna', '18', '60', { quando: semX });
  par(pecas, corpos, 'aventalT', 'Avental traseiro', 'ePerna', `${yTrasAv} - 18`, zAv, 'L - 2 * ePerna', '18', '60', { quando: semX });
  par(pecas, corpos, 'aventalE', 'Avental lateral esquerdo', '0', 'ePerna', zAv, '18', `${yTrasAv} - 2 * ePerna`, '60', { quando: semX });
  par(pecas, corpos, 'aventalD', 'Avental lateral direito', 'L - 18', 'ePerna', zAv, '18', `${yTrasAv} - 2 * ePerna`, '60', { quando: semX });

  // --- Travessas inferiores: 22 × 22, centradas nas pernas, com as pontas na face da perna ------------------------
  const nivel = (sufixo: string, zS: string, q: string): void => {
    const zc = `((${zS}) + 11)`;
    const meia = `(${T} ? 11.6 : (28 + 12 * ${zc} / zAssento) / 2)`;
    const meiaTras = banqueta ? meia : `(${T} ? 11.6 : ePerna / 2)`;
    const yIn = `(ePerna / 2 + ${meia})`;
    const yFim = banqueta
      ? `(P - ePerna / 2 - ${meia})`
      : `(${T} ? ybF + ePerna / 2 - 11.6 : ybF + 6 * (1 - ${zc} / zAssento))`;
    par(pecas, corpos, `travessaF${sufixo}`, 'Travessa frontal', `ePerna / 2 + ${meia}`, 'ePerna / 2 - 11', zS, `L - ePerna - 2 * ${meia}`, '22', '22', { quando: q });
    par(pecas, corpos, `travessaT${sufixo}`, 'Travessa traseira', `ePerna / 2 + ${meiaTras}`, `${banqueta ? 'P - ePerna / 2' : '(ybF + ybR) / 2'} - 11`, zS, `L - ePerna - 2 * ${meiaTras}`, '22', '22', { quando: q });
    par(pecas, corpos, `travessaLE${sufixo}`, 'Travessa lateral esquerda', 'ePerna / 2 - 11', yIn, zS, '22', `${yFim} - ${yIn}`, '22', { quando: q });
    par(pecas, corpos, `travessaLD${sufixo}`, 'Travessa lateral direita', 'L - ePerna / 2 - 11', yIn, zS, '22', `${yFim} - ${yIn}`, '22', { quando: q });
  };
  nivel('', 'zS1', semX);
  if (banqueta) nivel('2', 'zS2', `${semX} && zAssento > 480`);

  // --- Pernas em X (cada lado: trilho sob o assento, sapata no piso, duas barras lado a lado que se cruzam sem se tocar, presas por um parafuso) ------
  const PF = banqueta ? 'P' : 'ybR';
  for (const [lado, x] of [['E', '0'], ['D', 'L - ePerna']] as const) {
    pecas.push(
      bloco(`trilho${lado}`, `Trilho ${lado === 'E' ? 'esquerdo' : 'direito'} sob o assento`, x, '0', 'zAssento - 45', 'ePerna', PF, '45', 'acabPes', { quando: X }),
      bloco(`sapata${lado}`, `Sapata ${lado === 'E' ? 'esquerda' : 'direita'} no piso`, x, '0', '0', 'ePerna', PF, '20', 'acabPes', { quando: X }),
    );
    corpos.push(
      caixa(`trilho${lado}Corpo`, `Trilho ${lado === 'E' ? 'esquerdo' : 'direito'} sob o assento`, `(${x}) + ePerna / 2`, `${PF} / 2`, 'zAssento - 45', 'ePerna', PF, '45', '3', '2', 'acabPes', { quando: X }),
      caixa(`sapata${lado}Corpo`, `Sapata ${lado === 'E' ? 'esquerda' : 'direita'} no piso`, `(${x}) + ePerna / 2`, `${PF} / 2`, '0', 'ePerna', PF, '20', '3', '2', 'acabPes', { quando: X }),
    );
  }
  const m = '45';
  const zIni = '20';
  const zFim = 'zAssento - 45';
  const dz = `(${zFim} - ${zIni})`;
  const comp = `sqrt((${PF} - 2 * ${m}) * (${PF} - 2 * ${m}) + ${dz} * ${dz})`;
  const ang = `atan2(${PF} - 2 * ${m}, ${dz})`;
  for (const [id, nome, x, y, rz] of [
    ['pernaXE1', 'Barra em X esquerda (frente ao fundo)', 'ePerna / 4', m, `-${ang}`],
    ['pernaXE2', 'Barra em X esquerda (fundo à frente)', '3 * ePerna / 4', `${PF} - ${m}`, ang],
    ['pernaXD1', 'Barra em X direita (frente ao fundo)', 'L - ePerna + ePerna / 4', m, `-${ang}`],
    ['pernaXD2', 'Barra em X direita (fundo à frente)', 'L - ePerna + 3 * ePerna / 4', `${PF} - ${m}`, ang],
  ] as const) {
    corpos.push({
      id, nome, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'ePerna / 2', altura: '40', raioCanto: '2' }, comprimento: comp },
      quadro: { origem: [x, y, zIni], rotacao: [rz, '0', '0'] }, material: 'acabPes', quando: X,
    });
    pecas.push(bloco(
      `${id}P`, nome, `(${x}) - ePerna / 4`, `(${y}) - 20 * cos(${rz})`, `${zIni} - 20 * sin(${rz})`,
      'ePerna / 2', '40', comp, 'acabPes', { quando: X, inclinacao: rz },
    ));
  }
  for (const [id, nome, x] of [['pivoE', 'Parafuso do X esquerdo', '-4'], ['pivoD', 'Parafuso do X direito', 'L - ePerna - 4']] as const) {
    corpos.push({
      id, nome, papel: 'corpo',
      forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '30', segmentos: '20' }, comprimento: 'ePerna + 8', arredondarArestas: '3' },
      quadro: { origem: [x, `${PF} / 2`, `(${zIni} + ${zFim}) / 2`], rotacao: ['0', '90', '0'] },
      material: 'acabPes', quando: X,
    });
  }

  if (banqueta) return { pecas, corpos };

  // --- Encosto ------------------------------------------------------------------------------------------------
  const tR = '24';
  const zTopoSup = `A - 80 - ${tR} * sI`;
  ripaInclinada(pecas, corpos, 'encostoSup', 'Travessa superior do encosto', zTopoSup, '80', tR, '0', 'encosto != "curvo"');
  ripaInclinada(pecas, corpos, 'encostoInf', 'Travessa inferior do encosto', 'hS + 45', '55', tR, '0', 'encosto != "curvo"');
  ripaInclinada(pecas, corpos, 'encostoReto', 'Painel do encosto (encaixado nas travessas)', 'hS + 100', `(${zTopoSup}) - (hS + 100)`, '10', '8', 'encosto == "reto"');
  const espaco = `((${zTopoSup}) - (hS + 100) - 100) / 3`;
  ripaInclinada(pecas, corpos, 'encostoVazado', 'Ripa do encosto vazado (baixa)', `hS + 100 + ${espaco}`, '50', '18', '3', 'encosto == "vazado"');
  ripaInclinada(pecas, corpos, 'encostoVazado2', 'Ripa do encosto vazado (alta)', `hS + 100 + 2 * ${espaco} + 50`, '50', '18', '3', 'encosto == "vazado"');
  // Curvo: lâmina curva (varredura) entre os montantes, com o fundo na face de trás dos montantes nas pontas.
  const hCur = 'min(200, A - hS - 140)';
  const zCur = `A - (${hCur}) - 24 * sI`;
  const traz: Array<[string, string]> = [];
  const frente: Array<[string, string]> = [];
  const N = 14;
  for (let k = 0; k <= N; k++) {
    const s = k / N;
    const x = `ePerna + (L - 2 * ePerna) * ${s}`;
    const y = `bow * (1 - cos(${360 * s})) / 2`;
    traz.push([x, y]);
    frente.unshift([x, `${y} - 24`]);
  }
  pecas.push(bloco('encostoCurvo', 'Lâmina curva do encosto', 'ePerna', `${yBk(zCur)} - 24 * cI`, `(${zCur}) + 24 * sI`, 'L - 2 * ePerna', '24', `(${hCur}) / cI`, 'acabPes', { quando: 'encosto == "curvo"', inclinacao: '-iEf', veio: 'a' }));
  corpos.push({
    id: 'encostoCurvoCorpo', nome: 'Lâmina curva do encosto', papel: 'corpo',
    forma: { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [...traz, ...frente] }, comprimento: `(${hCur}) / cI`, arredondarArestas: '1.5' },
    quadro: { origem: ['0', yBk(zCur), zCur], rotacao: ['-iEf', '0', '0'] },
    material: 'acabPes', quando: 'encosto == "curvo"',
  });
  ripaInclinada(pecas, corpos, 'encostoCurvoInf', 'Travessa inferior do encosto curvo', 'hS + 45', '55', tR, '0', 'encosto == "curvo"');

  corpos.push(estofado('encostoEstofado', 'Almofada do encosto', {
    largura: 'L - 2 * ePerna - 6', profundidade: '(A - 40) - (hS + 60)', altura: '40', fofo: 'fofo', costura: 'true', quadrado: '0.85',
  }, { larguraM: 0.35, profundidadeM: 0.35, alturaM: 0.04, fofo: 0.35, costura: true, quadrado: 0.85 }, {
    material: 'acab', quando: 'assento == "estofado" && encosto == "reto"',
    quadro: { origem: ['ePerna + 3', `${yBk('hS + 60')} - 24 * cI`, '(hS + 60) + 24 * sI'], rotacao: ['90 - (iEf)', '0', '0'] },
  }));

  // --- Braços ---------------------------------------------------------------------------------------------------
  for (const [n, nome, x] of [['E', 'esquerdo', '0'], ['D', 'direito', 'L - ePerna']] as const) {
    const zB = 'hS + 170';
    const yF = `(ybF + (${zB} + 15 - zAssento) * tI)`;
    pecas.push(bloco(`braco${n}`, `Braço ${nome}`, x, '0', zB, 'ePerna', yF, '30', 'acabPes', { quando: 'bracos', veio: 'a' }));
    corpos.push(caixa(`braco${n}Corpo`, `Braço ${nome}`, `(${x}) + ePerna / 2`, `(${yF}) / 2`, zB, 'ePerna', yF, '30', '4', '2.5', 'acabPes', { quando: 'bracos' }));
  }
  return { pecas, corpos };
}

function corposAlmofada(banqueta: boolean): Corpo[] {
  return [
    estofado('assentoEstofado', 'Almofada do assento', {
      largura: 'L - 8', profundidade: banqueta ? 'P - 8' : 'ybF - 6 - (bracos ? 40 : 0)', altura: '45', fofo: 'fofo', costura: 'true', quadrado: '0.85',
    }, { larguraM: 0.43, profundidadeM: 0.44, alturaM: 0.045, fofo: 0.35, costura: true, quadrado: 0.85 }, {
      material: 'acab', quando: 'assento == "estofado"',
      quadro: { origem: ['4', banqueta ? '4' : '(bracos ? 44 : 4)', 'zAssento + 18'] },
    }),
  ];
}

function alcas(banqueta: boolean): Familia['alcas'] {
  if (banqueta) {
    return [
      alca('alcaFofoBanqueta', 'fofo', ['L / 2', 'P / 2', 'A + 20'], 'z', 0.5, { passo: 0.05, quando: 'assento == "estofado"' }),
      alca('alcaQuinaBanqueta', 'raioQuina', ['L', '0', 'A'], 'x', 1000, { sentido: -1, passo: 5 }),
    ];
  }
  return [
    alca('alcaEncostoCadeira', 'inclinacaoEncosto', ['L / 2', 'P - bow', 'A - 10'], 'y', 180, { passo: 1 }),
    alca('alcaQuinaCadeira', 'raioQuina', ['L', '0', 'hS'], 'x', 1000, { sentido: -1, passo: 5 }),
    alca('alcaFofo', 'fofo', ['L / 2', 'ybF / 2', 'hS + 20'], 'z', 0.5, { passo: 0.05, quando: 'assento == "estofado"' }),
  ];
}

function gerar(banqueta: boolean): Familia {
  const m = montar(banqueta);
  return comCorposNo3d(nova({
    id: banqueta ? 'fam_gerador_banqueta' : 'fam_gerador_cadeira',
    nome: banqueta ? 'Banqueta' : 'Cadeira',
    categoria: 'mobiliario',
    descricao: banqueta
      ? 'Banqueta paramétrica montada como marcenaria: pernas afuniladas ou torneadas com avental e travessas encaixados na mesma cota, assento de madeira ou estofado, ou pernas em X. As opções refazem a forma; o estofado fica congelado e pode ser refeito.'
      : 'Cadeira paramétrica montada como marcenaria: pernas traseiras contínuas com os montantes do encosto, avental e travessas encaixados, assento de madeira ou estofado, encosto reto/curvo/vazado, pernas retas/torneadas/em X e braços opcionais. O estofado é gerado e congelado (refaça pelo painel do corpo).',
    parametros: parametros(banqueta),
    pecas: m.pecas.map((p) => comVeio(p)),
    corpos: [...m.corpos, ...corposAlmofada(banqueta)],
    alcas: alcas(banqueta),
    ferragens: [{ id: 'cavilha', nome: 'Cavilha 8 × 30', quantidade: '16' }, { id: 'pe', nome: 'Sapata de feltro', quantidade: '4' }],
    tipos: banqueta
      ? [
        { id: 'banqueta_balcao', nome: 'Banqueta de balcão (650)', valores: { A: 650, hA: 650 } },
        { id: 'banqueta_alta', nome: 'Banqueta de bancada alta (750)', valores: { A: 750, hA: 750 } },
        { id: 'banqueta_estofada', nome: 'Banqueta estofada (650)', valores: { A: 650, hA: 650, assento: 'estofado' } },
        { id: 'banqueta_torneada', nome: 'Banqueta de pernas torneadas', valores: { A: 650, hA: 650, pernas: 'torneadas' } },
      ]
      : [
        { id: 'cadeira_jantar', nome: 'Cadeira de jantar (450 × 460)', valores: { L: 450, P: 460, A: 900, hA: 450 } },
        { id: 'cadeira_estofada', nome: 'Cadeira estofada', valores: { L: 460, P: 490, A: 920, assento: 'estofado' } },
        { id: 'cadeira_curva', nome: 'Cadeira de encosto curvo', valores: { L: 460, P: 500, A: 920, encosto: 'curvo' } },
        { id: 'cadeira_torneada', nome: 'Cadeira de pernas torneadas', valores: { pernas: 'torneadas' } },
        { id: 'cadeira_bracos', nome: 'Cadeira com braços', valores: { L: 580, P: 540, A: 900, bracos: true } },
      ],
    tipoPadrao: banqueta ? 'banqueta_balcao' : 'cadeira_jantar',
  }));
}

export const FAMILIA_GERADOR_CADEIRA: Familia = gerar(false);
export const FAMILIA_GERADOR_BANQUETA: Familia = gerar(true);
export const GERADORES_CADEIRA: Familia[] = [FAMILIA_GERADOR_CADEIRA, FAMILIA_GERADOR_BANQUETA];
