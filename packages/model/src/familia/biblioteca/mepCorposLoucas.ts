import type { Corpo, Perfil } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corpo, CE, CR, EL, PR } from './mepCorposComum.ts';

/*
 * Builders paramétricos realistas para louças e metais sanitários (ficha F7).
 * Todas as expressões usam apenas os parâmetros já declarados em cada família.
 */

export { corposMaquinaLavar, corposTorneiraJardim } from './mepCorposAcessorios.ts';

/** Símbolo de planta com máscara branca de fundo para tampar linhas abaixo da louça/equipamento. */
export function simboloComMascara(contornoPts: [string, string][], extra: Primitivo2D[], borda = true): Simbolo2D {
  return {
    id: 'planta',
    nome: 'Planta',
    vistas: ['planta'],
    plano: 'xy',
    substituiGeometria: true,
    primitivos: [{ tipo: 'mascara', pontos: contornoPts, borda }, ...extra],
  };
}

/** Símbolo circular com máscara de polígono de 16 lados. */
export function simboloCircularComMascara(cx: string, cy: string, rx: string, ry: string, extra: Primitivo2D[], borda = true): Simbolo2D {
  const pts: [string, string][] = [];
  for (let i = 0; i < 16; i++) {
    const a = (2 * Math.PI * i) / 16;
    const c = Math.cos(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    const s = Math.sin(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    pts.push([`(${cx}) + (${rx}) * ${c}`, `(${cy}) + (${ry}) * ${s}`]);
  }
  return simboloComMascara(pts, extra, borda);
}

/** Contorno oval anatômico (frente em −v levemente afilada e traseira em +v mais larga) para bacias sanitárias. */
function poligonoOval(rxExpr: string, ryExpr: string, n = 24, assimetria = 0.08): Perfil {
  const pontos: [string, string][] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const uF = (c * (1 + assimetria * s)).toFixed(5); // units-ok: expressão geométrica paramétrica
    const vF = s.toFixed(5); // units-ok: expressão geométrica paramétrica
    pontos.push([`(${rxExpr}) * ${uF}`, `(${ryExpr}) * ${vF}`]);
  }
  return { tipo: 'poligono', pontos };
}

/** Bacia sanitária esculpida: sapata no piso, pedestal acinturado, carenagem do sifão, bojo oval côncavo, assento, tampa e caixa acoplada. */
export function corposBaciaSanitaria(comCaixa: boolean, profBojoExpr: string): Corpo[] {
  const pb = profBojoExpr;
  const xC = 'L / 2';
  const yBojo = `(${pb}) * 0.50`;
  const hPes = 'hB * 0.46';
  const hBojoBase = 'hB * 0.82';
  const hCav = 'hB * 0.36';
  const saida: Corpo[] = [
    // Sapata oval de apoio no piso
    corpo('basePe', 'Base do pedestal', 'corpo', {
      tipo: 'extrusao',
      perfil: poligonoOval('L * 0.31', `(${pb}) * 0.37`),
      comprimento: '22',
      arredondarArestas: '5',
    }, [xC, `(${pb}) * 0.56`, '0'], CE),
    // Pedestal cônico acinturado
    corpo('pedestal', 'Pedestal', 'corpo', {
      tipo: 'transicao',
      perfilA: poligonoOval('L * 0.29', `(${pb}) * 0.35`),
      perfilB: poligonoOval('L * 0.25', `(${pb}) * 0.31`),
      comprimento: `(${hPes}) - 22`,
      desvio: ['0', `(${pb}) * 0.03`],
    }, [xC, `(${pb}) * 0.56`, '22'], CE),
    // Carenagem traseira do sifão ligando o pé à mesa da caixa sem vão aberto
    corpo('sifaoCorpo', 'Corpo do sifão', 'corpo', {
      tipo: 'transicao',
      perfilA: { tipo: 'retangulo', largura: 'L * 0.46', altura: `(${pb}) * 0.42`, raioCanto: 'L * 0.18' },
      perfilB: { tipo: 'retangulo', largura: 'L * 0.56', altura: `(${pb}) * 0.46`, raioCanto: 'L * 0.20' },
      comprimento: 'hB * 0.88',
    }, [xC, `(${pb}) * 0.84`, '0'], CE),
    // Transição da cintura do pedestal ao bojo oval
    corpo('bojoInferior', 'Bojo inferior', 'corpo', {
      tipo: 'transicao',
      perfilA: poligonoOval('L * 0.26', `(${pb}) * 0.32`),
      perfilB: poligonoOval('L * 0.49', `(${pb}) * 0.49`),
      comprimento: `(${hBojoBase}) - (${hPes})`,
      desvio: ['0', `0 - (${pb}) * 0.09`],
    }, [xC, `(${pb}) * 0.59`, hPes], CE),
    // Aro superior do bojo cerâmico
    corpo('bojo', 'Bojo da bacia', 'corpo', {
      tipo: 'extrusao',
      perfil: poligonoOval('L * 0.49', `(${pb}) * 0.50`),
      comprimento: `hB - (${hBojoBase}) - 14`,
      arredondarArestas: '10',
    }, [xC, yBojo, hBojoBase], CE),
    // Cavidade côncava interna da bacia (CSG vazio, abaixo do assento para evitar faces coplanares)
    corpo('bojoVazio', 'Cavidade do bojo', 'generico', {
      tipo: 'transicao',
      perfilA: poligonoOval('L * 0.16', `(${pb}) * 0.18`),
      perfilB: poligonoOval('L * 0.36', `(${pb}) * 0.36`),
      comprimento: hCav,
    }, [xC, yBojo, `hB - 12 - (${hCav})`], CE, undefined, true),
    // Assento anatômico e tampa fechada com dobradiças
    corpo('assentoAro', 'Assento', 'tampa', {
      tipo: 'extrusao',
      perfil: poligonoOval('L * 0.47', `(${pb}) * 0.48`),
      comprimento: '14',
      arredondarArestas: '4',
    }, [xC, yBojo, 'hB - 14'], EL),
    corpo('assentoTampa', 'Tampa do assento', 'tampa', {
      tipo: 'extrusao',
      perfil: poligonoOval('L * 0.46', `(${pb}) * 0.46`),
      comprimento: '15',
      arredondarArestas: '6',
    }, [xC, yBojo, 'hB'], EL),
    corpo('dobradicaE', 'Dobradiça esquerda', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '20', segmentos: '12' },
      comprimento: '18',
    }, ['L * 0.34', `(${pb}) * 0.94`, 'hB - 4'], CR),
    corpo('dobradicaD', 'Dobradiça direita', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '20', segmentos: '12' },
      comprimento: '18',
    }, ['L * 0.66', `(${pb}) * 0.94`, 'hB - 4'], CR),
  ];

  if (comCaixa) {
    const cP = `P - (${pb})`;
    const yCx = `(${pb}) + (${cP}) / 2`;
    saida.push(
      corpo('mesaCaixa', 'Mesa da caixa', 'corpo', {
        tipo: 'extrusao',
        perfil: { tipo: 'retangulo', largura: 'L * 0.88', altura: `(${cP}) + 48`, raioCanto: '22' },
        comprimento: '48',
        arredondarArestas: '6',
      }, [xC, `(${yCx}) - 20`, 'hB - 48'], CE),
      corpo('caixaAcoplada', 'Caixa acoplada', 'corpo', {
        tipo: 'transicao',
        perfilA: { tipo: 'retangulo', largura: 'L * 0.94', altura: `(${cP}) * 0.92`, raioCanto: '28' },
        perfilB: { tipo: 'retangulo', largura: 'L * 0.98', altura: cP, raioCanto: '28' },
        comprimento: 'A - hB - 22',
      }, [xC, yCx, 'hB'], CE),
      corpo('caixaTampa', 'Tampa da caixa', 'tampa', {
        tipo: 'extrusao',
        perfil: { tipo: 'retangulo', largura: 'L + 6', altura: `(${cP}) + 6`, raioCanto: '30' },
        comprimento: '22',
        arredondarArestas: '6',
      }, [xC, yCx, 'A - 22'], CE),
      corpo('botaoAro', 'Aro do botão', 'conexao', {
        tipo: 'extrusao',
        perfil: { tipo: 'circulo', diametro: '44', segmentos: '20' },
        comprimento: '4',
      }, [xC, yCx, 'A'], CR),
      corpo('botao', 'Botão acionador', 'generico', {
        tipo: 'extrusao',
        perfil: { tipo: 'circulo', diametro: '34', segmentos: '20' },
        comprimento: '7',
      }, [xC, yCx, 'A'], CR),
    );
  }
  return saida;
}

/** Torneira de bica curva cromada com base e alavanca. */
function corposTorneiraBicaAlta(prefixo: string, x: string, y: string, zBase: string, alturaExpr: string, alcanceY: string): Corpo[] {
  return [
    corpo(`${prefixo}_base`, 'Base da torneira', 'generico', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['22', '0'], ['22', '8'], ['14', '14'], ['14', '46'], ['0', '46']] },
      angulo: '360',
      segmentos: '16',
    }, [x, y, zBase], CR),
    corpo(`${prefixo}_bica`, 'Bica da torneira', 'tubo', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '16', segmentos: '12' },
      caminho: {
        pontos: [[x, y, `(${zBase}) + 40`], [x, y, `(${zBase}) + (${alturaExpr})`], [x, `(${y}) - (${alcanceY})`, `(${zBase}) + (${alturaExpr}) * 0.72`]],
        raios: ['38'],
        segmentosPorCurva: '8',
      },
    }, ['0', '0', '0'], CR),
    corpo(`${prefixo}_alav`, 'Alavanca da torneira', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '10', altura: '36', raioCanto: '4' },
      comprimento: '6',
    }, [`(${x}) + 18`, y, `(${zBase}) + 38`], CR),
  ];
}

/** Lavatório de parede com bojo arredondado côncavo, mesa da torneira, torneira cromada, válvula e sifão. */
export function corposLavatorio(): Corpo[] {
  return [
    // Saia / avental em transição da parede até a borda inferior
    corpo('saia', 'Bojo externo', 'corpo', {
      tipo: 'transicao',
      perfilA: { tipo: 'retangulo', largura: 'L * 0.64', altura: 'P * 0.58', raioCanto: 'L * 0.24' },
      perfilB: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: 'L * 0.28' },
      comprimento: 'A',
    }, ['L / 2', 'P / 2', 'hInst'], CE),
    // Cavidade côncava da cuba do lavatório
    corpo('cubaVazio', 'Cuba côncava', 'generico', {
      tipo: 'transicao',
      perfilA: { tipo: 'retangulo', largura: 'L * 0.54', altura: 'P * 0.42', raioCanto: 'L * 0.16' },
      perfilB: { tipo: 'retangulo', largura: 'L * 0.80', altura: 'P * 0.62', raioCanto: 'L * 0.22' },
      comprimento: 'A * 0.82',
    }, ['L / 2', 'P * 0.40', 'hInst + A * 0.22'], CE, undefined, true),
    // Espelho traseiro e válvula cromada no fundo
    corpo('espelho', 'Frontão traseiro', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: '22', raioCanto: '6' },
      comprimento: '35',
      arredondarArestas: '4',
    }, ['L / 2', 'P - 11', 'hInst + A - 5'], CE),
    corpo('valvula', 'Válvula', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '44', segmentos: '16' },
      comprimento: '5',
    }, ['L / 2', 'P * 0.42', 'hInst + A * 0.20'], CR),
    // Sifão cromado em L abaixo do lavatório até o ponto de esgoto na parede
    corpo('sifao', 'Sifão cromado', 'tubo', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '32', segmentos: '12' },
      caminho: {
        pontos: [['L / 2', 'P * 0.42', 'hInst + 20'], ['L / 2', 'P * 0.42', 'max(100, hInst - 300)'], ['L / 2', 'P', 'max(100, hInst - 300)']],
        raios: ['30'],
        segmentosPorCurva: '6',
      },
    }, ['0', '0', '0'], CR),
    corpo('canoplaSifao', 'Canopla do sifão', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '54', segmentos: '16' },
      comprimento: '8',
    }, ['L / 2', 'P - 8', 'max(100, hInst - 300)'], CR, ['-90', '0', '0']),
    // Engate flexível: do ponto de água fria na parede, por baixo da cuba, até a base da torneira (o tubo da rede encosta nele).
    corpo('engate', 'Engate flexível de água', 'tubo', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '14', segmentos: '10' },
      caminho: {
        pontos: [['L / 2 - 100', 'P', 'max(150, hInst - 250)'], ['L / 2 - 100', 'P - 45', 'max(150, hInst - 250)'], ['L / 2 - 100', 'P - 45', 'hInst - 60'], ['L / 2', 'P - 45', 'hInst - 10'], ['L / 2', 'P - 45', 'hInst + A']],
        raios: ['25', '25', '15'],
        segmentosPorCurva: '5',
      },
    }, ['0', '0', '0'], CR),
    corpo('canoplaEngate', 'Canopla do ponto de água', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '44', segmentos: '16' },
      comprimento: '8',
    }, ['L / 2 - 100', 'P - 8', 'max(150, hInst - 250)'], CR, ['-90', '0', '0']),
    ...corposTorneiraBicaAlta('tor', 'L / 2', 'P - 45', 'hInst + A', '125', '95'),
  ];
}

/** Cuba de inox / embutir: borda externa arredondada + recorte CSG da cuba + válvula + torneira (opcional). */
export function corposCubaRealista(comAba: boolean, withTorneira: boolean, mat: string): Corpo[] {
  const c: Corpo[] = [
    corpo('borda', 'Corpo da cuba', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '28' },
      comprimento: 'A',
      arredondarArestas: '8',
    }, ['L / 2', 'P / 2', '0'], mat),
    corpo('vazioCuba', 'Cavidade da cuba', 'generico', {
      tipo: 'transicao',
      perfilA: { tipo: 'retangulo', largura: 'max(40, L - 95)', altura: 'max(40, P - 95)', raioCanto: '22' },
      perfilB: { tipo: 'retangulo', largura: 'max(60, L - 56)', altura: 'max(60, P - 56)', raioCanto: '26' },
      comprimento: 'A - 10',
    }, ['L / 2', 'P / 2', '12'], mat, undefined, true),
    corpo('valvula', 'Válvula inox', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '72', segmentos: '16' },
      comprimento: '4',
    }, ['L / 2', 'P / 2', '10'], CR),
  ];
  if (comAba) {
    c.push(corpo('aba', 'Aba de apoio', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: '28', raioCanto: '28' },
      comprimento: '6',
      arredondarArestas: '2',
    }, ['L / 2', 'P / 2', 'A - 6'], mat));
  }
  if (withTorneira) {
    c.push(...corposTorneiraBicaAlta('tor', 'L / 2', 'P - 30', 'A', '190', '130'));
  }
  return c;
}

/** Pia de cozinha com bancada chanfrada, cuba profunda escavada por CSG, válvula e misturador alto. */
export function corposPiaCozinha(): Corpo[] {
  return [
    corpo('tampo', 'Tampo da pia', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '10' },
      comprimento: 'esp',
      arredondarArestas: '4',
    }, ['L / 2', 'P / 2', 'hB - esp'], CR),
    corpo('frontao', 'Frontão traseiro', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: '20', raioCanto: '4' },
      comprimento: '45',
    }, ['L / 2', 'P - 10', 'hB'], CR),
    corpo('bojoPia', 'Bojo da cuba', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'cL', altura: 'cP', raioCanto: '22' },
      comprimento: 'cA',
      arredondarArestas: '6',
    }, ['L / 2', 'mf + cP / 2', 'hB - esp - cA'], CR),
    corpo('vazioPia', 'Cavidade da cuba', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'cL - 2 * e', altura: 'cP - 2 * e', raioCanto: '18' },
      comprimento: 'cA + esp',
    }, ['L / 2', 'mf + cP / 2', 'hB - esp - cA + e'], CR, undefined, true),
    corpo('valvula', 'Válvula americana', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '85', segmentos: '16' },
      comprimento: '5',
    }, ['L / 2', 'mf + cP / 2', 'hB - esp - cA + e'], CR),
    ...corposTorneiraBicaAlta('tor', 'L / 2', 'P - 40', 'hB', '220', '160'),
  ];
}

/** Tanque de lavar roupa com coluna cônica, cuba com cantos arredondados, esfregador nervurado e torneira. */
export function corposTanqueLavar(): Corpo[] {
  const saida: Corpo[] = [
    corpo('colunaTanque', 'Coluna cônica', 'corpo', {
      tipo: 'transicao',
      perfilA: { tipo: 'retangulo', largura: 'L * 0.44', altura: 'P * 0.42', raioCanto: 'L * 0.14' },
      perfilB: { tipo: 'retangulo', largura: 'L * 0.60', altura: 'P * 0.56', raioCanto: 'L * 0.18' },
      comprimento: 'A - cA',
    }, ['L / 2', 'P * 0.52', '0'], CE),
    corpo('cuba', 'Bojo do tanque', 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '32' },
      comprimento: 'cA',
      arredondarArestas: '10',
    }, ['L / 2', 'P / 2', 'A - cA'], CE),
    corpo('vazioTanque', 'Cavidade do tanque', 'generico', {
      tipo: 'transicao',
      perfilA: { tipo: 'retangulo', largura: 'L * 0.72', altura: 'P * 0.60', raioCanto: '22' },
      perfilB: { tipo: 'retangulo', largura: 'L - 56', altura: 'P - 76', raioCanto: '26' },
      comprimento: 'cA - 16',
    }, ['L / 2', 'P * 0.48', 'A - cA + 22'], CE, undefined, true),
    corpo('valvula', 'Válvula do tanque', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: '60', segmentos: '16' },
      comprimento: '4',
    }, ['L / 2', 'P * 0.56', 'A - cA + 20'], CR),
    ...corposTorneiraBicaAlta('tor', 'L / 2', 'P - 35', 'A', '145', '105'),
  ];
  // 4 frisos inclinados de esfregador na face frontal interna
  for (let k = 0; k < 4; k++) {
    saida.push(corpo(`friso${k}`, `Friso ${k + 1}`, 'corpo', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: 'L * 0.58', altura: '8', raioCanto: '3' },
      comprimento: '8',
    }, ['L / 2', 'P * 0.22 + 12', `A - 70 - ${k * 28}`], CE));
  }
  return saida;
}

/** Chuveiro (elétrico ou com misturador): canopla, braço em curva suave e espalhador em revolução. */
export function corposChuveiro(eletrico: boolean): Corpo[] {
  const saida: Corpo[] = [
    corpo('canopla', 'Canopla', 'conexao', {
      tipo: 'revolucao',
      perfil: { tipo: 'poligono', pontos: [['0', '0'], ['28', '0'], ['28', '5'], ['16', '12'], ['0', '12']] },
      angulo: '360',
      segmentos: '20',
    }, ['L / 2', 'P', 'hInst + 12'], CR, ['-90', '0', '0']),
    corpo('bracoCurvo', 'Braço de parede', 'tubo', {
      tipo: 'varredura',
      perfil: { tipo: 'circulo', diametro: '20', segmentos: '12' },
      caminho: {
        pontos: [['L / 2', 'P', 'hInst + 12'], ['L / 2', 'L / 2', 'hInst + 12'], ['L / 2', 'L / 2', 'hInst - 30']],
        raios: ['22'],
        segmentosPorCurva: '8',
      },
    }, ['0', '0', '0'], CR),
    corpo('cupula', 'Espalhador', 'tampa', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [['0', '0'], ['L * 0.48', '0'], ['L * 0.50', '8'], ['L * 0.42', '22'], ['L * 0.16', '34'], ['0', '34']],
      },
      angulo: '360',
      segmentos: '24',
    }, ['L / 2', 'L / 2', 'hInst - 42'], eletrico ? EL : CR),
    corpo('crivo', 'Crivo do chuveiro', 'tampa', {
      tipo: 'extrusao',
      perfil: { tipo: 'circulo', diametro: 'L * 0.78', segmentos: '20' },
      comprimento: '3',
    }, ['L / 2', 'L / 2', 'hInst - 45'], CR),
  ];
  if (eletrico) {
    saida.push(corpo('bojoEletrico', 'Corpo elétrico', 'corpo', {
      tipo: 'revolucao',
      perfil: {
        tipo: 'poligono',
        pontos: [['0', '0'], ['L * 0.28', '0'], ['L * 0.34', '22'], ['L * 0.28', '44'], ['0', '44']],
      },
      angulo: '360',
      segmentos: '20',
    }, ['L / 2', 'L / 2', 'hInst - 8'], EL));
    saida.push(corpo('seletor', 'Seletor de temperatura', 'generico', {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura: '18', altura: '10', raioCanto: '3' },
      comprimento: '12',
    }, ['L / 2', 'L * 0.20', 'hInst + 16'], PR));
  } else {
    // Dois registros misturadores logo abaixo do braço de parede para enquadramento limpo
    for (const [id, dx] of [['regFrio', '-75'], ['regQuente', '75']] as const) {
      saida.push(
        corpo(`${id}_can`, 'Canopla registro', 'conexao', {
          tipo: 'extrusao',
          perfil: { tipo: 'circulo', diametro: '52', segmentos: '16' },
          comprimento: '10',
        }, [`L / 2 + (${dx})`, 'P - 10', 'hInst - 80'], CR, ['-90', '0', '0']),
        corpo(`${id}_vol`, 'Volante registro', 'conexao', {
          tipo: 'extrusao',
          perfil: { tipo: 'circulo', diametro: '34', segmentos: '12' },
          comprimento: '26',
        }, [`L / 2 + (${dx})`, 'P - 36', 'hInst - 80'], CR, ['-90', '0', '0']),
      );
    }
  }
  return saida;
}

