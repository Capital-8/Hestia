import { resolverComponente } from '@hestia/engine';
import {
  isComponent,
  levelElevation,
  matrizDoComponente,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';
import { assinaturaLod, familiaElegivelLod, pixelsDoTamanho, usarLodSimples } from './lodComponentes3d.ts';
import { dadosLocais, type DadosLocaisDoComponente } from './componentSolidsBase.ts';

/** Câmera para a decisão de LOD: posição no mundo, campo de visão vertical e altura da tela em pixels. */
export interface CameraLod {
  x: number;
  y: number;
  z: number;
  fovGraus: number;
  alturaTelaPx: number;
}

export interface PlanoLodNivel {
  /** Ids dos componentes que saem na versão simples (caixa/cilindro). */
  simples: ReadonlySet<Id>;
  /** Assinatura estável do conjunto (entra na chave do cache de malhas do nível). */
  assinatura: string;
}

/**
 * Planeja o LOD simples dos componentes do nível: conta instâncias iguais visíveis por resolução e mede os pixels do maior
 * lado da caixa de cada componente na câmera dada. Famílias elétricas/preventivo/quadro com mais de ~400 triângulos entram
 * quando repetidas acima do limite ou pequenas na tela; selecionados e peças em zoom ficam detalhados. Custo O(componentes)
 * sobre caches por resolução (sem retesselar).
 */
export function planejarLodDoNivel(
  p: Project,
  levelId: Id,
  opcoes: { camera?: CameraLod; selecionados?: ReadonlySet<Id>; ocultos?: ReadonlySet<Id> } = {},
): PlanoLodNivel {
  const camera = opcoes.camera;
  const simples = new Set<Id>();
  const comps: Array<{ c: Component; res: ReturnType<typeof resolverComponente>; dados: DadosLocaisDoComponente; familia: Familia | undefined }> = [];
  const contagem = new Map<ReturnType<typeof resolverComponente>, number>();
  if (camera) {
    for (const c of Object.values(p.elements)) {
      if (!isComponent(c) || c.levelId !== levelId || opcoes.ocultos?.has(c.id)) continue;
      const res = resolverComponente(p, c);
      comps.push({ c, res, dados: dadosLocais(p, c, res), familia: p.componentFamilies?.[c.familyId] });
      contagem.set(res, (contagem.get(res) ?? 0) + 1);
    }
    for (const item of comps) {
      const { c, res, dados, familia } = item;
      if (dados.triangulos <= 400) continue;
      const elegivel = familiaElegivelLod(familia, c.familyId);
      if (!elegivel) continue;
      // Caixa no mundo: centro transformado e maior lado, para a projeção em pixels.
      const matriz = matrizDoComponente({ ...c, z: levelElevation(p, c.levelId) + c.z });
      const m0 = matriz[0]!, m1 = matriz[1]!, m2 = matriz[2]!;
      const m4 = matriz[4]!, m5 = matriz[5]!, m6 = matriz[6]!;
      const m8 = matriz[8]!, m9 = matriz[9]!, m10 = matriz[10]!;
      const m12 = matriz[12]!, m13 = matriz[13]!, m14 = matriz[14]!;
      const cxLocal = (dados.min[0] + dados.max[0]) / 2;
      const cyLocal = (dados.min[1] + dados.max[1]) / 2;
      const czLocal = (dados.min[2] + dados.max[2]) / 2;
      const cx = m0 * cxLocal + m4 * cyLocal + m8 * czLocal + m12;
      const cy = m1 * cxLocal + m5 * cyLocal + m9 * czLocal + m13;
      const cz = m2 * cxLocal + m6 * cyLocal + m10 * czLocal + m14;
      const dx = dados.max[0] - dados.min[0];
      const dy = dados.max[1] - dados.min[1];
      const dz = dados.max[2] - dados.min[2];
      const maior = Math.max(dx, dy, dz);
      const dist = Math.max(0.05, Math.hypot(camera.x - cx, camera.y - cy, camera.z - cz));
      const pixels = pixelsDoTamanho(maior, dist, camera.fovGraus, camera.alturaTelaPx);
      if (
        usarLodSimples({
          triangulos: dados.triangulos,
          instanciasVisiveis: contagem.get(res) ?? 1,
          pixels,
          selecionada: opcoes.selecionados?.has(c.id) === true,
          elegivel,
        })
      ) simples.add(c.id);
    }
  }
  return { simples, assinatura: assinaturaLod(simples) };
}
