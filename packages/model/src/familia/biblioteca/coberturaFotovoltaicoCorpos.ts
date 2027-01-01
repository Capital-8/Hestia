import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { AO_LONGO_DE_X, noPlano, PERPENDICULAR, SUBINDO } from './coberturaApoio.ts';
import { CINZA, corpoLivre, FINO, MEDIO, PRETO } from './eletroFormas.ts';

/*
 * Arranjo de módulos fotovoltaicos montado como na obra: módulo de meia célula (moldura de alumínio em C, laminado, três caixas de
 * junção na faixa central e cabos com conector MC4 entre vizinhos), dois trilhos de alumínio por fileira, grampos intermediários e
 * finais, e o apoio, que é gancho saindo de baixo da telha ou triângulo de alumínio sobre a laje.
 *
 * O módulo é desenhado uma vez, em pé, no próprio sistema: u = largura, v = comprimento, z = espessura a partir da face de baixo da
 * moldura. `ret` (1 = retrato, 0 = paisagem) gira esse sistema no plano da água. O vidro não é um corpo: a face do laminado é escura
 * e a grade da folha de trás fica 0,1 a 0,3 mm acima dela, para as células aparecerem na tela.
 */

const ALU = 'comp_aluminio';
const GALV = 'comp_aco_galv';
const FOLHA = 'fundo';
const CELULA = 'comp_fenda_borne_escura';
const CABO = 'comp_terminal_fase_preto';
const CABO_POSITIVO = 'comp_terminal_fase_vermelho';
const TERRA = 'comp_fio_terra_verde_amarelo';

/** Altura do trilho (perfil de 21,5 × 41,8 mm) e lado da barra dos triângulos. */
const TR = 41.8;
const BARRA = 40;
/** Aba de cima da moldura sobre o laminado. CONFERIR: varia de 10 a 12 mm entre fabricantes. */
const ABA = 11;
/** Descida do cabo por baixo dos trilhos, medida da face de baixo da moldura. */
export const QUEDA_CABO = 54;
/** Distância do centro do módulo às caixas de junção das pontas. CONFERIR: posição e tamanho das caixas estimados por foto. */
const CX_U = '(L * 0.37)';

/** Trilhos a 19,3% das bordas: é o furo de fixação da ficha (1400 mm entre furos em 2278 mm). */
const TRILHOS = [['Inf', 'hm * 0.193'], ['Sup', 'hm * 0.807']] as const;

/** Sextavado (porca, cabeça de parafuso) de `d` entre quinas. */
export const SEXTAVADO = (d: string): Perfil => ({
  tipo: 'poligono',
  pontos: ([[0.5, 0], [0.25, 0.433], [-0.25, 0.433], [-0.5, 0], [-0.25, -0.433], [0.25, -0.433]] as const).map(([u, v]): Ponto2 => [`(${d}) * ${u}`, `(${d}) * ${v}`]),
});

const LIN = 'floor((i - 1) / colunas)';
const COL = `(i - 1 - colunas * ${LIN})`;
type No = (u: string, v: string, z: string) => Ponto3;
/** Ponto do módulo da coluna `c` e fileira `l`, em (u, v, z) do próprio módulo. */
const noModulo = (c: string, l: string): No => (u, v, z) => noPlano(
  `sobra + wm / 2 + ${c} * (wm + folga) + (ret == 1 ? ${u} : 0 - (${v}))`,
  `hm / 2 + ${l} * (hm + folga) + (ret == 1 ? ${v} : ${u})`,
  `altSup + ${z}`,
);
const doModulo = noModulo(COL, LIN);
const GIRO: Ponto3 = ['incl * ret', '0 - incl * (1 - ret)', '90 * (1 - ret)'];
const TODOS = { repetir: 'colunas * linhas' } as const;

const placa = (id: string, nome: string, perfil: Perfil, z: string, esp: string, material: string, extra: Partial<Corpo> = {}): Corpo =>
  corpoLivre(id, nome, { tipo: 'extrusao', perfil, comprimento: esp }, doModulo('0', '0', z), material, GIRO, { ...TODOS, ...extra });

const ret = (largura: string, altura: string): Perfil => ({ tipo: 'retangulo', largura, altura });
const aro = (borda: string): Perfil => ({ tipo: 'retanguloOco', largura: 'L', altura: 'P', espessura: borda });

const UE = `(0 - L / 2 + ${ABA})`;
const UD = `(L / 2 - ${ABA})`;
const VB = `(0 - P / 2 + ${ABA})`;
const VT = `(P / 2 - ${ABA})`;

/** Pente de faixas deitadas (`de`, `ate` em v) presas por uma tira na margem esquerda: um só sólido para a grade toda. */
const penteDeitado = (faixas: ReadonlyArray<readonly [string, string]>): Perfil => ({
  tipo: 'poligono',
  pontos: [
    ...faixas.flatMap(([de, ate], k): Ponto2[] => [[k === 0 ? UE : `${UE} + 4`, de], [UD, de], [UD, ate], [k === faixas.length - 1 ? UE : `${UE} + 4`, ate]]),
  ],
});
/** O mesmo com faixas em pé (`de`, `ate` em u), presas na margem de baixo. */
const penteEmPe = (faixas: ReadonlyArray<readonly [string, string]>, vt: string): Perfil => ({
  tipo: 'poligono',
  pontos: faixas.flatMap(([de, ate], k): Ponto2[] => [[de, k === 0 ? VB : `${VB} + 4`], [de, vt], [ate, vt], [ate, k === faixas.length - 1 ? VB : `${VB} + 4`]]).reverse(),
});

/** Fileiras de meias células aceitas (uma grade pronta para cada). */
export const CELULAS = [108, 120, 132, 144] as const;

/** Vãos claros entre fileiras de meias células, com a faixa central e as duas margens. */
const faixasDeitadas = (filas: number): Array<readonly [string, string]> => {
  const v = (k: number): string => `(0 - P / 2 + 25 + passoV * ${k}${k > filas / 2 ? ' + 18' : ''})`;
  return Array.from({ length: filas + 1 }, (_, k): readonly [string, string] => {
    if (k === 0) return [VB, v(0)];
    if (k === filas) return [v(filas), VT];
    return k === filas / 2 ? [v(k), `${v(k)} + 18`] : [`${v(k)} - 0.9`, `${v(k)} + 0.9`];
  });
};
const borda = (k: number): string => `(0 - L / 2 + 16 + (L - 32) * ${k} / 6)`;
const FAIXAS_EM_PE = Array.from({ length: 7 }, (_, k): readonly [string, string] =>
  (k === 0 ? [UE, borda(0)] : k === 6 ? [borda(6), UD] : [`${borda(k)} - 1`, `${borda(k)} + 1`]));
/** Fios coletores: 10 por célula, um pente só para o módulo inteiro. */
const FIOS = Array.from({ length: 60 }, (_, k): readonly [string, string] => {
  const u = `(0 - L / 2 + 16 + (L - 32) * ${2 * k + 1} / 120)`;
  return [`${u} - 0.25`, `${u} + 0.25`];
});

const corposModulo = (): Corpo[] => [
  // Moldura em C: parede, aba de cima que segura o laminado e aba de baixo que assenta no trilho.
  placa('molduraParede', 'Moldura: parede', aro('2'), '0', 'A', 'moldura'),
  placa('molduraCima', 'Moldura: aba sobre o vidro', aro(String(ABA)), 'A - 6.5', '6.5', 'moldura'),
  placa('molduraBaixo', 'Moldura: aba de apoio', aro('28'), '0.1', '1.8', 'moldura'),
  placa('folhaTras', 'Folha de trás', ret('L - 5', 'P - 5'), 'A - 6.2', '1', FOLHA),
  placa('celulas', 'Células sob o vidro', ret('L - 8', 'P - 8'), 'A - 5', '3.6', CELULA),
  placa('fios', 'Fios coletores das células', penteEmPe(FIOS, VT), 'A - 2', '0.7', 'comp_impressao_tecnica_escura', FINO),
  placa('vaosEmPe', 'Vãos entre colunas de células', penteEmPe(FAIXAS_EM_PE, VT), 'A - 2', '0.9', FOLHA),
  ...CELULAS.map((n) => placa(`vaos${n}`, 'Vãos entre fileiras e faixa central', penteDeitado(faixasDeitadas(n / 6)), 'A - 2', '0.8', FOLHA, { quando: `celulas == ${n}` })),
  ...([['E', `0 - ${CX_U}`], ['C', '0'], ['D', CX_U]] as const).map(([k, u]) => corpoLivre(`caixaJuncao${k}`, 'Caixa de junção', {
    tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [['33', '-20'], ['33', '20'], ['27', '26'], ['-27', '26'], ['-33', '20'], ['-33', '-20'], ['-27', '-26'], ['27', '-26']] }, comprimento: '17',
  }, doModulo(u, '0', 'A - 23'), PRETO, GIRO, { ...TODOS, ...MEDIO })),
  corpoLivre('etiqueta', 'Etiqueta de dados', { tipo: 'extrusao', perfil: ret('110', '170'), comprimento: '0.4' }, doModulo('0', 'P * 0.2', 'A - 6.7'), 'comp_etiqueta_modulo_branca', GIRO, { ...TODOS, ...FINO }),
];

const fio = (d: string): Perfil => ({ tipo: 'circulo', diametro: d, segmentos: '8' });
const cabo = (id: string, nome: string, d: string, pontos: Ponto3[], material: string, extra: Partial<Corpo>, raio = '18'): Corpo =>
  corpoLivre(id, nome, { tipo: 'varredura', perfil: fio(d), caminho: { pontos, raios: pontos.slice(2).map(() => raio), segmentosPorCurva: '3' } }, ['0', '0', '0'], material, undefined, extra);
/** Par de conectores MC4 encaixados, entre dois pontos do cabo: corpo e porca mais larga no meio. */
const mc4 = (id: string, a: Ponto3, b: Ponto3, extra: Partial<Corpo>): Corpo => corpoLivre(id, 'Conectores MC4 encaixados', {
  tipo: 'varredura', perfil: { tipo: 'circulo', diametro: '17', segmentos: '12' }, caminho: { pontos: [a, b] },
}, ['0', '0', '0'], PRETO, undefined, extra);

/** Ponte entre módulos vizinhos no sentido da largura do módulo (u), saindo da caixa direita para a esquerda do seguinte. */
const ponteEmU = (id: string, no: No, extra: Partial<Corpo>): Corpo[] => {
  const d = '(L + folga)';
  return [
    cabo(`${id}Cabo`, 'Cabo solar entre módulos', '6', [no(`${CX_U} + 30`, '0', '9'), no(`${CX_U} + 62`, '0', '0 - 13'), no(`${d} - ${CX_U} - 62`, '0', '0 - 13'), no(`${d} - ${CX_U} - 30`, '0', '9')], CABO, extra),
    mc4(`${id}Mc4`, no(`${d} / 2 - 42`, '0', '0 - 13'), no(`${d} / 2 + 42`, '0', '0 - 13'), extra),
  ];
};
/** Ponte no sentido do comprimento do módulo (v): desce por baixo dos trilhos. `u0` e `u1` são as caixas ligadas; `s` é o sentido. */
const ponteEmV = (id: string, no: No, u0: string, u1: string, s: '1' | '-1', extra: Partial<Corpo>): Corpo[] => {
  const d = '(P + folga)';
  const v = (e: string): string => (s === '1' ? `(${e})` : `(0 - (${e}))`);
  const z = `0 - ${QUEDA_CABO}`;
  return [
    cabo(`${id}Cabo`, 'Cabo solar entre módulos', '6', [no(u0, v('24'), '9'), no(u0, v('150'), z), no(u1, v(`${d} - 150`), z), no(u1, v(`${d} - 24`), '9')], CABO, extra),
  ];
};

/** Última coluna do percurso da série na fileira `l` (vai e volta em zigue-zague). */
const PAR = (l: string): string => `(${l} - 2 * floor((${l}) / 2) == 0)`;
/** Caixas de onde saem as duas pontas da série e a descida de cada uma até a borda de baixo. */
const PONTAS = {
  positivo: { x: `sobra + wm / 2 - ret * ${CX_U}`, s: `hm / 2 - (1 - ret) * ${CX_U}` },
  negativo: {
    x: `sobra + wm / 2 + (${PAR('linhas - 1')} ? (colunas - 1) * (wm + folga) : 0) + ret * (${PAR('linhas - 1')} ? ${CX_U} : 0 - ${CX_U}) + 60`,
    s: `hm / 2 + (linhas - 1) * (hm + folga) + (1 - ret) * ${CX_U}`,
  },
} as const;
export const SAIDA_CC = { positivo: noPlano(PONTAS.positivo.x, '40', `altSup - ${QUEDA_CABO}`), negativo: noPlano(PONTAS.negativo.x, '40', `altSup - ${QUEDA_CABO}`) };

const corposCabos = (): Corpo[] => {
  const q = `(linhas > 1 ? linhas - 1 : 1)`;
  const cVao = `(i - 1 - max(1, colunas - 1) * floor((i - 1) / max(1, colunas - 1)))`;
  const lVao = 'floor((i - 1) / max(1, colunas - 1))';
  const entreColunas = { repetir: '(colunas - 1) * linhas', ...FINO };
  const entreFileiras = { repetir: q, ...FINO };
  const volta = noModulo(`(${PAR('i - 1')} ? colunas - 1 : 0)`, '(i - 1)');
  const uVolta = `(${PAR('i - 1')} ? ${CX_U} : 0 - ${CX_U})`;
  const h = `altSup - ${QUEDA_CABO}`;
  return [
    ...ponteEmU('serie', noModulo(cVao, lVao), { ...entreColunas, quando: 'ret == 1' }),
    ...ponteEmV('serieP', noModulo(cVao, lVao), CX_U, `0 - ${CX_U}`, '-1', { ...entreColunas, quando: 'ret == 0' }),
    ...ponteEmV('sobe', volta, uVolta, uVolta, '1', { ...entreFileiras, quando: 'ret == 1 && linhas > 1' }),
    ...ponteEmU('sobeP', volta, { ...entreFileiras, quando: 'ret == 0 && linhas > 1' }),
    ...(['positivo', 'negativo'] as const).flatMap((p) => {
      const { x, s } = PONTAS[p];
      const nome = p === 'positivo' ? 'Saída CC: polo positivo' : 'Saída CC: polo negativo';
      return [
        cabo(`${p}Cabo`, nome, '6', [noPlano(x, s, 'altSup + 9'), noPlano(x, `${s} - 14`, h), noPlano(x, '95', h)], p === 'positivo' ? CABO_POSITIVO : CABO, MEDIO, '6'),
        corpoLivre(`${p}Mc4`, `${nome} (conector MC4)`, { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '17', segmentos: '16' }, comprimento: '56' }, noPlano(x, '40', h), PRETO, SUBINDO, MEDIO),
        corpoLivre(`${p}Mc4Porca`, `${nome} (porca do conector)`, { tipo: 'extrusao', perfil: SEXTAVADO('21'), comprimento: '18' }, noPlano(x, '78', h), PRETO, SUBINDO, FINO),
      ];
    }),
  ];
};

/** Perfil do trilho (u = subida, v = altura, topo em 0): canal dos grampos em cima e pescoço embaixo, onde as garras prendem. */
const PERFIL_TRILHO: Ponto2[] = ([
  [-7, -41.8], [7, -41.8], [10.75, -38], [10.75, -36], [7.8, -34], [7.8, -30], [10.75, -26], [10.75, 0], [7.5, 0], [7.5, -1.6], [9.2, -1.6], [9.2, -8.5],
  [-9.2, -8.5], [-9.2, -1.6], [-7.5, -1.6], [-7.5, 0], [-10.75, 0], [-10.75, -26], [-7.8, -30], [-7.8, -34], [-10.75, -36], [-10.75, -38],
] as const).map(([u, v]): Ponto2 => [String(u), String(v)]);
/** Garra que abraça o pé do trilho e desce até o suporte; `k` é o lado (v a partir da face de baixo do trilho). */
const garra = (k: 1 | -1): Perfil => {
  const pts = ([[2.2, -50], [5, -50], [5, -3.4], [15, -3.4], [15, 9.4], [8.6, 9.4], [8.6, 6.4], [11.8, 6.4], [11.8, -0.4], [2.2, -0.4]] as const).map(([u, v]): Ponto2 => [String(k * u), String(v)]);
  return { tipo: 'poligono', pontos: k === 1 ? pts : pts.reverse() };
};
const sextavado = (d: number, comprimento: string): FormaCorpo => ({ tipo: 'extrusao', perfil: SEXTAVADO(String(d)), comprimento });
/** Grampo intermediário (u = largura, v = altura sobre a moldura): chapa com duas abas e dois guias no vão. */
const PERFIL_MEIO: Perfil = {
  tipo: 'poligono',
  pontos: [
    ['folga / 2 + 11', '0.2'], ['folga / 2 + 11', '2.2'], ['folga / 2 + 4', '3.2'], ['0 - folga / 2 - 4', '3.2'], ['0 - folga / 2 - 11', '2.2'], ['0 - folga / 2 - 11', '0.2'],
    ['1.5 - folga / 2', '0.2'], ['1.5 - folga / 2', '-5'], ['3.5 - folga / 2', '-5'], ['3.5 - folga / 2', '0.4'],
    ['folga / 2 - 3.5', '0.4'], ['folga / 2 - 3.5', '-5'], ['folga / 2 - 1.5', '-5'], ['folga / 2 - 1.5', '0.2'],
  ],
};
/** Grampo final em Z: aba sobre a moldura, parede do lado de fora e pé no trilho. `k` é o lado. */
const perfilFim = (k: 1 | -1): Perfil => {
  const pts = ([['-8', '0.2'], ['21', '0.2'], ['21', '0 - A * 0.55'], ['24', '0 - A * 0.65'], ['24', '0 - A'], ['26.4', '0 - A'], ['26.4', '0 - A * 0.62'], ['23.4', '0 - A * 0.52'], ['23.4', '3'], ['-8', '3']] as const)
    .map(([u, v]): Ponto2 => [k === 1 ? u : `0 - (${u})`, v]);
  return { tipo: 'poligono', pontos: k === 1 ? pts : pts.reverse() };
};

const corposTrilhos = (): Corpo[] => TRILHOS.flatMap(([k, s]) => {
  const naFileira = (l: string): string => `${s} + ${l} * (hm + folga)`;
  const n = 'max(1, colunas - 1)';
  const l = `floor((i - 1) / ${n})`;
  const xMeio = `sobra + (i - ${n} * ${l}) * (wm + folga) - folga / 2`;
  const meio = { repetir: '(colunas - 1) * linhas', ...MEDIO };
  const topo = 'altSup + A';
  return [
    corpoLivre(`trilho${k}`, 'Trilho de alumínio', { tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: PERFIL_TRILHO }, comprimento: 'larguraTotal' }, noPlano('0', naFileira('(i - 1)'), 'altSup'), ALU, AO_LONGO_DE_X, { repetir: 'linhas' }),
    corpoLivre(`grampoMeio${k}`, 'Grampo intermediário', { tipo: 'extrusao', perfil: PERFIL_MEIO, comprimento: '50' }, noPlano(xMeio, `${naFileira(l)} - 25`, topo), ALU, SUBINDO, meio),
    corpoLivre(`grampoMeioHaste${k}`, 'Grampo intermediário: parafuso martelo M6', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '6', segmentos: '8' }, comprimento: 'A + 16' }, noPlano(xMeio, naFileira(l), 'altSup - 6'), GALV, PERPENDICULAR, { ...meio, ...FINO }),
    corpoLivre(`grampoMeioPorca${k}`, 'Grampo intermediário: porca', sextavado(12, '5.5'), noPlano(xMeio, naFileira(l), `${topo} + 3.3`), GALV, PERPENDICULAR, { ...meio, ...FINO }),
    ...([['E', 1, 'sobra'], ['D', -1, 'larguraTotal - sobra']] as const).flatMap(([lado, sg, x]) => {
      const q = { ...MEDIO, repetir: 'linhas' };
      const sf = naFileira('(i - 1)');
      const eixo = sg === 1 ? `${x} - 11` : `${x} + 11`;
      return [
        corpoLivre(`grampoFim${lado}${k}`, 'Grampo final', { tipo: 'extrusao', perfil: perfilFim(sg), comprimento: '50' }, noPlano(x, `${sf} - 25`, topo), ALU, SUBINDO, q),
        corpoLivre(`grampoFimHaste${lado}${k}`, 'Grampo final: parafuso martelo M6', { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '6', segmentos: '8' }, comprimento: 'A + 16' }, noPlano(eixo, sf, 'altSup - 6'), GALV, PERPENDICULAR, { ...q, ...FINO }),
        corpoLivre(`grampoFimPorca${lado}${k}`, 'Grampo final: porca', sextavado(12, '5.5'), noPlano(eixo, sf, `${topo} + 3.1`), GALV, PERPENDICULAR, { ...q, ...FINO }),
      ];
    }),
  ];
});

const X_APOIO = (i: string): string => `sobra + 180 + (${i}) * (larguraTotal - 2 * sobra - 360) / (apoios - 1)`;

/**
 * Gancho para telha cerâmica: as garras prendem o trilho na chapa em Z, que desce até a telha de baixo e sobe a água para entrar
 * sob a telha de cima. A base parafusada no caibro fica escondida debaixo da telha e não é desenhada. CONFERIR: largura (40) e espessura (4) da chapa, tiradas do desenho.
 */
const corposGanchos = (): Corpo[] => TRILHOS.flatMap(([k, s]) => {
  const l = 'floor((i - 1) / apoios)';
  const x = X_APOIO(`i - 1 - apoios * ${l}`);
  const sr = (d: string): string => `${s} + ${l} * (hm + folga) ${d}`;
  const q = { repetir: 'linhas * apoios', quando: 'montagem == "telhado"' };
  const pe = `altSup - ${TR}`;
  return [
    corpoLivre(`gancho${k}`, 'Gancho para telha: chapa em Z', {
      tipo: 'varredura', perfil: ret('40', '4'),
      caminho: { pontos: [noPlano(x, sr('+ 112'), '4'), noPlano(x, sr(''), '4'), noPlano(x, sr(''), `${pe} - 6`)], raios: ['10'], segmentosPorCurva: '5' },
    }, ['0', '0', '0'], GALV, undefined, q),
    ...([['A', 1], ['B', -1]] as const).map(([lado, sg]) => corpoLivre(`garra${lado}${k}`, 'Gancho: garra do trilho', { tipo: 'extrusao', perfil: garra(sg), comprimento: '44' }, noPlano(`${x} - 22`, sr(''), pe), ALU, AO_LONGO_DE_X, { ...q, ...MEDIO })),
    corpoLivre(`garraParafuso${k}`, 'Gancho: parafuso M8 das garras', sextavado(15, '26'), noPlano(x, sr('- 13'), `${pe} - 30`), GALV, SUBINDO, { ...q, ...FINO }),
  ];
});

const LAJE = 'montagem == "laje"';
/** Ao longo de +Y (u = x, v = z). */
const PARA_TRAS: Ponto3 = ['0 - 90', '0', '0'];
/** Triângulos sobre laje: barra inclinada sob os trilhos, barra de piso, montantes e uma escora. CONFERIR: seções (40 × 40 × 2,5) e chumbadores. */
const corposTriangulos = (): Corpo[] => {
  const x = X_APOIO('i - 1');
  const q = { repetir: 'apoios', quando: LAJE };
  const hb = `(altSup - ${TR} - ${BARRA / 2})`;
  const tubo: Perfil = { tipo: 'retanguloOco', largura: '40', altura: '40', espessura: '2.5' };
  const y = (s: string): string => `(${s}) * cos(incl) - ${hb} * sin(incl)`;
  const z = (s: string): string => `(${s}) * sin(incl) + ${hb} * cos(incl)`;
  const sF = '110';
  const sT = '(subida - 160)';
  const sM = '(subida * 0.52)';
  const pe = (id: string, nome: string, s: string, quando = LAJE): Corpo[] => [
    corpoLivre(id, nome, { tipo: 'extrusao', perfil: ret('5', '40'), comprimento: `max(8, ${z(s)} - 6)` }, [`${x} - 23`, y(s), 'hInst + 12'], ALU, undefined, { ...q, quando }),
    corpoLivre(`${id}P`, 'Parafuso do triângulo', { tipo: 'extrusao', perfil: SEXTAVADO('15'), comprimento: '6' }, [`${x} - 25`, y(s), `hInst + ${z(s)}`], GALV, ['0', '0 - 90', '0'], { ...q, quando, ...FINO }),
  ];
  return [
    corpoLivre('banzo', 'Triângulo: barra inclinada', { tipo: 'extrusao', perfil: tubo, comprimento: 'subida - 80' }, noPlano(x, '40', hb), ALU, SUBINDO, q),
    corpoLivre('soleira', 'Triângulo: barra de piso', { tipo: 'extrusao', perfil: tubo, comprimento: `${y(sT)} - ${y(sF)} + 120` }, [x, `${y(sF)} - 60`, 'hInst + 28'], ALU, PARA_TRAS, q),
    ...pe('peFrente', 'Triângulo: montante da frente', sF),
    ...pe('peTras', 'Triângulo: montante de trás', sT),
    ...pe('peMeio', 'Triângulo: montante do meio', sM, `${LAJE} && linhas * hm > 1500`),
    corpoLivre('escora', 'Triângulo: escora', {
      tipo: 'varredura', perfil: ret('5', '30'), caminho: { pontos: [[`${x} + 23`, `${y(sM)}`, 'hInst + 30'], [`${x} + 23`, y(sT), `hInst + ${z(sT)}`]] },
    }, ['0', '0', '0'], ALU, undefined, q),
    ...([['F', `${y(sF)}`], ['T', `${y(sT)}`]] as const).flatMap(([k, yy]) => [
      corpoLivre(`sapata${k}`, 'Sapata de borracha', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '110', altura: '110', raioCanto: '4' }, comprimento: '8' }, [x, yy, 'hInst'], PRETO, undefined, q),
      corpoLivre(`cantoneira${k}`, 'Cantoneira chumbada na laje', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '100', altura: '50', raioCanto: '2' }, comprimento: '4' }, [x, yy, 'hInst + 8'], ALU, undefined, { ...q, ...MEDIO }),
      corpoLivre(`chumbador${k}`, 'Chumbador', sextavado(16, '11'), [`${x} + 36`, yy, 'hInst + 12'], GALV, undefined, { ...q, ...FINO }),
    ]),
  ];
};

/** Grampo de aterramento na ponta do trilho de baixo; o cabo verde e amarelo atravessa o trilho e desce a água. */
export const SAIDA_TERRA = noPlano('9', 'hm * 0.193 - 110', 'altSup + 6');
const corposTerra = (): Corpo[] => [
  corpoLivre('terraGrampo', 'Grampo de aterramento', { tipo: 'extrusao', perfil: ret('30', '33'), comprimento: '11' }, noPlano('17', 'hm * 0.193', 'altSup + 0.3'), GALV, PERPENDICULAR, MEDIO),
  corpoLivre('terraPorca', 'Grampo de aterramento: porca', sextavado(12, '8'), noPlano('18', 'hm * 0.193', 'altSup + 11'), GALV, PERPENDICULAR, FINO),
  corpoLivre('terraCabo', 'Cabo de aterramento', { tipo: 'extrusao', perfil: fio('7'), comprimento: '140' }, SAIDA_TERRA, TERRA, SUBINDO, MEDIO),
  corpoLivre('tampaTrilho', 'Tampa da ponta do trilho', { tipo: 'extrusao', perfil: ret('20', '30'), comprimento: '1.5' }, noPlano('larguraTotal - 1.5', 'hm * 0.193 + (i - 1) * (hm + folga)', 'altSup - 24'), CINZA, AO_LONGO_DE_X, { ...FINO, repetir: 'linhas' }),
];

export const corposPlacaFotovoltaica = (): Corpo[] => [...corposModulo(), ...corposCabos(), ...corposTrilhos(), ...corposGanchos(), ...corposTriangulos(), ...corposTerra()];
