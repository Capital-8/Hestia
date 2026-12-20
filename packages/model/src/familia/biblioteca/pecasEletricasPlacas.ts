import type { Corpo, FormaCorpo, PapelCorpo, Ponto3 } from '../tiposCorpo.ts';
import type { Parametro } from '../tipos.ts';

/** Parâmetro de instância do LED laranja opcional de sinalização. */
export function parametroLed(padrao = false): Parametro {
  return { id: 'led', nome: 'Luz de sinalização (LED laranja)', tipo: 'booleano', escopo: 'instancia', padrao, grupo: 'Elétrica' };
}

/*
 * Geometria própria e paramétrica das placas e módulos elétricos de parede (ficha elet-placas-modulos).
 * Medidas em mm; valores típicos de mercado (conferir): espelho 4×2 de 80 × 125 mm para 1 a 3 módulos, espelho 4×4 de
 * 125 × 125 mm para 4 a 6 módulos, passo de um módulo = 25 mm. A frente fica em y < 0 (espelho em −6 mm, face do módulo
 * em −10 mm) e a caixa traseira vai até y = P, reaproveitando a construção da caixa de embutir 4×2/4×4 da ficha das
 * caixas. Cada módulo é um corpo pouco denso (face + detalhes), sem CSG, para o 3D e a prévia leves.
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
export const FACE_TECLA: Ponto3 = ['-86', '0', '0'];

interface ExtraCorpo {
  quando?: string;
  repetir?: string;
  arred?: string;
  chanf?: string;
}

export interface OpcoesSlot {
  prefixo: string;
  x: string;
  z: string;
  largura?: string;
  altura?: string;
  quando?: string;
  repetir?: string;
  moderno?: boolean;
}

/** Junta condições de fórmula com `&&`, ignorando as ausentes. */
export function cond(...termos: Array<string | undefined>): string | undefined {
  const ativos = termos.filter((t): t is string => t !== undefined && t !== '');
  return ativos.length > 0 ? ativos.join(' && ') : undefined;
}

function corpo(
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
    { tipo: 'extrusao', perfil: { tipo: 'anel', diametroExterno: externo, diametroInterno: interno, segmentos: '16' }, comprimento: comp },
    [x, y, z],
    material,
    rotacao,
    extra,
  );
}

/**
 * Espelho branco fosco com cantos arredondados e chanfro + caixa traseira embutida 4×2 (até 80 mm de largura) ou 4×4.
 * A caixa mantém a construção da ficha elet-caixas: parede/fundo em PVC e knockouts em relevo no fundo, dentro de P.
 */
export function corposEspelhoBase(): Corpo[] {
  const knock = (id: string, x: string, material: string, quando: string): Corpo =>
    redondo(id, `Nocaute ${id}`, 'generico', x, 'P - 1', 'hInst + A / 2', '12', '1', material, '12', FACE, { quando });
  return [
    retalho('espelho', 'Espelho branco fosco 4×2/4×4', 'tampa', 'L / 2', '-6', 'hInst + A / 2', 'L', 'A', '10', MAT_PLACA_BRANCA, '8', FACE, { chanf: '1.5' }),
    retalho('caixaFundo4x2', 'Caixa traseira 4×2', 'corpo', 'L / 2', '4', 'hInst + A / 2', '50', 'min(100, A)', 'max(10, P - 4)', MAT_CAIXA_4X2, '4', FACE, { quando: 'L <= 80' }),
    retalho('caixaFundo4x4', 'Caixa traseira 4×4', 'corpo', 'L / 2', '4', 'hInst + A / 2', '100', 'min(100, A)', 'max(10, P - 4)', MAT_CAIXA_4X4, '4', FACE, { quando: 'L > 80' }),
    knock('nocaute_4x2_esq', 'L / 2 - 10', MAT_CAIXA_4X2, 'L <= 80'),
    knock('nocaute_4x2_dir', 'L / 2 + 10', MAT_CAIXA_4X2, 'L <= 80'),
    knock('nocaute_4x4_esq', 'L / 2 - 18', MAT_CAIXA_4X4, 'L > 80'),
    knock('nocaute_4x4_dir', 'L / 2 + 18', MAT_CAIXA_4X4, 'L > 80'),
  ];
}

/** Face do módulo: branca para 127 V e vermelha para 220 V; nas famílias antigas, uma só face clara. */
export function faceModulo(op: OpcoesSlot): Corpo[] {
  const p = op.prefixo;
  const larg = op.largura ?? '24';
  const alt = op.altura ?? '40';
  const comum = { arred: '1' };
  if (op.moderno === false) {
    return [
      retalho(`${p}_face`, 'Face do módulo', 'tampa', op.x, '-8', op.z, larg, alt, '4', MAT_PLACA_BRANCA, '3', FACE, {
        ...comum,
        ...(op.quando !== undefined ? { quando: op.quando } : {}),
        ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
      }),
    ];
  }
  return [
    retalho(`${p}_face_clara`, 'Face do módulo (127 V)', 'tampa', op.x, '-8', op.z, larg, alt, '4', MAT_PLACA_BRANCA, '3', FACE, {
      ...comum,
      quando: cond(op.quando, 'tensao == 127')!,
      ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
    }),
    retalho(`${p}_face_vermelha`, 'Face do módulo (220 V)', 'tampa', op.x, '-8', op.z, larg, alt, '4', MAT_MODULO_VERMELHO, '3', FACE, {
      ...comum,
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
  return redondo(`${op.prefixo}_${id}`, 'Furo do pino', 'generico', x, '-10', z, diametro, '2', MAT_PRETO_FURO, '12', FACE, opDetalhe(op));
}

export function led(op: OpcoesSlot): Corpo[] {
  if (op.moderno === false) return [];
  return [
    redondo(`${op.prefixo}_led`, 'Luz de sinalização (LED laranja)', 'generico', `(${op.x}) + 8`, '-10', `(${op.z}) + 16`, '2.4', '1.5', MAT_LED_LARANJA, '10', FACE, opDetalhe(op, 'led')),
  ];
}

/** Três furos redondos (dois polos + terra) dentro da face do módulo de tomada. */
export function furosTomada(op: OpcoesSlot, corrente: 10 | 20, zGrupo = op.z): Corpo[] {
  const d = corrente === 20 ? '5.2' : '4.2';
  const dx = corrente === 20 ? '6' : '5.5';
  const dz = corrente === 20 ? '5' : '4.5';
  return [
    furo(op, 'pino_esq', `(${op.x}) - ${dx}`, `(${zGrupo}) + ${dz}`, d),
    furo(op, 'pino_dir', `(${op.x}) + ${dx}`, `(${zGrupo}) + ${dz}`, d),
    furo(op, 'terra', op.x, `(${zGrupo}) - 5.5`, d),
  ];
}

export function teclasFixas(op: OpcoesSlot, quantidade: 1 | 2 | 3): Corpo[] {
  const p = op.prefixo;
  const altura = quantidade === 1 ? 30 : quantidade === 2 ? 14 : 9;
  const passo = altura + 2;
  const saida: Corpo[] = [];
  for (let k = 1; k <= quantidade; k++) {
    const deslocamento = ((quantidade + 1) / 2 - k) * passo;
    const origemZ = deslocamento === 0 ? op.z : `(${op.z}) + (${deslocamento})`;
    const base = { arred: '1' };
    if (op.moderno === false) {
      saida.push(retalho(`${p}_tecla${k}`, `Tecla ${k}`, 'tampa', op.x, '-10', origemZ, '18', String(altura), '4', MAT_PLACA_BRANCA, '2', FACE_TECLA, {
        ...base,
        ...(op.quando !== undefined ? { quando: op.quando } : {}),
        ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
      }));
      continue;
    }
    for (const [sufixo, material, tensao] of [['clara', MAT_PLACA_BRANCA, '127'], ['vermelha', MAT_MODULO_VERMELHO, '220']] as const) {
      saida.push(retalho(`${p}_tecla${k}_${sufixo}`, `Tecla ${k}`, 'tampa', op.x, '-10', origemZ, '18', String(altura), '4', material, '2', FACE_TECLA, {
        ...base,
        quando: cond(op.quando, `tensao == ${tensao}`)!,
        ...(op.repetir !== undefined ? { repetir: op.repetir } : {}),
      }));
    }
  }
  return saida;
}

/** Teclas empilhadas na vertical com fenda e leve inclinação, uma família de corpo por tecla (repetição pelo nº de teclas). */
export function teclasRepetidas(op: OpcoesSlot, quantidadeExpr: string): Corpo[] {
  const altura = `(min(32, A - 20) - (n - 1) * 2) / n`;
  const z = `hInst + A / 2 + ((n + 1) / 2 - i) * (${altura} + 2)`;
  const largura = 'min(18, L - 24)';
  const extraBase = { arred: '1', repetir: quantidadeExpr };
  if (op.moderno === false) {
    return [
      retalho(`${op.prefixo}_tecla`, 'Tecla do interruptor', 'tampa', op.x, '-10', z, largura, altura, '4', MAT_PLACA_BRANCA, '2', FACE_TECLA, {
        ...extraBase,
        ...(op.quando !== undefined ? { quando: op.quando } : {}),
      }),
    ];
  }
  return [
    retalho(`${op.prefixo}_tecla_clara`, 'Tecla do interruptor (127 V)', 'tampa', op.x, '-10', z, largura, altura, '4', MAT_PLACA_BRANCA, '2', FACE_TECLA, {
      ...extraBase,
      quando: cond(op.quando, 'tensao == 127')!,
    }),
    retalho(`${op.prefixo}_tecla_vermelha`, 'Tecla do interruptor (220 V)', 'tampa', op.x, '-10', z, largura, altura, '4', MAT_MODULO_VERMELHO, '2', FACE_TECLA, {
      ...extraBase,
      quando: cond(op.quando, 'tensao == 220')!,
    }),
  ];
}
