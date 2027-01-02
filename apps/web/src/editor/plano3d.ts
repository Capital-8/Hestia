import {
  CONFIG_PLANO_PADRAO,
  nivelVizinho,
  normalParaQuemOlha,
  planoDaFace,
  planoDoEixo,
  planoEmPe,
  planoPorTresPontos,
  vistaDeFrenteDoPlano,
  type ConfigPlano3D,
  type EixoPlano,
  type ModoPlano3D,
  type PlanoLivre3D,
} from '@hestia/tools';
import type { Id } from '@hestia/model';
import { editor } from './controller.ts';
import { useUi } from './state.ts';
import { olharPara3D } from './vista3dAoVivo.ts';
import { cursorNoPlano3d, ultimaFaceNoCursor3d, useCapturaPlano3d, type V3c } from './plano3dCursor.ts';

export { cursorNoPlano3d, registrarCursorNoPlano3d, useCapturaPlano3d } from './plano3dCursor.ts';

/*
 * Plano de trabalho 3D na interface (0.2.9). A escolha vive em `useUi.options.plano3d` (o ambiente das ferramentas já lê as opções),
 * então qualquer ferramenta/inserção do 3D enxerga o mesmo plano. Padrão: nível ativo.
 */

export function configPlano3d(): ConfigPlano3D {
  return useUi.getState().options.plano3d ?? CONFIG_PLANO_PADRAO;
}

function gravar(cfg: ConfigPlano3D): void {
  useUi.setState((s) => ({ options: { ...s.options, plano3d: cfg }, previewTick: s.previewTick + 1 }));
}

/** Escolhe o modo; 'outroNivel' sem nível ainda parte do nível seguinte ao ativo. */
export function definirModoPlano3d(modo: ModoPlano3D): void {
  const atual = configPlano3d();
  // A grade, o plano livre criado e os guardados sobrevivem à troca de modo (voltar a 'Livre' traz o mesmo plano).
  const { modo: _m, nivelId: _n, ...guardado } = atual;
  if (modo === 'outroNivel') {
    const st = useUi.getState();
    const nivelId = atual.modo === 'outroNivel' && atual.nivelId ? atual.nivelId : nivelVizinho(editor.project, st.levelId, 1);
    gravar({ ...guardado, modo, nivelId });
    return;
  }
  const cursor = cursorNoPlano3d();
  if (modo === 'livre' && !atual.livre && cursor) {
    // Primeira vez no modo livre: começa com o plano em pé onde o cursor está (o caso mais pedido: "desenhar no vazio").
    gravar({ ...guardado, modo, livre: planoEmPe(cursor.ponto, cursor.direcao), nivelId: nivelParaLivre() });
    return;
  }
  gravar({ ...guardado, modo, ...(modo === 'livre' && atual.modo === 'livre' && atual.nivelId ? { nivelId: atual.nivelId } : {}) });
}

export function definirNivelDoPlano3d(nivelId: Id): void {
  gravar({ ...configPlano3d(), modo: 'outroNivel', nivelId });
}

const ORDEM: ModoPlano3D[] = ['nivel', 'face', 'outroNivel', 'livre'];

/** Tecla que alterna o modo (nível ativo -> face -> outro nível -> livre). */
export function alternarModoPlano3d(): ModoPlano3D {
  const prox = ORDEM[(ORDEM.indexOf(configPlano3d().modo) + 1) % ORDEM.length]!;
  definirModoPlano3d(prox);
  return prox;
}

/* ---------------------------------------------------------------------------------------------------------------------------
 * Plano LIVRE (proposta/plano-trabalho-3d): em pé, 3 pontos, eixo e face fixada. O último ponto do cursor sobre o plano e a
 * direção do olhar são anotados pela prévia do plano (`tresDPlanoTrabalho.ts`) a cada movimento; os botões e as teclas criam o
 * plano livre a partir deles, então "aponte e aperte" funciona sem clique extra.
 * ------------------------------------------------------------------------------------------------------------------------ */

type V3 = V3c;

/** Nível em que o plano livre grava: o do plano em que o cursor estava (o pavimento em que se está desenhando). */
function nivelParaLivre(): Id {
  return cursorNoPlano3d()?.plano.nivelId ?? useUi.getState().levelId;
}

function usarLivre(livre: PlanoLivre3D, nivelId: Id = nivelParaLivre()): void {
  const atual = configPlano3d();
  gravar({ ...atual, modo: 'livre', livre, nivelId });
}

/** "Em pé" (botão ou Shift+↑): plano vertical pelo ponto apontado, de frente para a câmera. Sem cursor ainda, não faz nada. */
export function levantarPlano3d(): boolean {
  const cursor = cursorNoPlano3d();
  if (!cursor) return false;
  usarLivre(planoEmPe(cursor.ponto, cursor.direcao));
  return true;
}

/** Plano perpendicular a X, Y ou Z pelo ponto apontado. */
export function planoNoEixo3d(eixo: EixoPlano): boolean {
  const cursor = cursorNoPlano3d();
  if (!cursor) return false;
  usarLivre(planoDoEixo(eixo, cursor.ponto));
  return true;
}

/** "Fixar face": a face sob o cursor vira o plano livre (fica mesmo com o mouse fora dela). Sem face sob o cursor, não faz nada. */
export function fixarFacePlano3d(): boolean {
  const pl = cursorNoPlano3d()?.plano.modo === 'face' ? cursorNoPlano3d()!.plano : ultimaFaceNoCursor3d();
  if (!pl || pl.modo !== 'face') return false;
  usarLivre(planoDaFace(pl.ponto, pl.normal), pl.nivelId);
  return true;
}

export function definirGradePlano3d(gradeM: number): void {
  const atual = configPlano3d();
  const { gradeM: _antiga, ...resto } = atual;
  gravar(gradeM > 0 ? { ...resto, gradeM } : resto);
}

/** Guarda o plano livre atual na lista (até 8, o mais novo primeiro), com um nome automático "Plano 1", "Plano 2"... */
export function guardarPlanoLivre3d(): boolean {
  const atual = configPlano3d();
  if (atual.modo !== 'livre' || !atual.livre) return false;
  const lista = atual.guardados ?? [];
  const nome = atual.livre.nome ?? `${lista.length + 1}`;
  const novo: PlanoLivre3D = { ...atual.livre, nome };
  gravar({ ...atual, livre: novo, guardados: [novo, ...lista.filter((g) => g.nome !== nome)].slice(0, 8) });
  return true;
}

export function usarPlanoGuardado3d(nome: string): void {
  const atual = configPlano3d();
  const g = atual.guardados?.find((x) => x.nome === nome);
  if (g) gravar({ ...atual, modo: 'livre', livre: g });
}

/** "Olhar de frente": gira a câmera para ficar de frente ao plano livre, centrada no último ponto do cursor. */
export function olharDeFrentePlano3d(): boolean {
  const atual = configPlano3d();
  const cursor = cursorNoPlano3d();
  const pl = atual.modo === 'livre' && atual.livre ? atual.livre : cursor?.plano;
  if (!pl) return false;
  const alvo = cursor && atual.modo === 'livre' ? cursor.ponto : pl.ponto;
  // A câmera fica do lado de onde se olhava (a normal é virada para quem olha).
  const normal = cursor ? normalParaQuemOlha(pl.normal, cursor.direcao) : pl.normal;
  const v = vistaDeFrenteDoPlano({ normal });
  return olharPara3D(v.azimute, v.elevacao, alvo);
}

/* ---- captura do plano por 3 pontos ---- */

export function iniciarTresPontosPlano3d(): void {
  useCapturaPlano3d.setState({ pontos: [] });
  useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
}

export function cancelarTresPontosPlano3d(): boolean {
  if (useCapturaPlano3d.getState().pontos === null) return false;
  useCapturaPlano3d.setState({ pontos: null });
  useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
  return true;
}

export function capturandoTresPontos3d(): boolean {
  return useCapturaPlano3d.getState().pontos !== null;
}

/**
 * Um clique da captura. No 3º ponto cria o plano (inclinado, em pé ou deitado) e sai da captura. Pontos em linha não formam
 * plano: o 3º é descartado e a captura espera outro. Devolve quantos pontos já há (3 = plano criado).
 */
export function adicionarPontoPlano3d(p: readonly number[], direcaoOlhar?: readonly number[]): { pontos: number; criado: boolean; emLinha: boolean } {
  const atuais = useCapturaPlano3d.getState().pontos;
  if (atuais === null) return { pontos: 0, criado: false, emLinha: false };
  const novo: V3 = [p[0] ?? 0, p[1] ?? 0, p[2] ?? 0];
  const lista = [...atuais, novo];
  if (lista.length < 3) {
    useCapturaPlano3d.setState({ pontos: lista });
    useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
    return { pontos: lista.length, criado: false, emLinha: false };
  }
  const [a, b, c] = lista as [V3, V3, V3];
  const lado = direcaoOlhar ? [a[0] - (direcaoOlhar[0] ?? 0) * 10, a[1] - (direcaoOlhar[1] ?? 0) * 10, a[2] - (direcaoOlhar[2] ?? 0) * 10] : undefined;
  const pl = planoPorTresPontos(a, b, c, lado);
  if (!pl) {
    useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
    return { pontos: 2, criado: false, emLinha: true };
  }
  useCapturaPlano3d.setState({ pontos: null });
  usarLivre(pl);
  return { pontos: 3, criado: true, emLinha: false };
}
