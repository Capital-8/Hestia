import {
  familiaDaBiblioteca,
  isComponent,
  projetoParaEnsaio,
  ProjectStore,
  type Command,
  type Component,
  type Id,
  type Project,
} from '@hestia/model';
import { categoriaDaFamilia } from './categoriaPeca.ts';
import { trechoMinimoDe } from './conformidadeConexoes.ts';
import { resolverComponente } from './instancia.ts';
import { ligacoesCompativeis, ligacoesDoComponenteNoMundo, posicaoDaPontaNaBolsa } from './ligacoesEncaixe.ts';
import { trechoDeTubo } from './orientarSegmento.ts';
import { resolverFamilia } from './resolver.ts';
import { TIPOS_TUBULACAO, type TipoTubulacao } from './tiposTubulacao.ts';
import { dnDaInstancia, norma, subtrai } from './trocaBitolaGeometria.ts';
import {
  coletarRede,
  ehTuboOuEletroduto,
  pernasDaPeca,
  posicionarParaTroca,
  tipoEfetivoDoTubo,
  todasFamiliasCandidatas,
  type PecaCompativel,
  type RecusaTrocaPeca,
} from './trocaPecaNo.ts';

export type { PecaCompativel, RecusaTrocaPeca };

export interface PlanoTrocaPeca {
  ok: boolean;
  recusa?: RecusaTrocaPeca;
  motivo?: string;
  sugestao?: string;
  comandos: Command[];
  alertas: string[];
}

export interface PlanoReaplicarTipo extends PlanoTrocaPeca {
  trocadas: number;
}

const TUBO_MINIMO_FALLBACK = 0.02;

/** Lista famílias compatíveis para trocar a peça `componenteId` (compatíveis primeiro, depois recusas `refazer_ramal`). */
export function pecasCompativeis(p: Project, componenteId: Id): PecaCompativel[] {
  const el = p.elements[componenteId];
  if (!isComponent(el)) return [];
  const famAtual = p.componentFamilies?.[el.familyId];
  if (!famAtual || ehTuboOuEletroduto(famAtual) || (famAtual.ligacoes?.length ?? 0) === 0) return [];
  const pernas = pernasDaPeca(p, el);
  if (pernas.length === 0) return [];

  const compativeis: PecaCompativel[] = [];
  const refazer: PecaCompativel[] = [];

  for (const cand of todasFamiliasCandidatas(p, famAtual.id)) {
    const r = posicionarParaTroca(p, el, pernas, cand);
    if (r.ok) {
      compativeis.push({
        familyId: cand.id,
        nome: cand.nome,
        ...(r.pos.typeId ? { tipoId: r.pos.typeId } : {}),
        compativel: true,
        ...(r.comReducao ? { comReducao: true } : {}),
      });
    } else if (r.recusa === 'refazer_ramal') {
      refazer.push({
        familyId: cand.id,
        nome: cand.nome,
        compativel: false,
        recusa: r.recusa,
        motivo: r.motivo,
        ...(r.sugestao ? { sugestao: r.sugestao } : {}),
      });
    }
  }
  return [...compativeis, ...refazer];
}

function testarComandosNoRascunho(p: Project, comandos: readonly Command[]): string | null {
  const rascunho = new ProjectStore(projetoParaEnsaio(p));
  try {
    for (const c of comandos) rascunho.exec(c);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/** Planeja a troca da peça `componenteId` para `novaFamiliaId` (função pura; nunca altera `p`). */
export function planejarTrocaDePeca(p: Project, componenteId: Id, novaFamiliaId: Id, tipoId?: Id): PlanoTrocaPeca {
  const el = p.elements[componenteId];
  if (!isComponent(el)) return { ok: false, recusa: 'inexistente', motivo: 'Componente não encontrado.', comandos: [], alertas: [] };
  const famAtual = p.componentFamilies?.[el.familyId];
  if (!famAtual || ehTuboOuEletroduto(famAtual) || (famAtual.ligacoes?.length ?? 0) === 0) {
    return { ok: false, recusa: 'nao_eh_peca', motivo: 'O elemento selecionado não é uma peça trocável.', comandos: [], alertas: [] };
  }
  if (el.familyId === novaFamiliaId && (!tipoId || el.typeId === tipoId)) {
    return { ok: true, comandos: [], alertas: [] };
  }
  const famNova = p.componentFamilies?.[novaFamiliaId] ?? familiaDaBiblioteca(novaFamiliaId);
  if (!famNova || ehTuboOuEletroduto(famNova)) {
    return { ok: false, recusa: 'familia_inexistente', motivo: 'Família de destino não encontrada.', comandos: [], alertas: [] };
  }

  const pernas = pernasDaPeca(p, el);
  const r = posicionarParaTroca(p, el, pernas, famNova, tipoId);
  if (!r.ok) {
    return { ok: false, recusa: r.recusa, motivo: r.motivo, ...(r.sugestao ? { sugestao: r.sugestao } : {}), comandos: [], alertas: [] };
  }

  const { pos } = r;
  const tipoInfo = pernas.map((q) => (q.vizTubo ? tipoEfetivoDoTubo(p, q.vizTubo.comp.familyId)?.tipo : undefined)).find(Boolean);
  const trechoMin = Math.max(TUBO_MINIMO_FALLBACK, (tipoInfo ? trechoMinimoDe(tipoInfo) : 20) / 1000);

  const novaInst: Component = {
    ...el,
    familyId: famNova.id,
    typeId: pos.typeId ?? null,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    rotation: pos.rotation,
    inclinacao: pos.inclinacao,
    mirrored: false,
    values: { ...(el.values ?? {}), ...pos.values },
  };
  const portasNovas = ligacoesDoComponenteNoMundo(
    resolverFamilia(famNova, { ...(novaInst.typeId ? { tipoId: novaInst.typeId } : {}), valores: { ...novaInst.values, L: 1000 } }),
    novaInst,
  );
  const mapaNovas = new Map(portasNovas.map((l) => [l.id, l]));

  const patchTubos: Command[] = [];
  const alertas: string[] = [];
  for (let k = 0; k < pernas.length; k++) {
    const perna = pernas[k]!;
    if (!perna.viz) continue;
    const novaLigId = pos.ligacoes[k];
    const novaPorta = novaLigId ? mapaNovas.get(novaLigId) : undefined;
    if (!novaPorta) return { ok: false, recusa: 'incompativel', motivo: 'Falha ao mapear ligações da nova peça.', comandos: [], alertas: [] };

    if (perna.vizTubo) {
      const t = perna.vizTubo;
      const ehInicio = perna.vizLig === t.idA;
      const fixo = ehInicio ? t.b : t.a;
      const novaPonta = novaPorta.encaixe?.tipo === 'bolsa' && novaPorta.encaixe.profundidade > 0
        ? posicaoDaPontaNaBolsa(novaPorta)
        : novaPorta.posicaoMundo;
      const novoComp = norma(subtrai(fixo, novaPonta));
      if (novoComp < trechoMin - 1e-6) {
        return { ok: false, recusa: 'tubo_curto', motivo: 'Um trecho ligado ficaria curto demais após a troca da peça.', comandos: [], alertas: [] };
      }
      const nA = ehInicio ? novaPonta : t.a;
      const nB = ehInicio ? t.b : novaPonta;
      const tuboAtualizado = trechoDeTubo(nA, nB, { id: t.comp.familyId }, t.dn, { id: t.comp.id, levelId: t.comp.levelId, giroAtual: t.comp.inclinacao?.[1] });
      if (!tuboAtualizado) return { ok: false, recusa: 'incompativel', motivo: 'Não foi possível ajustar o trecho conectado.', comandos: [], alertas: [] };
      patchTubos.push({
        type: 'updateComponent',
        id: t.comp.id,
        patch: {
          x: tuboAtualizado.x,
          y: tuboAtualizado.y,
          z: tuboAtualizado.z,
          rotation: tuboAtualizado.rotation,
          inclinacao: tuboAtualizado.inclinacao,
          values: { ...(t.comp.values ?? {}), L: tuboAtualizado.values?.L ?? Math.round(novoComp * 1000) },
        },
      });
    } else {
      const portaViz = ligacoesDoComponenteNoMundo(resolverComponente(p, perna.viz), perna.viz).find((l) => l.id === perna.vizLig);
      if (!portaViz || !ligacoesCompativeis(novaPorta, portaViz).ok) {
        return { ok: false, recusa: 'incompativel', motivo: 'A peça vizinha não é compatível com a nova ligação.', comandos: [], alertas: [] };
      }
      if (norma(subtrai(novaPorta.posicaoMundo, portaViz.posicaoMundo)) > 0.005) {
        alertas.push('A distância até uma peça vizinha fixa mudou ligeiramente; confira o encaixe.');
      }
    }
  }

  const sistemasOriginais = new Map<Id, string>();
  for (const perna of pernas) {
    if (perna.sistemaId && p.sistemasMep?.[perna.sistemaId]) {
      sistemasOriginais.set(perna.sistemaId, p.sistemasMep[perna.sistemaId]!.nome);
    }
  }

  const comandos: Command[] = [];
  if (!p.componentFamilies?.[famNova.id]) comandos.push({ type: 'upsertFamily', family: structuredClone(famNova) });
  for (const perna of pernas) {
    if (perna.viz) comandos.push({ type: 'disconnectComponents', a: el.id, ligacaoA: perna.lig.id });
  }
  const rascunhoDescon = new ProjectStore(projetoParaEnsaio(p));
  for (const c of comandos) rascunhoDescon.exec(c);
  const sistemasApagados = new Set<Id>(
    [...sistemasOriginais.keys()].filter((sid) => !rascunhoDescon.project.sistemasMep?.[sid]),
  );

  comandos.push({
    type: 'updateComponent',
    id: el.id,
    patch: {
      familyId: famNova.id,
      typeId: pos.typeId ?? null,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: pos.rotation,
      inclinacao: pos.inclinacao,
      mirrored: false,
      values: novaInst.values,
    },
  });
  comandos.push(...patchTubos);
  const restaurados = new Set<Id>();
  const renomearSistemas: Command[] = [];
  for (let k = 0; k < pernas.length; k++) {
    const perna = pernas[k]!;
    const novaLigId = pos.ligacoes[k];
    if (!perna.viz || !novaLigId) continue;
    const sid = perna.sistemaId && sistemasApagados.has(perna.sistemaId) && !restaurados.has(perna.sistemaId) ? perna.sistemaId : undefined;
    if (sid) {
      restaurados.add(sid);
      const nome = sistemasOriginais.get(sid);
      if (nome) renomearSistemas.push({ type: 'renameMepSystem', id: sid, nome });
    }
    comandos.push({ type: 'connectComponents', a: el.id, ligacaoA: novaLigId, b: perna.viz.id, ligacaoB: perna.vizLig, ...(sid ? { sistemaId: sid } : {}) });
  }
  comandos.push(...renomearSistemas);

  const erro = testarComandosNoRascunho(p, comandos);
  if (erro !== null) return { ok: false, recusa: 'incompativel', motivo: erro, comandos: [], alertas: [] };
  return { ok: true, comandos, alertas };
}

/**
 * Reaplica as regras do tipo de tubulação (incluindo edições de `p.tiposTubulacaoEditados`)
 * sobre a rede ligada ao componente ou todos os componentes daquele `tipoId`.
 */
export function reaplicarTipo(p: Project, tipoOuElementoId?: Id): PlanoReaplicarTipo {
  const todasInst = Object.values(p.elements).filter(isComponent);
  let tipoAlvo: TipoTubulacao | undefined;
  let sementes: Id[] = [];

  if (tipoOuElementoId && isComponent(p.elements[tipoOuElementoId])) {
    const info = tipoEfetivoDoTubo(p, p.elements[tipoOuElementoId]!.familyId);
    tipoAlvo = info?.tipo;
    sementes = [tipoOuElementoId];
  } else {
    tipoAlvo = tipoOuElementoId ? TIPOS_TUBULACAO.find((t) => t.id === tipoOuElementoId) : undefined;
    sementes = todasInst
      .filter((c) => {
        const info = tipoEfetivoDoTubo(p, c.familyId);
        return info && (!tipoAlvo || info.tipo.id === tipoAlvo.id);
      })
      .map((c) => c.id);
  }

  if (!tipoAlvo && tipoOuElementoId) {
    return {
      ok: false,
      trocadas: 0,
      comandos: [],
      alertas: [],
      recusa: 'inexistente',
      motivo: 'Não foi possível identificar o tipo de tubulação da rede.',
    };
  }

  const rede = coletarRede(p, sementes);
  const store = new ProjectStore(projetoParaEnsaio(p));
  const comandos: Command[] = [];
  const alertas: string[] = [];
  let trocadas = 0;

  for (const id of rede) {
    const c = store.project.elements[id];
    if (!isComponent(c)) continue;
    const cat = categoriaDaFamilia(c.familyId);
    if (!cat) continue;
    const tEfetivo = cat.tipo
      ? tipoEfetivoDoTubo(store.project, c.familyId)
      : tipoAlvo
        ? { tipo: tipoAlvo, regras: { ...tipoAlvo.regras, ...(store.project.tiposTubulacaoEdicoes?.[tipoAlvo.id]?.regras ?? {}) } }
        : null;
    if (!tEfetivo || (tipoAlvo && tEfetivo.tipo.id !== tipoAlvo.id)) continue;

    const dn = dnDaInstancia(store.project, c) ?? 0;
    const ed = store.project.tiposTubulacaoEdicoes?.[tEfetivo.tipo.id];
    const faixa = ed?.faixas?.find((fx) => dn >= fx.dnMin && dn <= fx.dnMax);
    const destino = faixa?.regras?.[cat.categoria] || tEfetivo.regras[cat.categoria];
    if (!destino || destino === c.familyId) continue;

    const plano = planejarTrocaDePeca(store.project, id, destino);
    if (!plano.ok) {
      if (plano.motivo) alertas.push(`${c.id}: ${plano.motivo}`);
      continue;
    }
    for (const cmd of plano.comandos) store.exec(cmd);
    comandos.push(...plano.comandos);
    alertas.push(...plano.alertas);
    trocadas++;
  }

  return { ok: true, trocadas, comandos, alertas };
}
