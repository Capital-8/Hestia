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

export async function fotografar(
  familia: Familia,
  tomadas: readonly Tomada[],
  opcoes: { largura?: number; altura?: number; materiais?: readonly Material[] } = {},
): Promise<string[]> {
  const largura = opcoes.largura ?? 900;
  const altura = opcoes.altura ?? 700;
  const mats = montarMateriaisFamilia(opcoes.materiais);
  const r = resolverFamilia(familia, { biblioteca: (id: string) => familiaDaBiblioteca(id) });
  const caixa = uniao(solidosDe(familia).solidos) ?? { min: [0, 0, 0] as V3, max: [1000, 1000, 1000] as V3 };
  const canvas = document.createElement('canvas');
  const visor = new VisualizadorFamilia(canvas, { materiais: mats.cores, materiaisVisuais: mats.porId, texturas: texturas3d, semFantasmas: true });
  const saida: string[] = [];
  try {
    visor.redimensionar(largura * 2, altura * 2);
    visor.definirMateriaisVisuais(mats.porId, texturas3d, mats.projeto);
    visor.definirDetalhe('fino', true);
    visor.definirPecas(r.pecas);
    visor.definirCorpos((r.corpos ?? []) as CorpoResolvido[]);
    visor.definirSubstituirPecasPorCorpos(familia.corposSubstituemPecas3d === true);
    visor.desenharAgora();
    // Texturas chegam depois do primeiro desenho.
    await espera(3000);
    visor.atualizarAparencia();
    for (const tomada of tomadas) {
      // Portas ocultas: a peça sai da lista, junto com o puxador e a dobradiça desenhados nela.
      visor.definirPecas(tomada.semPortas === true ? semPortas(r.pecas) : r.pecas);
      const cam = enquadrar(tomada.recorte ?? caixa, tomada, largura / altura);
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
      saida.push(reduzida.toDataURL('image/png'));
    }
  } finally {
    visor.destruir();
  }
  return saida;
}
