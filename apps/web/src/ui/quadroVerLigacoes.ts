import {
  ANGULO_PORTA_QUADRO_MAX,
  isComponent,
  levelElevation,
  pontoNoMundo,
  valoresDaPortaDoQuadro,
  type Id,
  type Project,
  type ProjectStore,
  type SheetView3DCamera,
} from '@hestia/model';
import { pedirCamera3D } from '../editor/vista3dAoVivo.ts';
import { useUi } from '../editor/state.ts';

/*
 * Modo "Ver ligações" do quadro: a porta sai da frente (giro máximo) e a vista 3D enquadra o interior de frente, em
 * projeção ortogonal, para se ver cada cabo da origem ao destino.
 */

/** Meio ângulo vertical da câmera orbital (38° de campo), usado para enquadrar. */
const MEIO_CAMPO = (19 * Math.PI) / 180;

/** Câmera de frente para o interior do quadro `id`; null quando o elemento não é um quadro. */
export function cameraDeFrenteDoQuadro(p: Project, id: Id): SheetView3DCamera | null {
  const c = p.elements[id];
  if (!isComponent(c)) return null;
  const v = valoresDaPortaDoQuadro(p, c);
  const familia = p.componentFamilies?.[c.familyId];
  const bruto = c.values?.hInst ?? familia?.parametros.find((x) => x.id === 'hInst')?.padrao;
  const hInst = typeof bruto === 'number' && Number.isFinite(bruto) ? bruto : 1500;
  const centro = pontoNoMundo(c, { x: v.L / 2000, y: 0, z: hInst / 1000 });
  const meia = (Math.max(v.L, v.A) / 2000) * 1.12;
  return {
    azimuth: c.rotation - Math.PI / 2,
    elevation: 0,
    distance: meia / Math.tan(MEIO_CAMPO),
    target: { x: centro.x, y: centro.y, z: centro.z + levelElevation(p, c.levelId) },
    ortho: true,
  };
}

/** Abre a porta até o fim (um passo do desfazer) e leva a vista 3D para a frente do interior. */
export function verLigacoesDoQuadro(store: ProjectStore, id: Id): void {
  const c = store.project.elements[id];
  if (!isComponent(c)) return;
  const v = valoresDaPortaDoQuadro(store.project, c);
  if (!v.mostrarInterior || v.anguloPorta !== ANGULO_PORTA_QUADRO_MAX) {
    const values = { ...(c.values ?? {}), mostrarInterior: true, anguloPorta: ANGULO_PORTA_QUADRO_MAX };
    store.transaction('Ver ligações do quadro', () => store.exec({ type: 'updateComponent', id, patch: { values } }));
  }
  const camera = cameraDeFrenteDoQuadro(store.project, id);
  if (!camera) return;
  pedirCamera3D(camera);
  // `seen3d` evita que o enquadramento automático da primeira abertura do 3D desfaça esta câmera.
  useUi.setState((s) => ({ seen3d: true, previewTick: s.previewTick + 1 }));
}
