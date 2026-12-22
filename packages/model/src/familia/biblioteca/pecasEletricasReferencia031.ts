import type { Corpo } from '../tiposCorpo.ts';
import {
  ESPESSURA_PLACA,
  FACE,
  FRENTE_PLACA,
  FUNDO_MODULO,
  MAT_BRANCO_MODULO,
  MAT_CONTATO,
  MAT_METAL,
  MAT_MODULO_VERMELHO,
  MAT_PLACA_BRANCA,
  MAT_PRETO_FURO,
  corpo,
  corposCaixaReaproveitada,
  furo,
  led,
  redondo,
  retalho,
  type JanelaPlaca,
  type OpcoesSlot,
} from './pecasEletricasPlacas.ts';

/*
 * Ficha elet-oito-modelos: aparência da referência de catálogo (padrão brasileiro, só modelos normais), em placa 4×2 retrato
 * (76 × 114 mm). Medidas tiradas das fotos de referência:
 *  - cantos da placa com raio 5 mm, placa maciça (sem anel vazado);
 *  - janela de cada módulo (tecla ou tomada) 50% da largura × 15,5% da altura (38 × 17,7 mm), com moldura metálica fina própria;
 *  - módulo de tomada oval (pílula achatada) dentro da janela, pinos a ±9,5 mm e terra 2,7 mm acima, contatos de latão;
 *  - teclas separadas, cada uma do tamanho da tecla do simples, empilhadas com passo de 20,9 mm (duplo e triplo);
 *  - composições com 2 ou 3 módulos empilhados na mesma placa 4×2 (passo 46,8 mm para 2 módulos, 26 mm para 3);
 *  - dois parafusos cromados com fenda em cruz a ±40 mm, na linha do centro.
 */

/** Raio de canto da placa 4×2 de referência (mm). */
export const RAIO_PLACA_REF = '5';
/** Janela de cada módulo (tecla ou tomada): 50% da largura × 15,5% da altura da placa. */
export const JANELA_MODULO_REF: JanelaPlaca = { largura: 'L * 0.5', altura: 'A * 0.155', dz: 'A * 0.01' };
/** Compatibilidade: a tomada simples usa a mesma janela de módulo. */
export const JANELA_TOMADA_REF = JANELA_MODULO_REF;
/**
 * Passos medidos nas fotos de referência (folha de 8 modelos, centro a centro, placa de 114 mm): duas teclas do duplo
 * a 46,8 mm, três teclas do triplo a ~23,2 mm (adotado 23,4 = 46,8 / 2, a mesma regra do simples com n teclas:
 * passo 46,8 / (n − 1), com `max(1, n − 1)` para não dividir por zero no simples).
 */
export const PASSO_2_TECLAS_REF = '46.8';
export const PASSO_3_TECLAS_REF = '23.4';
export const PASSO_TECLAS_N_REF = '46.8 / max(1, n - 1)';
/** Passo entre 2 módulos empilhados (tomada dupla, interruptor + 1 tomada), medido nas fotos: 46,8 mm. */
export const PASSO_2_MODULOS_REF = '46.8';
/** Passo entre 3 módulos empilhados (tomada tripla, interruptor + 2 tomadas), medido nas fotos: ~21 mm. */
export const PASSO_3_MODULOS_REF = '20.9';

/** Frente dos módulos de referência: 0,2 mm à frente da face da placa maciça. */
const FRENTE_MODULO_REF = '-6.2';
const LARG = JANELA_MODULO_REF.largura;
const ALT = JANELA_MODULO_REF.altura;
/** Largura e altura de um módulo, para outros módulos do mesmo arranjo. */
export const LARG_MODULO_REF = LARG;
export const ALT_MODULO_REF = ALT;

/** Parafusos de fixação cromados com fenda em cruz, 60 mm entre centros (±30 mm do centro da placa), coincidindo com as orelhas da caixa. */
function parafusosReferencia(): Corpo[] {
  const saida: Corpo[] = [];
  for (const [n, z] of [
    ['1', 'hInst + A / 2 - 30'],
    ['2', 'hInst + A / 2 + 30'],
  ] as const) {
    saida.push(
      redondo(`furo_fixacao_${n}`, `Parafuso de fixação ${n}`, 'generico', 'L / 2', '-6.5', z, '5.6', '0.5', MAT_METAL, '16', FACE),
      retalho(`furo_fixacao_${n}_fenda_a`, `Fenda do parafuso ${n} (horizontal)`, 'generico', 'L / 2', '-6.55', z, '3.6', '0.8', '0.1', MAT_PRETO_FURO, '0', FACE),
      retalho(`furo_fixacao_${n}_fenda_b`, `Fenda do parafuso ${n} (vertical)`, 'generico', 'L / 2', '-6.55', z, '0.8', '3.6', '0.1', MAT_PRETO_FURO, '0', FACE),
    );
  }
  return saida;
}

/** Placa maciça 4×2 com cantos raio 5 e chanfro 1, caixa traseira 4×2 reaproveitada e parafusos (sem janela). */
export function placaBaseReferencia(): Corpo[] {
  return [
    corpo(
      'espelho',
      'Espelho branco fosco 4×2',
      'tampa',
      { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'A', raioCanto: RAIO_PLACA_REF }, comprimento: ESPESSURA_PLACA, chanfrarArestas: '1' },
      ['L / 2', FRENTE_PLACA, 'hInst + A / 2'],
      MAT_PLACA_BRANCA,
      FACE,
    ),
    ...corposCaixaReaproveitada(),
    ...parafusosReferencia(),
  ];
}

/** Moldura metálica fina em volta de uma janela de módulo, centrada em `z` (expressão), com repetição opcional. */
export function molduraJanelaRef(id: string, z: string, repetir?: string): Corpo {
  return corpo(
    id,
    'Moldura da janela',
    'tampa',
    {
      tipo: 'extrusao',
      // Moldura de 0,5 mm sem raio de canto: o raio de 0,5 mm dobrava os vértices dos dois anéis e levava a malha a 224
      // triângulos por moldura; sem ele a moldura fica rente à janela com ~40 triângulos, sem mudar a leitura visual.
      perfil: { tipo: 'retanguloOco', largura: `(${LARG}) + 1.2`, altura: `(${ALT}) + 1.2`, espessura: '0.5' },
      comprimento: '0.25',
    },
    ['L / 2', '-6.25', z],
    MAT_METAL,
    FACE,
    repetir !== undefined ? { repetir } : {},
  );
}

/** Módulo de tomada oval (branco em 127 V, vermelho em 220 V) com fundo retangular da janela, pinos e terra. */
function tomadaNaJanela(p: string, z: string, corrente: 10 | 20 = 10): Corpo[] {
  const op: OpcoesSlot = { prefixo: p, x: 'L / 2', z, largura: LARG, altura: ALT, frente: FRENTE_MODULO_REF, moderno: true };
  const comp = `max(0.2, (${FUNDO_MODULO}) - (${FRENTE_MODULO_REF}))`;
  const perfil = { tipo: 'retangulo' as const, largura: `(${LARG}) * 0.95`, altura: `(${ALT}) * 0.9`, raioCanto: `((${ALT}) * 0.9) / 2` };
  const origem: [string, string, string] = ['L / 2', FRENTE_MODULO_REF, z];
  const d = corrente === 20 ? '5.6' : '4.8';
  const posicoes: Array<[string, string, string]> = [
    ['pino_esq', 'L / 2 - 9.5', z],
    ['pino_dir', 'L / 2 + 9.5', z],
    ['terra', 'L / 2', `(${z}) + 2.7`],
  ];
  const furos: Corpo[] = [];
  for (const [id, x, zz] of posicoes) {
    furos.push(furo(op, id, x, zz, d));
    furos.push(redondo(`${p}_contato_${id}`, 'Contato da tomada', 'generico', x, `(${FRENTE_MODULO_REF}) - 0.25`, zz, '2.4', '0.1', MAT_CONTATO, '12', FACE));
  }
  return [
    corpo(`${p}_fundo_janela`, 'Fundo da janela da tomada', 'tampa', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: LARG, altura: ALT, raioCanto: '0' }, comprimento: `max(0.2, (${FUNDO_MODULO}) - (-6.1))` }, ['L / 2', '-6.1', z], MAT_BRANCO_MODULO, FACE),
    corpo(`${p}_face_clara`, 'Face da tomada (127 V)', 'tampa', { tipo: 'extrusao', perfil, comprimento: comp }, origem, MAT_PLACA_BRANCA, FACE, { quando: 'tensao == 127' }),
    corpo(`${p}_face_vermelha`, 'Face da tomada (220 V)', 'tampa', { tipo: 'extrusao', perfil, comprimento: comp }, origem, MAT_MODULO_VERMELHO, FACE, { quando: 'tensao == 220' }),
    ...furos,
  ];
}

/** Tecla de interruptor: retângulo largo e plano (relevo de 0,35 mm, cantos raio 1,2), branca em 127 V e vermelha em 220 V. */
export function teclaNaJanela(p: string, z: string, repetir?: string): Corpo[] {
  const extra = repetir !== undefined ? { repetir } : {};
  return [
    retalho(`${p}_clara`, 'Tecla do interruptor (127 V)', 'tampa', 'L / 2', '-6.35', z, LARG, ALT, '0.35', MAT_PLACA_BRANCA, '1.2', FACE, { ...extra, quando: 'tensao == 127' }),
    retalho(`${p}_vermelha`, 'Tecla do interruptor (220 V)', 'tampa', 'L / 2', '-6.35', z, LARG, ALT, '0.35', MAT_MODULO_VERMELHO, '1.2', FACE, { ...extra, quando: 'tensao == 220' }),
  ];
}

/** LED laranja opcional na margem superior da placa, fora das teclas e da janela (aceso só com `led` verdadeiro). */
function ledReferencia(prefixo: string): Corpo[] {
  return led({
    prefixo,
    x: 'L / 2 - (L * 0.5) * 0.28',
    z: 'hInst + A - 17',
    largura: 'L * 0.5',
    altura: 'A * 0.155',
    frente: '-6',
    moderno: true,
  });
}

/** Tomada 2P+T (10 A ou 20 A) em placa 4×2 com a aparência da referência. */
export function corposTomadaReferencia(corrente: 10 | 20 = 10): Corpo[] {
  const z = `hInst + A / 2 + (${JANELA_MODULO_REF.dz})`;
  return [...placaBaseReferencia(), molduraJanelaRef('molduraJanela', z), ...tomadaNaJanela('t1', z, corrente), ...ledReferencia('t1')];
}

/** Interruptor de 1 a 3 teclas: cada tecla com a janela e a moldura próprias, empilhadas com passo de 20,9 mm. */
export function corposInterruptorReferencia(): Corpo[] {
  const z = `hInst + A / 2 + ((n + 1) / 2 - i) * (${PASSO_TECLAS_N_REF})`;
  return [...placaBaseReferencia(), molduraJanelaRef('interruptor_moldura', z, 'teclas'), ...teclaNaJanela('interruptor_tecla', z, 'teclas'), ...ledReferencia('interruptor')];
}

/**
 * Duplo ou triplo avulso: `quantidade` teclas separadas na mesma placa, cada uma com a moldura e a janela do simples (sem
 * faixa contínua atrás), centradas e empilhadas com `passo` (mm). Ids `interruptor_moldura<k>` e `interruptor_tecla<k>`.
 */
export function corposTeclasReferencia(quantidade: 2 | 3, passo: string): Corpo[] {
  const saida: Corpo[] = [...placaBaseReferencia()];
  for (let k = 1; k <= quantidade; k++) {
    const dev = (quantidade + 1) / 2 - k;
    const z = dev === 0 ? 'hInst + A / 2' : `hInst + A / 2 + (${dev}) * ${passo}`;
    saida.push(molduraJanelaRef(`interruptor_moldura${k}`, z), ...teclaNaJanela(`interruptor_tecla${k}`, z));
  }
  return [...saida, ...ledReferencia('interruptor')];
}

/**
 * Composição de módulos empilhados na mesma placa 4×2, de cima para baixo (`tecla` ou `tomada`), com o passo dado.
 * Os ids seguem `c<k>_` (k = posição de cima para baixo).
 */
export function corposComposicaoReferencia(itens: readonly ('tecla' | 'tomada')[], passo: string): Corpo[] {
  const n = itens.length;
  const saida: Corpo[] = [...placaBaseReferencia()];
  itens.forEach((tipo, idx) => {
    const k = idx + 1;
    const deslocamento = (n + 1) / 2 - k;
    const z = deslocamento === 0 ? 'hInst + A / 2' : `hInst + A / 2 + (${deslocamento}) * ${passo}`;
    saida.push(molduraJanelaRef(`c${k}_moldura`, z));
    saida.push(...(tipo === 'tecla' ? teclaNaJanela(`c${k}_tecla`, z) : tomadaNaJanela(`c${k}_tomada`, z)));
  });
  return saida;
}
