import type { Corpo } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { corpoLivre, CROMO, disco, FINO, frente, gabinete, LED, MEDIO, PRETO } from './eletroFormas.ts';
import { retanguloSuave } from './moveisSimbolos.ts';

/*
 * Coifa de parede piramidal, como sai da dobradeira: aba vertical de 50 mm com a borda virada para dentro, copa em pirâmide de chapa
 * encostada na parede e chaminé em dois tramos telescópicos (o de cima corre por dentro do de baixo para acertar a altura do forro).
 * Por baixo é oca: forro recuado, filtros metálicos em módulos com alça, duas luminárias embutidas.
 * De ficha técnica: larguras de 60 e 90, fundo de 450 a 500, duas lâmpadas, filtro de alumínio lavável e saída de 120 a 150 mm.
 * Aba, dobras, número de filtros e botões são estimativas.
 */

type Ex = string;

const ALUMINIO = 'comp_aluminio';
export const LUZ_ACESA = 'comp_difusor_branco_aceso';
/** Folga na frente para os botões ficarem dentro da caixa nominal. */
const Y0 = '3';
const PF = '(P - 3)';
const ABA = '50';
/** Fundo da chaminé, encostada na parede. */
const DCH = '(P * 0.55)';
const EMENDA = '(hC + (A - hC) * 0.52)';

/** Moldura deitada: anel retangular de borda `borda` com `h` de altura. */
export function molduraDeitada(id: string, nome: string, x: Ex, y: Ex, z: Ex, w: Ex, d: Ex, borda: Ex, h: Ex, raio: Ex, aresta: Ex, material: string, extra: Partial<Corpo> = {}): Corpo {
  return corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: w, altura: d, espessura: borda, raioCanto: raio }, comprimento: h, arredondarArestas: aresta },
    [`${x} + (${w}) / 2`, `${y} + (${d}) / 2`, z], material, undefined, extra);
}

/** Quantos filtros cabem na largura: um módulo a cada ~300 mm. */
export const MODULOS = 'max(2, floor(L / 300 + 0.5))';

/** Aletas de cada filtro de aletas. */
const ALETAS = 13;
const PASSO_TELA = 17;

/**
 * Tela em losango: arames a 45° (`s` = 1) ou -45° (`s` = -1), cada um cortado no retângulo `w` × `d`. O arame é a reta x = s·y + c, com
 * c andando de passo em passo; o comprimento sai do trecho de y que cabe no retângulo. É muito mais leve do que recortar uma chapa.
 */
function arames(id: string, nome: string, x: Ex, y: Ex, z: Ex, w: Ex, d: Ex, s: 1 | -1): Corpo {
  const n = `floor(((${w}) + (${d})) / ${PASSO_TELA})`;
  const c = `(${PASSO_TELA} * (i - (${n} + 1) / 2) * ${s})`;
  const de = `max(-(${d}) / 2, -(${w}) / 2 - ${c})`;
  const ate = `min((${d}) / 2, (${w}) / 2 - ${c})`;
  const meio = `(${de} + ${ate}) / 2`;
  return corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '3.6', altura: `1.4142 * (${ate} - ${de})` }, comprimento: '1.2' },
    [`${x} + (${w}) / 2 + ${s} * (${meio} + ${c})`, `${y} + (${d}) / 2 + ${meio}`, z], ALUMINIO, ['0', '0', String(-45 * s)], { ...MEDIO, repetir: n });
}

/** Filtros metálicos lado a lado: moldura, miolo (aletas ou tela), fundo escuro e alça ou trava. `z` é a face de baixo. */
export function filtros(x: Ex, y: Ex, z: Ex, w: Ex, d: Ex, tela: boolean): Corpo[] {
  const passo = `((${w}) / ${MODULOS})`;
  // A tela corre inteira por trás das molduras: a junta entre módulos fica quase fechada para ela não aparecer.
  const lado = `(${passo} - ${tela ? 0.8 : 3})`;
  const cx = `${x} + ${passo} * (i - 0.5)`;
  const cy = `${y} + (${d}) / 2`;
  const n = { repetir: MODULOS };
  // Aleta `i` de todas: o módulo é a parte inteira de (i - 1) / ALETAS e o resto é a posição dentro dele.
  const modulo = `floor((i - 1) / ${ALETAS})`;
  const aletas: Corpo[] = [
    corpoLivre('filtroAletas', 'Filtro: aletas', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: `(${lado} - 24) / ${ALETAS} * 0.6`, altura: `${d} - 20` }, comprimento: '3' },
      [`${x} + ${passo} * ${modulo} + 13.5 + (${lado} - 24) / ${ALETAS} * (i - 0.5 - ${ALETAS} * ${modulo})`, cy, `${z} + 2`], ALUMINIO, undefined, { ...MEDIO, repetir: `${MODULOS} * ${ALETAS}` }),
    corpoLivre('filtroTravessa', 'Filtro: travessa', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: `${lado} - 20`, altura: '9' }, comprimento: '3' }, [cx, cy, `${z} + 1.4`], ALUMINIO, undefined, n),
  ];
  const malha: Corpo[] = [
    arames('filtroTela', 'Filtro: tela, 1ª camada', `${x} + 8`, `${y} + 8`, `${z} + 1.5`, `${w} - 16`, `${d} - 16`, 1),
    arames('filtroTelaB', 'Filtro: tela, 2ª camada', `${x} + 8`, `${y} + 8`, `${z} + 2.9`, `${w} - 16`, `${d} - 16`, -1),
  ];
  return [
    corpoLivre('filtroMoldura', 'Filtro: moldura', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: lado, altura: d, espessura: '12', raioCanto: '4' }, comprimento: '8', arredondarArestas: '1.5' }, [cx, cy, z], ALUMINIO, undefined, n),
    ...(tela ? malha : aletas),
    corpoLivre('filtroFundo', 'Filtro: manta', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: `${lado} - 10`, altura: `${d} - 10` }, comprimento: '2' }, [cx, cy, `${z} + 5.8`], PRETO, undefined, n),
    // Na tela, trava de correr rente à moldura; nas aletas, alça de arame que dobra para baixo.
    tela
      ? corpoLivre('filtroTrava', 'Filtro: trava de correr', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '34', altura: '9', raioCanto: '3' }, comprimento: '3', arredondarArestas: '0.8' }, [cx, `${y} + 6.5`, `${z} - 2`], PRETO, undefined, { ...n, ...FINO })
      : corpoLivre('filtroAlca', 'Filtro: alça de arame', {
        tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '4', segmentos: '8' },
        caminho: { pontos: [['-32', '0', '1'], ['-32', '0', '-6'], ['32', '0', '-6'], ['32', '0', '1']], raios: ['4', '4'], segmentosPorCurva: '4' },
      }, [cx, `${y} + 6`, z], CROMO, undefined, { ...n, ...FINO }),
  ];
}

/** Aba com a borda dobrada, copa em pirâmide e o forro recuado por baixo. */
function copa(): Corpo[] {
  const topo = `(${DCH} + 5)`;
  return [
    molduraDeitada('abaVirada', 'Borda dobrada para dentro', '0', Y0, '0', 'L', PF, '16', '2', '4', '0.6', 'acab'),
    molduraDeitada('aba', 'Aba de chapa', '0', Y0, '1', 'L', PF, '2', `${ABA} - 1`, '4', '0', 'acab'),
    corpoLivre('copaChapa', 'Copa em pirâmide', {
      tipo: 'secoes', suave: false,
      secoes: [
        { perfil: { tipo: 'retangulo', largura: 'L', altura: PF, raioCanto: '4' }, posicao: '0' },
        { perfil: { tipo: 'retangulo', largura: 'cW + 10', altura: topo, raioCanto: '4' }, posicao: `hC - ${ABA} - 6`, desvio: ['0', `(${PF} - ${topo}) / 2`] },
        { perfil: { tipo: 'retangulo', largura: 'cW + 10', altura: topo, raioCanto: '4' }, posicao: `hC - ${ABA}`, desvio: ['0', `(${PF} - ${topo}) / 2`] },
      ],
    }, ['L / 2', `${Y0} + ${PF} / 2`, ABA], 'acab'),
    gabinete('forro', 'Forro recuado', '1', `${Y0} + 1`, '24', 'L - 2', `${PF} - 2`, '2', '3', '0', 'acab'),
  ];
}

/** Chaminé: tramo de baixo por fora, tramo de cima por dentro, parafusos na emenda, grade lateral e bocal do duto. */
function chamine(): Corpo[] {
  const x = '(L - cW) / 2';
  const y = `P - ${DCH}`;
  const duto = `min(150, cW - 40, ${DCH} - 40)`;
  return [
    molduraDeitada('chamineBaixa', 'Chaminé: tramo de baixo', x, y, 'hC - 1', 'cW', DCH, '2', `${EMENDA} - hC + 1`, '4', '0.6', 'acab'),
    molduraDeitada('chamineAlta', 'Chaminé: tramo telescópico', `${x} + 4`, `${y} + 4`, `${EMENDA} - 30`, 'cW - 8', `${DCH} - 4`, '2', `A - ${EMENDA} + 30`, '3', '0.6', 'acab'),
    corpoLivre('duto', 'Bocal do duto', { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: duto, diametroInterno: `${duto} - 4`, segmentos: '32' }, comprimento: '60' }, ['L / 2', `P - ${DCH} / 2`, 'A - 62'], PRETO, undefined, MEDIO),
    gabinete('fechoAlto', 'Chapa do bocal', `${x} + 5`, `${y} + 5`, 'A - 66', 'cW - 10', `${DCH} - 6`, '3', '2', '0', 'acab', MEDIO),
    // Uma lâmina escura que atravessa a chaminé aparece nos dois lados como rasgo de retorno do ar.
    gabinete('retorno', 'Rasgos de retorno do ar', `${x} + 3.6`, `${y} + ${DCH} * 0.25`, `${EMENDA} + (A - ${EMENDA}) * 0.3 + 11 * (i - 1)`, 'cW - 7.2', `${DCH} * 0.5`, '5', '2', '0', PRETO, { ...FINO, repetir: '5' }),
    corpoLivre('parafusos', 'Parafusos da emenda', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '8', segmentos: '16' }, comprimento: 'cW + 3', arredondarArestas: '1' },
      [`${x} - 1.5`, `${y} + ${DCH} * (i == 1 ? 0.2 : 0.8)`, `${EMENDA} - 14`], CROMO, ['0', '90', '0'], { ...FINO, repetir: '2' }),
  ];
}

/** Luminárias embutidas na faixa da frente e botoeira na aba. */
function comandos(): Corpo[] {
  const luz = (id: string, nome: string, z: string, d: string, h: string, material: string): Corpo =>
    corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: d, segmentos: '32' }, comprimento: h, arredondarArestas: '1.2' }, ['L * (i == 1 ? 0.22 : 0.78)', `${Y0} + 52`, z], material, undefined, { repetir: '2' });
  return [
    luz('luminaria', 'Luminária: aro', '19', '62', '6', CROMO),
    luz('luz', 'Luminária: difusor', '17.4', '48', '6', LUZ_ACESA),
    frente('botoeira', 'Botoeira', 'L / 2 - 82', '14', '164', '24', `${Y0} + 1`, '2', '4', '0.6', PRETO),
    ...[-60, -30, 0, 30, 60].map((x, k) => disco(`tecla${k}`, 'Tecla', `L / 2 + ${x}`, '26', '2.4', '13', '2.2', '0.8', CROMO, MEDIO)),
    disco('indicador', 'Luz indicadora', 'L / 2 - 74', '26', '2.4', '3.5', '1.4', '0.4', LED, FINO),
  ];
}

export const corposCoifa = (): Corpo[] => [
  ...copa(),
  ...filtros('22', `${Y0} + 92`, '14', 'L - 44', `${PF} - 114`, false),
  ...chamine(),
  ...comandos(),
];

const tracejado = (pontos: Array<[string, string]>): Primitivo2D => ({ tipo: 'polilinha', pontos, fechada: true, tracejado: true });
const risco = (de: [string, string], ate: [string, string]): Primitivo2D => ({ tipo: 'linha', de, ate, tracejado: true });

/** Símbolo de aparelho suspenso: tracejado e sem máscara, para o fogão embaixo continuar visível na planta. */
export const simboloSuspenso = (internos: Primitivo2D[]): Simbolo2D => ({
  id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true,
  primitivos: [tracejado(retanguloSuave('0', '0', 'L', 'P', '6')), ...internos],
});
export { risco, tracejado };

export const simbolosCoifa = (): Simbolo2D[] => [
  simboloSuspenso([
    // Aberta na parede: traço sobre traço viraria linha cheia.
    { tipo: 'polilinha', pontos: [['(L - cW) / 2', 'P'], ['(L - cW) / 2', `P - ${DCH}`], ['(L + cW) / 2', `P - ${DCH}`], ['(L + cW) / 2', 'P']], tracejado: true },
    risco(['0', '0'], ['(L - cW) / 2', `P - ${DCH}`]),
    risco(['L', '0'], ['(L + cW) / 2', `P - ${DCH}`]),
  ]),
];
