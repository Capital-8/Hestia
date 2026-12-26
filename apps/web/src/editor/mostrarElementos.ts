/** Leva o desenho até os elementos de uma linha de tabela: seleciona, abre o nível e enquadra só se estiverem fora da vista. */
import { donoDaPlantaLista, plantasDoProjeto } from '@hestia/engine';
import { isOpening, isWall, type Id, type Project } from '@hestia/model';
import type { PlanBox } from './elevations.ts';
import { editor } from './controller.ts';
import { t as translate, useI18n } from './i18n.ts';
import { issueTarget } from './issuesView.ts';
import { useUi } from './state.ts';
import { boxOfElements } from './typeActions.ts';
import { activateView } from './viewTabActions.ts';

/** Nível em que o elemento aparece na planta (vão: o da parede); null se não há. */
function nivelDe(p: Project, id: Id): Id | null {
  const el = p.elements[id];
  const base = el && isOpening(el) ? p.elements[el.hostId] : el;
  const levelId = base && (isWall(base) || 'levelId' in base) ? (base as { levelId?: Id }).levelId : undefined;
  return levelId && p.levels.some((l) => l.id === levelId) ? levelId : null;
}

const unir = (a: PlanBox, b: PlanBox): PlanBox => ({ minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) });

/** Caixa em planta dos elementos; ambiente e guarda-corpo vêm do mesmo caminho dos avisos e a vegetação, das plantas. */
export function caixaEmPlanta(p: Project, ids: readonly Id[]): PlanBox | null {
  let box: PlanBox | null = boxOfElements(p, [...ids]);
  for (const id of ids) {
    if (boxOfElements(p, [id])) continue;
    const t = issueTarget(p, { severity: 'info', code: 'tabela', message: '', elementId: id });
    const c = t?.box ?? (t?.center ? { minX: t.center.x, minY: t.center.y, maxX: t.center.x, maxY: t.center.y } : null);
    if (c) box = box ? unir(box, c) : c;
  }
  const donos = new Set(ids);
  for (const q of plantasDoProjeto(p)) {
    if (!donos.has(donoDaPlantaLista(q))) continue;
    const c = { minX: q.at.x, minY: q.at.y, maxX: q.at.x, maxY: q.at.y };
    box = box ? unir(box, c) : c;
  }
  return box;
}

const contem = (fora: PlanBox, dentro: PlanBox): boolean => dentro.minX >= fora.minX && dentro.maxX <= fora.maxX && dentro.minY >= fora.minY && dentro.maxY <= fora.maxY;

/** Só mexe na vista quando a caixa não está inteira na tela: centraliza sem mudar o zoom ou, se não couber, afasta. */
function enquadrar(box: PlanBox): void {
  const v = editor.viewport();
  if (!v) {
    // Planta ainda não aberta: ela nasce enquadrando o nível; só amplia se a peça ficar de fora.
    const nivel = editor.frameBox();
    if (!nivel || !contem(nivel, box)) editor.zoomToBox(nivel ? unir(nivel, box) : box);
    return;
  }
  const meiaL = v.width / (2 * v.zoom);
  const meiaA = v.height / (2 * v.zoom);
  if (contem({ minX: v.cx - meiaL, maxX: v.cx + meiaL, minY: v.cy - meiaA, maxY: v.cy + meiaA }, box)) return;
  if (box.maxX - box.minX < 2 * meiaL * 0.8 && box.maxY - box.minY < 2 * meiaA * 0.8) editor.setViewport({ ...v, cx: (box.minX + box.maxX) / 2, cy: (box.minY + box.maxY) / 2 });
  else editor.zoomToBox(box);
}

/**
 * Seleciona os elementos e fecha a janela, como o "Selecionar" das outras listas. Peças em vários níveis ficam todas
 * selecionadas; a planta é a do nível atual, se ele tiver alguma, ou a da primeira. Devolve se a navegação aconteceu.
 */
export function mostrarElementos(ids: readonly Id[]): boolean {
  const p = editor.project;
  const existentes = ids.filter((id) => p.elements[id]);
  if (existentes.length === 0) {
    useUi.setState({ status: { key: 'edc_element_gone' } });
    return false;
  }
  const ui = useUi.getState();
  const niveis = existentes.map((id) => nivelDe(p, id));
  const nivel = niveis.includes(ui.levelId) ? ui.levelId : niveis.find((n) => n !== null) ?? ui.levelId;
  // Na planta certa (piso ou cobertura) nada muda; senão abre a planta do nível.
  if (ui.view !== 'plan' || ui.levelId !== nivel || ui.planKind === 'area') activateView({ kind: 'plan', levelId: nivel });
  else editor.setTool('select');
  const agora = useUi.getState();
  if (agora.view !== 'plan' || agora.levelId !== nivel) return false;
  const fora = niveis.filter((n) => n !== null && n !== nivel).length;
  useUi.setState({
    selection: existentes,
    selectedLevel: null,
    dialog: null,
    dialogArg: null,
    ...(fora > 0 ? { status: translate(useI18n.getState().lang, 'tab31_selected_levels', { n: existentes.length, m: fora }) } : {}),
  });
  // A caixa de comando é da seleção: sem isto fica a dica da peça selecionada antes.
  editor.bump();
  const box = caixaEmPlanta(p, existentes.filter((_, i) => niveis[i] === nivel || niveis[i] === null));
  if (box) enquadrar(box);
  return true;
}
