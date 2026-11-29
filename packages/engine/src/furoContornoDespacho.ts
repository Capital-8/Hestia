import { outline, openingShapeOf, validateOpeningShape, type OpeningShapeInput, type OPt, type OpeningShape } from '@hestia/model';
import type { OpeningGeometry } from './types.ts';

/**
 * Despacho do furo da parede (docs/estudo-esquadrias/24): vão retangular segue o caminho de sempre (retângulo por faixa de
 * altura, `resolve.ts`); vão com forma de contorno livre segue o caminho novo (booleana 3D em Rust, `furo_contorno_furar`).
 *
 * O caminho novo só vale com um CLIENTE instalado (`definirClienteFuroContorno`). Hoje ninguém o instala (o cliente TypeScript
 * da ABI é de outra entrega), então toda rota é 'retangular' e os números são os de antes. O contrato abaixo espelha o layout
 * da ABI (docs/estudo-esquadrias/21 §4 e §5): x ao longo da parede, y na espessura, z para cima, metros.
 */

/** Um vão com forma, no referencial da parede (origem do contorno = meio da base do vão). */
export interface VaoComContorno {
  openingId: string;
  /** Anel [x, z] anti-horário e aberto, relativo à origem do vão. */
  contorno: readonly OPt[];
  /** Posição x da origem do contorno ao longo da parede (a partir de `a`): o `offset` do vão. */
  x: number;
  /** Cota z da origem do contorno acima da base da parede: o peitoril. */
  soleira: number;
}

export interface PedidoFuroParede {
  wallId: string;
  comprimento: number;
  altura: number;
  /** Espessura de cada camada em y crescente. */
  espessuras: readonly number[];
  vaos: readonly VaoComContorno[];
}

/** Malha de uma camada já furada (a mesma de `MalhaCamada` do Rust). Índices locais à camada. */
export interface MalhaCamadaFurada {
  y0: number;
  y1: number;
  vertices: Float64Array;
  indices: Uint32Array;
  volume: number;
  volumeSemFuro: number;
}

export interface ResultadoFuroParede {
  camadas: MalhaCamadaFurada[];
  volume: number;
  volumeRemovido: number;
}

/**
 * Alvo do furo da troca atômica (docs/estudo-esquadrias/25 e 26): UMA camada da parede = prismas em planta pós-junção, um por
 * faixa de altura. Anéis em [u, s] (u ao longo da parede, s na espessura), `z0`/`z1` relativos à base da parede. Espelha a ABI
 * `furo_prisma_furar`; no máximo 32 prismas por pedido (limite da ABI).
 */
export interface CamadaPrismaPedido {
  poligonos: Array<Array<Array<[number, number]>>>;
  z0: number;
  z1: number;
  /** Topo inclinado em u (perfil superior da parede, docs/estudo-esquadrias/33): `z(u) = h0 + (h1 - h0)(u - t0)/(t1 - t0)`; `z1` é o maior. */
  topo?: { t0: number; t1: number; h0: number; h1: number };
}

export interface PedidoFuroPrisma {
  wallId: string;
  camadas: CamadaPrismaPedido[];
  vaos: readonly VaoComContorno[];
  /**
   * Parede curva (docs/estudo-esquadrias/33 §4): raio assinado do eixo `k * R` (`k = +1` com o centro à direita de a -> b). Os anéis
   * de planta estão no referencial local da parede (origem em `a`, `u` = tangente em `a`), `x` dos vãos é o comprimento de eixo
   * e cada vão é cortado em leque radial. Ausente = parede reta.
   */
  raio?: number;
  /**
   * Parede inclinada RETA (docs/esquadrias/FURO-INCLINADO §4): inclinação em graus, com sinal. Os contornos dos vãos em `vaos`
   * já vêm comprimidos em z por `cos(tilt)`; `sRef` é o meio da espessura da parede (referência do cisalhamento). O volume
   * devolvido é o do pré-mapa — quem monta a camada converte para o mundo (`1/cos`).
   */
  tilt?: number;
  sRef?: number;
}

/** Malha furada de um prisma (x = u, y = s, z relativo à base da parede). Índices locais ao prisma. */
export interface MalhaPrismaFurada {
  z0: number;
  z1: number;
  vertices: ArrayLike<number>;
  indices: ArrayLike<number>;
  volume: number;
  volumeSemFuro: number;
}

export interface ResultadoFuroPrisma {
  camadas: MalhaPrismaFurada[];
  volume: number;
  volumeRemovido: number;
}

/**
 * Retorno do acabamento que segue o contorno (`retorno_do_vao`, `ModoRetorno::Contorno`, docs/estudo-esquadrias/22 §1).
 * `espessura` e `recuo` (soma das camadas envolventes entre esta e o núcleo) vêm do tipo de parede; `y0`/`y1` é a faixa de s.
 */
export interface PedidoRetornoVao {
  contorno: readonly OPt[];
  x: number;
  soleira: number;
  espessura: number;
  recuo: number;
  y0: number;
  y1: number;
  /**
   * Vão que toca o piso: o retorno não reveste a soleira (ombreiras até o piso e verga ou arco), a regra do retorno do vão
   * retangular (docs/estudo-esquadrias/33 §2.1).
   */
  semBase?: boolean;
  /** Polígonos de planta [u, s] onde o retorno pode existir (pegada menos as paredes vizinhas, em canto); ausente = sem recorte. */
  recorte?: Array<Array<Array<[number, number]>>>;
  /** Parede curva: raio assinado do eixo; `x` é o comprimento de eixo, `y0`/`y1` a lateral s e a malha sai no referencial local. */
  raio?: number;
}

/** Pedido de medição da parede furada (`furo_quant_parede`): placa `comprimento x altura` com os contornos dos vãos. */
export interface PedidoQuantParede {
  wallId: string;
  comprimento: number;
  altura: number;
  vaos: readonly VaoComContorno[];
}

/** O que o engine usa da medição: área do contorno na face, área de face líquida e volume líquido (uma camada de 0,1 m). */
export interface ResultadoQuantParede {
  // units-ok: comentário
  /** Área do(s) contorno(s) na face, recortada pela placa (m²). */
  areaFuroNaFace: number;
  /** Área de face líquida da placa (`comprimento x altura` menos o furo, medida na malha). */
  areaFaceLiquida: number;
}

export interface ResultadoRetornoVao {
  vertices: ArrayLike<number>;
  indices: ArrayLike<number>;
  volume: number;
  areaExposta: number;
}

/**
 * Porta do cliente do furo. `null` = não conseguiu (o chamador cai no caminho retangular). Os dois últimos métodos são
 * opcionais: sem `furarPrisma` o vão com forma fura em retângulo na hora de montar a camada; sem `retornoDoVao` não há retorno.
 */
export interface ClienteFuroContorno {
  furarParede(pedido: PedidoFuroParede): ResultadoFuroParede | null;
  furarPrisma?(pedido: PedidoFuroPrisma): ResultadoFuroPrisma | null;
  retornoDoVao?(pedido: PedidoRetornoVao): ResultadoRetornoVao | null;
  /** Área de face líquida real da parede com vão de contorno (`furo_quant_parede`); sem ela a área de face cai em volume ÷ espessura. */
  quantificarParede?(pedido: PedidoQuantParede): ResultadoQuantParede | null;
  /** O cliente aceita prisma com topo inclinado (`CamadaPrismaPedido.topo`): parede com perfil superior pode ir por contorno. */
  topoInclinado?: boolean;
  /**
   * O cliente fura e faz o retorno em parede CURVA (`PedidoFuroPrisma.raio`, `PedidoRetornoVao.raio`): o vão com forma em parede
   * de eixo em arco vai por contorno, cortado em leque radial. Sem ele fica retangular (motivo `parede-curva`).
   */
  curva?: boolean;
  /**
   * O cliente fura parede INCLINADA RETA (`PedidoFuroPrisma.tilt`/`sRef`): o vão com forma vai por contorno com o cortador
   * oblíquo (prisma perpendicular às faces, docs/esquadrias/FURO-INCLINADO). Sem ele a inclinada fica retangular (motivo
   * `parede-inclinada`); a curva inclinada continua retangular nesta entrega.
   */
  inclinada?: boolean;
}

let cliente: ClienteFuroContorno | null = null;
let versao = 0;
const memo = new Map<string, unknown>();
const MEMO_LIMITE = 256;

/** Instala (ou, com `null`, remove) o cliente do furo por contorno. É o ponto de injeção; sem ele tudo segue retangular. */
export function definirClienteFuroContorno(c: ClienteFuroContorno | null): void {
  cliente = c;
  versao++;
  memo.clear();
}

/** Muda a cada troca de cliente: entra nas chaves de cache de quem guarda o resultado do furo (3D). */
export const versaoClienteFuro = (): number => versao;

function memoizado<T>(chave: string, f: () => T): T {
  if (memo.has(chave)) return memo.get(chave) as T;
  const r = f();
  if (memo.size >= MEMO_LIMITE) memo.delete(memo.keys().next().value as string);
  memo.set(chave, r);
  return r;
}

/** Fura uma camada (prismas pós-junção) pelo cliente; `null` sem cliente, sem `furarPrisma`, sem vão ou em falha. Com memo por conteúdo. */
export function furarPrismaPorContorno(pedido: PedidoFuroPrisma): ResultadoFuroPrisma | null {
  const c = cliente;
  if (!c?.furarPrisma || pedido.vaos.length === 0 || pedido.camadas.length === 0) return null;
  return memoizado(`p|${JSON.stringify(pedido)}`, () => c.furarPrisma!(pedido));
}

/** Retorno do acabamento no contorno pelo cliente (memo); `null` sem cliente, sem `retornoDoVao` ou em falha. */
export function retornoPorContorno(pedido: PedidoRetornoVao): ResultadoRetornoVao | null {
  const c = cliente;
  if (!c?.retornoDoVao) return null;
  return memoizado(`r|${JSON.stringify(pedido)}`, () => c.retornoDoVao!(pedido));
}

/** Medição da placa furada pelo cliente (memo); `null` sem cliente, sem `quantificarParede` ou em falha. */
export function quantificarParedePorContorno(pedido: PedidoQuantParede): ResultadoQuantParede | null {
  const c = cliente;
  if (!c?.quantificarParede || pedido.vaos.length === 0) return null;
  return memoizado(`q|${JSON.stringify(pedido)}`, () => c.quantificarParede!(pedido));
}

/** O cliente instalado, ou `null` (o padrão). */
export const clienteFuroContorno = (): ClienteFuroContorno | null => cliente;

/**
 * `{ forma }` para `openingGeometry`: a forma efetiva do vão quando existe e é válida; `{}` (retangular) quando o tipo não tem
 * forma ou ela é inválida (o aviso `forma-vao-invalida` aponta o problema, o vão continua retangular).
 */
export function formaDoVao(t: OpeningShapeInput, height?: number): { forma?: OpeningShape } {
  const s = openingShapeOf(t, height);
  return s && validateOpeningShape(s).length === 0 ? { forma: s } : {};
}

/** Contexto da parede hospedeira que decide se o caminho de contorno é aplicável. */
export interface ParedeDoFuro {
  /** Inclinação da parede (graus); ≠ 0 não é suportada no caminho de contorno. */
  tilt?: number;
  /** Topo ou base em perfil (telhado, piso, laje): o prisma de planta é plano; só o cliente com `topoInclinado` o atende, senão fica retangular. */
  perfil?: boolean;
  /** Parede do mesmo cluster é inclinada: a junção inclinada refaz as faixas, fica no caminho retangular. */
  clusterInclinado?: boolean;
  /** Vão com plano VERTICAL (topo e base horizontais) numa parede inclinada: o contorno só corta o prisma perpendicular, fica retangular. */
  planoVertical?: boolean;
}

/** Motivo de o vão com forma NÃO ir pelo contorno (para o aviso e a documentação). */
export type MotivoRetangular = 'sem-forma' | 'sem-cliente' | 'parede-curva' | 'parede-curva-com-perfil' | 'parede-inclinada' | 'parede-com-perfil' | 'cluster-inclinado';

export interface RotaDoVao {
  via: 'retangular' | 'contorno';
  motivo?: MotivoRetangular;
}

/**
 * Decide o caminho do furo de UM vão. 'contorno' exige forma válida, cliente instalado e parede vertical ou inclinada RETA (com
 * `cliente.inclinada`), sem junção inclinada; parede curva exige `cliente.curva` e não aceita perfil (docs/estudo-esquadrias/33
 * §4); a curva INCLINADA fica retangular nesta entrega (docs/esquadrias/FURO-INCLINADO §6).
 */
export function rotaDoVao(g: Pick<OpeningGeometry, 'forma' | 'curve'>, parede: ParedeDoFuro = {}): RotaDoVao {
  if (!g.forma) return { via: 'retangular', motivo: 'sem-forma' };
  if (parede.clusterInclinado) return { via: 'retangular', motivo: 'cluster-inclinado' };
  // Parede inclinada reta: só o cliente com o cortador oblíquo (`inclinada`) fura pela forma. A curva inclinada continua no
  // retângulo, e o topo/perfil (que a ABI inclinada não recebe) também.
  if (parede.tilt) {
    if (parede.planoVertical || parede.perfil || !cliente?.inclinada) return { via: 'retangular', motivo: 'parede-inclinada' };
    // Parede inclinada curva (EV-INCL-3): precisa do cliente com `curva` também (o cortador radial e o oblíquo juntos).
    if (g.curve && !cliente?.curva) return { via: 'retangular', motivo: 'parede-inclinada' };
    return { via: 'contorno' };
  }
  // Parede curva (docs/estudo-esquadrias/33 §4): o prisma é a planta em setor e o cortador é radial; o perfil de topo/base depende
  // de t (comprimento de eixo), não de um plano em u, então fica retangular.
  if (g.curve && parede.perfil) return { via: 'retangular', motivo: 'parede-curva-com-perfil' };
  // Perfil de topo/base: o prisma de planta é plano em z0 e z1, então só o cliente com topo inclinado (docs/estudo-esquadrias/33 §3) o atende.
  if (parede.perfil && !cliente?.topoInclinado) return { via: 'retangular', motivo: 'parede-com-perfil' };
  if (!cliente) return { via: 'retangular', motivo: 'sem-cliente' };
  if (g.curve && !cliente.curva) return { via: 'retangular', motivo: 'parede-curva' };
  return { via: 'contorno' };
}

/** Separa os vãos de uma parede pelo caminho do furo. Os retangulares seguem em `resolve.ts` sem mudança. */
export function vaosPorRota(opens: readonly OpeningGeometry[], wallId: string, parede: ParedeDoFuro = {}): { retangulares: OpeningGeometry[]; comContorno: OpeningGeometry[] } {
  const retangulares: OpeningGeometry[] = [];
  const comContorno: OpeningGeometry[] = [];
  for (const g of opens) {
    if (g.hostId !== wallId) continue;
    (rotaDoVao(g, parede).via === 'contorno' ? comContorno : retangulares).push(g);
  }
  return { retangulares, comContorno };
}

/** Monta o pedido do furo para os vãos com contorno de uma parede (o contorno vem de `outline`, cordas de 1 mm). */
export function pedidoFuroDaParede(wallId: string, parede: { comprimento: number; altura: number; espessuras: readonly number[] }, vaos: readonly OpeningGeometry[]): PedidoFuroParede {
  return {
    wallId,
    comprimento: parede.comprimento,
    altura: parede.altura,
    espessuras: parede.espessuras,
    vaos: vaos.filter((g) => g.forma).map((g) => ({ openingId: g.openingId, contorno: outline(g.forma!), x: g.offset, soleira: g.sill })),
  };
}

/**
 * Fura a parede pelo cliente instalado. `null` quando não há cliente, não há vão com contorno ou o cliente falha: o chamador
 * mantém o caminho retangular.
 */
export function furarParedePorContorno(pedido: PedidoFuroParede): ResultadoFuroParede | null {
  if (!cliente || pedido.vaos.length === 0) return null;
  return cliente.furarParede(pedido);
}
