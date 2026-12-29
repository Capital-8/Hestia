import type { Corpo, FormaCorpo, PapelCorpo, Ponto3 } from '../tiposCorpo.ts';
import type { Parametro } from '../tipos.ts';

/** Parâmetro de instância do LED laranja opcional de sinalização. */
export function parametroLed(padrao = false): Parametro {
  return { id: 'led', nome: 'Luz de sinalização (LED laranja)', tipo: 'booleano', escopo: 'instancia', padrao, grupo: 'Elétrica' };
}

/*
 * Geometria própria e paramétrica das placas e módulos elétricos de parede (ficha elet-placas-modulos / elet-fix-placa-aparencia).
 * Medidas em mm; valores típicos de mercado (conferir): placa 4×2 retrato = 76 × 114 mm (largura:altura ≈ 0,66), placa 4×4 =
 * 114 × 114 mm, ambas com cantos quase retos (raio 2,5 mm), chanfro de 1 mm na borda e superfície lisa e fosca. A placa é uma
 * única peça extrudada com uma janela retangular; os módulos preenchem a janela e avançam para dentro da caixa 4×2/4×4, que é
 * reaproveitada nas medidas da biblioteca (100 × 50 e 100 × 100 mm, fundo em P, furos de fixação a 60 mm). A frente fica em y < 0
 * (face da placa em −6 mm e face do módulo recuada em −5,4 mm) e a caixa vai de y = 0 até y = P.
 */

export const MAT_PLACA_BRANCA = 'comp_placa_branca_fosca';
export const MAT_MODULO_VERMELHO = 'comp_modulo_vermelho';
export const MAT_LED_LARANJA = 'comp_led_laranja';
export const MAT_CAIXA_4X2 = 'mat_pvc_amarelo';
export const MAT_CAIXA_4X4 = 'mat_pvc_laranja';
export const MAT_PRETO_FURO = 'comp_preto_fosco';
export const MAT_METAL = 'comp_cromado';
export const MAT_CONTATO = 'comp_latao';
export const MAT_BRANCO_MODULO = 'comp_branco_eletrico';

export const FACE: Ponto3 = ['-90', '0', '0'];
export const FACE_TECLA: Ponto3 = FACE;

/** Medidas literais da ficha (mm): 4×2 retrato 76 × 114 e 4×4 114 × 114. */
export const MEDIDA_PLACA_4X2 = { L: 76, A: 114, P: 50 } as const;
export const MEDIDA_PLACA_4X4 = { L: 114, A: 114, P: 50 } as const;

/** Profundidades e afastamentos da placa e dos módulos na caixa (mm). */
export const FRENTE_PLACA = '-6';
export const ESPESSURA_PLACA = '6';
export const FRENTE_MODULO = '-5.4';
export const FUNDO_MODULO = 'max(1, P - 3)';
export const PAREDE_CAIXA = '3';

/** Retângulo da janela da placa: largura e altura (expressões em L/A) e deslocamento do centro para cima (dz). */
export interface JanelaPlaca { largura: string; altura: string; dz: string }

/** Janela do interruptor de 1, 2 ou 3 teclas na placa 4×2: ~57% da largura e ~57% da altura, central. */
export const JANELA_TECLAS_4X2: JanelaPlaca = { largura: 'L * 0.57', altura: 'A * 0.57', dz: '0' };
/** Janela da tomada 2P+T na placa 4×2: ~58% da largura e ~30% da altura, um pouco acima do meio. */
export const JANELA_TOMADA_4X2: JanelaPlaca = { largura: 'L * 0.575', altura: 'A * 0.30', dz: 'A * 0.04' };
/** Janela central da comunicação/cego/campainha na placa 4×2 (mesma proporção de tomada, sem deslocamento). */
export const JANELA_CENTRAL_4X2: JanelaPlaca = { largura: 'L * 0.575', altura: 'A * 0.30', dz: '0' };
/** Janela única da placa 4×4: ~70% da largura e ~70% da altura, centralizada (grade 3 × 2 de posições). */
export const JANELA_4X4: JanelaPlaca = { largura: 'L * 0.70', altura: 'A * 0.70', dz: '0' };

interface ExtraCorpo { quando?: string; repetir?: string; arred?: string; chanf?: string }

export interface OpcoesSlot {
  prefixo: string;
  x: string;
  z: string;
  largura?: string;
  altura?: string;
  quando?: string;
  repetir?: string;
  moderno?: boolean;
  /** Plano da frente do módulo (mm; padrão −5,4). */
  frente?: string;
  /** Plano do fundo do módulo (mm; padrão P − 3, encostando dentro da caixa). */
  fundo?: string;
}

/** Junta condições de fórmula com `&&`, ignorando as ausentes. */
export function cond(...termos: Array<string | undefined>): string | undefined {
  const ativos = termos.filter((t): t is string => t !== undefined && t !== '');
  return ativos.length > 0 ? ativos.join(' && ') : undefined;
}

export function corpo(
  id: string,
  nome: string,
  papel: PapelCorpo,
  forma: FormaCorpo,
  origem: Ponto3,
  material: string,
  rotacao?: Ponto3,
  extra: ExtraCorpo = {},
): Corpo {
  return {
    id,
    nome,
    papel,
    forma,
    quadro: { origem, ...(rotacao ? { rotacao } : {}) },
    material,
    detalhe3d: ['medio', 'fino'],
    ...(extra.quando !== undefined ? { quando: extra.quando } : {}),
    ...(extra.repetir !== undefined ? { repetir: extra.repetir } : {}),
  };
}

/** Retângulo extrudado para +Y local (a face de frente fica em `y` e o corpo cresce `comp`). */
export function retalho(
  id: string,
  nome: string,
  papel: PapelCorpo,
  x: string,
  y: string,
  z: string,
  largura: string,
  altura: string,
  comp: string,
  material: string,
  raio: string,
  rotacao: Ponto3,
  extra: ExtraCorpo = {},
): Corpo {
  return corpo(
    id,
    nome,
    papel,
    {
      tipo: 'extrusao',
      perfil: { tipo: 'retangulo', largura, altura, raioCanto: raio },
      comprimento: comp,
      ...(extra.arred !== undefined ? { arredondarArestas: extra.arred } : {}),
      ...(extra.chanf !== undefined ? { chanfrarArestas: extra.chanf } : {}),
    },
    [x, y, z],
    material,
    rotacao,
    extra,
  );
}

export function redondo(
  id: string,
  nome: string,
  papel: PapelCorpo,
  x: string,
  y: string,
  z: string,
  diametro: string,
  comp: string,
  material: string,
  segmentos: string,
  rotacao: Ponto3 = FACE,
  extra: ExtraCorpo = {},
): Corpo {
  return corpo(
    id,
    nome,
    papel,
    { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro, segmentos }, comprimento: comp },
    [x, y, z],
    material,
    rotacao,
    extra,
  );
}

export function anelar(
  id: string,
  nome: string,
  x: string,
  y: string,
  z: string,
  externo: string,
  interno: string,
  comp: string,
  material: string,
  rotacao: Ponto3 = FACE,
  extra: ExtraCorpo = {},
): Corpo {
  return corpo(
    id,
    nome,
    'generico',
    { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: externo, diametroInterno: interno, segmentos: '12' }, comprimento: comp },
    [x, y, z],
    material,
    rotacao,
    extra,
  );
}

/** Frente e fundo do módulo (expressões) e comprimento resultante da extrusão. */
const frenteDe = (op: OpcoesSlot): string => op.frente ?? FRENTE_MODULO;
const fundoDe = (op: OpcoesSlot): string => op.fundo ?? FUNDO_MODULO;

function compModulo(op: OpcoesSlot): string {
  return `max(0.2, (${fundoDe(op)}) - (${frenteDe(op)}))`;
}

/** Plano ligeiramente à frente da face do módulo para os detalhes (furos, aro, grade). */
function frenteDetalhe(op: OpcoesSlot, recuo = '0.2'): string {
  return `(${frenteDe(op)}) - ${recuo}`;
}

/** Espessura da janela e expressões dos preenchimentos superior/inferior que ajustam a abertura à janela da ficha. */
function medidaJanela(j: JanelaPlaca): { e: string; topo: string; base: string } {
  const e = `((L - (${j.largura})) / 2)`;
  const excesso = `(A - 2 * (${e}) - (${j.altura}))`;
  const topo = `(((${excesso}) / 2) - (${j.dz}))`;
  const base = `(((${excesso}) / 2) + (${j.dz}))`;
  return { e, topo, base };
}

/** Espelho de uma peça só: retângulo oco com cantos quase retos (raio 2,5 mm), chanfro de 1 mm e a janela central. */
export function chapaEspelho(j: JanelaPlaca, raio = '2.5'): Corpo {
  const { e } = medidaJanela(j);
  return corpo(
    'espelho',
    'Espelho branco fosco 4×2/4×4',
    'tampa',
    {
      tipo: 'extrusao',
      perfil: { tipo: 'retanguloOco', largura: 'L', altura: 'A', espessura: e, raioCanto: raio },
      comprimento: ESPESSURA_PLACA,
      chanfrarArestas: '1',
    },
    ['L / 2', FRENTE_PLACA, 'hInst + A / 2'],
    MAT_PLACA_BRANCA,
    FACE,
  );
}

/** Barras lisas do mesmo material que fecham a altura da janela até a abertura final (4×2 e posições estreitas). */
export function preenchimentosJanela(j: JanelaPlaca, quando?: string): Corpo[] {
  const { e, topo, base } = medidaJanela(j);
  const largura = `((${j.largura}) + 0.2)`;
  const extraTopo = { quando: cond(quando, `(${topo}) > 0.05`)! };
  const extraBase = { quando: cond(quando, `(${base}) > 0.05`)! };
  return [
    retalho(
      'espelhoPreenchimentoTopo',
      'Preenchimento superior do espelho',
      'tampa',
      'L / 2',
      '-5.9',
      `hInst + A - ${e} - (${topo}) / 2`,
      largura,
      topo,
      '5.9',
      MAT_PLACA_BRANCA,
      '0',
      FACE,
      extraTopo,
    ),
    retalho(
      'espelhoPreenchimentoBase',
      'Preenchimento inferior do espelho',
      'tampa',
      'L / 2',
      '-5.9',
      `hInst + ${e} + (${base}) / 2`,
      largura,
      base,
      '5.9',
      MAT_PLACA_BRANCA,
      '0',
      FACE,
      extraBase,
    ),
  ];
}

/** Caixa de embutir reaproveitada (4×2 retrato 50 × 100 ou 4×4 100 × 100, parede de 3 mm, fundo em P). */
export function corposCaixaReaproveitada(): Corpo[] {
  const parede = (id: string, nome: string, largura: string, altura: string, material: string, quando: string): Corpo =>
    corpo(
      id,
      nome,
      'corpo',
      { tipo: 'extrusao', perfil: { tipo: 'retanguloOco', largura, altura, espessura: PAREDE_CAIXA }, comprimento: `max(1, P - ${PAREDE_CAIXA})` },
      ['L / 2', '0', 'hInst + A / 2'],
      material,
      FACE,
      { quando },
    );
  const fundo = (id: string, nome: string, largura: string, altura: string, material: string, quando: string): Corpo =>
    retalho(
      id,
      nome,
      'corpo',
      'L / 2',
      `max(0, P - ${PAREDE_CAIXA})`,
      'hInst + A / 2',
      largura,
      altura,
      PAREDE_CAIXA,
      material,
      '0',
      FACE,
      { quando },
    );
  return [
    parede('caixaFundo4x2', 'Caixa traseira 4×2', '50', 'min(100, A)', MAT_CAIXA_4X2, 'L <= 80'),
    fundo('caixaFundo4x2_fundo', 'Fundo da caixa traseira 4×2', '50', 'min(100, A)', MAT_CAIXA_4X2, 'L <= 80'),
    parede('caixaFundo4x4', 'Caixa traseira 4×4', 'min(100, L)', 'min(100, A)', MAT_CAIXA_4X4, 'L > 80'),
    fundo('caixaFundo4x4_fundo', 'Fundo da caixa traseira 4×4', 'min(100, L)', 'min(100, A)', MAT_CAIXA_4X4, 'L > 80'),
  ];
}

/** Dois furos de fixação da placa nas posições da caixa (60 mm entre centros; 4×2 retrato na vertical, 4×4 na horizontal). */
function corposFixacaoPlaca(): Corpo[] {
  const x1 = 'L <= 80 ? L / 2 : L / 2 - 30';
  const x2 = 'L <= 80 ? L / 2 : L / 2 + 30';
  const z1 = 'L <= 80 ? hInst + A / 2 - 30 : hInst + A / 2';
  const z2 = 'L <= 80 ? hInst + A / 2 + 30 : hInst + A / 2';
  return [
    redondo('furo_fixacao_1', 'Furo de fixação 1', 'generico', x1, '-6.02', z1, '4.5', '6.02', MAT_PRETO_FURO, '8', FACE),
    redondo('furo_fixacao_2', 'Furo de fixação 2', 'generico', x2, '-6.02', z2, '4.5', '6.02', MAT_PRETO_FURO, '8', FACE),
  ];
}

export interface OpcoesChapa {
  janela: JanelaPlaca;
  /** Barras de preenchimento da altura da janela (4×2 e 4×4 em uma fileira); ausentes na janela 4×4 de 70% × 70%. */
  barras: boolean;
  /** Condição das barras (ex.: só na placa 4×2 do configurável). */
  quandoBarras?: string;
}

/** Corpos base da placa: espelho de uma peça com janela, preenchimentos, caixa reaproveitada e furos de fixação. */
export function corposChapaPlaca(opcoes: OpcoesChapa): Corpo[] {
  const saida: Corpo[] = [chapaEspelho(opcoes.janela)];
  if (opcoes.barras) saida.push(...preenchimentosJanela(opcoes.janela, opcoes.quandoBarras));
  saida.push(...corposCaixaReaproveitada(), ...corposFixacaoPlaca());
  return saida;
}

/** Compatibilidade: espelho 4×2/4×4 com a janela padrão de tomada. */
export function corposEspelhoBase(opcoes?: OpcoesChapa): Corpo[] {
  return corposChapaPlaca(opcoes ?? { janela: JANELA_TOMADA_4X2, barras: true });
}

/** Face do módulo: branca para 127 V e vermelha para 220 V; preenche a janela ou a célula e avança até dentro da caixa. */
export function faceModulo(op: OpcoesSlot): Corpo[] {
  const p = op.prefixo;
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const frente = frenteDe(op);
  const comp = compModulo(op);
  if (op.moderno === false) {
    return [
      retalho(`${p}_face`, 'Face do módulo', 'tampa', op.x, frente, op.z, larg, alt, comp, MAT_PLACA_BRANCA, '0', FACE, {
        ...(op.quando !== undefined ? { quando: op.quando } : {}),
        ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
      }),
    ];
  }
  return [
    retalho(`${p}_face_clara`, 'Face do módulo (127 V)', 'tampa', op.x, frente, op.z, larg, alt, comp, MAT_PLACA_BRANCA, '0', FACE, {
      quando: cond(op.quando, 'tensao == 127')!,
      ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
    }),
    retalho(`${p}_face_vermelha`, 'Face do módulo (220 V)', 'tampa', op.x, frente, op.z, larg, alt, comp, MAT_MODULO_VERMELHO, '0', FACE, {
      quando: cond(op.quando, 'tensao == 220')!,
      ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
    }),
  ];
}

export function opDetalhe(op: OpcoesSlot, extraQuando?: string): ExtraCorpo {
  const quando = cond(op.quando, extraQuando);
  return {
    ...(quando !== undefined ? { quando } : {}),
    ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
  };
}

export function furo(op: OpcoesSlot, id: string, x: string, z: string, diametro: string): Corpo {
  return redondo(
    `${op.prefixo}_${id}`,
    'Furo do pino',
    'generico',
    x,
    frenteDetalhe(op),
    z,
    diametro,
    '0.2',
    MAT_PRETO_FURO,
    '8',
    FACE,
    opDetalhe(op),
  );
}

export function led(op: OpcoesSlot): Corpo[] {
  if (op.moderno === false) return [];
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  return [
    redondo(
      `${op.prefixo}_led`,
      'Luz de sinalização (LED laranja)',
      'generico',
      `(${op.x}) + (${larg}) * 0.28`,
      frenteDetalhe(op),
      `(${op.z}) + (${alt}) * 0.30`,
      '2.4',
      '0.2',
      MAT_LED_LARANJA,
      '8',
      FACE,
      opDetalhe(op, 'led'),
    ),
  ];
}

/** Três furos redondos (dois polos + terra) em triângulo dentro da face do módulo de tomada. */
export function furosTomada(op: OpcoesSlot, corrente: 10 | 20, zGrupo = op.z): Corpo[] {
  const d = corrente === 20 ? '5.2' : '4.2';
  const dx = corrente === 20 ? '8.5' : '7.5';
  const dz = corrente === 20 ? '7' : '6';
  const zTerra = corrente === 20 ? '8' : '7';
  return [
    furo(op, 'pino_esq', `(${op.x}) - ${dx}`, `(${zGrupo}) + ${dz}`, d),
    furo(op, 'pino_dir', `(${op.x}) + ${dx}`, `(${zGrupo}) + ${dz}`, d),
    furo(op, 'terra', op.x, `(${zGrupo}) - ${zTerra}`, d),
  ];
}

/**
 * Teclas empilhadas na vertical que preenchem a janela, com teclas de mesma altura e vãos de 1 mm entre elas.
 * A face do módulo fica logo atrás das teclas (frente −4,2) e se prolonga até dentro da caixa.
 */
export function teclasFixas(op: OpcoesSlot, quantidade: 1 | 2 | 3): Corpo[] {
  const p = op.prefixo;
  const largura = op.largura ?? '24';
  const alturaJanela = op.altura ?? '40';
  const altura = quantidade === 1 ? `(${alturaJanela})` : `(((${alturaJanela}) - ${quantidade - 1}) / ${quantidade})`;
  const saida: Corpo[] = [];
  for (let k = 1; k <= quantidade; k++) {
    const deslocamento = (quantidade + 1) / 2 - k;
    const origemZ = deslocamento === 0 ? op.z : `(${op.z}) + (${deslocamento}) * (${altura} + 1)`;
    if (op.moderno === false) {
      saida.push(
        retalho(`${p}_tecla${k}`, `Tecla ${k}`, 'tampa', op.x, '-5.4', origemZ, largura, altura, '1.2', MAT_PLACA_BRANCA, '0', FACE, {
          ...(op.quando !== undefined ? { quando: op.quando } : {}),
          ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
        }),
      );
      continue;
    }
    for (const [sufixo, material, tensao] of [['clara', MAT_PLACA_BRANCA, '127'], ['vermelha', MAT_MODULO_VERMELHO, '220']] as const) {
      saida.push(
        retalho(`${p}_tecla${k}_${sufixo}`, `Tecla ${k}`, 'tampa', op.x, '-5.4', origemZ, largura, altura, '1.2', material, '0', FACE, {
          quando: cond(op.quando, `tensao == ${tensao}`)!,
          ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
        }),
      );
    }
  }
  return saida;
}

/** Teclas empilhadas na vertical com vão de 1 mm, uma família de corpo por tecla (repetição pelo nº de teclas). */
export function teclasRepetidas(op: OpcoesSlot, quantidadeExpr: string): Corpo[] {
  const largura = op.largura ?? '24';
  const alturaJanela = op.altura ?? '40';
  const altura = `((${alturaJanela}) - (n - 1)) / n`;
  const z = `(${op.z}) + (((n + 1) / 2 - i) * (${altura} + 1))`;
  const extraBase = { repetir: quantidadeExpr };
  if (op.moderno === false) {
    return [
      retalho(`${op.prefixo}_tecla`, 'Tecla do interruptor', 'tampa', op.x, '-5.4', z, largura, altura, '1.2', MAT_PLACA_BRANCA, '0', FACE, {
        ...extraBase,
        ...(op.quando !== undefined ? { quando: op.quando } : {}),
      }),
    ];
  }
  return [
    retalho(`${op.prefixo}_tecla_clara`, 'Tecla do interruptor (127 V)', 'tampa', op.x, '-5.4', z, largura, altura, '1.2', MAT_PLACA_BRANCA, '0', FACE, {
      ...extraBase,
      quando: cond(op.quando, 'tensao == 127')!,
    }),
    retalho(`${op.prefixo}_tecla_vermelha`, 'Tecla do interruptor (220 V)', 'tampa', op.x, '-5.4', z, largura, altura, '1.2', MAT_MODULO_VERMELHO, '0', FACE, {
      ...extraBase,
      quando: cond(op.quando, 'tensao == 220')!,
    }),
  ];
}
