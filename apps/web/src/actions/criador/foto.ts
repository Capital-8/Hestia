/**
 * Foto do móvel isolado, com o MESMO visualizador e os mesmos materiais do criador. Precisa de navegador (WebGL, serve
 * o desenho só por CPU); devolve PNG em data URL, ampliado 2× e reduzido para alisar as bordas.
 */

import { familiaDaBiblioteca, type Familia, type Material } from '@hestia/model';
import { resolverFamilia, type CorpoResolvido, type PecaResolvida } from '@hestia/engine';
import { VisualizadorFamilia } from '@hestia/render';
import { texturas3d } from '../../editor/texturas3d.ts';
import { montarMateriaisFamilia } from '../../ui/familia/familiaMateriais3d.ts';
import { enquadrar, type Tomada, type V3 } from './camera.ts';
import { solidosDe, uniao } from './geometria.ts';

const espera = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

/** Tira as portas e o puxador de cada uma (`cx_pux_x` é o da porta `cx_porta_x`). */
function semPortas(pecas: readonly PecaResolvida[]): PecaResolvida[] {
  const portas = new Set(pecas.filter((q) => q.papel === 'porta').map((q) => q.id));
  return pecas.filter((q) => !portas.has(q.id) && !portas.has(q.id.replace('cx_pux_', 'cx_porta_')));
}

const CACHE_VISTAS_MAX = 32;
const cacheVistas = new Map<string, string>();

/** Chave determinística por geometria/materiais da família e parâmetros da vista (invalida ao mudar qualquer corpo). */
export function chaveVistaMovel(
  familia: Familia,
  tomada: Tomada,
  largura: number,
  altura: number,
  materiais?: readonly Material[],
  cameraExplicita?: { olho: V3; alvo: V3; fov: number },
): string {
  const matIds = (materiais ?? []).map((m) => `${m.id}:${m.color ?? ''}:${m.gloss ?? ''}:${m.opacity ?? ''}:${m.aparencia ? JSON.stringify(m.aparencia) : ''}`).join(',');
  const base = JSON.stringify({
    id: familia.id,
    corpos: familia.corpos ?? [],
    pecas: familia.pecas ?? [],
    parametros: familia.parametros,
    subst: familia.corposSubstituemPecas3d === true,
    tomada,
    largura,
    altura,
    matIds,
    cam: cameraExplicita ?? null,
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < base.length; i++) {
    const ch = base.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193);
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}_${base.length}`;
}

export function limparCacheVistasMovel(): void {
  cacheVistas.clear();
}

export async function fotografar(
  familia: Familia,
  tomadas: readonly Tomada[],
  opcoes: {
    largura?: number;
    altura?: number;
    materiais?: readonly Material[];
    cameraExplicita?: { olho: V3; alvo: V3; fov: number };
    esperaTexturaMs?: number;
    semCache?: boolean;
  } = {},
): Promise<string[]> {
  const largura = opcoes.largura ?? 900;
  const altura = opcoes.altura ?? 700;
  const chaves = tomadas.map((t) => chaveVistaMovel(familia, t, largura, altura, opcoes.materiais, opcoes.cameraExplicita));
  const saida: string[] = new Array(tomadas.length);
  const pendentes: number[] = [];
  for (let i = 0; i < tomadas.length; i++) {
    const cached = !opcoes.semCache ? cacheVistas.get(chaves[i]!) : undefined;
    if (cached !== undefined) {
      // Atualiza LRU.
      cacheVistas.delete(chaves[i]!);
      cacheVistas.set(chaves[i]!, cached);
      saida[i] = cached;
    } else {
      pendentes.push(i);
    }
  }
  if (pendentes.length === 0) return saida;

  const mats = montarMateriaisFamilia(opcoes.materiais);
  const usaTextura = Object.values(mats.porId).some((m) => Boolean(m?.aparencia));
  const r = resolverFamilia(familia, { biblioteca: (id: string) => familiaDaBiblioteca(id) });
  const caixa = uniao(solidosDe(familia).solidos) ?? { min: [0, 0, 0] as V3, max: [1000, 1000, 1000] as V3 };
  const canvas = document.createElement('canvas');
  const visor = new VisualizadorFamilia(canvas, { materiais: mats.cores, materiaisVisuais: mats.porId, texturas: texturas3d, semFantasmas: true });
  try {
    visor.redimensionar(largura * 2, altura * 2);
    visor.definirMateriaisVisuais(mats.porId, texturas3d, mats.projeto);
    visor.definirDetalhe('fino', true);
    visor.definirPecas(r.pecas);
    visor.definirCorpos((r.corpos ?? []) as CorpoResolvido[]);
    visor.definirSubstituirPecasPorCorpos(familia.corposSubstituemPecas3d === true);
    visor.desenharAgora();
    const esperaMs = opcoes.esperaTexturaMs ?? (usaTextura ? 200 : 0);
    if (esperaMs > 0) await espera(esperaMs);
    visor.atualizarAparencia();
    for (const i of pendentes) {
      const tomada = tomadas[i]!;
      // Portas ocultas: a peça sai da lista, junto com o puxador e a dobradiça desenhados nela.
      visor.definirPecas(tomada.semPortas === true ? semPortas(r.pecas) : r.pecas);
      const cam = opcoes.cameraExplicita ?? enquadrar(tomada.recorte ?? caixa, tomada, largura / altura);
      visor.olharDe(cam.olho, cam.alvo, cam.fov);
      visor.desenharAgora();
      const reduzida = document.createElement('canvas');
      reduzida.width = largura;
      reduzida.height = altura;
      const c = reduzida.getContext('2d')!;
      const fundo = c.createLinearGradient(0, 0, 0, altura);
      fundo.addColorStop(0, '#f4f3f0');
      fundo.addColorStop(1, '#d9d6d0');
      c.fillStyle = fundo;
      c.fillRect(0, 0, largura, altura);
      c.imageSmoothingQuality = 'high';
      c.drawImage(canvas, 0, 0, largura, altura);
      const url = reduzida.toDataURL('image/png');
      saida[i] = url;
      if (!opcoes.semCache) {
        if (cacheVistas.size >= CACHE_VISTAS_MAX) {
          const antiga = cacheVistas.keys().next().value;
          if (antiga !== undefined) cacheVistas.delete(antiga);
        }
        cacheVistas.set(chaves[i]!, url);
      }
    }
  } finally {
    visor.destruir();
  }
  return saida;
}
