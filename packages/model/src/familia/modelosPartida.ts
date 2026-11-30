import { criarFamiliaCaixaria, dividirVao, dividirVaoEmIguais } from './caixaria.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { alterarEstruturaCaixaria, definirTampoCaixaria, preencherVao } from './caixariaEstrutura.ts';
import { desenharGavetasNaFachada } from './fachadaGaveta.ts';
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

/** Roupeiro 1800 × 2400 × 600: cabideiro + gavetas internas sem frente na esquerda, prateleiras na direita e 3 portas de correr. */
function roupeiro(): Familia {
  const id = 'fam_partida_roupeiro';
  const f = base(id, 'Roupeiro', 'Guarda-roupa com cabideiro, gavetas internas sem frente e portas de correr.', 1800, 2400, 600);
  aplicar(alterarEstruturaCaixaria(f, { rodape: { tipo: 'recuado', altura: 70, recuo: 40 } }), id);
  aplicar(dividirVaoEmIguais(f, 'raiz', 'x', 2), id);
  const [colEsq, colDir] = f.caixaria!.raiz.filhos!;
  aplicar(dividirVao(f, colEsq!.id, 'z', 'fixo_inicio', 620), id);
  aplicar(dividirVao(f, colEsq!.filhos![1]!.id, 'z', 'fixo_fim', 360), id);
  aplicar(preencherVao(f, colEsq!.filhos![0]!.id, { tipo: 'gavetas', quantidade: 3, montagem: 'embutida', interna: { recuo: 50, frenteBaixa: false } }), id);
  aplicar(preencherVao(f, colEsq!.filhos![1]!.filhos![0]!.id, { tipo: 'cabideiro' }), id);
  aplicar(dividirVaoEmIguais(f, colDir!.id, 'z', 5), id);
  aplicar(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'correr', montagem: 'sobreposta', folhasCorrer: 3 }), id);
  return f;
}

/** Gaveteiro 800 × 850 × 500: 4 gavetas completas desenhadas na fachada. */
function gaveteiro(): Familia {
  const id = 'fam_partida_gaveteiro';
  const f = base(id, 'Gaveteiro', 'Cômoda/gaveteiro com 4 gavetas completas e pés. Arraste os cortes na frente para ajustar alturas.', 800, 850, 500);
  aplicar(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 100, pesPassoProfundidade: 600 } }), id);
  const r = desenharGavetasNaFachada(f.caixaria!, { x0: 0, x1: 800, z0: 100, z1: 850 }, { quantidade: 4 }, { L: 800, A: 850, esp: 18 });
  aplicar(r.erro, id);
  sincronizarCaixaria(f);
  return f;
}

/** Painel de TV 1800 × 1400 × 350: fundo espesso, zona ripada e prateleira flutuante. */
function painelTv(): Familia {
  const id = 'fam_partida_painel_tv';
  const f = base(id, 'Painel de TV', 'Painel aberto para sala com zona ripada lateral e nicho inferior.', 1800, 1400, 350);
  aplicar(alterarEstruturaCaixaria(f, { estrutura: 'aberta', fundo: { tipo: 'espesso', espessura: 18, recuo: 0 } }), id);
  aplicar(dividirVao(f, 'raiz', 'x', 'fixo_fim', 520), id);
  const [esq, dir] = f.caixaria!.raiz.filhos!;
  aplicar(dividirVao(f, esq!.id, 'z', 'fixo_inicio', 260), id);
  aplicar(preencherVao(f, dir!.id, { tipo: 'ripado', direcao: 'vertical', larguraRipa: 30, espacamento: 20 }), id);
  return f;
}

/** Torre de forno 600 × 2100 × 600: gavetões embaixo, nicho de 600 mm no centro e porta superior. */
function torreForno(): Familia {
  const id = 'fam_partida_torre_forno';
  const f = base(id, 'Torre de forno', 'Torre quente 600 mm com gavetões inferiores, nicho para forno e armário superior.', 600, 2100, 600);
  aplicar(alterarEstruturaCaixaria(f, { rodape: { tipo: 'recuado', altura: 100, recuo: 50 } }), id);
  aplicar(dividirVao(f, 'raiz', 'z', 'fixo_inicio', 700), id);
  const [baixo, resto] = f.caixaria!.raiz.filhos!;
  aplicar(dividirVao(f, resto!.id, 'z', 'fixo_inicio', 600), id);
  const [forno, cima] = resto!.filhos!;
  aplicar(preencherVao(f, baixo!.id, { tipo: 'gavetas', quantidade: 2, montagem: 'sobreposta', gavetoes: 1 }), id);
  aplicar(preencherVao(f, forno!.id, { tipo: 'nenhum' }), id);
  aplicar(preencherVao(f, cima!.id, { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' }), id);
  return f;
}

export const MODELOS_PARTIDA: readonly ModeloPartida[] = [
  { id: 'fam_partida_balcao', construir: balcao },
  { id: 'fam_partida_aereo', construir: aereo },
  { id: 'fam_partida_torre', construir: torre },
  { id: 'fam_partida_nicho', construir: nicho },
  { id: 'fam_partida_roupeiro', construir: roupeiro },
  { id: 'fam_partida_gaveteiro', construir: gaveteiro },
  { id: 'fam_partida_painel_tv', construir: painelTv },
  { id: 'fam_partida_torre_forno', construir: torreForno },
];

/** Famílias novas dos modelos de partida (uma cópia a cada chamada). */
export function modelosDePartida(): Familia[] {
  return MODELOS_PARTIDA.map((m) => m.construir());
}
