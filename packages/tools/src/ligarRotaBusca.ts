import { buscarRota, lajesEstruturais, type PortaDeEletroduto } from '@hestia/engine';
import { levelElevation, type Id, type Project } from '@hestia/model';
import { planejarLigacaoPorCaminho } from './ligarRotaCaminho.ts';
import type { AlternativaLigacao } from './ligarRota.ts';
import type { LigacaoAberta } from './tuboApoio.ts';

/*
 * Ligação flexível por dentro da construção: a busca de rota do motor escolhe o caminho e a entrada livre de cada peça, e a gravação
 * é a mesma das outras rotas do "Ligar circuito ao quadro".
 */

export interface PedidoFlexivel {
  nivel: Id;
  de: PortaDeEletroduto;
  para: PortaDeEletroduto;
  abertas: readonly LigacaoAberta[];
  /** DN que o trecho terá: define o raio do tubo e o de curvatura. */
  dn: number;
  curvaM: number;
  familiaId: Id;
  /** Modelo com os pilares e vigas, quando não estão no próprio projeto. */
  estrutura?: Project;
}

export function planejarFlexivel(p: Project, x: PedidoFlexivel): AlternativaLigacao | null {
  if (lajesEstruturais(p).length === 0) return null;
  const elev = levelElevation(p, x.nivel);
  const livres = (q: PortaDeEletroduto): { porta: LigacaoAberta; xyz: number[] }[] => x.abertas
    .filter((l) => l.componentId === q.componentId && l.lig.dominio === 'eletroduto')
    .map((porta) => {
      const c = p.elements[porta.componentId];
      const dz = c && 'levelId' in c ? levelElevation(p, c.levelId as Id) - elev : 0;
      return { porta, xyz: [porta.lig.posicaoMundo[0]!, porta.lig.posicaoMundo[1]!, porta.lig.posicaoMundo[2]! + dz] };
    });
  const [A, B] = [livres(x.de), livres(x.para)];
  const entradas = (l: typeof A) => l.map(({ porta, xyz }) => ({ ligacaoId: porta.lig.id, xyz, direcao: [...porta.lig.direcaoMundo] }));
  const inicio = Date.now();
  const achado = buscarRota(p, {
    levelId: x.nivel, de: entradas(A), para: entradas(B), raio: x.dn / 2000, curva: x.curvaM,
    ...(x.estrutura ? { estrutura: x.estrutura } : {}),
  });
  if (process.env.ROTA_LOG) console.error('rota', x.de.componentId, x.para.componentId, x.dn, Date.now() - inicio, achado ? 'ok' : 'SEM CAMINHO');
  if (!achado) return null;
  const orig = A.find((l) => l.porta.lig.id === achado.de)!.porta;
  const dest = B.find((l) => l.porta.lig.id === achado.para)!.porta;
  const alt = planejarLigacaoPorCaminho(p, orig, dest, achado.pontos, { dn: x.dn, familiaId: x.familiaId, ignorarBitolaPonta: true });
  if (process.env.ROTA_LOG && alt.bloqueado !== undefined) console.error('recusa', x.de.componentId, x.para.componentId, alt.bloqueado, JSON.stringify(achado.pontos.map((q) => q.map((v) => +v.toFixed(3)))));
  return alt.bloqueado === undefined ? alt : null;
}
