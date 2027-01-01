import type { Corpo, FormaCorpo, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Simbolo2D } from '../tiposRepresentacao.ts';
import { CINZA, CROMO, FERRO, FINO, FUME, GRAFITE, MEDIO, PRETO, VISOR, aro, corpoLivre, disco, frente, moldura, perfilDeFrente } from './eletroFormas.ts';
import { linha, retanguloSuave, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Videoporteiro em dois aparelhos: o módulo externo (câmera, LEDs, botão de chamada, alto-falante e microfone sob uma aba de
 * chuva) e o monitor interno, viva-voz ou com monofone. Parede em y = 0, corpo para -Y, base em hInst.
 */

const AZUL = 'comp_botao_azul';
/** Tela colorida apagada: escura e fosca (o material de visor do catálogo é o do LCD esverdeado). */
const TELA = FERRO;
const COR = 'cor';
const DE_FRENTE: Ponto3 = ['90', '0', '0'];
/** Extrusão ao longo de +X: u = y, v = z. */
const EM_X: Ponto3 = ['90', '0', '90'];
const z = (f: string | number): string => `hInst + A * ${f}`;
const x = (f: string | number): string => `L * ${f}`;
const volta = (pontos: Ponto2[], material: string, id: string, nome: string, origem: Ponto3, extra: Partial<Corpo> = {}): Corpo =>
  corpoLivre(id, nome, { tipo: 'revolucao', angulo: '360', segmentos: '32', perfil: { tipo: 'poligono', pontos } }, origem, material, DE_FRENTE, extra);

// ───────────────────────── módulo externo ─────────────────────────

/** Recuo da frente do gabinete: a partir dele a moldura e a aba avançam até P. */
const YF = '(0 - P * 0.64)';
const ARCO = 5;

/** Metade de cima (`s` = 1) ou de baixo (`s` = -1) do contorno: lados retos, quinas redondas e a borda levemente arqueada. */
function metade(t: number, raio: number, s: 1 | -1, lado = t): Ponto2[] {
  const hw = `(L / 2 - ${lado})`;
  const hh = `(A / 2 - ${t})`;
  const sinal = s === 1 ? '' : '0 - ';
  const quina = [0, 1, 2, 3, 4].map((k): [string, string] => {
    const a = (k * Math.PI) / 8;
    return [`${hw} - ${(raio * (1 - Math.cos(a))).toFixed(3)}`, `${hh} - ${(ARCO * 0.85 + raio * (1 - Math.sin(a))).toFixed(3)}`]; // units-ok: coeficiente de fórmula, dado fixo
  });
  const arco = [0.62, 0.32, 0].map((q): [string, string] => [`(${hw} - ${raio}) * ${q}`, `${hh} - ${(ARCO * 0.85 * q * q).toFixed(3)}`]); // units-ok: coeficiente de fórmula, dado fixo
  const direita = [...quina, ...arco];
  const esquerda = direita.slice(0, -1).reverse();
  return [...direita.map(([u, v]): Ponto2 => [s === 1 ? u : `0 - (${u})`, `${sinal}(${v})`]), ...esquerda.map(([u, v]): Ponto2 => [s === 1 ? `0 - (${u})` : u, `${sinal}(${v})`])];
}
const contorno = (t: number, raio: number): Ponto2[] => [...metade(t, raio, 1), ...metade(t, raio, -1)];

/** Aba de chuva: faixa do contorno de cima, com as quinas descendo 40 mm de cada lado. */
const ABA = ((): Ponto2[] => {
  const fora = metade(0, 9, 1);
  const dentro = metade(7, 6, 1, 3.6);
  const pe = (u: string): Ponto2 => [u, 'A / 2 - 48'];
  return [pe('L / 2'), ...fora, pe('0 - L / 2'), pe('0 - (L / 2 - 3.6)'), ...[...dentro].reverse(), pe('L / 2 - 3.6')];
})();

/** Painel oblongo de 36 mm, com as duas pontas em meio círculo. */
const OBLONGO = Array.from({ length: 34 }, (_, k): Ponto2 => {
  const a = (((k % 17) * 11.25 + (k < 17 ? 0 : 180)) * Math.PI) / 180;
  return [(18 * Math.cos(a)).toFixed(3), `${(18 * Math.sin(a)).toFixed(3)} ${k < 17 ? '+' : '-'} (A * 0.2975 - 18)`]; // units-ok: coeficiente de fórmula, dado fixo
});

export const corposVideoporteiroExterno = (): Corpo[] => {
  const centro: Ponto3 = ['L / 2', '0', z(0.5)];
  const lateral = (id: string, nome: string, xe: string): Corpo => corpoLivre(id, nome, {
    tipo: 'extrusao', comprimento: '3.6', arredondarArestas: '0.6',
    perfil: { tipo: 'poligono', pontos: [[`${YF} + 1`, '10'], [`${YF} - 4`, '10'], [`${YF} - P * 0.15`, 'A * 0.3'], ['0 - P', 'A - 47.5'], [`${YF} + 1`, 'A - 47.5']] },
  }, [xe, '0', 'hInst'], GRAFITE, EM_X);
  return [
    perfilDeFrente('gabinete', 'Gabinete', { tipo: 'poligono', pontos: contorno(0.4, 9) }, 'L / 2', z(0.5), '0', 'P * 0.64', '1', GRAFITE),
    corpoLivre('moldura', 'Moldura da frente', {
      tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '3.6', altura: '7', raioCanto: '0.8' },
      caminho: { fechado: true, pontos: contorno(1.9, 7.5).map(([u, v]): Ponto3 => [u, v, '0']) },
    }, ['L / 2', `${YF} - 1.5`, centro[2]], GRAFITE, DE_FRENTE),
    perfilDeFrente('espelho', 'Espelho da frente', { tipo: 'poligono', pontos: contorno(3.9, 5.5) }, 'L / 2', z(0.5), `${YF} + 0.5`, '1.8', '0.4', COR),
    corpoLivre('aba', 'Aba de chuva', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: ABA }, comprimento: 'P * 0.36', arredondarArestas: '0.8' }, ['L / 2', YF, centro[2]], GRAFITE, DE_FRENTE),
    lateral('abaE', 'Aba de chuva: lateral esquerda', '0'),
    lateral('abaD', 'Aba de chuva: lateral direita', 'L - 3.6'),
    // Painel preto com a câmera, os LEDs infravermelhos e o botão de chamada.
    perfilDeFrente('painel', 'Painel da câmera e do botão', { tipo: 'poligono', pontos: OBLONGO }, 'L / 2', z(0.5425), `${YF} - 1`, '2', '0.6', PRETO),
    moldura('molduraCamera', 'Câmera: moldura', 'L / 2 - 5.5', `${z(0.71)} - 10`, '11', '20', '1.4', `${YF} - 2.8`, '1.6', '5.4', '0.4', GRAFITE, MEDIO),
    frente('janelaCamera', 'Câmera: janela', 'L / 2 - 4.2', `${z(0.71)} - 8.7`, '8.4', '17.4', `${YF} - 2.8`, '0.7', '4.1', '0', FERRO, MEDIO),
    volta([['0', '0'], ['3.4', '0'], ['3.4', '0.8'], ['2.4', '1.7'], ['0', '2.2']], VISOR, 'lente', 'Câmera: lente', ['L / 2', `${YF} - 3.2`, z(0.71)], FINO),
    ...([-12, 12] as const).map((dx, k) => volta([['0', '0'], ['2.6', '0'], ['2.4', '1'], ['1.5', '1.9'], ['0', '2.2']], FUME, `led${k}`, 'LED infravermelho', [`L / 2 + (${dx})`, `${YF} - 2.9`, z(0.705)], FINO)),
    aro('anelBotao', 'Botão de chamada: anel de luz', 'L / 2', z(0.362), `${YF} - 2.8`, '32', '28.4', '1.8', '0.5', AZUL),
    volta([['0', '0'], ['13.8', '0'], ['13.8', '2.6'], ['13', '3.3'], ['9', '2.9'], ['0', '2.5']], GRAFITE, 'botao', 'Botão de chamada', ['L / 2', `${YF} - 2.8`, z(0.362)]),
    corpoLivre('altoFalante', 'Alto-falante: rasgo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '13', altura: '1.7', raioCanto: '0.8' }, comprimento: '0.7' }, [x(0.76), `${YF} - 1.1`, `${z(0.165)} + (i - 2) * 3.6`], FERRO, DE_FRENTE, { ...FINO, repetir: '3' }),
    disco('microfone', 'Microfone', x(0.78), z(0.845), `${YF} - 1.1`, '2', '0.6', '0', FERRO, FINO),
    corpoLivre('parafusoTampa', 'Parafuso da tampa, por baixo', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '5', segmentos: '16' }, comprimento: '2' }, ['L / 2', '0 - P * 0.4', 'hInst - 0.3'], CINZA, undefined, FINO),
  ];
};

export function simbolosVideoporteiroExterno(): Simbolo2D[] {
  return [simboloPlantaMovel(retanguloSuave('0', '0 - P', 'L', 'P', '6'), [
    linha('0', '0', 'L', '0'),
    { tipo: 'circulo', centro: ['L / 2', '0 - P * 0.42'], raio: 'P * 0.2' },
    linha('L / 2 - P * 0.19', '0 - P * 0.48', 'L * 0.14', '0 - P * 0.96'),
    linha('L / 2 + P * 0.19', '0 - P * 0.48', 'L * 0.86', '0 - P * 0.96'),
  ])];
}

// ───────────────────────── monitor interno ─────────────────────────

const VIVA_VOZ = { quando: 'modelo == "viva_voz"' };
const MONOFONE = { quando: 'modelo == "monofone"' };
const rasgos = (id: string, xc: string, zc: string, w: string, n: number, passo: number, y: string, extra: Partial<Corpo>): Corpo =>
  corpoLivre(id, 'Alto-falante: rasgo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: w, altura: '1.6', raioCanto: '0.75' }, comprimento: '0.8' }, [xc, y, `${zc} - (i - 1) * ${passo}`], FERRO, DE_FRENTE, { ...FINO, ...extra, repetir: String(n) });

/** Frente do gabinete viva-voz: as teclas passam 2 mm dela e chegam a P. */
const PV = '(P - 2)';

/** Monitor de 7" viva-voz: gabinete de ponta a ponta com as laterais curvas, tela à esquerda e teclas à direita. */
const corposVivaVoz = (): Corpo[] => {
  const meio = ([[6, 0], [2, 0.25], [0, 0.5], [1.5, 0.72], [6, 0.87], [14, 0.95], [28, 1]] as const);
  const planta: Ponto2[] = [...meio.map(([a, f]): Ponto2 => [`${a}`, `0 - ${PV} * ${f}`]), ...[...meio].reverse().map(([a, f]): Ponto2 => [`L - ${a}`, `0 - ${PV} * ${f}`])];
  const f = `0 - ${PV}`;
  return [
    corpoLivre('vvGabinete', 'Monitor: gabinete', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: planta }, comprimento: 'A', arredondarArestas: '1.6' }, ['0', '0', 'hInst'], COR, undefined, VIVA_VOZ),
    ...(['12', 'L - 12'].map((xc, k) => corpoLivre(`vvFilete${k}`, 'Monitor: filete prateado', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '3', altura: '2', raioCanto: '0.6' }, comprimento: 'A - 4' }, [xc, `0 - ${PV} * 0.938`, 'hInst + 2'], CROMO, ['0', '0', k === 0 ? '-11' : '11'], { ...MEDIO, ...VIVA_VOZ }))),
    moldura('vvMoldura', 'Tela: moldura', x(0.08), z(0.095), 'L * 0.672', 'A * 0.81', '3.2', `${f} + 0.4`, '1.8', '3', '0.6', GRAFITE, VIVA_VOZ),
    frente('vvTela', 'Tela de LCD', `${x(0.08)} + 3`, `${z(0.095)} + 3`, 'L * 0.672 - 6', 'A * 0.81 - 6', `${f} + 0.4`, '0.9', '1', '0', TELA, VIVA_VOZ),
    corpoLivre('vvTecla', 'Tecla', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '12.5', altura: '5.8', raioCanto: '2.8' }, comprimento: '1.8', arredondarArestas: '0.6' },
      [x(0.815), `${f} + 0.3`, `hInst + A * (i <= 2 ? 0.861 - (i - 1) * 0.08 : (i <= 6 ? 0.665 - (i - 3) * 0.081 : 0.308))`], CINZA, DE_FRENTE, { ...MEDIO, ...VIVA_VOZ, repetir: '7' }),
    frente('vvFriso', 'Friso das teclas', `${x(0.873)} - 0.5`, z(0.03), '1', 'A * 0.94', `${f} + 0.3`, '0.5', '0', '0', FERRO, { ...FINO, ...VIVA_VOZ }),
    volta([['8.2', '0'], ['9.5', '0'], ['9.3', '1.6'], ['8.4', '1.8'], ['8.2', '1.6']], CROMO, 'vvAtenderAro', 'Tecla de atender: aro', [x(0.868), `${f} + 0.3`, z(0.175)], { ...MEDIO, ...VIVA_VOZ }),
    disco('vvAtender', 'Tecla de atender', x(0.868), z(0.175), `${f} + 0.3`, '16', '2.4', '0.8', GRAFITE, VIVA_VOZ),
    rasgos('vvAltoFalante', x(0.908), z(0.875), '12', 4, 4, `${f} + 0.5`, VIVA_VOZ),
    disco('vvMicrofone', 'Microfone', x(0.795), z(0.11), `${f} + 0.2`, '1.8', '0.5', '0', FERRO, { ...FINO, ...VIVA_VOZ }),
  ];
};

/** Cordão espiralado do monofone: hélice de 6 pontos por volta, em três trechos, pendurada entre o fone e a base. */
const TRECHO_CORDAO = 54;
const CORDAO = [0, 1, 2].map((trecho): Ponto3[] => Array.from({ length: TRECHO_CORDAO + 1 }, (_, j): Ponto3 => {
  const k = trecho * TRECHO_CORDAO + j;
  const fim = 3 * TRECHO_CORDAO;
  const t = k / fim;
  const r = 4.8 * Math.min(1, k / 6, (fim - k) / 6);
  return [`L * ${(0.15 + 0.23 * t).toFixed(4)} + ${r.toFixed(2)} * cos(${(k * 60) % 360})`, `0 - P * 0.42 + ${r.toFixed(2)} * sin(${(k * 60) % 360})`, `hInst + 2 + A * ${(0.24 * t).toFixed(4)} - ${(85 * 4 * t * (1 - t)).toFixed(3)}`]; // units-ok: coeficiente de fórmula, dado fixo
}));

/** Monitor de 4" com monofone: base de parede, fone no berço da esquerda e corpo da tela à direita. */
const corposMonofone = (): Corpo[] => {
  const f = '0 - P * 0.62';
  const w = 'L * 0.265';
  // Fone de lado (y, z): costas arqueadas, cápsulas do ouvido e da boca viradas para a parede e a pega afinada no meio.
  const lado = ([[0.34, 0.02], [0.3, 0.05], [0.3, 0.17], [0.36, 0.22], [0.52, 0.27], [0.56, 0.36], [0.56, 0.64], [0.52, 0.73], [0.36, 0.78], [0.3, 0.83], [0.3, 0.95], [0.34, 0.985], [0.52, 1], [0.74, 0.985], [0.86, 0.93], [0.95, 0.78], [1, 0.58], [1, 0.42], [0.95, 0.22], [0.86, 0.07], [0.74, 0.015], [0.52, 0]] as const);
  const corpoTela = (id: string, nome: string, t: number, y0: string, esp: string, aresta: string, mat: string): Corpo =>
    frente(id, nome, `L * 0.27 + ${t}`, `${z(0.24)} + ${t}`, `L * 0.73 - ${2 * t}`, `A * 0.72 - ${2 * t}`, y0, esp, '9', aresta, mat, MONOFONE);
  return [
    corpoTela('mfBase', 'Monitor: base na parede', 2, '0', 'P * 0.2', '0', GRAFITE),
    corpoTela('mfGabinete', 'Monitor: gabinete', 0, '0 - P * 0.2 - 0.3', 'P * 0.42 - 0.3', '3', COR),
    frente('mfBerco', 'Berço do monofone', 'L * 0.03', z(0.2), 'L * 0.3', 'A * 0.68', '0', 'P * 0.3 - 0.5', '8', '2', COR, MONOFONE),
    corpoLivre('mfFone', 'Monofone', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: lado.map(([u, v]): Ponto2 => [`0 - P * ${u}`, `A * ${v}`]) }, comprimento: w, arredondarArestas: 'P * 0.1' } satisfies FormaCorpo, ['0', '0', 'hInst'], COR, EM_X, MONOFONE),
    moldura('mfMoldura', 'Tela: moldura', 'L * 0.395', z(0.5), 'L * 0.48', 'A * 0.345', '3.5', `${f} + 0.4`, '1.4', '3', '0.5', PRETO, MONOFONE),
    frente('mfTela', 'Tela de LCD', 'L * 0.395 + 3.3', `${z(0.5)} + 3.3`, 'L * 0.48 - 6.6', 'A * 0.345 - 6.6', `${f} + 0.4`, '0.9', '1', '0', TELA, MONOFONE),
    corpoLivre('mfTecla', 'Tecla', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L * 0.068', altura: '6', raioCanto: '2.4' }, comprimento: '1.9', arredondarArestas: '0.6' }, ['L * (0.445 + (i - 1) * 0.095)', `${f} + 0.3`, z(0.385)], CINZA, DE_FRENTE, { ...MEDIO, ...MONOFONE, repetir: '5' }),
    ...CORDAO.map((pontos, k) => corpoLivre(`mfCordao${k}`, 'Cordão espiralado', { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '2.8', segmentos: '8' }, caminho: { suave: true, pontos, segmentosPorCurva: '2' } }, ['0', '0', '0'], COR, undefined, { ...MEDIO, ...MONOFONE })),
  ];
};

export const corposVideoporteiroInterno = (): Corpo[] => [...corposVivaVoz(), ...corposMonofone()];

export function simbolosVideoporteiroInterno(): Simbolo2D[] {
  return [simboloPlantaMovel(retanguloSuave('0', '0 - P', 'L', 'P', 'P * 0.3'), [
    linha('0', '0', 'L', '0'),
    linha('L * 0.1', '0 - P * 0.72', 'L * 0.74', '0 - P * 0.72'),
    { tipo: 'circulo', centro: ['L * 0.86', '0 - P * 0.5'], raio: 'P * 0.16' },
  ])];
}
