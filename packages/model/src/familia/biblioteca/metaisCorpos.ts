import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3, SecaoForma } from '../tiposCorpo.ts';
import type { Primitivo2D } from '../tiposRepresentacao.ts';
import { corpo } from './mepCorposComum.ts';

/*
 * Corpos dos metais de banheiro (torneiras, misturadores e ducha higiênica), montados como o produto real: corpo de latão
 * cromado com canopla, cúpula do cartucho, alavanca, bica com arejador, haste roscada com porca sob a bancada, flexíveis
 * trançados e registro na parede. Só dados: pontos e raios literais e fórmulas sobre os parâmetros da família, em mm.
 * A FRENTE fica em y = 0 e a PAREDE em y = P.
 */

/** Parâmetro de material dos metais aparentes. */
export const ACABAMENTO = 'acab';
const FLEXIVEL = 'comp_inox_escovado';
const BORRACHA = 'mat_preto';
const LATAO = 'mat_latao';

/** Rotações do quadro: eixo do corpo para a frente (−y), para o alto e para a direita (+x). */
const PARA_FRENTE: Ponto3 = ['90', '0', '0'];
const PARA_DIREITA: Ponto3 = ['0', '90', '0'];

const soma = (a: string, b: string | number): string => `(${a}) + (${b})`;

/** Corpo que só existe numa condição da família. */
function se(quando: string | undefined, corpos: Corpo[]): Corpo[] {
  return quando === undefined ? corpos : corpos.map((c) => ({ ...c, quando: c.quando === undefined ? quando : `(${quando}) && (${c.quando})` }));
}

function girado(id: string, nome: string, pontos: Ponto2[], origem: Ponto3, mat: string, rotacao?: Ponto3, segmentos = '40'): Corpo {
  return corpo(id, nome, 'conexao', { tipo: 'revolucao', perfil: { tipo: 'poligono', pontos }, angulo: '360', segmentos }, origem, mat, rotacao);
}

function cilindro(id: string, nome: string, diametro: string, comprimento: string, origem: Ponto3, mat: string, rotacao?: Ponto3, aresta?: string, segmentos = '32'): Corpo {
  const forma: FormaCorpo = { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento, ...(aresta ? { arredondarArestas: aresta } : {}) };
  return corpo(id, nome, 'conexao', forma, origem, mat, rotacao);
}

/** Porca sextavada de raio `r` (centro à quina). */
const sextavado = (r: string): Perfil => ({
  tipo: 'poligono',
  pontos: [[r, '0'], [`${r} * 0.5`, `${r} * 0.866`], [`-${r} * 0.5`, `${r} * 0.866`], [`-${r}`, '0'], [`-${r} * 0.5`, `-${r} * 0.866`], [`${r} * 0.5`, `-${r} * 0.866`]],
});
const chato = (largura: string, altura: string, raioCanto: string): Perfil => ({ tipo: 'retangulo', largura, altura, raioCanto });
const redondo = (diametro: string): Perfil => ({ tipo: 'circulo', diametro, segmentos: '32' });

/** Peça fundida por seções ao longo de um percurso suave, com a ponta em domo. */
function fundido(id: string, nome: string, secoes: SecaoForma[], pontos: Ponto3[], mat: string, domoFim?: string, domoInicio?: string): Corpo {
  return corpo(id, nome, 'conexao', {
    tipo: 'secoes', secoes, caminho: { pontos, suave: true }, ...(domoFim ? { arredondarFim: domoFim } : {}), ...(domoInicio ? { arredondarInicio: domoInicio } : {}),
  }, ['0', '0', '0'], mat);
}

/** Arejador na ponta da bica: anel cromado e a tela, um pouco recuada. */
function arejador(id: string, x: string, y: string, zSaida: string, alturaAnel = '11'): Corpo[] {
  return [
    girado(`${id}Anel`, 'Anel do arejador', [['8.4', '0'], ['10.6', '0'], ['11.2', '0.8'], ['11.2', alturaAnel], ['8.4', alturaAnel]], [x, y, zSaida], ACABAMENTO),
    cilindro(`${id}Tela`, 'Tela do arejador', '16.6', '3', [x, y, soma(zSaida, '1.6')], BORRACHA),
  ];
}

/** Haste roscada, arruela e porca que prendem a torneira por baixo da bancada (furo de 25 a 35 mm). */
export function fixacaoSobBancada(id: string, x: string, y: string, zMesa: string, esp: string): Corpo[] {
  return [
    cilindro(`${id}Haste`, 'Haste roscada', '20', `${esp} + 26`, [x, y, `${zMesa} - (${esp}) - 26.2`], LATAO, undefined, undefined, '24'),
    cilindro(`${id}Arruela`, 'Arruela de vedação', '44', '3', [x, y, `${zMesa} - (${esp}) - 3.2`], BORRACHA),
    corpo(`${id}Porca`, 'Porca de fixação', 'conexao', { tipo: 'extrusao', perfil: sextavado('18.5'), comprimento: '9', chanfrarArestas: '0.8' },
      [x, y, `${zMesa} - (${esp}) - 12.4`], LATAO),
  ];
}

/** Ponto de água na parede com canopla e niple, e o flexível trançado de lá até a base da peça na bancada. */
export function flexivelAteParede(id: string, rotulo: string, xParede: string, zParede: string, xPeca: string, yPeca: string, zPeca: string): Corpo[] {
  return [
    girado(`${id}Canopla`, `Canopla do ponto de ${rotulo}`, [['0', '0'], ['24', '0'], ['24', '2'], ['21', '5.5'], ['12', '8'], ['0', '8']], [xParede, 'P', zParede], ACABAMENTO, PARA_FRENTE),
    cilindro(`${id}Niple`, `Niple do ponto de ${rotulo}`, '17', '18', [xParede, 'P - 6', zParede], ACABAMENTO, PARA_FRENTE),
    corpo(`${id}PorcaParede`, `Porca do flexível de ${rotulo}`, 'conexao', { tipo: 'extrusao', perfil: sextavado('12.5'), comprimento: '13', chanfrarArestas: '1' },
      [xParede, 'P - 22', zParede], ACABAMENTO, PARA_FRENTE),
    corpo(`${id}Flexivel`, `Flexível de ${rotulo}`, 'tubo', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '10.5', segmentos: '16' },
      caminho: { pontos: [[xParede, 'P - 34', zParede], [xParede, `(${yPeca}) - 16`, zParede], [xPeca, yPeca, `${zPeca} - 34`], [xPeca, yPeca, zPeca]], raios: ['min(24, (dPar - 18) * 0.5)', '18'], segmentosPorCurva: '12' },
    }, ['0', '0', '0'], FLEXIVEL),
    cilindro(`${id}Virola`, `Virola do flexível de ${rotulo}`, '13', '20', [xPeca, yPeca, `${zPeca} - 21`], ACABAMENTO, undefined, '1.5', '24'),
  ];
}

/** Corpo cilíndrico da torneira de bancada: canopla em degrau, coluna de leve conicidade e rebaixo sob a cúpula. */
function coluna(id: string, x: string, y: string, zMesa: string, altura: string): Corpo[] {
  return [
    girado(`${id}Coluna`, 'Corpo de latão cromado', [
      ['0', '0'], ['25', '0'], ['25.6', '0.8'], ['25.6', '3.2'], ['24.8', '4.6'], ['22.6', '5.6'], ['21.6', '7'], ['21', '14'],
      ['20', `${altura} - 1.4`], ['18.8', altura], ['0', altura],
    ], [x, y, zMesa], ACABAMENTO, undefined, '48'),
    cilindro(`${id}Rebaixo`, 'Rebaixo do cartucho', '34', '3', [x, y, soma(zMesa, `${altura} - 0.6`)], BORRACHA),
  ];
}

/** Cúpula do cartucho cerâmico, com a borda de baixo recuada. */
function cupula(id: string, origem: Ponto3, rotacao?: Ponto3): Corpo {
  return girado(id, 'Cúpula do cartucho', [
    ['0', '0'], ['18.6', '0'], ['19.8', '1.2'], ['19.8', '12'], ['19.2', '16'], ['17.4', '19.4'], ['14', '22'], ['9', '23.6'], ['4', '24.2'], ['0', '24.3'],
  ], origem, ACABAMENTO, rotacao, '48');
}

/** Bica fundida de seção chata, do corpo até o arejador; `subida` arqueia o meio. */
function bicaFundida(id: string, x: string, y: string, zSaida: string, alcance: string, recuo = '6'): Corpo[] {
  return [
    fundido(id, 'Bica', [
      { perfil: chato('35', '27', '11'), posicao: '0' },
      { perfil: chato('31', '23', '10'), posicao: '30' },
      { perfil: chato('28', '18', '8.5'), posicao: '70' },
      { perfil: chato('27', '15', '7'), posicao: '100' },
    ], [[x, `${y} - ${recuo}`, soma(zSaida, '13')], [x, `${y} - (${alcance}) * 0.5`, soma(zSaida, '19')], [x, `${y} - (${alcance}) * 0.85`, soma(zSaida, '17')], [x, `${y} - (${alcance}) - 13`, soma(zSaida, '14')]], ACABAMENTO, '6'),
    ...arejador(`${id}Arejador`, x, `${y} - (${alcance})`, zSaida),
  ];
}

/**
 * Alavanca forjada: silhueta lateral de curva suave, com `largura` constante e arestas quebradas. Os pontos são (avanço,
 * subida) a partir da origem. `giro` = rotação do quadro: a silhueta fica no plano do avanço e da subida.
 */
function lamina(id: string, nome: string, pontos: Ponto2[], largura: string, origem: Ponto3, giro: Ponto3): Corpo {
  return corpo(id, nome, 'conexao', { tipo: 'extrusao', perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos } }, comprimento: largura, arredondarArestas: '1.6' }, origem, ACABAMENTO, giro);
}
/** Avanço para a frente (−y) com subida em z; a lâmina cresce de −x para +x quando a origem está em x + largura/2. */
const LAMINA_FRENTE: Ponto3 = ['90', '0', '-90'];

/** Alavanca do monocomando: haste chata que nasce na cúpula e sobe para a frente. */
function alavancaMono(id: string, x: string, y: string, zCupula: string): Corpo {
  return lamina(id, 'Alavanca', [
    ['4', '4'], ['16', '6'], ['32', '13'], ['60', '24'], ['88', '34'], ['93', '37.4'], ['91', '40.4'], ['86', '39'], ['58', '30'], ['32', '22'], ['16', '19.6'], ['4', '19'],
  ], '18', [`${x} + 9`, y, zCupula], LAMINA_FRENTE);
}

/** Torneira de bancada de um furo, com bica fundida; `monocomando` troca o volante de 1/4 de volta pela alavanca. */
export function pecaDeBancada(id: string, x: string, y: string, zMesa: string, hBica: string, alcance: string, monocomando: boolean, quando?: string): Corpo[] {
  const altura = `${hBica} + 26`;
  const zC = `${zMesa} + ${altura} + 2.2`;
  return se(quando, [
    ...coluna(id, x, y, zMesa, altura),
    cupula(`${id}Cupula`, [x, y, zC]),
    ...bicaFundida(`${id}Bica`, x, y, `${zMesa} + ${hBica}`, alcance),
    ...(monocomando ? [alavancaMono(`${id}Alavanca`, x, y, zC)] : [pino(`${id}Pino`, x, y, zC)]),
  ]);
}

/** Pino lateral do registro de 1/4 de volta, na cúpula, com leve subida para fora. */
function pino(id: string, x: string, y: string, zCupula: string): Corpo {
  return haste(id, 'Pino do registro de 1/4 de volta', 'L / 2 - 18', '4.4', [`${x} + 14`, y, soma(zCupula, '11')], ['0', '83', '0']);
}

/** Haste torneada de ponta arredondada, um pouco mais fina no meio. */
function haste(id: string, nome: string, comprimento: string, raio: string, origem: Ponto3, rotacao: Ponto3): Corpo {
  const c = `(${comprimento})`;
  return girado(id, nome, [
    ['0', '0'], [raio, '0'], [`${raio} * 0.86`, `${c} * 0.5`], [raio, `${c} - 4`], [`${raio} * 0.92`, `${c} - 2`], [`${raio} * 0.7`, `${c} - 0.7`], [`${raio} * 0.35`, `${c} - 0.1`], ['0', c],
  ], origem, ACABAMENTO, rotacao, '24');
}

/** Bica tubular em arco sobre um corpo baixo; `alca` põe o registro lateral. */
export function pecaEmArco(id: string, x: string, y: string, zMesa: string, hBica: string, alcance: string, alca: boolean, quando?: string): Corpo[] {
  const topo = `${zMesa} + ${hBica} + (${alcance}) / 2 + 14`;
  return se(quando, [
    girado(`${id}Corpo`, 'Corpo de latão cromado', [
      ['0', '0'], ['25', '0'], ['25.6', '0.8'], ['25.6', '3.2'], ['24.8', '4.6'], ['21.4', '5.6'], ['20.6', '7'], ['20.2', '46'], ['19', '49'], ['16', '51'], ['14.6', '53'], ['14.6', '58'], ['13.6', '59.4'], ['0', '59.4'],
    ], [x, y, zMesa], ACABAMENTO, undefined, '48'),
    corpo(`${id}Tubo`, 'Bica em arco', 'tubo', {
      tipo: 'varredura', perfil: redondo('21'),
      caminho: { pontos: [[x, y, `${zMesa} + 50`], [x, y, topo], [x, `${y} - (${alcance})`, topo], [x, `${y} - (${alcance})`, `${zMesa} + ${hBica} + 7`]], raios: [`(${alcance}) / 2 - 0.5`, `(${alcance}) / 2 - 0.5`], segmentosPorCurva: '24' },
    }, ['0', '0', '0'], ACABAMENTO),
    ...arejador(`${id}Arejador`, x, `${y} - (${alcance})`, `${zMesa} + ${hBica}`, '14'),
    ...(alca ? [
      cilindro(`${id}Castelo`, 'Castelo do registro', '26', '18', [`${x} + 16`, y, `${zMesa} + 28`], ACABAMENTO, PARA_DIREITA),
      girado(`${id}Cubo`, 'Cubo do registro', [['0', '0'], ['12.4', '0'], ['13.4', '1'], ['13.4', '12'], ['12', '14.6'], ['8', '16.2'], ['0', '16.6']], [`${x} + 35`, y, `${zMesa} + 28`], ACABAMENTO, PARA_DIREITA),
      haste(`${id}Alavanca`, 'Alavanca do registro', '50', '4.2', [`${x} + 43`, y, `${zMesa} + 36`], ['0', '6', '0']),
    ] : []),
  ]);
}

/** Volante em cruz do registro: castelo, cubo e quatro raios de ponta arredondada. `paraCima` = na bancada; senão, na parede. */
export function volanteEmCruz(id: string, x: string, y: string, z: string, paraCima: boolean, raioVolante: string, corAnel: string, quando?: string): Corpo[] {
  const em = (d: string): Ponto3 => (paraCima ? [x, y, `${z} + ${d}`] : [x, `${y} - ${d}`, z]);
  const rot = paraCima ? undefined : PARA_FRENTE;
  const r = raioVolante;
  // Raio inteiro, de ponta a ponta, engrossando nas extremidades.
  const raio = (k: string, origem: Ponto3, rotacao: Ponto3 | undefined): Corpo => girado(`${id}Raio${k}`, 'Raio do volante', [
    ['0', '0'], ['2.4', '0.3'], ['4.3', '1.4'], ['5.3', '3.4'], ['5.3', '5'], ['3.7', '15'], ['3.7', `2 * ${r} - 15`], ['5.3', `2 * ${r} - 5`], ['5.3', `2 * ${r} - 3.4`], ['4.3', `2 * ${r} - 1.4`], ['2.4', `2 * ${r} - 0.3`], ['0', `2 * ${r}`],
  ], origem, ACABAMENTO, rotacao, '24');
  const c = em('46');
  return se(quando, [
    girado(`${id}Base`, 'Canopla do registro', [
      ['0', '0'], ['25', '0'], ['25.6', '0.8'], ['25.6', '3.2'], ['24.6', '4.8'], ['19', '8.4'], ['15.4', '14'], ['14', '22'], ['13.6', '34'], ['0', '34'],
    ], em('0'), ACABAMENTO, rot, '48'),
    cilindro(`${id}Haste`, 'Castelo do registro', '19', '6', em('33'), ACABAMENTO, rot),
    girado(`${id}Cubo`, 'Cubo do volante', [['0', '0'], ['13', '0'], ['14.4', '1.4'], ['14.4', '14'], ['13', '17'], ['10.4', '18.4'], ['0', '18.4']], em('37'), ACABAMENTO, rot),
    cilindro(`${id}Indice`, 'Índice de temperatura', '15', '1.4', em('54.8'), corAnel, rot, '0.6'),
    raio('A', [`${x} - ${r}`, c[1], c[2]], PARA_DIREITA),
    paraCima ? raio('B', [c[0], `${y} + ${r}`, c[2]], PARA_FRENTE) : raio('B', [c[0], c[1], `${z} - ${r}`], undefined),
  ]);
}

/** Meia seção da canopla de parede de raio `r` (mm). */
const canoplaParede = (r: string): Ponto2[] => [['0', '0'], [`${r} - 0.6`, '0'], [r, '0.8'], [r, '3'], [`${r} - 1`, '4.8'], [`${r} - 5.6`, '7.4'], ['18', '9'], ['0', '9']];

/** Torneira de parede: canopla, corpo horizontal, registro de 1/4 de volta em cima e bica fundida ou de tubo com bico de rosca. */
export function pecaDeParede(id: string, x: string, z: string, alcance: string, tanque: boolean, quando?: string): Corpo[] {
  const bica: Corpo[] = tanque
    ? [
        corpo(`${id}Bica`, 'Bica de tubo', 'tubo', {
          tipo: 'varredura', perfil: redondo('19'),
          caminho: { pontos: [[x, 'P - 66', z], [x, 'P - 92', z], [x, `P - (${alcance})`, `${z} + 6`], [x, `P - (${alcance})`, `${z} - queda + 16`]], raios: ['40', '22'], segmentosPorCurva: '16' },
        }, ['0', '0', '0'], ACABAMENTO),
        girado(`${id}Bico`, 'Bico com rosca para mangueira', [
          ['6.5', '0'], ['9', '0'], ['9.6', '1.4'], ['8.6', '2.8'], ['9.6', '4.2'], ['8.6', '5.6'], ['9.6', '7'], ['8.6', '8.4'], ['9.6', '9.8'], ['9', '11.4'], ['12.4', '12.6'], ['12.4', '20'], ['11', '22'], ['6.5', '22'],
        ], [x, `P - (${alcance})`, `${z} - queda`], ACABAMENTO),
      ]
    : [
        fundido(`${id}Bica`, 'Bica', [
          { perfil: chato('30', '28', '13'), posicao: '0' }, { perfil: chato('30', '22', '10'), posicao: '30' }, { perfil: chato('28', '17', '8'), posicao: '70' }, { perfil: chato('27', '14', '6.6'), posicao: '100' },
        ], [[x, 'P - 58', z], [x, `P - 58 - (${alcance} - 58) * 0.5`, `${z} + 1`], [x, `P - (${alcance}) + 14`, `${z} - 5`], [x, `P - (${alcance}) - 13`, `${z} - 8`]], ACABAMENTO, '6'),
        ...arejador(`${id}Arejador`, x, `P - (${alcance})`, `${z} - 22`),
      ];
  const zc = `${z} + 4 + hC`;
  return se(quando, [
    girado(`${id}Canopla`, 'Canopla de parede', canoplaParede('L / 2'), [x, 'P', z], ACABAMENTO, PARA_FRENTE, '48'),
    girado(`${id}Corpo`, 'Corpo de latão cromado', [['0', '0'], ['13.4', '0'], ['13.4', '18'], ['17', '22'], ['17.4', '24'], ['17.4', '64'], ['16.4', '67.4'], ['13', '69.6'], ['0', '70']], [x, 'P - 6', z], ACABAMENTO, PARA_FRENTE),
    cilindro(`${id}Castelo`, 'Castelo do registro', '29', 'hC', [x, 'P - 48', `${z} + 8`], ACABAMENTO, undefined, '1'),
    cilindro(`${id}Rebaixo`, 'Rebaixo do cartucho', '25', '3', [x, 'P - 48', `${z} + 7 + hC`], BORRACHA),
    girado(`${id}Cubo`, 'Cubo do registro', [['0', '0'], ['13.4', '0'], ['14.6', '1.2'], ['14.6', '10'], ['13.4', '13.4'], ['10', '15.6'], ['5', '16.6'], ['0', '16.8']], [x, 'P - 48', `${zc} + 5.4`], ACABAMENTO),
    lamina(`${id}Alavanca`, 'Alavanca do registro', [
      ['2', '8'], ['14', '10'], ['34', '16'], ['60', '23.4'], ['65.4', '26.4'], ['64', '29'], ['59', '28'], ['34', '22'], ['14', '19'], ['2', '18.6'],
    ], '15', [`${x} + 7.5`, 'P - 48', zc], LAMINA_FRENTE),
    ...bica,
  ]);
}

/** Bica central de parede do misturador, com canopla própria. */
export function bicaCentralDeParede(id: string, x: string, z: string, alcance: string): Corpo[] {
  return [
    girado(`${id}Canopla`, 'Canopla da bica', canoplaParede('30.6'), [x, 'P', z], ACABAMENTO, PARA_FRENTE, '48'),
    fundido(id, 'Bica', [
      { perfil: redondo('26'), posicao: '0' }, { perfil: chato('28', '24', '11.6'), posicao: '30' }, { perfil: chato('28', '18', '8.6'), posicao: '70' }, { perfil: chato('27', '15', '7'), posicao: '100' },
    ], [[x, 'P - 5', z], [x, `P - (${alcance}) * 0.4`, `${z} + 2`], [x, `P - (${alcance}) * 0.8`, `${z} - 2`], [x, `P - (${alcance}) - 13`, `${z} - 8`]], ACABAMENTO, '6'),
    ...arejador(`${id}Arejador`, x, `P - (${alcance})`, `${z} - 22`),
  ];
}

/** Monocomando embutido na parede: canopla larga, cúpula e alavanca voltada para cima. */
export function comandoDeParede(id: string, x: string, z: string, quando?: string): Corpo[] {
  return se(quando, [
    girado(`${id}Canopla`, 'Canopla do monocomando', [['0', '0'], ['39', '0'], ['39.8', '0.9'], ['39.8', '3.2'], ['38.6', '5'], ['32', '7.4'], ['24', '8.6'], ['0', '8.6']], [x, 'P', z], ACABAMENTO, PARA_FRENTE, '56'),
    cilindro(`${id}Colar`, 'Colar do cartucho', '42', '22', [x, 'P - 6', z], ACABAMENTO, PARA_FRENTE, '1', '40'),
    cilindro(`${id}Rebaixo`, 'Rebaixo do cartucho', '34', '3', [x, 'P - 27.4', z], BORRACHA, PARA_FRENTE),
    cupula(`${id}Cupula`, [x, 'P - 30.2', z], PARA_FRENTE),
    // Silhueta no plano (avanço da parede, subida): nasce na cúpula e sobe inclinada para a frente.
    lamina(`${id}Alavanca`, 'Alavanca', [
      ['35', '2'], ['48', '2'], ['50', '20'], ['56', '50'], ['65.4', 'max(60, A - 43)'], ['63.4', 'max(60, A - 43) + 2.4'], ['60.4', 'max(60, A - 43) + 0.6'], ['50.4', '51'], ['41', '30'], ['35.4', '16'],
    ], '17', [`${x} + 8.5`, 'P', z], LAMINA_FRENTE),
  ]);
}

/**
 * Mangueira de cerca de 1,20 m pendurada entre a saída do registro e o suporte: x em fração do afastamento `dxS`, y e z em mm
 * a partir do ponto de água, e quanto o ponto acompanha o suporte (0 a 1). Pontos literais, com a barriga de uma mangueira
 * real (dobra de baixo com cerca de 60 mm de raio).
 */
const MANGUEIRA: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, -31, -40, 0], [0, -31, -62, 0], [-0.03, -33, -150, 0], [-0.08, -37, -280, 0], [-0.12, -42, -400, 0], [-0.06, -46, -482, 0], [0.15, -48, -536, 0.2], [0.5, -49, -556, 0.5],
  [0.85, -48, -536, 0.8], [1.06, -46, -482, 1], [1.12, -42, -400, 1], [1.09, -39, -280, 1], [1.04, -38, -150, 1], [1, -38, -40, 1], [1, -38, 20, 1], [1, -38, 40, 1],
];

/** Registro de parede da ducha higiênica (só água fria): canopla, corpo, alavanca de 1/4 de volta e saída embaixo. */
export function registroDaDucha(id: string, x: string, z: string, quando?: string): Corpo[] {
  return se(quando, [
    girado(`${id}Canopla`, 'Canopla do registro', canoplaParede('30.6'), [x, 'P', z], ACABAMENTO, PARA_FRENTE, '48'),
    girado(`${id}Corpo`, 'Corpo do registro', [['0', '0'], ['12', '0'], ['12', '10'], ['15', '14'], ['15.4', '16'], ['15.4', '40'], ['14', '42.4'], ['0', '42.6']], [x, 'P - 6', z], ACABAMENTO, PARA_FRENTE),
    cilindro(`${id}Rebaixo`, 'Rebaixo do cartucho', '23', '3', [x, 'P - 47.4', z], BORRACHA, PARA_FRENTE),
    girado(`${id}Cubo`, 'Cubo do registro', [['0', '0'], ['13.6', '0'], ['14.8', '1.2'], ['14.8', '11'], ['13.4', '14.4'], ['9.6', '16.4'], ['0', '17']], [x, 'P - 50', z], ACABAMENTO, PARA_FRENTE),
    lamina(`${id}Alavanca`, 'Alavanca do registro', [
      ['2', '54'], ['14', '55.6'], ['30', '58.6'], ['45', '63.4'], ['47', '66'], ['45', '67.6'], ['30', '64.2'], ['14', '62.8'], ['2', '62.6'],
    ], '12', [x, 'P', `${z} - 6`], ['0', '0', '-180']),
  ]);
}

/** Misturador aparente da ducha higiênica: dois pontos a 150 mm, corpo horizontal e alavanca única na frente. */
export function misturadorDaDucha(id: string, x: string, z: string, quando?: string): Corpo[] {
  const ponto = (k: string, dx: string): Corpo[] => [
    girado(`${id}Canopla${k}`, 'Canopla do ponto', canoplaParede('30.6'), [`${x} ${dx}`, 'P', z], ACABAMENTO, PARA_FRENTE, '48'),
    corpo(`${id}Porca${k}`, 'Porca de união', 'conexao', { tipo: 'extrusao', perfil: sextavado('17'), comprimento: '14', chanfrarArestas: '1.2' }, [`${x} ${dx}`, 'P - 7', z], ACABAMENTO, PARA_FRENTE),
  ];
  return se(quando, [
    ...ponto('F', '+ 75'),
    ...ponto('Q', '- 75'),
    girado(`${id}Corpo`, 'Corpo do misturador', [
      ['0', '0'], ['12', '0'], ['15.6', '1.6'], ['17', '5'], ['17', '34'], ['18.6', '62'], ['20.4', '78'], ['21', '96'], ['20.4', '114'], ['18.6', '130'], ['17', '158'], ['17', '187'], ['15.6', '190.4'], ['12', '192'], ['0', '192'],
    ], [`${x} - 96`, 'P - 32', z], ACABAMENTO, PARA_DIREITA, '48'),
    cilindro(`${id}Colar`, 'Colar do cartucho', '38', '20', [x, 'P - 36', z], ACABAMENTO, PARA_FRENTE, '1', '40'),
    cilindro(`${id}Rebaixo`, 'Rebaixo do cartucho', '32', '3', [x, 'P - 55.4', z], BORRACHA, PARA_FRENTE),
    cupula(`${id}Cupula`, [x, 'P - 58.2', z], PARA_FRENTE),
    lamina(`${id}Alavanca`, 'Alavanca', [
      ['62', '2'], ['76', '2'], ['78', '18'], ['82', '44'], ['89', '74'], ['87', '76.4'], ['84', '74.6'], ['77', '46'], ['68', '28'], ['62.6', '16'],
    ], '16', [`${x} + 8`, 'P', z], LAMINA_FRENTE),
  ]);
}

/** Suporte, mangueira e ducha manual com gatilho; `x` e `z` são os do registro (a ducha pende `dxS` à direita). */
export function duchaManual(id: string, x: string, z: string): Corpo[] {
  const xs = `${x} + dxS`;
  // Suporte e ducha acompanham a profundidade (y a partir da frente) e a altura total da peça.
  const em = (dy: number, dz: number, dx = 0): Ponto3 => [dx === 0 ? xs : `${xs} + (${dx})`, `96 + (${dy})`, `${z} + ${dz} + (A - 257)`];
  return [
    girado(`${id}Saida`, 'Saída com rosca', [['0', '0'], ['8.6', '0'], ['9.4', '1'], ['9.4', '12'], ['11', '14'], ['11', '30'], ['0', '30']], [x, 'P - 31', `${z} - 36`], ACABAMENTO),
    girado(`${id}PorcaSaida`, 'Porca da mangueira', [['0', '0'], ['7.6', '0'], ['8.2', '1'], ['10.6', '16'], ['11', '18'], ['11', '26'], ['10.4', '27'], ['0', '27']], [x, 'P - 31', `${z} - 57`], ACABAMENTO),
    corpo(`${id}Mangueira`, 'Mangueira flexível de 1,20 m', 'tubo', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '13', segmentos: '16' },
      caminho: { pontos: MANGUEIRA.map(([kx, dy, dz, k]): Ponto3 => [`${x} + dxS * (${kx})`, `P + (${dy}) - (P - 96) * ${k}`, `${z} + (${dz}) + (A - 257) * ${k}`]), suave: true },
    }, ['0', '0', '0'], FLEXIVEL),
    // Suporte de parede: canopla, braço e garra aberta na frente, onde encaixa o cone da mangueira.
    girado(`${id}SuporteBase`, 'Base do suporte', [['0', '0'], ['21', '0'], ['21.6', '0.8'], ['21.6', '4'], ['20', '6.4'], ['15', '8'], ['0', '8']], [xs, 'P', `${z} + 62 + (A - 257)`], ACABAMENTO, PARA_FRENTE, '40'),
    cilindro(`${id}SuporteBraco`, 'Braço do suporte', '15', 'P - 76', [xs, 'P - 5', `${z} + 62 + (A - 257)`], ACABAMENTO, PARA_FRENTE),
    corpo(`${id}SuporteGarra`, 'Garra do suporte', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'contorno', externo: { tipo: 'pontos', cantos: [0, 10, 11, 19], pontos: [
        ['-7', '-16.6'], ['-14.7', '-10.4'], ['-18', '0'], ['-15.6', '9'], ['-9', '15.6'], ['0', '18'], ['9', '15.6'], ['15.6', '9'], ['18', '0'], ['14.7', '-10.4'], ['7', '-16.6'],
        ['6', '-11.5'], ['11', '-7'], ['13', '0'], ['9.2', '9.2'], ['0', '13'], ['-9.2', '9.2'], ['-13', '0'], ['-11', '-7'], ['-6', '-11.5'],
      ] } },
      comprimento: '20', arredondarArestas: '1.5',
    }, em(-38, 52), ACABAMENTO),
    girado(`${id}Cone`, 'Cone da mangueira', [['0', '0'], ['7.6', '0'], ['8.4', '1'], ['11.8', '26'], ['12.2', '28'], ['12.2', '40'], ['11.4', '41.4'], ['0', '41.4']], em(-38, 34), ACABAMENTO),
    fundido(`${id}Punho`, 'Ducha manual', [
      { perfil: redondo('21'), posicao: '0' },
      { perfil: redondo('22.5'), posicao: '14' },
      { perfil: chato('25', '27', '12.2'), posicao: '45' },
      { perfil: chato('24', '26', '11.8'), posicao: '68' },
      { perfil: redondo('29'), posicao: '86' },
      { perfil: redondo('37'), posicao: '100' },
    ], [em(-38, 74), em(-38, 110), em(-39, 150), em(-46, 178), em(-62, 193), em(-80, 201)], ACABAMENTO),
    cilindro(`${id}Aro`, 'Aro do crivo', '38.6', '5', em(-79, 200.6), ACABAMENTO, ['66', '0', '0'], '1.6', '40'),
    corpo(`${id}Crivo`, 'Crivo da ducha', 'visor', {
      tipo: 'grelha', contorno: { tipo: 'circulo', diametro: '31' }, espessura: '1.6', margem: '3', padrao: 'furos', passo: '5.6', abertura: '1.7', passoFileira: '4.8', alternado: true,
    }, em(-83.2, 202.5), BORRACHA, ['66', '0', '0']),
    // Gatilho: lâmina articulada no pescoço, afastada do punho, acionada com os dedos.
    cilindro(`${id}Pivo`, 'Eixo do gatilho', '8', '29', em(-62, 180, -14.5), ACABAMENTO, PARA_DIREITA, '1.4', '24'),
    corpo(`${id}Gatilho`, 'Gatilho', 'conexao', {
      tipo: 'extrusao',
      perfil: { tipo: 'contorno', externo: { tipo: 'pontos', pontos: [
        ['-60', '183.5'], ['-66', '178'], ['-70.4', '167'], ['-70.6', '150'], ['-66.6', '128'], ['-63.4', '112'], ['-63.6', '102.6'], ['-61', '101.4'], ['-59', '103.6'], ['-59.2', '113'], ['-62.6', '129'], ['-66', '149'], ['-65.6', '165'], ['-62', '173.4'], ['-57.4', '178'],
      ] } },
      comprimento: '15', arredondarArestas: '1.4',
    }, [`${xs} - 7.5`, '96', `${z} + (A - 257)`], ACABAMENTO, ['90', '0', '90']),
  ];
}

/** Contorno de retângulo em planta (mm) para a máscara e os traços do símbolo. */
export function retanguloPlanta(x0: string, y0: string, x1: string, y1: string): Ponto2[] {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

export function tracoFechado(pontos: Ponto2[]): Primitivo2D {
  return { tipo: 'polilinha', pontos, fechada: true };
}

