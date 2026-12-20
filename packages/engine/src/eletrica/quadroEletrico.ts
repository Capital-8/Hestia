import { ehQuadro, familiaDaBiblioteca, ID_QUADRO_ELETRICO, isComponent, newId, notaDe, type Command, type Component, type Familia, type Id, type Project } from '@hestia/model';
import { faceDaParede, poseNaFace, type LadoDaParede } from './paredeEletrica.ts';
import { valorDaFamilia } from './alturasPontos.ts';

/*
 * Quadro de distribuição na parede (ficha M54): mesma colocação da M51 (face da parede, frente rente e corpo entrando), mas o
 * quadro é a própria caixa: sem caixa 4x2 e sem `caixaId`. O CENTRO fica na altura da nota `altura.quadroCentro` (valor típico
 * de mercado, a conferir) e o quadro ganha o nome livre seguinte ("QD1", "QD2"...) registrado em `Project.quadrosEletricos`.
 */

// CONFERIR: valor típico de mercado (conferir)
const ALTURA_CENTRO_PADRAO = 1500;

export interface OpcoesQuadroNaParede {
  paredeId: Id;
  /** Distância (m) do início `a` da parede até o centro do quadro, sobre o eixo. */
  posicaoAoLongo: number;
  nivelId: Id;
  lado?: LadoDaParede;
  /** Número de posições de disjuntor (parâmetro `posicoes`); ausente = o padrão da família. */
  posicoes?: number;
  tipoId?: Id | null;
  novoId?: (prefixo: string) => Id;
}

export interface PlanoQuadroNaParede {
  ok: boolean;
  motivo?: string;
  familias: Familia[];
  criar: Component[];
  quadroId?: Id;
  nome?: string;
  alturaCentroMm?: number;
}

const recusa = (motivo: string): PlanoQuadroNaParede => ({ ok: false, motivo, familias: [], criar: [] });

/** Nome livre "QDn": o menor n que nenhum quadro do projeto usa ainda. */
export function proximoNomeDeQuadro(p: Project): string {
  const usados = new Set(Object.values(p.quadrosEletricos ?? {}).map((q) => q.nome));
  for (const e of Object.values(p.elements)) if (isComponent(e) && ehQuadro(e) && e.mark) usados.add(e.mark);
  let n = 1;
  while (usados.has(`QD${n}`)) n += 1;
  return `QD${n}`;
}

/** Planeja o quadro na parede sem alterar o projeto. */
export function planejarQuadroNaParede(p: Project, o: OpcoesQuadroNaParede): PlanoQuadroNaParede {
  const rf = faceDaParede(p, o.paredeId, o.nivelId, o.lado ?? 'esquerda');
  if (!rf.ok) return recusa(rf.motivo);
  const face = rf.face;
  if (!Number.isFinite(o.posicaoAoLongo) || o.posicaoAoLongo < 0 || o.posicaoAoLongo > face.comprimento) return recusa('A posição está fora da parede.');
  const doProjeto = p.componentFamilies?.[ID_QUADRO_ELETRICO];
  const familia = doProjeto ?? familiaDaBiblioteca(ID_QUADRO_ELETRICO);
  if (!familia) return recusa('A família do quadro não está na biblioteca.');
  const tipoId = o.tipoId ?? null;
  const L = valorDaFamilia(familia, tipoId, 'L', 400);
  const altura = notaDe(p, 'altura.quadroCentro');
  const centroMm = Number.isFinite(altura) ? altura : ALTURA_CENTRO_PADRAO;
  const id = (o.novoId ?? newId)('cm');
  const nome = proximoNomeDeQuadro(p);
  const values: NonNullable<Component['values']> = { ...(o.posicoes !== undefined ? { posicoes: o.posicoes } : {}), hInst: centroMm };
  const quadro: Component = {
    id, kind: 'component', familyId: familia.id, typeId: tipoId, levelId: o.nivelId, order: 0,
    ...poseNaFace(face, o.posicaoAoLongo, L), z: 0, mirrored: false, mark: nome, values,
  };
  return { ok: true, familias: doProjeto ? [] : [structuredClone(familia)], criar: [quadro], quadroId: id, nome, alturaCentroMm: centroMm };
}

/** Comandos do plano: família, quadro e o nome registrado em `quadrosEletricos`. */
export function comandosDoQuadro(plano: PlanoQuadroNaParede): Command[] {
  if (!plano.ok || plano.quadroId === undefined || plano.nome === undefined) return [];
  const cmds: Command[] = plano.familias.map((family): Command => ({ type: 'upsertFamily', family }));
  for (const c of plano.criar) {
    const { order: _ordem, ...component } = c;
    void _ordem;
    cmds.push({ type: 'addComponent', component });
  }
  cmds.push({ type: 'renameQuadroEletrico', id: plano.quadroId, nome: plano.nome });
  return cmds;
}
