/** Roda no navegador: monta a folha (3/4, frente, lado e recorte) com a foto do móvel isolado. */
import type { Familia, Material } from '@hestia/model';
import { fotografar } from '../../apps/web/src/actions/criador/foto.ts';
import { TOMADAS, type Tomada } from '../../apps/web/src/actions/criador/camera.ts';

export interface PedidoFolha {
  titulo: string;
  recorte: Tomada;
  frente: Partial<Tomada>;
  perspectiva: Partial<Tomada>;
  extras?: { rotulo: string; tomada: Tomada }[];
  materiais?: Material[];
}

const carregar = (src: string): Promise<HTMLImageElement> =>
  new Promise((ok, falha) => { const i = new Image(); i.onload = () => ok(i); i.onerror = falha; i.src = src; });

export async function folhaDe(familia: Familia, pedido: PedidoFolha): Promise<string> {
  const tomadas: Tomada[] = [{ ...TOMADAS.perspectiva, ...pedido.perspectiva }, { ...TOMADAS.frente, ...pedido.frente }, TOMADAS.lado, pedido.recorte, ...(pedido.extras ?? []).map((e) => e.tomada)];
  const rotulos = ['3/4 com materiais', pedido.frente.semPortas ? 'Frente (portas ocultas)' : 'Frente', 'Lado', 'Recorte próximo', ...(pedido.extras ?? []).map((e) => e.rotulo)];
  const fotos = await Promise.all((await fotografar(familia, tomadas, { largura: 900, altura: 700, materiais: pedido.materiais ?? [] })).map(carregar));
  const folha = document.createElement('canvas');
  folha.width = 1800;
  folha.height = 60 + Math.ceil(tomadas.length / 2) * 700;
  const c = folha.getContext('2d')!;
  c.fillStyle = '#fff';
  c.fillRect(0, 0, folha.width, folha.height);
  c.fillStyle = '#222';
  c.font = 'bold 30px sans-serif';
  c.fillText(pedido.titulo, 20, 40);
  fotos.forEach((foto, i) => {
    const x = (i % 2) * 900;
    const y = 60 + Math.floor(i / 2) * 700;
    c.drawImage(foto, x, y);
    c.strokeStyle = '#bbb';
    c.strokeRect(x + 0.5, y + 0.5, 899, 699);
    c.fillStyle = '#333';
    c.font = '20px sans-serif';
    c.fillText(rotulos[i]!, x + 14, y + 28);
  });
  return folha.toDataURL('image/png');
}
