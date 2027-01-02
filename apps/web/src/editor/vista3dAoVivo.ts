import type { SheetView3DCamera } from '@hestia/model';
import { Vector3, type Camera, type Object3D } from 'three';
import { aplicarCameraNaOrbita, cameraDaOrbita, type OrbitCamera } from '@hestia/render';
import { useUi } from './state.ts';
import { activateView } from './viewTabActions.ts';

/**
 * Ponte entre a vista 3D ao vivo (a órbita do `ViewportCanvas`) e o catálogo de pontos de vista 3D (decisão 0040).
 *
 * O projeto guarda só o retrato serializável da câmera (`SheetView3DCamera`); a órbita viva continua dona da tela.
 * O `ViewportCanvas` registra a órbita quando a vista 3D monta e consome a câmera pendente depois de trocar para ela.
 */
let orbita: OrbitCamera | null = null;
/** Câmera pedida por "ir para o ponto", à espera da vista 3D montar (ou já montada). */
let pendente: SheetView3DCamera | null = null;

/** Registra a órbita viva da vista 3D; null quando a vista 3D desmonta. */
export function registrarOrbita3D(o: OrbitCamera | null): void {
  orbita = o;
}

/** Cena e câmera vivas da vista 3D (a seleção por caixa e o Ctrl+A leem as malhas e a projeção daqui). */
let cena3d: { scene: Object3D; camera: Camera } | null = null;

/** Registra a cena e a câmera da vista 3D; null quando a vista 3D desmonta. */
export function registrarCena3D(c: { scene: Object3D; camera: Camera } | null): void {
  cena3d = c;
}

/** A cena e a câmera da vista 3D, para desenhar a miniatura do projeto (fora do quadro da tela). */
export function lerCena3D(): { scene: Object3D; camera: Camera } | null {
  return cena3d;
}

/**
 * Prepara a cena para a miniatura: garante que os níveis do projeto estão MONTADOS na cena, mesmo quando a aba aberta
 * é a planta (o 3D só monta na primeira vez que aparece). O `ViewportCanvas` registra isto; devolve false quando não há
 * como montar (vista 3D ainda não criada).
 */
let prepararCena: (() => boolean) | null = null;

export function registrarPreparoCena3D(f: (() => boolean) | null): void {
  prepararCena = f;
}

/** Monta o que faltar na cena 3D (síncrono) e diz se há geometria pronta para a miniatura. */
export function prepararCena3D(): boolean {
  return prepararCena ? prepararCena() : false;
}

/** Há uma vista 3D viva de onde ler a câmera atual? */
export function temVista3DAoVivo(): boolean {
  return orbita !== null;
}

/** Retrato da órbita viva, ou null quando a vista 3D não está aberta. */
export function camera3DAtual(): SheetView3DCamera | null {
  return orbita ? cameraDaOrbita(orbita) : null;
}

/**
 * Pede que a vista 3D abra na câmera dada (usado por "ir para o ponto"). A cópia é desligada do projeto: a tela não
 * compartilha objeto com o ponto salvo. Se a navegação for recusada (modo de perímetro aberto), o pedido é descartado.
 */
export function pedirCamera3D(c: SheetView3DCamera): void {
  pendente = { ...c, target: { ...c.target } };
  activateView({ kind: '3d' });
  if (useUi.getState().view !== '3d') pendente = null;
}

/** Câmera pendente (e limpa o pedido), ou null se não havia nenhum. */
export function consumirCameraPendente(): SheetView3DCamera | null {
  const c = pendente;
  pendente = null;
  return c;
}

/** Aplica a câmera direto na órbita viva (plugins). false quando não há vista 3D montada; não troca de aba. */
export function aplicarCamera3DAoVivo(c: SheetView3DCamera): boolean {
  if (!orbita) return false;
  aplicarCameraNaOrbita(orbita, { ...c, target: { ...c.target } });
  return true;
}

/**
 * Gira a câmera da vista 3D viva para azimute/elevação (radianos) olhando para `alvo` (plano de trabalho: "olhar de frente").
 * Anima como o ViewCube. Devolve false sem vista 3D aberta.
 */
export function olharPara3D(azimute: number, elevacao: number, alvo: readonly number[]): boolean {
  if (!orbita) return false;
  orbita.animateTo({ azimuth: azimute, elevation: elevacao, target: new Vector3(alvo[0] ?? 0, alvo[1] ?? 0, alvo[2] ?? 0) }, 350);
  useUi.setState((s) => ({ previewTick: s.previewTick + 1 }));
  return true;
}
