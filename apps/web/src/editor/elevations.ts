import type { Vec2 } from '@hestia/geom';
import { extensaoDoModelo, KINDS_NA_EXTENSAO } from '@hestia/render';
import { newId, type Command, type Project, type SectionRole, type SectionView } from '@hestia/model';
import { t, useI18n, type Lang } from './i18n.ts';

/** Caixa em planta (metros), no formato de `levelBox`. */
export interface PlanBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Folga (m) das elevações além do elemento mais externo do edifício, em cada lado: a linha da vista fica a esta distância
 * da face e a largura e a profundidade crescem o dobro dela. Decisão do dono: 4,0 m.
 */
export const ELEVATION_OFFSET = 4;
/** Mudança (m) abaixo da qual uma elevação automática não é reposicionada, para não gerar passos à toa. */
export const ELEVATION_AUTO_TOLERANCE = 0.01;

export interface ElevationSpec {
  name: string;
  role: SectionRole;
  a: Vec2;
  b: Vec2;
  depth: number;
}

/**
 * Direção para onde o observador olha. O nome segue a fachada mostrada (convenção de projeto brasileira e do
 * Revit/ArchiCAD): a elevação "Norte" mostra a fachada norte, vista de norte olhando para -y.
 */
const LOOKS: Array<{ key: 'edc_elev_north' | 'edc_elev_south' | 'edc_elev_east' | 'edc_elev_west'; role: SectionRole; look: Vec2 }> = [
  { key: 'edc_elev_north', role: 'north', look: { x: 0, y: -1 } },
  { key: 'edc_elev_south', role: 'south', look: { x: 0, y: 1 } },
  { key: 'edc_elev_east', role: 'east', look: { x: -1, y: 0 } },
  { key: 'edc_elev_west', role: 'west', look: { x: 1, y: 0 } },
];

/**
 * As quatro linhas de elevação. Cada linha fica a `offset` metros atrás da face da caixa, com a normal à esquerda
 * (o lado para onde o observador olha) apontando para dentro da construção. Largura e profundidade cobrem a caixa
 * com `offset` de folga em cada lado. Os nomes nascem no idioma ativo.
 */
export function elevationSpecs(box: PlanBox, offset = ELEVATION_OFFSET, lang: Lang = useI18n.getState().lang): ElevationSpec[] {
  const corners: Vec2[] = [
    { x: box.minX, y: box.minY },
    { x: box.maxX, y: box.minY },
    { x: box.maxX, y: box.maxY },
    { x: box.minX, y: box.maxY },
  ];
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const w = box.maxX - box.minX;
  const h = box.maxY - box.minY;
  return LOOKS.map(({ key, role, look: u }) => {
    const name = t(lang, key);
    // Para que a normal à esquerda de a→b seja u, a direção é d = (u.y, -u.x), pois perp(d) = (-d.y, d.x) = u.
    const d: Vec2 = { x: u.y, y: -u.x };
    // Face de trás da caixa ao longo de u, menos o afastamento.
    const back = Math.min(...corners.map((c) => c.x * u.x + c.y * u.y));
    const shift = back - offset - (cx * u.x + cy * u.y);
    const p: Vec2 = { x: cx + u.x * shift, y: cy + u.y * shift };
    const along = Math.abs(d.x) * w + Math.abs(d.y) * h + 2 * offset;
    const depth = Math.abs(u.x) * w + Math.abs(u.y) * h + 2 * offset;
    return {
      name,
      role,
      a: { x: p.x - (d.x * along) / 2, y: p.y - (d.y * along) / 2 },
      b: { x: p.x + (d.x * along) / 2, y: p.y + (d.y * along) / 2 },
      depth,
    };
  });
}

/**
 * Comando único que gera as quatro elevações. Uma elevação com o mesmo papel (ou, nas antigas sem papel, o mesmo
 * nome) é atualizada no lugar (mantém o id); duplicatas extras são removidas. Tudo entra em um batch, então um único
 * desfazer reverte a operação.
 */
export function elevationCommand(views: SectionView[], box: PlanBox, makeId: (prefix: string) => string, lang: Lang = useI18n.getState().lang): Command {
  return { type: 'batch', commands: elevationCommands(views, box, makeId, lang) };
}

function elevationCommands(views: SectionView[], box: PlanBox, makeId: (prefix: string) => string, lang: Lang): Command[] {
  const commands: Command[] = [];
  for (const spec of elevationSpecs(box, ELEVATION_OFFSET, lang)) {
    // O papel (norte/sul/leste/oeste) é a identidade estável: renomear a elevação não cria uma duplicata. Vistas
    // antigas, sem papel, ainda são encontradas pelo nome e ganham o papel na primeira geração.
    const byRole = views.filter((v) => v.kind === 'elevation' && v.role === spec.role);
    const same = byRole.length ? byRole : views.filter((v) => v.kind === 'elevation' && !v.role && v.name === spec.name);
    const [keep, ...extra] = same;
    if (keep) {
      commands.push({ type: 'updateView', id: keep.id, patch: { a: spec.a, b: spec.b, depth: spec.depth, role: spec.role, refs: undefined, auto: true } });
      for (const v of extra) commands.push({ type: 'deleteView', id: v.id });
    } else {
      commands.push({ type: 'addView', view: { id: makeId('v'), name: spec.name, kind: 'elevation', a: spec.a, b: spec.b, depth: spec.depth, role: spec.role, auto: true } });
    }
  }
  return commands;
}

/** Caixa do edifício inteiro (todos os níveis e tipos de elemento que aparecem em elevação), sem folga; null sem elementos. */
export function elevationAutoBox(p: Project): PlanBox | null {
  return extensaoDoModelo(p);
}

const sameVec = (u: Vec2, v: Vec2): boolean => Math.abs(u.x - v.x) <= ELEVATION_AUTO_TOLERANCE && Math.abs(u.y - v.y) <= ELEVATION_AUTO_TOLERANCE;

/** Patch que (re)enquadra uma elevação com papel no modelo e a marca como automática; null sem papel ou sem elementos. */
export function elevationAutoPatch(p: Project, view: SectionView, lang: Lang = useI18n.getState().lang): Partial<Omit<SectionView, 'id'>> | null {
  if (view.kind !== 'elevation' || !view.role) return null;
  const box = elevationAutoBox(p);
  if (!box) return null;
  const spec = elevationSpecs(box, ELEVATION_OFFSET, lang).find((s) => s.role === view.role);
  return spec ? { a: spec.a, b: spec.b, depth: spec.depth, refs: undefined, auto: true } : null;
}

/** Comando de "Voltar a automática": reposiciona a elevação e a torna automática de novo. */
export function elevationBackToAutoCommand(p: Project, viewId: string): Command | null {
  const view = p.views.find((v) => v.id === viewId);
  const patch = view ? elevationAutoPatch(p, view) : null;
  return patch ? { type: 'updateView', id: viewId, patch } : null;
}

/**
 * Derivação das elevações automáticas, instalada em `ProjectStore.derive`: roda depois de cada edição, dentro do mesmo
 * passo de desfazer, e só olha para o modelo quando a edição mexeu em elementos.
 *  - elevações `auto` são reposicionadas se a extensão do edifício mudou além da tolerância (sem mudança, sem comando);
 *  - se o projeto não tinha nenhum elemento de edifício e agora tem, e não há elevação alguma, cria as quatro
 *    automáticas ("Elevações automáticas" ligado por padrão; `settings.autoElevations === false` desliga tudo).
 * Projetos antigos (sem elevação `auto`) só ganham elevações ao sair de um modelo vazio, nunca por abrir o arquivo.
 */
export function autoElevationDerive(before: Project, after: Project, patches: readonly { path: readonly (string | number)[] }[], makeId: (prefix: string) => string = newId, lang: Lang = useI18n.getState().lang): Command[] {
  if (after.settings.autoElevations === false) return [];
  if (!patches.some((p) => p.path[0] === 'elements')) return [];
  const elevations = after.views.filter((v) => v.kind === 'elevation');
  const autos = elevations.filter((v) => v.auto && v.role);
  if (autos.length > 0) {
    const box = elevationAutoBox(after);
    if (!box) return [];
    const specs = elevationSpecs(box, ELEVATION_OFFSET, lang);
    const out: Command[] = [];
    for (const v of autos) {
      const spec = specs.find((s) => s.role === v.role);
      if (!spec || (sameVec(v.a, spec.a) && sameVec(v.b, spec.b) && Math.abs(v.depth - spec.depth) <= ELEVATION_AUTO_TOLERANCE)) continue;
      out.push({ type: 'updateView', id: v.id, patch: { a: spec.a, b: spec.b, depth: spec.depth, auto: true } });
    }
    return out;
  }
  if (elevations.length > 0) return [];
  // Só a primeira vez: se o modelo anterior já tinha algo que aparece em elevação, não recria (ex.: o usuário apagou as vistas).
  if (Object.values(before.elements).some((e) => KINDS_NA_EXTENSAO[e.kind]?.entra)) return [];
  const box = elevationAutoBox(after);
  return box ? [elevationCommand(after.views, box, makeId, lang)] : [];
}
