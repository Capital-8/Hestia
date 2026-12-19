import type { Camera, Object3D } from 'three';
import { ligacoesDoComponenteNoMundo, resolverComponente } from '@hestia/engine';
import { isComponent, levelElevation, type Id, type Project } from '@hestia/model';
import { LigacoesNaCena, pickLigacao3d, type Ligacao3dHit } from '@hestia/render';
import { DOMINIOS_DE_TUBO, ehFamiliaDeTrechoDeTubo, ligacoesAbertas, origemDaLigacao } from '@hestia/tools';
import { useUi } from './state.ts';

/*
 * Picking e destaque visual de ligações MEP na vista 3D (M21 / MEP 0.2.9), usando `LigacoesNaCena` e `pickLigacao3d`.
 * A alça "+" das portas livres usa tolerância em PIXELS de tela, generosa o bastante para o clique e o hover no 3D.
 */

/** Tolerância (px de tela) do clique/hover na alça "+" de uma porta livre no 3D. */
export const TOLERANCIA_ALCA_3D_PX = 20;

interface CenaLigacaoEstado {
  vis: LigacoesNaCena;
  chave: string;
}

const POR_CENA = new WeakMap<Object3D, CenaLigacaoEstado>();

/** Atualiza marcadores e realce da ligação selecionada e da alça sob o cursor no 3D (uma vez por quadro de 3D). */
export function sincronizarLigacoes3d(
  cena: Object3D,
  p: Project,
  selection: readonly Id[],
  ligacao: { componentId: Id; ligacaoId: string } | null,
  hover: { componentId: Id; ligacaoId: string } | null = null,
): void {
  let est = POR_CENA.get(cena);
  if (!est) {
    const vis = new LigacoesNaCena();
    vis.grupo.userData = { semPick: true, naoCapturar: true };
    cena.add(vis.grupo);
    est = { vis, chave: '' };
    POR_CENA.set(cena, est);
  }
  if (visGrupoDesconectado(est.vis.grupo, cena)) cena.add(est.vis.grupo);

  const compId = ligacao?.componentId ?? (selection.length === 1 ? selection[0] : null);
  const el = compId ? p.elements[compId] : undefined;
  const ligsBrutas = isComponent(el) && p.componentFamilies?.[el.familyId]?.ligacoes?.length ? resolverComponente(p, el) : null;
  if (!isComponent(el) || !ligsBrutas) {
    if (est.chave !== '') {
      est.vis.limpar();
      est.chave = '';
    }
    return;
  }
  const comp = el;
  const chave = `${comp.id}|${ligacao?.ligacaoId ?? ''}|${hover?.componentId === comp.id ? hover.ligacaoId : ''}|${comp.x},${comp.y},${comp.z},${comp.rotation}`;
  if (est.chave === chave) return;
  est.chave = chave;

  const elev = levelElevation(p, comp.levelId);
  const noMundo = ligacoesDoComponenteNoMundo(ligsBrutas, comp).map((l) => ({
    ...l,
    posicao: [l.posicaoMundo[0], l.posicaoMundo[1], l.posicaoMundo[2] + elev] as [number, number, number],
    direcao: [l.direcaoMundo[0], l.direcaoMundo[1], l.direcaoMundo[2]] as [number, number, number],
  }));
  est.vis.definir(noMundo, ligacao?.ligacaoId ?? null);
  est.vis.realcar(ligacao?.ligacaoId ?? null, hover?.componentId === comp.id ? hover.ligacaoId : null);
  est.vis.grupo.traverse((o: Object3D) => { o.userData = { ...o.userData, semPick: true }; });
}

function visGrupoDesconectado(grupo: Object3D, cena: Object3D): boolean {
  return grupo.parent !== cena;
}

/**
 * O ponto de ligação é uma alça de puxar tubulação? Vale quando ele é LIVRE, aceita tubo ou eletroduto e é de UM componente que já é a seleção
 * única (o que mostra os marcadores). Trecho de tubo fica de fora no painel (tem os pegadores próprios); no 3D, `permitirPontaDeTubo` libera
 * a ponta do trecho para a seta de continuação iniciar a polilinha. Nas demais situações o clique só seleciona.
 */
export function ligacaoPuxavel(
  p: Project,
  selection: readonly Id[],
  componentId: Id,
  ligacaoId: string,
  permitirPontaDeTubo = false,
): boolean {
  if (selection.length !== 1 || selection[0] !== componentId) return false;
  const c = p.elements[componentId];
  const fam = isComponent(c) ? p.componentFamilies?.[c.familyId] : undefined;
  // Trecho de tubo/eletroduto tem os pegadores próprios; no 3D, porém, a seta da ponta livre inicia a polilinha
  // (T-traço) e é isso que `permitirPontaDeTubo` libera. O painel de propriedades continua sem a alça do trecho.
  if (!isComponent(c) || (fam !== undefined && ehFamiliaDeTrechoDeTubo(fam) && !permitirPontaDeTubo)) return false;
  return !('erro' in origemDaLigacao(p, componentId, ligacaoId));
}

/** Opções da alça "+" no 3D: limites da vista e, opcionalmente, só as portas da seleção (o que está desenhado). */
export interface OpcoesAlcaLigacao3d {
  selection?: readonly Id[];
  hidden?: ReadonlySet<Id>;
  bloqueados?: ReadonlySet<Id>;
}

/** Portas livres de tubulação do componente indicado, sem varrer o projeto inteiro. */
function portasDeTuboAbertas(p: Project, componentId: Id): string[] {
  const c = p.elements[componentId];
  if (!isComponent(c) || !p.componentFamilies?.[c.familyId]?.ligacoes?.length) return [];
  const saida: string[] = [];
  for (const lig of ligacoesDoComponenteNoMundo(resolverComponente(p, c), c)) {
    if (c.ligacoes?.[lig.id] === undefined && DOMINIOS_DE_TUBO.has(lig.dominio)) saida.push(`${componentId}:${lig.id}`);
  }
  return saida;
}

/**
 * Porta livre de tubo/eletroduto sob o cursor 3D, dentro de `TOLERANCIA_ALCA_3D_PX`: é o alvo do clique/arrasto na alça "+".
 * Com `selection`, só valem as portas que a alça desenha (um componente selecionado, livre e que não é trecho de tubo).
 */
export function alcaLigacao3dSob(
  p: Project,
  camera: Camera,
  rect: { width: number; height: number },
  pt: { x: number; y: number },
  opts: OpcoesAlcaLigacao3d = {},
): Ligacao3dHit | null {
  const alvo = opts.selection?.length === 1 ? opts.selection[0]! : undefined;
  // Com peça selecionada, só as portas dela entram no pick: nada de varrer todas as peças a cada movimento do mouse.
  const livres = new Set(
    alvo !== undefined
      ? portasDeTuboAbertas(p, alvo)
      : ligacoesAbertas(p).filter((l) => DOMINIOS_DE_TUBO.has(l.lig.dominio)).map((l) => `${l.componentId}:${l.lig.id}`),
  );
  const ndc = { x: (pt.x / Math.max(rect.width, 1)) * 2 - 1, y: 1 - (pt.y / Math.max(rect.height, 1)) * 2 };
  return pickLigacao3d(p, camera, ndc, {
    tolerancePx: TOLERANCIA_ALCA_3D_PX,
    viewportWidth: rect.width,
    viewportHeight: rect.height,
    ...(opts.hidden ? { hidden: opts.hidden } : {}),
    ...(opts.bloqueados ? { bloqueados: opts.bloqueados } : {}),
    ...(alvo !== undefined ? { componentId: alvo } : {}),
    aceitar: (componentId, ligacaoId) => {
      if (!livres.has(`${componentId}:${ligacaoId}`)) return false;
      return opts.selection === undefined || ligacaoPuxavel(p, opts.selection, componentId, ligacaoId);
    },
  });
}

/** Tenta selecionar a ligação MEP mais próxima sob o cursor no 3D; devolve `true` se escolheu uma ligação. */
export function selecionarLigacao3dNoClique(
  p: Project,
  camera: Camera,
  rect: { width: number; height: number },
  pt: { x: number; y: number },
  hidden?: ReadonlySet<Id>,
  bloqueados?: ReadonlySet<Id>,
  aoPuxar?: (componentId: Id, ligacaoId: string) => void,
  permitirPontaDeTubo = false,
): boolean {
  const ndc = { x: (pt.x / Math.max(rect.width, 1)) * 2 - 1, y: 1 - (pt.y / Math.max(rect.height, 1)) * 2 };
  const hit = pickLigacao3d(p, camera, ndc, {
    tolerancePx: 14,
    viewportWidth: rect.width,
    viewportHeight: rect.height,
    hidden,
    bloqueados,
  });
  if (!hit) return false;
  if (aoPuxar && ligacaoPuxavel(p, useUi.getState().selection, hit.componentId, hit.ligacaoId, permitirPontaDeTubo)) {
    aoPuxar(hit.componentId, hit.ligacaoId);
    return true;
  }
  useUi.setState({
    selection: [hit.componentId],
    selectedLevel: null,
    subElemento: null,
    ligacaoSelecionada: { componentId: hit.componentId, ligacaoId: hit.ligacaoId },
  });
  return true;
}

useUi.subscribe((s, prev) => {
  if (s.ligacaoSelecionada === null) return;
  const mesmoComp = s.selection.length === 1 && s.selection[0] === s.ligacaoSelecionada.componentId;
  if (!mesmoComp || s.tool !== prev.tool || s.view !== prev.view) useUi.setState({ ligacaoSelecionada: null });
});
