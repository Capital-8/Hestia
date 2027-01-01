import type { Corpo, Laco, Perfil } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import {
  aro, botaoGiratorio, corpoLivre, CROMO, disco, FERRO, FINO, frente, FUME, GRAFITE, gabinete, INOX, LED, MEDIO, moldura, perfilDeFrente, PRETO,
} from './eletroFormas.ts';
import { linha, areaSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Forno elétrico de embutir, montado como o real: corpo de chapa mais estreito que a frente (entra no vão de 560 mm do móvel) e aba em
 * volta que cobre a borda do vão; na aba fecham a porta basculante, com vidro fumê em moldura e junta de borracha, e o painel com dois
 * botões e relógio. Dentro da janela há cavidade esmaltada, grade e bandeja de verdade.
 * Profundidades (y): puxador 0..17, face da porta 40, costas da porta 64, aba 68..71, corpo até P.
 * Aparência: Bosch HBA512BR0 (porta toda de vidro preto com friso de inox embaixo, puxador de barra e visor largo entre dois botões).
 * De ficha técnica: 595 × 595, vão de 560 e fundo de 519 a 550. Painel, aba, respiros e puxador são estimativas.
 */

const HP = 'min(100, A * 0.18)';
const Z_PORTA = '16';
const H_PORTA = `(A - ${HP} - 23)`;
/** Janela: parte da porta de vidro preto sem tinta por trás, por onde se vê a cavidade. */
const JANELA = { x: '70', z: '96', w: '(L - 140)', h: `(${H_PORTA} - 210)` };
/** Friso de inox no pé da porta. */
const H_FRISO = '24';
/** Boca da cavidade, vista pela janela. */
const BOCA = { x: '55', z: '46', w: '(L - 110)', h: `(A - ${HP} - 84)` };
const FUNDO = 'P - 40';
const LUZ = 'comp_difusor_branco_aceso';

/** Placa de `w` × `h` com o canto em (0, `z0`) e um vão retangular: moldura de abas desiguais. */
function placaComVao(z0: string, w: string, h: string, vao: typeof JANELA, raio: string): Perfil {
  const furo: Laco = {
    tipo: 'retangulo', largura: vao.w, altura: vao.h, raio: '6',
    centro: ['0', `${vao.z} + ${vao.h} / 2 - (${z0}) - (${h}) / 2`],
  };
  return { tipo: 'contorno', externo: { tipo: 'retangulo', largura: w, altura: h, raio }, furos: [furo] };
}

/** Segmentos do relógio "12:30": x, z, largura e altura (mm) a partir do centro do visor. */
const RELOGIO: ReadonlyArray<readonly [number, number, number, number]> = (() => {
  const seg = { a: [1, 15, 6, 1.6], b: [6.6, 8.6, 1.6, 6.2], c: [6.6, 1.4, 1.6, 6.2], d: [1, -0.4, 6, 1.6], e: [-0.4, 1.4, 1.6, 6.2], f: [-0.4, 8.6, 1.6, 6.2], g: [1, 7.3, 6, 1.6] } as const;
  const digitos: ReadonlyArray<readonly [number, ReadonlyArray<keyof typeof seg>]> = [
    [-26, ['b', 'c']], [-14, ['a', 'b', 'g', 'e', 'd']], [5, ['a', 'b', 'g', 'c', 'd']], [17, ['a', 'b', 'c', 'd', 'e', 'f']],
  ];
  return [
    ...digitos.flatMap(([x, ligados]) => ligados.map((s) => [x + seg[s][0], seg[s][1] - 8, seg[s][2], seg[s][3]] as const)),
    [-1, -4, 1.8, 1.8], [-1, 3, 1.8, 1.8],
  ];
})();

/** Corpo de chapa, aba da frente e cavidade esmaltada com grade e bandeja. */
function gabineteDoForno(): Corpo[] {
  const { x, z, w, h } = BOCA;
  const meioY = `(74 + ${FUNDO}) / 2`;
  const fundoUtil = `(${FUNDO} - 90)`;
  const grade = `${z} + ${h} * 0.52`;
  const bandeja = `${z} + ${h} * 0.2`;
  return [
    moldura('gabinete', 'Corpo de chapa', '20', '8', 'L - 40', 'A - 18', '12', 'P - 2', 'P - 72', '6', '0', INOX),
    frente('costas', 'Chapa das costas', '20', '8', 'L - 40', 'A - 18', 'P', '3', '6', '0', INOX),
    perfilDeFrente('aba', 'Aba que cobre o vão do móvel', placaComVao('4', 'L - 4', 'A - 6', BOCA, '3'), 'L / 2', '4 + (A - 6) / 2', '71', '3', '0.8', 'acab'),
    moldura('cavidade', 'Cavidade esmaltada', `${x} - 3`, `${z} - 3`, `${w} + 6`, `${h} + 6`, '3', FUNDO, `${FUNDO} - 70`, '9', '0', GRAFITE),
    frente('fundoCavidade', 'Fundo da cavidade', `${x} - 2`, `${z} - 2`, `${w} + 4`, `${h} + 4`, `${FUNDO} + 2`, '4', '8', '0', GRAFITE),
    // Proteção da ventoinha em anéis: lê como grade e custa pouco para resolver.
    ...([[50, 6], [40, 2], [30, 2], [20, 2]] as const).map(([d, esp], k) => aro(`ventoinha${k}`, 'Proteção da ventoinha', 'L / 2', `${z} + ${h} * 0.5`, `${FUNDO} - 1.5`, `${h} * ${d} / 100`, `${h} * ${d - 3} / 100`, String(esp), '0', INOX, FINO)),
    disco('lampada', 'Lâmpada do forno', `${x} + ${w} - 45`, `${z} + ${h} - 45`, `${FUNDO} - 1.5`, '34', '8', '3', LUZ, MEDIO),
    corpoLivre('trilhos', 'Trilhos laterais da grade', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' }, comprimento: fundoUtil }, [
      `i == 1 || i == 3 ? ${x} + 4 : ${x} + ${w} - 4`, `${FUNDO} - 8`, `${z} + ${h} * (i <= 2 ? 0.2 : 0.52) - 4`,
    ], CROMO, ['90', '0', '0'], { ...FINO, repetir: '4' }),
    corpoLivre('gradeAro', 'Grade: aro', {
      tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '5', segmentos: '8' },
      caminho: { pontos: [[`${x} + 6`, '84', grade], [`${x} + ${w} - 6`, '84', grade], [`${x} + ${w} - 6`, `${FUNDO} - 14`, grade], [`${x} + 6`, `${FUNDO} - 14`, grade]], raios: ['8', '8', '8', '8'], fechado: true, segmentosPorCurva: '4' },
    }, ['0', '0', '0'], CROMO, undefined, MEDIO),
    corpoLivre('gradeVaras', 'Grade: varetas', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '3', segmentos: '8' }, comprimento: `${FUNDO} - 98` },
      [`${x} + 6 + (${w} - 12) * i / 15`, `${FUNDO} - 14`, `${grade} + 1`], CROMO, ['90', '0', '0'], { ...MEDIO, repetir: '14' }),
    corpoLivre('bandejaAba', 'Bandeja: laterais', { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura: `${w} - 14`, altura: fundoUtil, espessura: '2', raioCanto: '14' }, comprimento: '26' },
      ['L / 2', `${meioY} + 4`, bandeja], INOX, undefined, MEDIO),
    gabinete('bandeja', 'Bandeja: fundo', `${x} + 8`, `${meioY} + 4 - ${fundoUtil} / 2 + 1`, bandeja, `${w} - 16`, `${fundoUtil} - 2`, '2', '13', '0', INOX, MEDIO),
  ];
}

/** Porta basculante: vidro fumê inteiro sobre fundo preto com janela, friso de inox, junta e puxador com dois apoios. */
function portaDoForno(): Corpo[] {
  const zPuxador = `${Z_PORTA} + ${H_PORTA} - 38`;
  const deitado = (id: string, nome: string, de: string, y: string, d: string, comprimento: string, aresta: string): Corpo =>
    corpoLivre(id, nome, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '20', altura: d, raioCanto: '3' }, comprimento, arredondarArestas: aresta }, [de, y, zPuxador], INOX, ['0', '90', '0']);
  return [
    perfilDeFrente('portaMoldura', 'Porta: moldura', placaComVao(Z_PORTA, 'L', H_PORTA, JANELA, '5'), 'L / 2', `${Z_PORTA} + ${H_PORTA} / 2`, '64', '18', '1', PRETO),
    frente('vidro', 'Vidro da porta', '0', `${Z_PORTA} + ${H_FRISO} + 1`, 'L', `${H_PORTA} - ${H_FRISO} - 1`, '45.5', '5', '4', '1.2', FUME),
    frente('frisoPorta', 'Friso de inox da porta', '0', Z_PORTA, 'L', H_FRISO, '45.5', '5.5', '3', '1.5', 'acab'),
    moldura('junta', 'Junta de borracha', `${BOCA.x} - 12`, `${BOCA.z} - 11`, `${BOCA.w} + 24`, `${BOCA.h} + 22`, '9', '68.5', '5', '14', '1.5', PRETO),
    deitado('puxadorTubo', 'Puxador tubular', '36', '9', '16', 'L - 72', '2.5'),
    ...(['L * 0.13', 'L * 0.87'] as const).flatMap((cx, k): Corpo[] => [
      disco(`apoio${k}`, 'Apoio do puxador', cx, zPuxador, '41', '12', '30', '0', INOX),
      disco(`roseta${k}`, 'Base do apoio', cx, zPuxador, '40.5', '20', '4', '1.2', INOX, MEDIO),
    ]),
  ];
}

/** Painel: caixa de chapa, dois botões com escala, visor de vidro com relógio e respiros em cima e embaixo da porta. */
function painelDoForno(): Corpo[] {
  const zc = `A - ${HP} / 2`;
  const botoes = ['L * 0.17', 'L * 0.83'] as const;
  return [
    frente('painelFrente', 'Painel de comando', '0', `A - ${HP}`, 'L', HP, '66', '26', '5', '2', 'acab'),
    frente('respiro', 'Respiro entre painel e porta', '6', `A - ${HP} - 11`, 'L - 12', '16', '67.5', '5', '1', '0', PRETO),
    frente('respiroBaixo', 'Respiro embaixo da porta', '6', '3', 'L - 12', '17', '67.5', '6', '1', '0', PRETO),
    frente('soleira', 'Lâmina do respiro', '0', '0', 'L', '4', '71', '22', '1', '0.8', 'acab'),
    frente('visorFundo', 'Visor: fundo', 'L / 2 - 116', `${zc} - 27`, '232', '54', '40.5', '1.5', '4', '0.4', PRETO),
    frente('visorVidro', 'Visor: vidro', 'L / 2 - 117', `${zc} - 28`, '234', '56', '38.2', '1.4', '5', '0.5', FUME),
    ...RELOGIO.map(([x, z, w, h], k) => frente(`relogio${k}`, 'Visor: relógio', `L / 2 + ${x}`, `${zc} + ${z}`, String(w), String(h), '39', '0.4', '0', '0', LED, FINO)),
    ...[-62, -48, 48, 62].map((x, k) => disco(`tecla${k}`, 'Visor: tecla de toque', `L / 2 + ${x}`, zc, '39', '5', '0.4', '0', CROMO, FINO)),
    ...botoes.flatMap((cx, k): Corpo[] => [
      ...botaoGiratorio(`botao${k}`, k === 0 ? 'Botão de função' : 'Botão de temperatura', cx, zc, '40.5', 34, 24, INOX, PRETO),
      corpoLivre(`escala${k}`, 'Escala do botão', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '2.4', segmentos: '8' }, comprimento: '0.8' },
        [`${cx} + 27 * sin(30 * (i - 6))`, '40.4', `${zc} + 27 * cos(30 * (i - 6))`], k === 0 ? FERRO : PRETO, ['90', '0', '0'], { ...FINO, repetir: '11' }),
    ]),
  ];
}

export const corposFornoEmbutido = (): Corpo[] => [...gabineteDoForno(), ...portaDoForno(), ...painelDoForno()];

/** Planta: frente larga (porta, aba e barra do puxador) e corpo mais estreito atrás, que é o que entra no vão. */
export const simbolosFornoEmbutido = (): Simbolo2D[] => [
  simboloPlantaMovel([['0', '40'], ['L', '40'], ['L', '71'], ['L - 20', '71'], ['L - 20', 'P'], ['20', 'P'], ['20', '71'], ['0', '71']], [
    linha('0', '64', 'L', '64'), linha('20', '71', 'L - 20', '71'),
    areaSuave('36', '1', 'L - 72', '16', '8'),
    ...['L * 0.13', 'L * 0.87'].flatMap((x) => [linha(`${x} - 6`, '17', `${x} - 6`, '40'), linha(`${x} + 6`, '17', `${x} + 6`, '40')]),
  ]),
];
