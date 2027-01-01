import type { Corpo, Laco, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import { ACO, chapaDeLado, curvo, DE_LADO, em, emVolta, EIXO_T, MC, naTraseira, oitavado, peca, PRETO, PRETO_BRILHO, transversal, tubo, X, ZERO, type YZ } from './bicicletaApoio.ts';

/*
 * Transmissão, toda à direita de quem pedala: coroa dentada única, pedivelas a 180°, pedais, cassete de 7 pinhões, câmbio traseiro
 * com duas roldanas e a corrente, um laço fechado que segue o caminho real: sai por cima da coroa, abraça o pinhão por trás,
 * passa pela FRENTE da roldana de cima, por TRÁS da de baixo e volta por baixo até a coroa. A linha da corrente fica a 47 mm.
 */

const LINHA = -47;
const R1: YZ = ['yR1', 'zR1'];
const R2: YZ = ['yR2', 'zR2'];
const r2 = (v: number): number => Math.round(v * 1e4) / 1e4 + 0;
const seno = (g: number): number => Math.sin((g * Math.PI) / 180);
const cosseno = (g: number): number => Math.cos((g * Math.PI) / 180);

type Dente = ReadonlyArray<readonly [number, 'f' | 'p']>;
const DENTE: Dente = [[-0.28, 'f'], [-0.1, 'p'], [0.1, 'p'], [0.28, 'f']];
/** Dente com um ponto só no fundo, para os pinhões. */
const DENTE_LEVE: Dente = [[-0.15, 'p'], [0.15, 'p'], [0.5, 'f']];
/** Contorno dentado de `n` dentes em fração do raio primitivo `raio` (ponta 4,5 mm e fundo 4 mm a partir dele). */
const dentado = (n: number, raio: string, ponta = '4', fundo = '3.6', leve = false): Ponto2[] => Array.from({ length: n }, (_, k) => k).flatMap((k) => (leve ? DENTE_LEVE : DENTE).map(([d, t]): Ponto2 => {
  const a = ((k + d) * 360) / n;
  if (Number.isFinite(Number(raio))) {
    const fixo = Number(raio) + (t === 'p' ? Number(ponta) : -Number(fundo));
    return [String(r2(fixo * cosseno(a))), String(r2(fixo * seno(a)))];
  }
  const r = t === 'p' ? `(${raio} + ${ponta})` : `(${raio} - ${fundo})`;
  return [`${r} * ${r2(cosseno(a))}`, `${r} * ${r2(seno(a))}`];
}));
const livre = (pontos: Ponto2[]): Laco => ({ tipo: 'pontos', curva: false, pontos });

/** Pinhão do cassete (`z` dentes) com as janelas que aliviam o peso no maior. */
const pinhao = (k: number, z: number): Corpo => {
  const r = 6.35 / Math.sin(Math.PI / z);
  const janelas: Laco[] = z < 30 ? [] : Array.from({ length: 6 }, (_, i) => ({ tipo: 'circulo', centro: [String(r2(r * 0.68 * cosseno(i * 60 + 9 * k))), String(r2(r * 0.68 * seno(i * 60 + 9 * k)))], diametro: String(r2(r * 0.4)), segmentos: '12' }));
  return peca(`pinhao${k}`, `Cassete: pinhão de ${z} dentes`, { tipo: 'extrusao', perfil: { tipo: 'contorno', externo: livre(dentado(z, String(r2(r)), '2.6', '3.2', true)), furos: janelas }, comprimento: '2' }, em(LINHA - 15 + 5 * k - 1, EIXO_T), 'comp_aco_galv', DE_LADO);
};

/** Trecho de arco da corrente em volta de uma engrenagem, de `a` até `b` graus (fórmulas). */
const arco = (c: YZ, r: string, a: string, b: string, n: number): Ponto3[] => Array.from({ length: n + 1 }, (_, k) => em(LINHA, emVolta(c, r, `${a} + (${b} - (${a})) * ${r2(k / n)}`)));

const caminho: Ponto3[] = [
  ...arco(MC, 'rC', 'angInf', 'angSup', 14),
  ...arco(EIXO_T, 'rK', 'angSup', 'angK', 9),
  ...arco(R1, '20', 'angK + 180', 'angR', 5),
  ...arco(R2, '20', 'angR - 180', 'angInf - 360', 8),
];

/** Elo de fora (as duas talas do elo): cápsula de 21 mm deitada no ângulo dado, repetida a cada dois passos. */
const elos = (id: string, de: YZ, ate: YZ): Corpo => {
  const d = `sqrt((${ate[0]} - (${de[0]})) * (${ate[0]} - (${de[0]})) + (${ate[1]} - (${de[1]})) * (${ate[1]} - (${de[1]})))`;
  const t = '(i - 0.5) / n';
  return peca(id, 'Corrente: talas dos elos', {
    tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '7.4', altura: '8.6', raioCanto: '0' },
    caminho: { pontos: [[X(LINHA), `${de[0]} + (${ate[0]} - (${de[0]})) * (${t} - 0.3 / n)`, `${de[1]} + (${ate[1]} - (${de[1]})) * (${t} - 0.3 / n)`], [X(LINHA), `${de[0]} + (${ate[0]} - (${de[0]})) * (${t} + 0.3 / n)`, `${de[1]} + (${ate[1]} - (${de[1]})) * (${t} + 0.3 / n)`]] },
  }, ZERO, ACO, undefined, { repetir: `floor(${d} / 25.4)`, detalhe3d: ['fino'] });
};

/** Inclinação dos pedivelas em relação à horizontal (o direito aponta para a frente, pouco abaixo). */
const GIRO = 184;
/** Ponto a `k` do comprimento do pedivela e `o` mm de lado, com o lado direito em 184° e o esquerdo em 4°. */
const noPedivela = (k: number, o: number, giro: number): Ponto2 => [
  `pedivela * ${r2(k * cosseno(giro))} + ${r2(-o * seno(giro))}`, `pedivela * ${r2(k * seno(giro))} + ${r2(o * cosseno(giro))}`,
];
/** Braço visto de lado: olhal grande no eixo, estreita no meio e termina no olhal do pedal. */
const contornoBraco = (giro: number): Ponto2[] => {
  const olhal = (k: number, r: number, de: number, ate: number): Ponto2[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const a = de + ((ate - de) * i) / 7;
    const [y, z] = noPedivela(k, 0, giro);
    return [`${y} + ${r2(r * cosseno(a + giro))}`, `${z} + ${r2(r * seno(a + giro))}`];
  });
  return [...olhal(0, 18, 50, 310), noPedivela(0.3, -11.5, giro), noPedivela(0.7, -10.5, giro), ...olhal(1, 14, -130, 130), noPedivela(0.7, 10.5, giro), noPedivela(0.3, 11.5, giro)];
};

function ladoPedal(lado: 'D' | 'E'): Corpo[] {
  const dir = lado === 'D';
  const giro = dir ? GIRO : GIRO - 180;
  const s = dir ? -1 : 1;
  const nome = dir ? 'direito' : 'esquerdo';
  const [y, z] = noPedivela(1, 0, giro);
  const P: YZ = [`yMC + ${y}`, `zMC + ${z}`];
  const x0 = (de: number, ate: number): number => (dir ? -ate : de);
  return [
    peca(`pedivela${lado}`, `Pedivela ${nome}`, {
      tipo: 'extrusao', perfil: { tipo: 'contorno', externo: { tipo: 'pontos', curva: false, pontos: contornoBraco(giro) } }, comprimento: '15', chanfrarArestas: '4',
    }, em(x0(61, 76), MC), 'corMetal', ['90', '0', `90 - ${dir ? 2.5 : 2.5}`]),
    transversal(`pedivelaParafuso${lado}`, `Parafuso do pedivela ${nome}`, MC, x0(70, 78), '8', '20', PRETO, {}, 20, '1.5'),
    transversal(`pedalEixo${lado}`, `Pedal ${nome}: eixo`, P, x0(66, 176), '110', '11', ACO, {}, 14),
    transversal(`pedalMiolo${lado}`, `Pedal ${nome}: miolo`, P, x0(92, 176), '84', '24', PRETO, {}, 20, '2'),
    peca(`pedal${lado}`, `Pedal ${nome}: plataforma`, {
      tipo: 'extrusao', comprimento: '17', chanfrarArestas: '3',
      perfil: {
        tipo: 'contorno', externo: { tipo: 'pontos', curva: false, pontos: [['-44', '-30'], ['-34', '-44'], ['34', '-44'], ['44', '-34'], ['44', '34'], ['34', '44'], ['-34', '44'], ['-44', '30']].map(([u, v]): Ponto2 => [u!, v!]) },
        furos: [-1, 1].flatMap((k) => [-1, 1].map((j): Laco => ({ tipo: 'retangulo', centro: [String(k * 19), String(j * 25)], largura: '29', altura: '22' }))),
      },
    }, [X(s * 134), P[0], `${P[1]} - 8.5`], PRETO),
    ...[-1, 1].map((k) => peca(`pedalRefletor${lado}${k}`, `Pedal ${nome}: refletor`, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '46', altura: '9', raioCanto: '1' }, comprimento: '3' }, [X(s * 134), `${P[0]} ${k < 0 ? '- 42.5' : '+ 45.5'}`, P[1]], 'comp_led_laranja', ['90', '0', '0'], { detalhe3d: ['fino'] })),
  ];
}

/** Coroa: dentes, aro e cinco braços até o eixo; a guarda fina por fora protege a calça. */
const coroa = (): Corpo[] => [
  peca('coroa', 'Coroa', {
    tipo: 'extrusao', comprimento: '3', perfil: {
      tipo: 'contorno', externo: livre(dentado(32, 'rC', '4.2', '3.8')),
      furos: Array.from({ length: 5 }, (_, k): Laco => ({
        tipo: 'pontos', curva: false, pontos: ([[0.42, 16], [0.6, 10], [0.78, 9], [0.8, 22], [0.8, 36], [0.8, 50], [0.78, 63], [0.6, 62], [0.42, 56], [0.38, 36]] as const).map(([f, a]): Ponto2 => [`rC * ${r2(f * cosseno(a + k * 72))}`, `rC * ${r2(f * seno(a + k * 72))}`]),
      })),
    },
  }, em(LINHA - 1.5, MC), PRETO_BRILHO, DE_LADO),
  transversal('coroaCubo', 'Coroa: encaixe no pedivela', MC, -62, '24', '46', PRETO, {}, 28, '2'),
];

/** Câmbio traseiro preso na gancheira: corpo, paralelogramo, corpo de baixo, gaiola de duas chapas e as roldanas. */
const cambio = (): Corpo[] => {
  const gaiola: Ponto2[] = ([[R1, 15, 60], [R1, 16, 105], [R1, 16, 150], [R1, 15, 190], [R2, 13, 170], [R2, 14, 220], [R2, 14, 270], [R2, 14, 320], [R2, 13, 10], [R1, 15, 10]] as const)
    .map(([c, r, a]): Ponto2 => [`${c[0]} + ${r2(r * cosseno(a))}`, `${c[1]} + ${r2(r * seno(a))}`]);
  const chapa = (id: string, x: number): Corpo => peca(id, 'Câmbio: chapa da gaiola', { tipo: 'extrusao', perfil: { tipo: 'contorno', externo: { tipo: 'pontos', curva: false, pontos: gaiola } }, comprimento: '2' }, [X(x), '0', '0'], PRETO_BRILHO, DE_LADO);
  const roldana = (id: string, c: YZ): Corpo => peca(id, 'Câmbio: roldana', { tipo: 'extrusao', perfil: { tipo: 'contorno', externo: livre(dentado(11, '20', '2.5', '3')) }, comprimento: '4' }, em(LINHA - 2, c), PRETO, DE_LADO);
  return [
    chapa('gaiolaFora', LINHA - 8), chapa('gaiolaDentro', LINHA + 6), roldana('roldanaCima', R1), roldana('roldanaBaixo', R2),
    transversal('roldanaEixo1', 'Câmbio: parafuso da roldana de cima', R1, LINHA - 10, '20', '8', ACO, {}, 10),
    transversal('roldanaEixo2', 'Câmbio: parafuso da roldana de baixo', R2, LINHA - 10, '20', '8', ACO, {}, 10),
    chapaDeLado('cambioCorpo', 'Câmbio: corpo preso na gancheira', EIXO_T, [[22, -18], [26, -32], [20, -42], [6, -44], [-4, -36], [-3, -22], [8, -15]], -90, '17', PRETO, {}, '4'),
    peca('cambioBraco', 'Câmbio: paralelogramo', {
      tipo: 'varredura', perfil: oitavado('17', '28', '5'),
      caminho: { suave: true, segmentosPorCurva: '3', pontos: [[X(-83), 'yT + 13', 'zE - 32'], [X(-79), 'yT + 22', 'zE - 56'], [X(-68), 'yR1 + 6', 'zR1 - 6']] },
    }, ZERO, PRETO_BRILHO),
    transversal('cambioPivo', 'Câmbio: corpo de baixo', ['yR1 + 3', 'zR1 - 4'], LINHA - 31, '24', '33', PRETO, {}, 24, '4'),
    transversal('cambioParafuso', 'Câmbio: parafuso de fixação', [`yT + 11`, 'zE - 30'], -93, '5', '12', ACO, { detalhe3d: ['fino'] }, 12),
  ];
};

export const CORPOS_TRANSMISSAO: Corpo[] = [
  ...coroa(), ...ladoPedal('D'), ...ladoPedal('E'),
  transversal('eixoCentral', 'Eixo do movimento central', MC, -66, '132', '20', ACO, {}, 18),
  ...[12, 14, 16, 18, 21, 26, 32].map((z, k) => pinhao(k, z)),
  transversal('casseteCorpo', 'Cassete: corpo da roda livre', EIXO_T, -64, '36', '36', ACO, {}, 24),
  ...cambio(),
  peca('corrente', 'Corrente', { tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '4.6', altura: '6.2' }, caminho: { pontos: caminho, fechado: true } }, ZERO, ACO),
  elos('elosCima', emVolta(MC, 'rC', 'angSup'), emVolta(EIXO_T, 'rK', 'angSup')),
  elos('elosBaixo', emVolta(R2, '20', 'angInf'), emVolta(MC, 'rC', 'angInf')),
  curvo('caboCambioFim', 'Conduíte do câmbio', [em(-72, naTraseira('traseira - 70', '-8')), em(-82, ['yT + 4', 'zE + 4']), em(-86, ['yT + 52', 'zE - 4']), em(-85, ['yT + 50', 'zE - 44']), em(-83, ['yT + 20', 'zE - 46'])], { tipo: 'circulo', diametro: '5', segmentos: '8' }, PRETO_BRILHO),
  tubo('roldanaLiga', 'Câmbio: espaçador da gaiola', em(LINHA - 7, ['(yR1 + yR2) / 2 + 8', '(zR1 + zR2) / 2']), em(LINHA + 7, ['(yR1 + yR2) / 2 + 8', '(zR1 + zR2) / 2']), '5', ACO, {}, 8),
];
