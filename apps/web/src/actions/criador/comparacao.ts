/**
 * Lógica numérica da ação `criador.comparar`:
 * - estima ou normaliza a câmera (azimute, elevação, distância, FOV) da vista;
 * - compara medidas gerais e posições-chave do modelo contra a ficha, em mm e %.
 */

import type { ChatDiffMedida } from '@hestia/action-api';
import type { Familia } from '@hestia/model';
import { solidosDe, uniao, type Limites, type Solido } from './geometria.ts';

export const VISTAS_COMPARACAO = [
  'frente',
  'lado',
  'costas',
  'perspectiva',
  'frente_34',
  'costas_34',
  'topo',
  'interior',
] as const;
export type VistaComparacao = (typeof VISTAS_COMPARACAO)[number];

export interface CameraComparacao {
  readonly azimute: number;
  readonly elevacao: number;
  readonly fov: number;
  readonly distanciaMm: number;
  readonly olho?: readonly [number, number, number];
  readonly alvo?: readonly [number, number, number];
  readonly posicaoAproximada?: boolean;
}

export interface EntradaCameraComparacao {
  readonly olho?: readonly [number, number, number];
  readonly alvo?: readonly [number, number, number];
  readonly fov?: number;
  readonly azimute?: number;
  readonly elevacao?: number;
  readonly distanciaMm?: number;
}

export interface PosicaoChavePedido {
  readonly nome: string;
  readonly parteId: string;
  readonly eixo: 'x' | 'y' | 'z';
  readonly referencia: 'min' | 'max' | 'centro' | 'tamanho';
  readonly fichaMm: number;
  readonly outraParteId?: string;
}

export interface ResultadoComparacaoMedidas {
  readonly gerais: readonly ChatDiffMedida[];
  readonly posicoesChave: readonly ChatDiffMedida[];
  readonly todasDentro1Pct: boolean;
  readonly caixaModelo: Limites | null;
}

const CAMERA_PADRAO: Readonly<Record<VistaComparacao, { azimute: number; elevacao: number; fov: number }>> = {
  frente: { azimute: 0, elevacao: 2, fov: 16 },
  lado: { azimute: 90, elevacao: 2, fov: 16 },
  costas: { azimute: 180, elevacao: 2, fov: 16 },
  perspectiva: { azimute: -35, elevacao: 18, fov: 30 },
  frente_34: { azimute: -32, elevacao: 12, fov: 24 },
  costas_34: { azimute: 148, elevacao: 12, fov: 24 },
  topo: { azimute: 0, elevacao: 88, fov: 18 },
  interior: { azimute: -20, elevacao: 10, fov: 50 },
};

function dif(nome: string, fichaMm: number, modeloMm: number): ChatDiffMedida {
  const m = Math.round(modeloMm * 10) / 10;
  const f = Math.round(fichaMm * 10) / 10;
  const diferencaMm = Math.round((m - f) * 10) / 10;
  const diferencaPct = f > 0 ? Math.round(((m - f) / f) * 1000) / 10 : 0;
  return { nome, fichaMm: f, modeloMm: m, diferencaMm, diferencaPct };
}

/** Estima distância/ângulo para enquadrar o móvel ou reaproveita a câmera explicitamente informada (`olho`/`alvo`/`fov`). */
export function estimarCameraDaVista(
  vista: VistaComparacao,
  caixa: Limites | null,
  explicita?: EntradaCameraComparacao,
): CameraComparacao {
  const base = CAMERA_PADRAO[vista] ?? CAMERA_PADRAO.perspectiva;
  if (explicita?.olho && explicita?.alvo) {
    const dx = explicita.olho[0] - explicita.alvo[0];
    const dy = explicita.olho[1] - explicita.alvo[1];
    const dz = explicita.olho[2] - explicita.alvo[2];
    const h = Math.hypot(dx, dy);
    const distM = Math.hypot(dx, dy, dz);
    const azimute = Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI) * 10) / 10;
    const elevacao = Math.round(((Math.atan2(dz, h || 1e-6) * 180) / Math.PI) * 10) / 10;
    const fov = explicita.fov ?? base.fov;
    return {
      azimute,
      elevacao,
      fov,
      distanciaMm: Math.max(50, Math.round(distM * 1000)),
      olho: [explicita.olho[0], explicita.olho[1], explicita.olho[2]],
      alvo: [explicita.alvo[0], explicita.alvo[1], explicita.alvo[2]],
      posicaoAproximada: false,
    };
  }
  const azimute = explicita?.azimute ?? base.azimute;
  const elevacao = explicita?.elevacao ?? base.elevacao;
  const fov = explicita?.fov ?? base.fov;
  const aproximada = !(explicita?.azimute !== undefined && explicita?.elevacao !== undefined && explicita?.distanciaMm !== undefined);
  if (explicita?.distanciaMm && explicita.distanciaMm > 0) {
    return { azimute, elevacao, fov, distanciaMm: Math.round(explicita.distanciaMm), posicaoAproximada: aproximada };
  }
  const dx = caixa ? caixa.max[0] - caixa.min[0] : 1000;
  const dy = caixa ? caixa.max[1] - caixa.min[1] : 1000;
  const dz = caixa ? caixa.max[2] - caixa.min[2] : 1000;
  const raio = Math.hypot(dx, dy, dz) / 2;
  const seno = Math.max(0.1, Math.sin((fov * Math.PI) / 360));
  return { azimute, elevacao, fov, distanciaMm: Math.round((raio / seno) * 1.15), posicaoAproximada: true };
}

function valorNoEixo(solido: Solido, eixoIdx: 0 | 1 | 2, ref: PosicaoChavePedido['referencia']): number {
  if (ref === 'min') return solido.min[eixoIdx]!;
  if (ref === 'max') return solido.max[eixoIdx]!;
  if (ref === 'centro') return (solido.min[eixoIdx]! + solido.max[eixoIdx]!) / 2;
  return solido.max[eixoIdx]! - solido.min[eixoIdx]!;
}

/** Compara medidas gerais (largura, profundidade, altura) e posições-chave contra a ficha em mm e %. */
export function compararMedidas(
  familia: Familia,
  fichaMm: Readonly<Record<string, number>> = {},
  posicoesPedido: readonly PosicaoChavePedido[] = [],
  solidosCache?: readonly Solido[],
): ResultadoComparacaoMedidas {
  const solidos = solidosCache ?? solidosDe(familia).solidos;
  const caixa = uniao(solidos.filter((s) => !/^cx_(porta|pux|gav_frente)_/.test(s.id)));
  const gerais: ChatDiffMedida[] = [];
  if (caixa) {
    const mapa = {
      largura: caixa.max[0] - caixa.min[0],
      profundidade: caixa.max[1] - caixa.min[1],
      comprimento: caixa.max[1] - caixa.min[1],
      altura: caixa.max[2] - caixa.min[2],
    } as const;
    for (const [chave, valor] of Object.entries(fichaMm)) {
      const k = chave.toLowerCase();
      if (k in mapa && typeof valor === 'number' && Number.isFinite(valor) && valor > 0) {
        gerais.push(dif(chave, valor, mapa[k as keyof typeof mapa]));
      }
    }
  }
  const porId = new Map<string, Solido>();
  for (const s of solidos) if (!porId.has(s.id)) porId.set(s.id, s);

  const posicoesChave: ChatDiffMedida[] = [];
  for (const item of posicoesPedido) {
    const a = porId.get(item.parteId);
    if (!a) continue;
    const eixoIdx: 0 | 1 | 2 = item.eixo === 'x' ? 0 : item.eixo === 'y' ? 1 : 2;
    let modeloMm = valorNoEixo(a, eixoIdx, item.referencia);
    if (item.outraParteId) {
      const b = porId.get(item.outraParteId);
      if (!b) continue;
      modeloMm = Math.abs(valorNoEixo(b, eixoIdx, item.referencia) - modeloMm);
    }
    posicoesChave.push(dif(item.nome, item.fichaMm, modeloMm));
  }

  const todas = [...gerais, ...posicoesChave];
  return {
    gerais,
    posicoesChave,
    todasDentro1Pct: todas.length > 0 && todas.every((m) => Math.abs(m.diferencaPct) <= 1.0),
    caixaModelo: caixa,
  };
}
