import { criarFamiliaCaixaria, dividirVao } from './caixaria.ts';
import { alterarEstruturaCaixaria, definirTampoCaixaria, preencherVao } from './caixariaEstrutura.ts';
import { definirMedidaFinal } from './medidasFinais.ts';
import type { Familia } from './tipos.ts';

/*
 * Modelos de partida da galeria "Novo módulo": caixarias montadas por espaço (não por fórmula), já com as medidas usuais
 * de marcenaria. Abrem como cópia editável: o usuário continua dividindo, trocando portas e ajustando medidas.
 */

export interface ModeloPartida {
  id: string;
  /** Monta uma família nova (sempre uma cópia independente). */
  construir: () => Familia;
}

function base(id: string, nome: string, descricao: string, L: number, A: number, P: number): Familia {
  const f = criarFamiliaCaixaria({ id, nome });
  f.descricao = descricao;
  for (const [medida, mm] of [['L', L], ['A', A], ['P', P]] as const) {
    const erro = definirMedidaFinal(f, medida, mm);
    if (erro !== null) throw new Error(`modelo de partida ${id}: ${erro}`);
  }
  return f;
}

function aplicar(erro: string | null, id: string): void {
  if (erro !== null) throw new Error(`modelo de partida ${id}: ${erro}`);
}

/** Balcão de cozinha 800 × 850 × 600: pés, tampo, gaveta em cima e duas portas embaixo. */
function balcao(): Familia {
  const id = 'fam_partida_balcao';
  const f = base(id, 'Balcão', 'Balcão de cozinha com gaveta e duas portas; 4 pés e tampo. Edite os espaços como quiser.', 800, 850, 600);
  aplicar(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 100, pesPassoProfundidade: 650 } }), id);
  aplicar(definirTampoCaixaria(f, { espessura: 25, avancoFrente: 20, avancoEsq: 0, avancoDir: 0, avancoFundo: 0 }), id);
  aplicar(dividirVao(f, 'raiz', 'z', 'fixo_fim', 150), id);
  const [embaixo, emCima] = f.caixaria!.raiz.filhos!;
  aplicar(preencherVao(f, embaixo!.id, { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' }), id);
  aplicar(preencherVao(f, emCima!.id, { tipo: 'gavetas', quantidade: 1, montagem: 'sobreposta' }), id);
  return f;
}

/** Armário aéreo 800 × 700 × 350: uma prateleira e duas portas. */
function aereo(): Familia {
  const id = 'fam_partida_aereo';
  const f = base(id, 'Aéreo', 'Armário aéreo com prateleira e duas portas. Edite os espaços como quiser.', 800, 700, 350);
  aplicar(dividirVao(f, 'raiz', 'z', 'proporcional', 0.5), id);
  aplicar(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' }), id);
  return f;
}

/** Torre 600 × 2100 × 600: gavetas embaixo, nicho aberto no meio e portas em cima. */
function torre(): Familia {
  const id = 'fam_partida_torre';
  const f = base(id, 'Torre', 'Torre com gavetas embaixo, nicho aberto no meio e portas em cima. Edite os espaços como quiser.', 600, 2100, 600);
  aplicar(alterarEstruturaCaixaria(f, { rodape: { tipo: 'recuado', altura: 100, recuo: 50 } }), id);
  aplicar(dividirVao(f, 'raiz', 'z', 'fixo_inicio', 600), id);
  aplicar(dividirVao(f, 'raiz', 'z', 'fixo_fim', 800), id);
  const [embaixo, meio, emCima] = f.caixaria!.raiz.filhos!;
  aplicar(preencherVao(f, embaixo!.id, { tipo: 'gavetas', quantidade: 3, montagem: 'sobreposta' }), id);
  aplicar(preencherVao(f, meio!.id, { tipo: 'nenhum' }), id);
  aplicar(preencherVao(f, emCima!.id, { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' }), id);
  return f;
}

/** Nicho aberto 800 × 400 × 300: duas cavidades lado a lado, sem portas. */
function nicho(): Familia {
  const id = 'fam_partida_nicho';
  const f = base(id, 'Nicho', 'Nicho aberto com uma divisória central, sem portas. Edite os espaços como quiser.', 800, 400, 300);
  aplicar(dividirVao(f, 'raiz', 'x', 'proporcional', 0.5), id);
  return f;
}

export const MODELOS_PARTIDA: readonly ModeloPartida[] = [
  { id: 'fam_partida_balcao', construir: balcao },
  { id: 'fam_partida_aereo', construir: aereo },
  { id: 'fam_partida_torre', construir: torre },
  { id: 'fam_partida_nicho', construir: nicho },
];

/** Famílias novas dos modelos de partida (uma cópia a cada chamada). */
export function modelosDePartida(): Familia[] {
  return MODELOS_PARTIDA.map((m) => m.construir());
}
