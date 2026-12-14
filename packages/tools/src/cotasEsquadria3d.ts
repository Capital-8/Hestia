import { isOpening, isWall, openingTypeById, wallBaseElevation, wallTopElevation, type Id } from '@hestia/model';
import { selectionDims } from './dims/registry.ts';
import type { DimContext, DimEditResult, TempDim } from './dims/types.ts';
import type { V3 } from './traco3d.ts';

/*
 * Cotas temporárias de apoio da PORTA/JANELA selecionada, no 3D (0.2.9). O cálculo é o MESMO da planta (`selectionDims`: distâncias
 * às extremidades/faces da parede, paredes adjacentes, esquadrias vizinhas e eixo, com as mesmas referências e trocas de
 * referência da sessão): aqui só se leva cada cota para o plano da parede, em z absoluto, para a vista 3D desenhar. A edição também
 * é a da planta (`TempDim.edit`): devolve os comandos que movem a esquadria, que a interface executa num só passo de desfazer.
 */

/** Distância (m) da linha de cota acima do vão (cabeça da esquadria), no plano da parede. */
const FOLGA_ACIMA_DO_VAO = 0.2;
/** Sobra mínima abaixo do topo da parede para a linha não sair da parede. */
const FOLGA_DO_TOPO = 0.05;

export interface CotaEsquadria3D {
  /** Chave estável da cota (a mesma da planta). */
  key: string;
  /** A cota da planta, intacta (valor, pontas, referências, `edit`). */
  dim: TempDim;
  /** Extremos da linha de cota, no plano da parede (z absoluto). */
  a: V3;
  b: V3;
  /** Valor em metros. */
  valor: number;
  /** Normal da parede (horizontal, unitária): a vista afasta a linha para o lado da câmera. */
  normal: V3;
  /** A cota aceita edição (a da planta aceita). */
  editavel: boolean;
}

/** O elemento selecionado é uma porta/janela? Devolve o id (só com UM selecionado, como na planta). */
export function esquadriaSelecionada(ctx: Pick<DimContext, 'project'>, selecao: readonly Id[]): Id | null {
  if (selecao.length !== 1) return null;
  const e = ctx.project.elements[selecao[0]!];
  return e && isOpening(e) ? e.id : null;
}

/**
 * Cotas de apoio da esquadria selecionada, no plano da parede hospedeira. Vazio sem esquadria, com seleção múltipla ou com as cotas
 * de seleção desligadas (como na planta). O nível do cálculo é o da parede hospedeira (a esquadria pode estar em outro pavimento).
 */
export function cotasDaEsquadriaNo3d(ctx: DimContext, selecao: readonly Id[]): CotaEsquadria3D[] {
  const id = esquadriaSelecionada(ctx, selecao);
  if (!id) return [];
  const proj = ctx.project;
  const op = proj.elements[id];
  if (!op || !isOpening(op)) return [];
  const parede = proj.elements[op.hostId];
  if (!parede || !isWall(parede)) return [];
  const dims = selectionDims({ ...ctx, levelId: parede.levelId }, [id]);
  if (dims.length === 0) return [];
  const tipo = openingTypeById(proj, op.typeId);
  const zBase = wallBaseElevation(proj, parede);
  const zTopo = wallTopElevation(proj, parede);
  const peitoril = op.sillOverride ?? tipo?.sill ?? 0;
  const cabeca = zBase + peitoril + (tipo?.height ?? 2.1);
  const z = Math.max(zBase + 0.1, Math.min(cabeca + FOLGA_ACIMA_DO_VAO, zTopo - FOLGA_DO_TOPO));
  const dx = parede.b.x - parede.a.x;
  const dy = parede.b.y - parede.a.y;
  const n = Math.hypot(dx, dy) || 1;
  const normal: V3 = [-dy / n, dx / n, 0];
  return dims.map((d) => ({
    key: d.key,
    dim: d,
    a: [d.a.x, d.a.y, z],
    b: [d.b.x, d.b.y, z],
    valor: d.value,
    normal,
    editavel: d.edit !== undefined,
  }));
}

/** Comandos que levam a cota ao valor digitado (em metros): a edição da planta, sem duplicar a regra. */
export function editarCotaEsquadria3d(cota: CotaEsquadria3D, valorM: number): DimEditResult {
  if (!cota.dim.edit) return { error: 'readonly' };
  return cota.dim.edit(valorM);
}
