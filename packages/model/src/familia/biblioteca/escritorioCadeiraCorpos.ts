import type { Corpo, Ponto3, SecaoForma } from '../tiposCorpo.ts';
import { ACO_PRETO, barra, corpo, larguraEm, painelCurvo, PRETO, QUINAS, QUINAS_CASCA, recuoEm, secaoMacia, type ExtraCorpo } from './escritorioCadeiraApoio.ts';

/*
 * Parte de cima da cadeira: assento (casca, compensado moldado e espuma com a frente em cascata), encosto de tela ou estofado
 * preso pela lâmina em L, braços em T e apoio de cabeça.
 */

/** Descida do assento em cada fração da profundidade (de trás para a frente): leve cava e queda de 32 mm na frente. */
const CASCATA: ReadonlyArray<readonly [number, number]> = [[0, -2], [0.25, 4], [0.68, 0], [0.88, 8], [1, 34]];
const pontosAssento = (curva: ReadonlyArray<readonly [number, number]>, abaixo: number): Ponto3[] =>
  curva.map(([q, desce]): Ponto3 => ['cx', `yE - ${q} * pA`, `hA - ${abaixo + desce}`]);

/** Chapa moldada de lado a lado, paralela ao assento: começa `topo` mm abaixo dele, com `esp` de espessura (nas pontas, a fração `ponta`). */
function chapaMoldada(id: string, nome: string, curva: ReadonlyArray<readonly [number, number]>, topo: number, esp: number, ponta: number, folga: number, aresta: number, material: string): Corpo {
  const cima = pontosAssento(curva, topo).map(([, y, z]): [string, string] => [y, z]);
  const baixo = cima.map(([y, z], k): [string, string] => [y, `${z} - ${k === 0 || k === cima.length - 1 ? esp * ponta : esp}`]).reverse();
  return corpo(id, nome, {
    tipo: 'extrusao', perfil: { tipo: 'poligono', pontos: [...cima, ...baixo] }, comprimento: `lA - ${2 * folga}`, ...(aresta > 0 ? { arredondarArestas: String(aresta) } : {}),
  }, [`cx - lA / 2 + ${folga}`, '0', '0'], material, ['90', '0', '90']);
}

export function corposAssento(): Corpo[] {
  const secoes = QUINAS.map(([p, fw, fe]): SecaoForma => ({ posicao: String(p), perfil: secaoMacia(`lA / 2 * ${fw}`, `30 * ${fe}`, '0', 5) }));
  return [
    corpo('espumaAssento', 'Espuma do assento revestida', { tipo: 'secoes', secoes, caminho: { pontos: pontosAssento(CASCATA, 30), suave: true, segmentosPorCurva: '2' } }, ['0', '0', '0'], 'acab'),
    chapaMoldada('compensado', 'Compensado moldado de 12 mm (dentro do revestimento)', [[0.08, 1], [0.25, 4], [0.68, 0], [0.86, 7], [0.92, 13]], 33, 12, 1, 32, 0, 'comp_madeira_clara'),
    chapaMoldada('cascaAssento', 'Casca de proteção sob o assento', [[0.09, 1], [0.14, 3], [0.25, 4], [0.68, 0], [0.84, 5.5], [0.89, 10]], 47, 25, 0.3, 42, 7, PRETO),
  ];
}

// ───────────────────────── encosto ─────────────────────────

const TELA: ExtraCorpo = { quando: 'encosto == "tela"' };
const ESTOFADO: ExtraCorpo = { quando: 'encosto == "estofado"' };
const ARCO = 26;
/** Meia largura do vão da moldura na fração `t` da altura (superelipse de grau 9, como o contorno). */
const meiaTela = (t: string): string => `(lE / 2 - 11) * ${larguraEm(t)} * pow(1 - pow(abs(2 * (${t}) - 1), 9), 1 / 9)`;
const yTela = (z: string, u: string): string => `yE + 11 + ${recuoEm(z)} - ${ARCO} * (${u}) * (${u})`;

function moldura(): Corpo {
  const N = 40;
  const pontos: Ponto3[] = [];
  for (let k = 0; k < N; k++) {
    const a = (2 * Math.PI * (k + 0.5)) / N;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const u = Math.round(Math.sign(c) * Math.abs(c) ** (2 / 9) * 1e4) / 1e4;
    const t = Math.round((0.5 + 0.5 * Math.sign(s) * Math.abs(s) ** (2 / 9)) * 1e4) / 1e4;
    const z = `(zE + 11 + ${t} * (hP - 22))`;
    const w = `${u} * ${larguraEm(String(t))}`;
    pontos.push([`cx + ${w} * (lE / 2 - 11)`, yTela(z, w), z]);
  }
  return corpo('moldura', 'Moldura de náilon do encosto', {
    tipo: 'varredura', perfil: { tipo: 'retangulo', largura: '22', altura: '22', raioCanto: '8' }, caminho: { pontos, fechado: true, suave: true, segmentosPorCurva: '2' },
  }, ['0', '0', '0'], PRETO, undefined, TELA);
}

function tela(): Corpo[] {
  const t = '((i - 0.5) / n)';
  const z = `(zE + 11 + ${t} * (hP - 22))`;
  const trama = [-1, -0.68, -0.34, 0, 0.34, 0.68, 1].map((u): Ponto3 => [`cx + ${u} * ${meiaTela(t)}`, yTela(z, `${u} * ${larguraEm(t)}`), z]);
  const u = '(2 * (i - 0.5) / n - 1)';
  const fios = [0.02, 0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 0.98].map((q): Ponto3 => {
    const zq = `(zE + 11 + ${q} * (hP - 22))`;
    return [`cx + ${u} * ${meiaTela(String(q))}`, yTela(zq, `${u} * ${larguraEm(String(q))}`), zq];
  });
  return [
    barra('trama', 'Tela mesh: trama', { tipo: 'retangulo', largura: '1.4', altura: '(hP - 22) / 64 * 0.62' }, trama, trama.slice(2).map(() => '0'), 'acabTela', { ...TELA, repetir: '64' }),
    barra('urdume', 'Tela mesh: urdume', { tipo: 'retangulo', largura: '2', altura: '2' }, fios, fios.slice(2).map(() => '0'), 'acabTela', { ...TELA, repetir: '36' }),
  ];
}

export function corposEncosto(): Corpo[] {
  const espinha = ([[0.02, 15], [0.14, 27], [0.3, 36], [0.5, 38], [0.7, 34], [0.88, 24], [0.98, 15]] as const).map(([t, d]): Ponto3 => {
    const z = `(zE + ${t} * hP)`;
    return ['cx', `yE + ${d} + ${recuoEm(z)}`, z];
  });
  const zL = '(min(hA + 205, zE + 0.45 * hP))';
  const lombar = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1].map((u): Ponto3 => [`cx + ${u} * lE * 0.34`, `yE + 22 + ${recuoEm(zL)} - ${Math.round(18 * u * u * 10) / 10}`, zL]);
  const lamina = `(yE + dLam)`;
  const zTopo = '(zE + min(0.42 * hP, 190))';
  return [
    moldura(),
    ...tela(),
    barra('espinha', 'Espinha do encosto (polipropileno com fibra)', { tipo: 'retangulo', largura: '58', altura: '13', raioCanto: '5' }, espinha, 'suave', PRETO, TELA),
    barra('lombar', 'Apoio lombar regulável', { tipo: 'retangulo', largura: '13', altura: '62', raioCanto: '6' }, lombar, 'suave', PRETO, TELA),
    painelCurvo('espumaEncosto', 'Espuma do encosto revestida', 'zE', 'hP', '(lE / 2)', '25', '25', '34', true, QUINAS, 'acab', ESTOFADO),
    painelCurvo('cascaEncosto', 'Casca de proteção do encosto', '(zE + 9)', '(hP - 18)', '(lE / 2 - 11)', '9', '53', '34', true, QUINAS_CASCA, PRETO, ESTOFADO),
    barra('lamina', 'Lâmina em L do encosto', { tipo: 'retangulo', largura: '64', altura: '7', raioCanto: '2' },
      [['cx', 'yc + 70', 'zM + 22'], ['cx', lamina, 'zM + 22'], ['cx', lamina, zTopo]], ['45'], ACO_PRETO),
    corpo('catraca', 'Catraca da altura do encosto', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '84', altura: '120', raioCanto: '14' }, comprimento: '26', arredondarArestas: '5' },
      ['cx', `${lamina} + 7`, `${zTopo} - 45`], PRETO, ['90', '0', '0']),
  ];
}

export function corposCabeca(): Corpo[] {
  const com: ExtraCorpo = { quando: 'cabeca' };
  const haste = ([['zE + hP - 60', 'dHaste'], ['zE + hP - 10', 'dHaste + 2'], ['A - hC * 0.75', '40'], ['A - hC * 0.4', '38']] as const).map(([z, d]): Ponto3 => ['cx', `yE + ${d} + ${recuoEm(`(${z})`)}`, z]);
  return [
    painelCurvo('apoioCabeca', 'Apoio de cabeça', '(A - hC)', 'hC', '(lE * 0.31)', '20', '18', '(-22)', false, QUINAS, 'acab', com),
    barra('hasteCabeca', 'Haste do apoio de cabeça', { tipo: 'retangulo', largura: '46', altura: '11', raioCanto: '4' }, haste, 'suave', PRETO, com),
  ];
}

// ───────────────────────── braços ─────────────────────────

export function corposBracos(): Corpo[] {
  return (['E', 'D'] as const).flatMap((l) => {
    const nome = l === 'E' ? 'esquerdo' : 'direito';
    const s = l === 'E' ? 1 : -1;
    const x = (d: number): string => (l === 'E' ? `${d}` : `L - ${d}`);
    const com: ExtraCorpo = { quando: 'bracos' };
    return [
      barra(`suporte${l}`, `Chapa do braço ${nome}`, { tipo: 'retangulo', largura: '60', altura: '6.4', raioCanto: '1' },
        [[`cx - ${s} * (lA / 2 - 90)`, 'yB', 'hA - 77'], [x(34), 'yB', 'hA - 77'], [x(34), 'yB', 'hA + 30']], ['22'], ACO_PRETO, com),
      corpo(`coluna${l}`, `Corpo do braço ${nome}`, {
        tipo: 'transicao', comprimento: 'hBr * 0.5 + 45', perfilA: { tipo: 'retangulo', largura: '27', altura: '78', raioCanto: '10' }, perfilB: { tipo: 'retangulo', largura: '29', altura: '62', raioCanto: '11' },
      }, [x(34), 'yB', 'hA - 45'], PRETO, undefined, com),
      corpo(`regua${l}`, `Régua regulável do braço ${nome}`, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '18', altura: '48', raioCanto: '7' }, comprimento: 'hBr * 0.5 - 24' }, [x(34), 'yB', 'hA + hBr * 0.5 - 2'], ACO_PRETO, undefined, com),
      corpo(`botao${l}`, `Botão da altura do braço ${nome}`, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '20', altura: '26', raioCanto: '7' }, comprimento: '8', arredondarArestas: '2' },
        [l === 'E' ? '20.5' : 'L - 20.5', 'yB', 'hA + hBr * 0.5 - 26'], PRETO, ['0', l === 'E' ? '-90' : '90', '0'], com),
      corpo(`mesa${l}`, `Base do apoio ${nome}`, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '44', altura: '150', raioCanto: '16' }, comprimento: '8', arredondarArestas: '2' }, [x(34), 'yB - 18', 'hA + hBr - 32'], PRETO, undefined, com),
      corpo(`apoio${l}`, `Apoio de PU do braço ${nome}`, { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '68', altura: '250', raioCanto: '28' }, comprimento: '26', arredondarArestas: '10' }, [x(34), 'yB - 18', 'hA + hBr - 26'], PRETO, undefined, com),
    ];
  });
}
