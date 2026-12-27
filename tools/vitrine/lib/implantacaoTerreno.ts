/**
 * Implantação da casa vitrine: terreno ampliado, rua, meio-fio, passeio e acesso de veículos, só com as ferramentas de
 * terreno do programa (pontos do terreno e regiões planas com declividade); o meio-fio é uma peça de concreto (laje). Cotas absolutas do projeto, em metros.
 *
 * Perfil transversal da rua (y cresce para o norte; o alinhamento do lote é y = 0):
 *   passeio 0,00 a -2,00 (2 %), faixa de grama -2,00 a -2,75, meio-fio -2,75 a -2,90, pista -2,90 a -9,10 (abaulada 2 %),
 *   meio-fio oposto -9,10 a -9,25, faixa de grama -9,25 a -10,00, passeio -10,00 a -11,50.
 * Na frente da garagem o meio-fio é rebaixado a 2 cm da sarjeta e a faixa de grama vira a rampa de veículos; o passeio
 * segue contínuo, sem degrau.
 */
import { makeSlab, makeTerrainRegion, materiaisExtras, type Command, type TerrainRegion } from '@hestia/model';

const T = 'lv_0';
const TERRENO = 'TER-01';
/** Faixa do terreno: quase 5 m de vizinho a cada lado, rua à frente e 2 m atrás do lote (o que a planta de implantação mostra inteiro). */
const X0 = -4.9;
const X1 = 24.9;

/** Terreno do lote como `terreno.mts` o deixa, antes da implantação. */
export const PONTOS_DO_LOTE: readonly number[] = [-2, -2, 0.45, 22, -2, 0.45, 22, 42, -1.4, -2, 42, -1.4, 10, 20, -0.5];

/** Perfil natural: o do lote como estava, prolongado para os lados, para a rua e para o fundo. */
const PONTOS: number[] = [
  ...PONTOS_DO_LOTE,
  X0, -12.5, 0.45, X1, -12.5, 0.45, X0, -2, 0.45, X1, -2, 0.45,
  X0, 20, -0.5, X1, 20, -0.5,
  X0, 42, -1.4, X1, 42, -1.4,
];

/** Garagem: vão do portão (x 1,9 a 10,3) e transições do meio-fio. Entrada de pedestres: x 12,2 a 13,6. */
export const GARAGEM = { x0: 1.9, x1: 10.3, transicao: 0.5 };
export const ENTRADA = { x0: 12.2, x1: 13.6 };

export const COTAS_RUA = {
  alinhamento: 0.45,
  passeio: 0.41,
  meioFio: 0.395,
  sarjeta: 0.25,
  eixo: 0.31,
  rebaixo: 0.27,
} as const;

const r4 = (v: number): number => Math.round(v * 1e4) / 1e4;

interface Faixa {
  id: string;
  nome: string;
  material: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Cotas nas bordas y0 e y1 (ou x0 e x1 quando `eixo` = 'x'). */
  z0: number;
  z1: number;
  eixo?: 'x' | 'y';
  permeavel?: boolean;
  /** Contorno próprio (faixas com as pontas chanfradas); ausente = o retângulo x0..x1, y0..y1. */
  contorno?: Array<[number, number]>;
}

function regiao(f: Faixa): Omit<TerrainRegion, 'order'> {
  const vao = f.eixo === 'x' ? f.x1 - f.x0 : f.y1 - f.y0;
  const sobe = f.z1 >= f.z0;
  const direcao = f.eixo === 'x' ? (sobe ? 0 : Math.PI) : (sobe ? Math.PI / 2 : -Math.PI / 2);
  return makeTerrainRegion({
    id: f.id, levelId: T, terrenoId: TERRENO, name: f.nome, papel: 'plataforma', materialId: f.material,
    contorno: (f.contorno ?? [[f.x0, f.y0], [f.x1, f.y0], [f.x1, f.y1], [f.x0, f.y1]]).map(([x, y]) => ({ x, y })),
    cota: r4((f.z0 + f.z1) / 2), inclinacao: r4(Math.abs(f.z1 - f.z0) / vao), direcao, taludeCorte: 0, taludeAterro: 0,
    permeavel: f.permeavel ?? false,
  });
}

/**
 * A ordem importa: sobre o contorno comum a duas regiões vale a cota da ÚLTIMA. Primeiro a pista (que passa por baixo do
 * meio-fio até a face de trás dele), depois as faixas e a rampa, por fim os passeios.
 */
function faixas(): Faixa[] {
  const c = COTAS_RUA;
  const G = GARAGEM;
  const passeio = 'mat_piso_passeio';
  const grama = 'mat_grama';
  /** Cota do plano da pista prolongado até a face de trás do meio-fio (escondida dentro da peça). */
  const sobPeca = r4(c.sarjeta - (c.eixo - c.sarjeta) * (0.15 / 3.1));
  return [
    { id: 'TER-RUA-PISTA-N', nome: 'Pista (meia faixa da casa)', material: 'mat_asfalto', x0: X0, x1: X1, y0: -6, y1: -2.75, z0: c.eixo, z1: sobPeca },
    { id: 'TER-RUA-PISTA-S', nome: 'Pista (meia faixa oposta)', material: 'mat_asfalto', x0: X0, x1: X1, y0: -9.25, y1: -6, z0: sobPeca, z1: c.eixo },
    // faixa de serviço: grama, rampa da garagem e o passo da entrada
    { id: 'TER-RUA-GRAMA-O', nome: 'Faixa de grama oeste', material: grama, x0: X0, x1: G.x0, y0: -2.75, y1: -2, z0: c.meioFio, z1: c.passeio, permeavel: true, contorno: [[X0, -2.75], [G.x0 - G.transicao, -2.75], [G.x0, -2], [X0, -2]] },
    { id: 'TER-RUA-GRAMA-C', nome: 'Faixa de grama central', material: grama, x0: G.x1, x1: ENTRADA.x0, y0: -2.75, y1: -2, z0: c.meioFio, z1: c.passeio, permeavel: true, contorno: [[G.x1 + G.transicao, -2.75], [ENTRADA.x0, -2.75], [ENTRADA.x0, -2], [G.x1, -2]] },
    { id: 'TER-RUA-GRAMA-L', nome: 'Faixa de grama leste', material: grama, x0: ENTRADA.x1, x1: X1, y0: -2.75, y1: -2, z0: c.meioFio, z1: c.passeio, permeavel: true },
    { id: 'TER-RUA-ENTRADA', nome: 'Passagem de pedestres', material: passeio, x0: ENTRADA.x0, x1: ENTRADA.x1, y0: -2.75, y1: -2, z0: c.meioFio, z1: c.passeio },
    { id: 'TER-RUA-RAMPA', nome: 'Acesso de veículos', material: 'mat_concreto_aparente', x0: G.x0, x1: G.x1, y0: -2.75, y1: -2, z0: c.rebaixo, z1: c.passeio },
    { id: 'TER-RUA-PASSEIO', nome: 'Passeio', material: passeio, x0: X0, x1: X1, y0: -2, y1: 0, z0: c.passeio, z1: c.alinhamento },
    // outro lado da rua
    { id: 'TER-RUA-GRAMA-S', nome: 'Faixa de grama oposta', material: grama, x0: X0, x1: X1, y0: -10, y1: -9.25, z0: c.passeio, z1: c.meioFio, permeavel: true },
    { id: 'TER-RUA-PASSEIO-S', nome: 'Passeio oposto', material: passeio, x0: X0, x1: X1, y0: -11.5, y1: -10, z0: c.alinhamento, z1: c.passeio },
  ];
}

/*
 * Meio-fio: peça contínua de concreto (laje fina e estreita, sem armadura), com topo plano, face reta e transição em
 * rampa nas duas pontas do rebaixo. Laje porque é a peça linear do programa que aceita declividade; não entra em quadro
 * de áreas nem em quantitativo de paredes.
 */
export const TIPO_MEIO_FIO = 'ls_v_meiofio';
export const PREFIXO_MEIO_FIO = 'MF-';
const ALTURA_PECA = 0.25;

function meioFio(id: string, x0: number, x1: number, y0: number, z0: number, z1: number): Command {
  const plano = z0 === z1;
  // O topo sobe da origem (ponta mais baixa) na direção de `dir`.
  const sobeLeste = z1 > z0;
  const slope = plano ? null : { origin: { x: sobeLeste ? x0 : x1, y: y0 }, dir: { x: sobeLeste ? 1 : -1, y: 0 }, percent: r4((Math.abs(z1 - z0) / (x1 - x0)) * 100) };
  const slab = makeSlab({
    id: `${PREFIXO_MEIO_FIO}${id}`, levelId: T, typeId: TIPO_MEIO_FIO, heightOffset: Math.min(z0, z1),
    boundary: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y0 + 0.15 }, { x: x0, y: y0 + 0.15 }],
    ...(slope ? { slope } : {}),
  });
  return { type: 'addSlab', slab } as unknown as Command;
}

function pecasDoMeioFio(): Command[] {
  const c = COTAS_RUA;
  const G = GARAGEM;
  const g0 = G.x0 - G.transicao;
  const g1 = G.x1 + G.transicao;
  const y = -2.9;
  return [
    meioFio('O', X0, g0, y, c.meioFio, c.meioFio),
    meioFio('T1', g0, G.x0, y, c.meioFio, c.rebaixo),
    meioFio('G', G.x0, G.x1, y, c.rebaixo, c.rebaixo),
    meioFio('T2', G.x1, g1, y, c.rebaixo, c.meioFio),
    meioFio('L', g1, X1, y, c.meioFio, c.meioFio),
    meioFio('S', X0, X1, -9.25, c.meioFio, c.meioFio),
  ];
}

const tipoMeioFio = {
  id: TIPO_MEIO_FIO, name: 'Meio-fio de concreto', code: 'MF', description: 'Peça de concreto de 15 cm de largura que separa a pista da calçada.', cost: 0,
  layers: [{ function: 'structure', materialId: 'mat_concreto', thickness: ALTURA_PECA, wraps: false }],
};

/**
 * Abas do acesso de veículos: o triângulo de concreto que desce da grama e do passeio até o meio-fio em transição, num
 * plano só, sem degrau na lateral da rampa.
 */
function aba(id: string, nome: string, xFora: number, xDentro: number): Omit<TerrainRegion, 'order'> {
  const c = COTAS_RUA;
  const a = (c.rebaixo - c.meioFio) / (xDentro - xFora);
  const b = (c.passeio - c.rebaixo) / 0.75;
  const pontos = [{ x: xFora, y: -2.75 }, { x: xDentro, y: -2.75 }, { x: xDentro, y: -2 }];
  const contorno = xDentro > xFora ? pontos : [pontos[1]!, pontos[0]!, pontos[2]!];
  return makeTerrainRegion({
    id, levelId: T, terrenoId: TERRENO, name: nome, papel: 'plataforma', materialId: 'mat_concreto_aparente', contorno,
    cota: r4((c.meioFio + c.rebaixo + c.passeio) / 3), inclinacao: r4(Math.hypot(a, b)), direcao: Math.atan2(b, a), taludeCorte: 0, taludeAterro: 0,
  });
}

export const PREFIXO_REGIAO_RUA = 'TER-RUA-';

export function comandosRua(): Command[] {
  const out: Command[] = [];
  for (const id of ['mat_concreto_aparente', 'mat_asfalto', 'mat_piso_passeio']) {
    out.push({ type: 'upsertMaterial', material: materiaisExtras('pt').find((m) => m.id === id)! } as Command);
  }
  out.push({ type: 'editTerrainFontes', terrenoId: TERRENO, ops: [{ op: 'substituirFontes', pontos: PONTOS, curvas: [], quebras: [] }] } as unknown as Command);
  for (const f of faixas()) out.push({ type: 'addTerrainRegion', regiao: regiao(f) } as unknown as Command);
  const abas = [
    aba('TER-RUA-ABA-O', 'Aba oeste do acesso', GARAGEM.x0 - GARAGEM.transicao, GARAGEM.x0),
    aba('TER-RUA-ABA-L', 'Aba leste do acesso', GARAGEM.x1 + GARAGEM.transicao, GARAGEM.x1),
  ];
  for (const r of abas) out.push({ type: 'addTerrainRegion', regiao: r } as unknown as Command);
  out.push({ type: 'upsertSlabType', slabType: tipoMeioFio } as unknown as Command);
  out.push(...pecasDoMeioFio());
  return out;
}
