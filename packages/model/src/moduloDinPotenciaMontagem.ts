import {
  FORMATOS_FUSIVEL,
  TAMANHOS_CARCACA,
  TIPOS_MODULO_POTENCIA,
  diametroCaboDoModulo,
  dimensoesModuloPotencia,
  tamanhoCarcacaPorCorrente,
  type DimensoesModuloPotencia,
  type OpcoesDimensaoPotencia,
} from './moduloDinPotenciaDados.ts';
import type { DisposicaoModuloQuadro, ModuloQuadro } from './quadroModulos.ts';


/*
 * Posição de potência do disjuntor de caixa moldada no espelho do quadro (ficha elet-disjuntores-potencia): o módulo
 * NÃO vai no trilho DIN; fica fixado na placa de montagem na parte inferior/lateral do espelho, na posição escolhida
 * (canto inferior-esquerdo em mm). Valida se cabe no espelho e se não sobrepõe trilhos nem outros módulos.
 * Funções puras, sem depender do projeto; as medidas vêm dos dados editáveis do módulo.
 */

export interface OpcoesPotenciaModulo {
  tipo: string;
  polos: number;
  corrente?: number;
  fusivel?: string;
  tamanhoCarcaca?: string;
  dimensoesPotenciaMm?: Partial<DimensoesModuloPotencia>;
  posicaoPotenciaMm?: { x: number; z: number };
}

export interface RetanguloPotenciaMm {
  x: number;
  z: number;
  largura: number;
  altura: number;
}

export interface DisposicaoParaPotencia {
  L: number;
  A: number;
  P: number;
  trilhos: number;
  posicoesPorTrilho: number;
}

export interface ProblemaPotencia {
  codigo: 'quadro-potencia-fora-espelho' | 'quadro-potencia-sobrepoe-trilho' | 'quadro-potencia-sobrepoe-modulo';
  mensagem: string;
}

export function ehTipoModuloPotencia(tipo: string): boolean {
  return (TIPOS_MODULO_POTENCIA as readonly string[]).includes(tipo);
}

/** Caixa moldada é o único tipo fixado fora do trilho, na posição de potência do espelho. */
export function ehModuloDePotencia(tipo: string): boolean {
  return tipo === 'CAIXA_MOLDADA';
}

export function opcoesDimensaoDoModulo(m: OpcoesPotenciaModulo): OpcoesDimensaoPotencia {
  return {
    ...(m.corrente !== undefined ? { corrente: m.corrente } : {}),
    ...(m.fusivel !== undefined ? { fusivel: m.fusivel } : {}),
    ...(m.tamanhoCarcaca !== undefined ? { tamanhoCarcaca: m.tamanhoCarcaca } : {}),
    ...(m.dimensoesPotenciaMm !== undefined ? { dimensoesPotenciaMm: m.dimensoesPotenciaMm } : {}),
  };
}

export function dimensoesPotenciaDoModulo(m: OpcoesPotenciaModulo): DimensoesModuloPotencia | undefined {
  return dimensoesModuloPotencia(m.tipo, m.polos, opcoesDimensaoDoModulo(m));
}

export function diametroCaboPotenciaDoModulo(m: OpcoesPotenciaModulo): number {
  return diametroCaboDoModulo(m.tipo, opcoesDimensaoDoModulo(m));
}

export function tamanhoCarcacaDoModulo(m: OpcoesPotenciaModulo): string {
  const informado = m.tamanhoCarcaca;
  if (informado === 'pequena' || informado === 'media' || informado === 'grande') return informado;
  return tamanhoCarcacaPorCorrente(m.corrente ?? 0);
}

/** Retângulos ocupados pelos trilhos DIN (largura completa do trilho, 35 mm de altura). */
export function retangulosDosTrilhos(d: DisposicaoParaPotencia): RetanguloPotenciaMm[] {
  const trilhos = Math.max(1, Math.round(d.trilhos));
  const porTrilho = Math.max(1, Math.round(d.posicoesPorTrilho));
  const xBase = (d.L - porTrilho * 18) / 2;
  const out: RetanguloPotenciaMm[] = [];
  for (let i = 0; i < trilhos; i += 1) {
    const centro = d.A - 70 - i * 120;
    out.push({ x: xBase, z: centro - 17.5, largura: porTrilho * 18, altura: 35 });
  }
  return out;
}

export function retanguloCabeNoEspelho(r: RetanguloPotenciaMm, d: DisposicaoParaPotencia): boolean {
  const eps = 1e-6;
  return r.x >= -eps && r.z >= -eps && r.x + r.largura <= d.L + eps && r.z + r.altura <= d.A + eps;
}

export function retangulosSeSobrepoem(a: RetanguloPotenciaMm, b: RetanguloPotenciaMm): boolean {
  const eps = 1e-6;
  return a.x < b.x + b.largura - eps && b.x < a.x + a.largura - eps
    && a.z < b.z + b.altura - eps && b.z < a.z + a.altura - eps;
}

/** Primeiro lugar livre na parte inferior/lateral do espelho, sem sobrepor trilhos nem retângulos ocupados. */
export function posicaoLivreParaPotencia(
  d: DisposicaoParaPotencia,
  largura: number,
  altura: number,
  ocupados: readonly RetanguloPotenciaMm[] = [],
): { x: number; z: number; ok: boolean } {
  const trilhos = retangulosDosTrilhos(d);
  const bloqueios = [...trilhos, ...ocupados];
  const maxX = Math.max(0, d.L - largura);
  const maxZ = Math.max(0, d.A - altura);
  const livre = (x: number, z: number): boolean => {
    const r = { x, z, largura, altura };
    if (!retanguloCabeNoEspelho(r, d)) return false;
    return !bloqueios.some((b) => retangulosSeSobrepoem(r, b));
  };
  const tentar = (x: number, z: number): { x: number; z: number; ok: boolean } | null => {
    const rx = Math.round(Math.min(maxX, Math.max(0, x)) * 1000) / 1000;
    const rz = Math.round(Math.min(maxZ, Math.max(0, z)) * 1000) / 1000;
    return livre(rx, rz) ? { x: rx, z: rz, ok: true } : null;
  };
  // Cantos e faixa inferior primeiro (uso típico), depois lateral e o restante do espelho em passos de 5 mm.
  const preferidos: Array<[number, number]> = [
    [0, 0], [maxX, 0], [0, maxZ], [maxX, maxZ],
  ];
  for (const [x, z] of preferidos) {
    const achado = tentar(x, z);
    if (achado) return achado;
  }
  const passo = 5;
  for (let z = 0; z <= maxZ + 1e-9; z += passo) {
    for (let x = 0; x <= maxX + 1e-9; x += passo) {
      const achado = tentar(x, z);
      if (achado) return achado;
    }
  }
  return { x: 0, z: 0, ok: false };
}

/** Posição efetiva do módulo de potência: a explícita ou a primeira livre encontrada; se não houver, 0,0 (validação acusa). */
export function posicaoEfetivaPotencia(
  m: OpcoesPotenciaModulo,
  d: DisposicaoParaPotencia,
  ocupados: readonly RetanguloPotenciaMm[] = [],
): { x: number; z: number; largura: number; altura: number; profundidade: number } | undefined {
  if (!ehModuloDePotencia(m.tipo)) return undefined;
  const dim = dimensoesPotenciaDoModulo(m);
  if (!dim) return undefined;
  const pos = m.posicaoPotenciaMm;
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
    return { x: pos.x, z: pos.z, largura: dim.larguraMm, altura: dim.alturaMm, profundidade: dim.profundidadeMm };
  }
  const livre = posicaoLivreParaPotencia(d, dim.larguraMm, dim.alturaMm, ocupados);
  return { x: livre.x, z: livre.z, largura: dim.larguraMm, altura: dim.alturaMm, profundidade: dim.profundidadeMm };
}

export interface ModuloDispostoParaPotencia {
  moduloId: string;
  tipo: string;
  larguraMm: number;
  alturaMm: number;
  xInicioMm: number;
  zCentroMm: number;
}

/**
 * Valida os módulos de caixa moldada contra o espelho e contra trilhos, módulos DIN e outras caixas moldadas.
 * `dispostos` deve trazer a disposição dos módulos (com a caixa moldada já na posição efetiva).
 */
export function problemasDePotenciaNoQuadro(
  modulos: readonly (OpcoesPotenciaModulo & { id: string })[],
  d: DisposicaoParaPotencia,
  dispostos: readonly ModuloDispostoParaPotencia[],
): Array<ProblemaPotencia & { moduloId?: string }> {
  const out: Array<ProblemaPotencia & { moduloId?: string }> = [];
  const trilhos = retangulosDosTrilhos(d);
  const rectDe = new Map<string, RetanguloPotenciaMm>();
  for (const x of dispostos) {
    rectDe.set(String(x.moduloId), { x: x.xInicioMm, z: x.zCentroMm - x.alturaMm / 2, largura: x.larguraMm, altura: x.alturaMm });
  }
  for (const m of modulos) {
    if (!ehModuloDePotencia(m.tipo)) continue;
    const rect = rectDe.get(String(m.id));
    if (!rect) continue;
    if (!retanguloCabeNoEspelho(rect, d)) {
      out.push({
        codigo: 'quadro-potencia-fora-espelho',
        moduloId: m.id,
        mensagem: `A caixa moldada "${m.id}" não cabe no espelho do quadro (${d.L} × ${d.A} mm): ocupa x ${rect.x}–${rect.x + rect.largura} e z ${rect.z}–${rect.z + rect.altura} mm.`,
      });
    }
    if (trilhos.some((t) => retangulosSeSobrepoem(rect, t))) {
      out.push({
        codigo: 'quadro-potencia-sobrepoe-trilho',
        moduloId: m.id,
        mensagem: `A caixa moldada "${m.id}" sobrepõe um trilho DIN do quadro; escolha outra posição de potência.`,
      });
    }
    for (const outro of dispostos) {
      if (String(outro.moduloId) === String(m.id)) continue;
      const rOutro = rectDe.get(String(outro.moduloId));
      if (!rOutro) continue;
      if (retangulosSeSobrepoem(rect, rOutro)) {
        out.push({
          codigo: 'quadro-potencia-sobrepoe-modulo',
          moduloId: m.id,
          mensagem: `A caixa moldada "${m.id}" sobrepõe o módulo "${outro.moduloId}" no espelho do quadro.`,
        });
      }
    }
  }
  return out;
}

/** Campos comuns copiados para a disposição de um módulo (trazidos para cá para manter `quadroModulos.ts` enxuto). */
export function dadosComunsDaDisposicao(m: ModuloQuadro, ordem: number) {
  return {
    moduloId: m.id,
    tipo: m.tipo,
    polos: m.polos,
    corrente: m.corrente,
    ...(m.circuitoId !== undefined ? { circuitoId: m.circuitoId } : {}),
    ...(m.circuitosIds !== undefined ? { circuitosIds: [...m.circuitosIds] } : {}),
    curva: m.curva === 'B' || m.curva === 'D' ? m.curva : ('C' as const),
    ligado: m.ligado !== false,
    ...(m.fase !== undefined ? { fase: m.fase } : {}),
    ...(m.rotulo !== undefined ? { rotulo: m.rotulo } : {}),
    ...(m.capacidadeInterrupcaoKa !== undefined ? { capacidadeInterrupcaoKa: m.capacidadeInterrupcaoKa } : {}),
    ...(m.cor !== undefined ? { cor: m.cor } : {}),
    ...(m.tamanhoCarcaca !== undefined ? { tamanhoCarcaca: m.tamanhoCarcaca } : {}),
    ...(m.dimensoesPotenciaMm !== undefined ? { dimensoesPotenciaMm: { ...m.dimensoesPotenciaMm } } : {}),
    ...(m.posicaoPotenciaMm !== undefined ? { posicaoPotenciaMm: { ...m.posicaoPotenciaMm } } : {}),
    ...(m.fusivel !== undefined ? { fusivel: m.fusivel } : {}),
    ordem,
  };
}

/** Disposição da caixa moldada: fora dos trilhos, na posição de potência escolhida/livre, com bornes grandes. */
export function disposicaoDePotencia(
  m: ModuloQuadro,
  dim: DimensoesModuloPotencia,
  o: DisposicaoParaPotencia,
  ocupadas: RetanguloPotenciaMm[],
  ordem: number,
): DisposicaoModuloQuadro {
  const pos = posicaoEfetivaPotencia(m, o, ocupadas);
  const px = pos?.x ?? 0;
  const pz = pos?.z ?? 0;
  const largura = dim.larguraMm;
  const altura = dim.alturaMm;
  ocupadas.push({ x: px, z: pz, largura, altura });
  const xCentroMm = px + largura / 2;
  const zCentroMm = pz + altura / 2;
  const yFrontal = Math.max(4, (o.P - dim.profundidadeMm) / 2);
  const yCentro = yFrontal + dim.profundidadeMm / 2;
  const diametro = diametroCaboDoModulo(m.tipo, m);
  return {
    ...dadosComunsDaDisposicao(m, ordem),
    trilho: 0,
    indice: ocupadas.length - 1,
    slot: 0,
    larguraMm: largura,
    alturaMm: altura,
    profundidadeMm: dim.profundidadeMm,
    xInicioMm: px,
    xCentroMm,
    yFrontalMm: yFrontal,
    zCentroMm,
    borneEntrada: {
      id: `borne_entrada_${m.id}`,
      nome: `Borne de entrada (topo) do módulo ${m.id}`,
      posicao: [xCentroMm, yCentro, pz + altura],
      direcao: [0, 0, 1],
      diametroCaboMm: diametro,
    },
    borneSaida: {
      id: `borne_saida_${m.id}`,
      nome: `Borne de saída (base) do módulo ${m.id}`,
      posicao: [xCentroMm, yCentro, pz],
      direcao: [0, 0, -1],
      diametroCaboMm: diametro,
    },
  };
}

/** Validação dos campos aditivos dos módulos novos, no mesmo formato dos problemas do quadro. */
export function problemasDosCamposPotencia(m: Record<string, unknown>, rotulo: string): Array<{ codigo: string; mensagem: string }> {
  const out: Array<{ codigo: string; mensagem: string }> = [];
  if (m.capacidadeInterrupcaoKa !== undefined && (typeof m.capacidadeInterrupcaoKa !== 'number' || !Number.isFinite(m.capacidadeInterrupcaoKa) || m.capacidadeInterrupcaoKa <= 0)) out.push({ codigo: 'quadro-modulo-capacidade', mensagem: `Módulo ${rotulo}: a capacidade de interrupção precisa ser um número maior que zero (kA).` });
  if (m.cor !== undefined && (typeof m.cor !== 'string' || m.cor.trim() === '')) out.push({ codigo: 'quadro-modulo-cor', mensagem: `Módulo ${rotulo}: a cor precisa ser texto.` });
  if (m.tamanhoCarcaca !== undefined && !(TAMANHOS_CARCACA as readonly string[]).includes(String(m.tamanhoCarcaca))) out.push({ codigo: 'quadro-modulo-carcaca', mensagem: `Módulo ${rotulo}: o tamanho da carcaça precisa ser pequena, média ou grande.` });
  if (m.fusivel !== undefined && !(FORMATOS_FUSIVEL as readonly string[]).includes(String(m.fusivel))) out.push({ codigo: 'quadro-modulo-fusivel', mensagem: `Módulo ${rotulo}: o fusível precisa ser 10x38 ou 14x51.` });
  if (m.dimensoesPotenciaMm !== undefined) {
    const d = m.dimensoesPotenciaMm as Record<string, unknown> | null;
    const ok = d !== null && typeof d === 'object' && ['larguraMm', 'alturaMm', 'profundidadeMm'].every((k) => d[k] === undefined || (typeof d[k] === 'number' && Number.isFinite(d[k] as number) && (d[k] as number) > 0));
    if (!ok) out.push({ codigo: 'quadro-modulo-dimensoes', mensagem: `Módulo ${rotulo}: as dimensões da caixa moldada precisam ser números maiores que zero (mm).` });
  }
  if (m.posicaoPotenciaMm !== undefined) {
    const pos = m.posicaoPotenciaMm as { x?: unknown; z?: unknown } | null;
    const ok = pos !== null && typeof pos === 'object' && typeof pos.x === 'number' && Number.isFinite(pos.x) && typeof pos.z === 'number' && Number.isFinite(pos.z);
    if (!ok) out.push({ codigo: 'quadro-modulo-potencia-posicao', mensagem: `Módulo ${rotulo}: a posição de potência precisa de x e z numéricos (mm).` });
  }
  return out;
}
