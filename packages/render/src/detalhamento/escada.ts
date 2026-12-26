import {
  barrasDoElemento,
  chavePosicaoBarra,
  elementoDoDetalhe,
  gerarArmaduraEstrutural,
  lancesDaEscada,
  vizinhosDaEscada,
  volumeConcretoEscada,
  isStair,
  escadaEmLequeOuCurva,
  posicoesComBarrasDoElemento,
  posicoesDoElemento,
  negativaRepetidaNaLaje,
  stairBaseZ,
  stairTopZ,
  type ArmaduraBarra,
  type Project,
  unitsOf,
} from '@hestia/model';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { desenharCorteEscada } from './escadaCorte.ts';
import { desenharPlantaEscada } from './escadaPlanta.ts';
import { tabelaDeComprimentos } from './formaVariavel.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { desenhosDasTabelas, desenharTabelaFerros, desenharTabelaPesos, type DadosTabelaElemento } from './tabelaFerrosDesenho.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { marcasDeExibicao } from './marcas.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';

const LARGURA_ALVO_MM = 420;

/** Tabelas da escada: usa a tabela do projeto quando ela tem marca; senão monta direto das posições do próprio elemento. */
function tabelasDaEscada(
  project: Project,
  stairId: string,
  marca: string,
  lang: OpcoesDetalhe['lang'],
  perfil: OpcoesDetalhe['perfil'],
  perdaPct = 0,
  volume = 0,
  escalaGanchos?: number,
): DesenhoDetalhe[] {
  const l = lang ?? project.lang ?? 'pt';
  const pf = perfil ?? 'mono';
  const negativas = new Set(barrasDoElemento(project, stairId).filter((b) => b.negativaApoio).map((b) => chavePosicaoBarra(b)));
  const tabela = desenhosDasTabelas(project, stairId, marca, l, pf, perdaPct, volume > 0 ? volume : undefined, true, negativas, undefined, escalaGanchos);
  if (tabela.length >= 2) return tabela;
  const posicoes = posicoesDoElemento(project, stairId);
  if (posicoes.length === 0) return tabela;
  const barras = new Map<string, ArmaduraBarra>();
  for (const b of barrasDoElemento(project, stairId)) barras.set(chavePosicaoBarra(b), b);
  const d: DadosTabelaElemento = {
    marca,
    pecas: 1,
    posicoes,
    volumeM3: volume > 0 ? volume : null,
    areaFormaM2: null,
    unidades: unitsOf(project, l),
    barras,
    negativas,
  };
  const out: DesenhoDetalhe[] = [desenharTabelaFerros(d, l, pf), desenharTabelaPesos(d, l, pf, perdaPct)];
  return out;
}

/**
 * Folha de detalhamento de uma escada: planta com barras/cortes, um corte longitudinal por lance com barras, degraus e
 * posições N, formas desdobradas e tabelas de ferros e pesos. Função pura com cache por elemento/opções.
 */
export function detalharEscada(project: Project, escadaId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  // A rampa reta é detalhada como a escada sem degraus; as demais rampas só têm a mensagem.
  const visto = elementoDoDetalhe(project, escadaId);
  if (!visto.element && project.elements[escadaId]) return { elementoId: escadaId, marca: marcasDeExibicao(project).get(escadaId) ?? escadaId, desenhos: [], avisos: ['rampa-nao-reta'] };
  project = visto.project;
  const stair = project.elements[escadaId];
  if (!stair || !isStair(stair)) return { elementoId: escadaId, marca: escadaId, desenhos: [], avisos: ['nao-e-escada'] };
  // Leque e caracol: só a mensagem, sem armadura nem folha.
  if (escadaEmLequeOuCurva(stair)) return { elementoId: escadaId, marca: marcasDeExibicao(project).get(stair.id) ?? stair.id, desenhos: [], avisos: ['escada-leque-caracol'] };
  opcoes = opcoesComEscalasDaPeca(project, escadaId, opcoes);
  const tipo = project.stairTypes[stair.typeId];
  const armadura = gerarArmaduraEstrutural(project, stair);
  const marca = marcasDeExibicao(project).get(stair.id) ?? stair.id;
  // O corte mostra as vigas, lajes e pisos reais: mexer neles refaz a folha.
  const vizinhos = tipo ? vizinhosDaEscada(project, stair, stairBaseZ(project, stair), stairTopZ(project, stair)) : null;
  return comCache(stair, chaveOpcoes(opcoes, project), [stair, tipo, armadura, project.levels, project.stairTypes, ...(vizinhos?.deps ?? [])], () => {
    if (!tipo || !vizinhos) return { elementoId: escadaId, marca, desenhos: [], avisos: ['sem-armadura'] };
    const z0 = stairBaseZ(project, stair);
    const z1 = stairTopZ(project, stair);
    const lances = lancesDaEscada(stair, tipo, z0, z1);
    const planta = desenharPlantaEscada(project, stair, marca, opcoes, lances, vizinhos);
    // A armadura superior opcional tem planta própria, só quando ligada e com onde se apoiar.
    const comNegativa = barrasDoElemento(project, escadaId).some((b) => b.negativaApoio);
    const negativa = comNegativa ? [desenharPlantaEscada(project, stair, marca, opcoes, lances, vizinhos, true)] : [];
    const avisos = negativaRepetidaNaLaje(project, escadaId).length ? ['negativa-escada-repetida'] : [];
    const cortes = lances.map((l) => desenharCorteEscada(project, stair, tipo, marca, opcoes, l, lances, vizinhos));
    const volume = volumeConcretoEscada(stair, tipo, z0, z1);
    const resto: DesenhoDetalhe[] = [];
    // As barras dos lances já saem desdobradas junto do corte: aqui só o que não estiver lá.
    const noCorte = new Set(barrasDoElemento(project, escadaId).filter((b) => b.lanceIndice !== undefined).map((b) => chavePosicaoBarra(b)));
    const formas = desenhosDeDobramento(project, escadaId, opcoes.lang ?? project.lang ?? 'pt', opcoes.perfil ?? 'mono', undefined, opcoes.escalaForma);
    const numeros = new Set(posicoesComBarrasDoElemento(project, escadaId).filter((x) => noCorte.has(x.posicao.chave)).map((x) => `forma-N${x.posicao.numero}`));
    resto.push(...formas.filter((d) => !numeros.has(d.id)));
    const variaveis = posicoesComBarrasDoElemento(project, escadaId).filter((x) => x.posicao.variaveis);
    resto.push(...variaveis.map((x) => tabelaDeComprimentos(x.posicao, opcoes.lang ?? project.lang ?? 'pt', opcoes.perfil ?? 'mono')));
    resto.push(...tabelasDaEscada(project, escadaId, marca, opcoes.lang, opcoes.perfil, opcoes.perdaPct, volume, opcoes.escalaGanchos));
    // Planta e cortes apoiados na mesma linha, com os títulos alinhados.
    const vistas = [planta, ...negativa, ...cortes].map((d) => ({ ...blocoDe(d), ref: 0 }));
    const linhas = [vistas, ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: escadaId, marca, desenhos, composicao, avisos };
  });
}
