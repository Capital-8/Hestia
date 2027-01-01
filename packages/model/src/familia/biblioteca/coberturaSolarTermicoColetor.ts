import type { Corpo, FormaCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { AO_LONGO_DE_X, PERPENDICULAR, SUBINDO, noPlano } from './coberturaApoio.ts';
import { FINO, GRAFITE, MEDIO, PRETO, corpoLivre } from './eletroFormas.ts';
import { linha, simboloPlantaMovel } from './moveisSimbolos.ts';

/*
 * Coletor solar de placa plana, montado como na fábrica: caixa de perfil de alumínio, chapa de fundo, manta isolante, grade de
 * cobre (duas flautas horizontais e os tubos de subida), aletas pretas por cima dos tubos, vidro e aba de arremate. Na bateria os
 * coletores ficam lado a lado, com luva de união entre as flautas; a água fria entra embaixo de um lado e a quente sai em cima do
 * lado oposto, e as outras duas pontas levam tampão. Alturas `h` contadas da telha (ou da laje): gancho ou triângulo, trilho, caixa.
 */

const ALUMINIO = 'comp_aluminio';
const COBRE = 'comp_cobre';
const INOX_FIX = 'comp_aco_galv';

/** Ponta da flauta para fora da caixa (largura de catálogo com as pontas: 1073 para uma caixa de 1000). */
const PONTA = 36.5;
/** Passo entre coletores (ponta com ponta) e largura da bateria de ponta a ponta. */
const PASSO = '(L + 73)';
export const LARGURA_BATERIA = '(qtd * (L + 73))';
/** Trilho de apoio: fundo em `H_TRILHO`, topo em 90; a caixa do coletor encosta nele. */
const H_TRILHO = 54;
const H_CAIXA = 90.3;
const H_TOPO = `(${H_CAIXA} + A)`;
/** Eixo das flautas: 21 mm da borda (distância entre flautas = P - 42, de catálogo) e no meio da espessura. */
const S_FLAUTA = '21';
const H_FLAUTA = `(${H_CAIXA} + A / 2)`;
/** Diâmetro dos tubos de subida. CONFERIR: 3/8", usual; o manual só dá o da flauta (22 mm). */
const D_SUBIDA = 9.52;
/** Trilhos de baixo e de cima, em fração do comprimento. CONFERIR com o kit de fixação. */
const S_TRILHO = '(P * (i == 1 ? 0.2 : 0.8))';

const DIREITA = 'entrada == "direita"';
/** Pontas ligadas à rede: a fria embaixo e a quente em cima, em lados opostos. */
export const PONTA_FRIA: Ponto3 = noPlano(`(${DIREITA} ? ${LARGURA_BATERIA} : 0)`, S_FLAUTA, H_FLAUTA);
export const PONTA_QUENTE: Ponto3 = noPlano(`(${DIREITA} ? 0 : ${LARGURA_BATERIA})`, `P - ${S_FLAUTA}`, H_FLAUTA);

const poligono = (pontos: ReadonlyArray<readonly [string | number, string | number]>): Perfil => ({ tipo: 'poligono', pontos: pontos.map(([u, v]): Ponto2 => [String(u), String(v)]) });
const extrusao = (perfil: Perfil, comprimento: string, arredondarArestas?: string): FormaCorpo => ({ tipo: 'extrusao', perfil, comprimento, ...(arredondarArestas ? { arredondarArestas } : {}) });
const circulo = (diametro: string | number, segmentos: number): Perfil => ({ tipo: 'circulo', diametro: String(diametro), segmentos: String(segmentos) });
const anel = (externo: string | number, interno: string | number, segmentos: number): Perfil => ({ tipo: 'anel', diametroExterno: String(externo), diametroInterno: String(interno), segmentos: String(segmentos) });
const sextavado = (d: number): Perfil => poligono([[d / 2, 0], [d / 4, d * 0.433], [-d / 4, d * 0.433], [-d / 2, 0], [-d / 4, -d * 0.433], [d / 4, -d * 0.433]]);

/** Índices de uma repetição em grupos de `n`: grupo (0, 1, 2...) e posição dentro dele. */
const grupo = (n: number | string): string => `floor((i - 1) / ${n})`;
const resto = (n: number | string): string => `(i - 1 - ${n} * floor((i - 1) / ${n}))`;
const xCaixa = (coletor: string): string => `${PONTA} + (${coletor}) * ${PASSO}`;

/** Chapa ou moldura no plano do coletor, uma por unidade da bateria. */
const camada = (id: string, nome: string, perfil: Perfil, h: string, esp: string, material: string, extra: Partial<Corpo> = {}): Corpo =>
  corpoLivre(id, nome, extrusao(perfil, esp), noPlano(`${xCaixa('i - 1')} + L / 2`, 'P / 2', h), material, PERPENDICULAR, { ...extra, repetir: 'qtd' });
const folha = (recuo: number): Perfil => ({ tipo: 'retangulo', largura: `L - ${2 * recuo}`, altura: `P - ${2 * recuo}` });
const quadro = (recuo: number, espessura: number, raioCanto?: string): Perfil => ({ tipo: 'retanguloOco', largura: `L - ${2 * recuo}`, altura: `P - ${2 * recuo}`, espessura: String(espessura), ...(raioCanto ? { raioCanto } : {}) });

const corposCaixa = (): Corpo[] => [
  camada('caixa', 'Caixa de perfil de alumínio', quadro(0, 2, '3'), String(H_CAIXA), 'A - 2', ALUMINIO),
  camada('aba', 'Aba de arremate do vidro', quadro(0, 11, '3'), `${H_TOPO} - 2`, '2', ALUMINIO),
  camada('vedacao', 'Borracha de vedação do vidro', quadro(10.6, 7), `${H_TOPO} - 3.4`, '2.2', PRETO, MEDIO),
  camada('fundo', 'Chapa de fundo', folha(2.3), String(H_CAIXA + 0.3), '0.8', ALUMINIO),
  camada('isolante', 'Manta isolante', folha(3), String(H_CAIXA + 1.5), '12', GRAFITE, MEDIO),
  camada('vidro', 'Vidro temperado', folha(3), `${H_TOPO} - 6.8`, '3.2', 'comp_vidro_fume'),
];

/** Aleta: chapa fina com a meia-cana que abraça o tubo; o tubo só aparece nas pontas, onde entra na flauta. */
const ALETA: Perfil = (() => {
  const w = '(L - 28) / nTubos / 2 - 1.5';
  const r = D_SUBIDA / 2 + 2;
  const arco = [0, 30, 60, 90, 120, 150, 180].map((a): readonly [string, string] => [(r * Math.cos((a * Math.PI) / 180)).toFixed(2), (r * Math.sin((a * Math.PI) / 180) + 0.4).toFixed(2)]); // units-ok: contorno fixo em mm
  return poligono([[`0 - (${w})`, '-0.8'], [w, '-0.8'], [w, '0.4'], [r + 3, '0.4'], ...arco, [-r - 3, '0.4'], [`0 - (${w})`, '0.4']]);
})();

const corposGrade = (): Corpo[] => {
  const x = `${xCaixa(grupo('nTubos'))} + 14 + (${resto('nTubos')} + 0.5) * (L - 28) / nTubos`;
  const flauta = (id: string, nome: string, s: string, inicio: string): Corpo =>
    corpoLivre(id, nome, extrusao(anel(22, 20.4, 24), `${LARGURA_BATERIA} - 1.5`), noPlano(inicio, s, H_FLAUTA), COBRE, AO_LONGO_DE_X);
  return [
    flauta('flautaBaixo', 'Flauta de baixo (tubo coletor)', S_FLAUTA, `(${DIREITA} ? 1.5 : 0)`),
    flauta('flautaCima', 'Flauta de cima (tubo coletor)', `P - ${S_FLAUTA}`, `(${DIREITA} ? 0 : 1.5)`),
    corpoLivre('subida', 'Tubo de subida da grade', extrusao(circulo(D_SUBIDA, 14), 'P - 42'), noPlano(x, S_FLAUTA, H_FLAUTA), COBRE, SUBINDO, { repetir: 'qtd * nTubos' }),
    corpoLivre('aleta', 'Aleta absorvedora', extrusao(ALETA, 'P - 104'), noPlano(x, '52', H_FLAUTA), PRETO, SUBINDO, { repetir: 'qtd * nTubos' }),
  ];
};

/** Passa-muro de borracha, luvas de união entre coletores e tampões das duas pontas sem uso. */
const corposLigacao = (): Corpo[] => {
  const sAlternado = (k: string): string => `(${k} == 0 ? ${S_FLAUTA} : P - ${S_FLAUTA})`;
  const k = resto(4);
  const tampao = (id: string, nome: string, s: string, x: string): Corpo =>
    corpoLivre(id, nome, extrusao(circulo(25.4, 24), '20', '2'), noPlano(x, s, H_FLAUTA), COBRE, AO_LONGO_DE_X);
  const noVao = (id: string, nome: string, perfil: Perfil, comp: number, aresta: string, material: string): Corpo =>
    corpoLivre(id, nome, extrusao(perfil, String(comp), aresta), noPlano(`(${grupo(2)} + 1) * ${PASSO} - ${comp / 2}`, sAlternado(resto(2)), H_FLAUTA), material, AO_LONGO_DE_X, { repetir: '2 * (qtd - 1)', quando: 'qtd > 1' });
  return [
    corpoLivre('passaMuro', 'Passa-muro de borracha', extrusao(anel(33, 22.3, 24), '6', '1.2'),
      noPlano(`${xCaixa(grupo(4))} + (${k} < 2 ? -4 : L - 2)`, `(${k} == 0 || ${k} == 2 ? ${S_FLAUTA} : P - ${S_FLAUTA})`, H_FLAUTA), PRETO, AO_LONGO_DE_X, { ...MEDIO, repetir: '4 * qtd' }),
    noVao('uniao', 'Luva de união: corpo', circulo(25.4, 24), 52, '1.5', COBRE),
    noVao('uniaoPorca', 'Luva de união: porca', sextavado(38), 20, '1.6', 'comp_latao'),
    tampao('tampaoBaixo', 'Tampão da flauta de baixo', S_FLAUTA, `(${DIREITA} ? 0 : ${LARGURA_BATERIA} - 20)`),
    tampao('tampaoCima', 'Tampão da flauta de cima', `P - ${S_FLAUTA}`, `(${DIREITA} ? ${LARGURA_BATERIA} - 20 : 0)`),
  ];
};

/** Dois trilhos de alumínio de lado a lado, cantoneiras que prendem a caixa pela lateral e travas contra o escorregamento. */
const corposTrilho = (): Corpo[] => {
  const trilho = poligono([[-20, 0], [20, 0], [20, 36], [7, 36], [7, 33], [17, 33], [17, 3], [-17, 3], [-17, 33], [-7, 33], [-7, 36], [-20, 36]]);
  const s = `(P * (${resto(2)} == 0 ? 0.2 : 0.8))`;
  const cantoneira = (id: string, nome: string, lado: 1 | -1): Corpo => {
    // No quadro de SUBINDO o eixo u aponta para -X.
    const pts = ([[0.3, 0], [25, 0], [25, 3], [3.3, 3], [3.3, 28], [0.3, 28]] as const).map(([u, v]) => [u * -lado, v] as const);
    return corpoLivre(id, nome, extrusao(poligono(lado === 1 ? [...pts].reverse() : pts), '36'), noPlano(`${xCaixa(grupo(2))} + ${lado === 1 ? 'L' : '0'}`, `${s} - 18`, '90.1'), ALUMINIO, SUBINDO, { ...MEDIO, repetir: '2 * qtd' });
  };
  return [
    corpoLivre('trilho', 'Trilho de alumínio', extrusao(trilho, `${LARGURA_BATERIA} - 20`), noPlano('10', S_TRILHO, String(H_TRILHO)), ALUMINIO, AO_LONGO_DE_X, { repetir: '2' }),
    cantoneira('cantoneiraE', 'Cantoneira de fixação (lado esquerdo)', -1),
    cantoneira('cantoneiraD', 'Cantoneira de fixação (lado direito)', 1),
    corpoLivre('parafusoCantoneira', 'Parafuso da cantoneira', extrusao(sextavado(13), '6', '0.8'),
      noPlano(`${xCaixa(grupo(4))} + (${resto(4)} < 2 ? -14 : L + 14)`, `P * (${resto(4)} == 0 || ${resto(4)} == 2 ? 0.2 : 0.8)`, '93.1'), INOX_FIX, PERPENDICULAR, { ...FINO, repetir: '4 * qtd' }),
    corpoLivre('trava', 'Trava contra escorregamento', extrusao(poligono([['P * 0.2 - 20.3', 84], ['P * 0.2 - 20.3', 87], [-0.6, 87], [-0.6, `${H_CAIXA + 16}`], [-3.6, `${H_CAIXA + 16}`], [-3.6, 84]]), '36'),
      noPlano(`${xCaixa(grupo(2))} + L * (${resto(2)} == 0 ? 0.25 : 0.75) - 18`, '0', '0'), ALUMINIO, AO_LONGO_DE_X, { ...MEDIO, repetir: '2 * qtd' }),
  ];
};

/** Apoios ao longo da bateria: um perto de cada ponta e um em cada vão entre coletores. */
const xApoio = (k: string): string => `((${k}) == 0 ? ${PONTA} + L * 0.1 : ((${k}) == qtd ? ${LARGURA_BATERIA} - ${PONTA} - L * 0.1 : (${k}) * ${PASSO}))`;

/** Telhado: gancho de chapa dobrada que sai de baixo da telha e sobe até o trilho. */
const corposTelhado = (): Corpo[] => {
  const tel = { quando: 'montagem == "telhado"', repetir: '2 * (qtd + 1)' };
  const x = xApoio(grupo(2));
  const s = `P * (${resto(2)} == 0 ? 0.2 : 0.8)`;
  return [
    corpoLivre('gancho', 'Gancho de telhado', extrusao(poligono([[-26.3, 1], [150, 1], [150, 6], [-20.3, 6], [-20.3, 84], [-26.3, 84]]), '36'), noPlano(`${x} - 18`, s, '0'), INOX_FIX, AO_LONGO_DE_X, tel),
    corpoLivre('ganchoParafuso', 'Parafuso do gancho no trilho', extrusao(sextavado(16), '8', '1'), noPlano(x, `${s} - 34.3`, '70'), INOX_FIX, SUBINDO, { ...FINO, ...tel }),
  ];
};

/** Laje: triângulo por apoio, com barra inclinada, base chumbada e perna telescópica (regula o ângulo). */
const corposLaje = (): Corpo[] => {
  const laje = { quando: 'montagem == "laje"', repetir: 'qtd + 1' };
  const x = xApoio('i - 1');
  const yPerna = '(P * 0.8 * cos(incl) - 33 * sin(incl))';
  const zPerna = '(P * 0.8 * sin(incl) + 33 * cos(incl))';
  const PELO_PISO: Ponto3 = ['90', '0', '180'];
  const tubo = (lado: number): Perfil => ({ tipo: 'retanguloOco', largura: String(lado), altura: String(lado), espessura: '2', raioCanto: '2' });
  const k = resto(4);
  const daPonta: Ponto3 = noPlano('0', '40', '33');
  return [
    corpoLivre('barraInclinada', 'Suporte de laje: barra inclinada', extrusao(tubo(41), 'P * 0.8 + 90'), noPlano(x, '4', '33.3'), ALUMINIO, SUBINDO, laje),
    corpoLivre('baseSuporte', 'Suporte de laje: base em cantoneira', extrusao(poligono([[-21.2, 0], [-21.2, 46], [-25.2, 46], [-25.2, 4], [-70, 4], [-70, 0]]), `${yPerna} + 70`), [x, '-30', 'hInst'], ALUMINIO, PELO_PISO, laje),
    corpoLivre('pernaBaixo', 'Suporte de laje: perna (tubo de fora)', extrusao(tubo(36), `${zPerna} * 0.55`), [x, yPerna, 'hInst + 1'], ALUMINIO, undefined, laje),
    corpoLivre('pernaCima', 'Suporte de laje: perna (tubo de dentro)', extrusao(tubo(31), `${zPerna} * 0.6`), [x, yPerna, `hInst + ${zPerna} * 0.4`], ALUMINIO, undefined, laje),
    corpoLivre('parafusoSuporte', 'Suporte de laje: parafuso das juntas', extrusao(sextavado(15), `${k} == 3 ? 46 : 56`, '1'), [
      `${xApoio(grupo(4))} - (${k} == 3 ? 23 : 26)`,
      `${k} == 0 ? ${daPonta[1]} : ${yPerna}`,
      `${k} == 0 ? ${daPonta[2]} : (hInst + (${k} == 1 ? 26 : ${zPerna} * (${k} == 2 ? 1 : 0.5)))`,
    ], INOX_FIX, ['90', '0', '90'], { ...FINO, ...laje, repetir: '4 * (qtd + 1)' }),
    corpoLivre('chumbador', 'Suporte de laje: chumbador', extrusao(sextavado(17), '9', '1'), [`${xApoio(grupo(2))} + 48`, `${resto(2)} == 0 ? 30 : ${yPerna} - 30`, 'hInst + 4'], INOX_FIX, undefined, { ...FINO, ...laje, repetir: '2 * (qtd + 1)' }),
  ];
};

export const corposColetorSolar = (): Corpo[] => [...corposCaixa(), ...corposGrade(), ...corposLigacao(), ...corposTrilho(), ...corposTelhado(), ...corposLaje()];

/** Planta (projeção da placa inclinada): contorno de cada coletor, tubos de subida e as flautas saindo dos dois lados. */
export const simbolosColetorSolar = (): Simbolo2D[] => [1, 2, 3, 4, 5].map((n): Simbolo2D => {
  const y = (s: string, h: string): string => `(${s}) * cos(incl) - ${h} * sin(incl)`;
  const [y0, y1] = [y('0', H_TOPO), y('P', H_TOPO)];
  const [f0, f1] = [y(S_FLAUTA, H_FLAUTA), y(`P - ${S_FLAUTA}`, H_FLAUTA)];
  const total = `${n} * ${PASSO}`;
  const retangulo = (x0: string, x1: string): Ponto2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const coletor = (k: number): Primitivo2D[] => {
    const x0 = xCaixa(String(k));
    return [
      { tipo: 'polilinha', pontos: retangulo(x0, `${x0} + L`), fechada: true },
      ...Array.from({ length: 7 }, (_, j) => linha(`${x0} + L * ${j + 1} / 8`, f0, `${x0} + L * ${j + 1} / 8`, f1)),
    ];
  };
  const base = simboloPlantaMovel(retangulo(String(PONTA), `${total} - ${PONTA}`), [
    ...Array.from({ length: n }, (_, k) => coletor(k)).flat(),
    linha('0', f0, total, f0),
    linha('0', f1, total, f1),
  ], `qtd == ${n}`);
  return { ...base, id: `planta${n}`, nome: `Planta (${n})` };
});
