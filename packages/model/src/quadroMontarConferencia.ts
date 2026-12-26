import type { Component, Id, Project } from './types.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import { barramentosDoQuadro } from './quadroBarramentos.ts';
import { ehModuloPassivoQuadro } from './quadroBornes.ts';
import { chegadaDoQuadro } from './quadroChegada.ts';
import { problemasDoInteriorQuadro } from './quadroInterior.ts';
import { configuracaoDeMontagem, validarMontagemQuadro, ocupacaoDosModulos, dimensoesMontagemDoQuadro, polosOcupados, posicoesDoTrilhoEm, cargaDasFasesDoQuadro } from './quadroMontagem.ts';
import { tabelasDoProjeto } from './tabelasDimensionamentoPadrao.ts';
import { necessidadesDoQuadro } from './quadroMontarLigacao.ts';
import { drDoModuloQuadro } from './quadroMontarPente.ts';
import { capacidadeDoBorne, condutoresNoBorne, contextoDeCapacidade, secaoSomadaNoBorne } from './quadroMontarCapacidade.ts';
import { pontosAlimentados } from './quadroMontarAlimentacao.ts';
import { ehEloDePente, problemasDosPentes } from './quadroMontarPente.ts';
import { problemasDeProtecao } from './quadroMontarProtecao.ts';
import { avaliarCargaDoDrNoQuadro } from './quadroMontagemAuto.ts';
import { correnteDaConexaoQuadro, pontosDeConexaoDoQuadro, secaoMaximaDoBorne, secaoSugeridaPorCorrenteA } from './quadroLigacoes.ts';
import { polosDoCircuitoNaChegada } from './quadroMontarArranjo.ts';

/*
 * Conferência da montagem como um eletricista faria antes de fechar o quadro. Cada item diz onde está o problema
 * (módulo, circuito ou borne) para a janela mostrar. Avisa, nunca impede. Valores típicos de mercado (conferir).
 */

export interface ItemConferenciaQuadro {
  codigo: string;
  severidade: 'erro' | 'aviso';
  moduloId?: Id;
  circuitoId?: Id;
  pontoId?: string;
  dados?: Record<string, string | number>;
  /** Mensagem pronta das validações que já existiam (quando presente, substitui o texto pelo código). */
  mensagem?: string;
}

/** Cabo e disjuntor calculados para cada circuito (vem do dimensionamento). */
export type DimensionamentoDoQuadro = Readonly<Record<Id, { secaoMm2: number | null; disjuntorA: number | null }>>;

/** Validações antigas que esta conferência já cobre com texto próprio, ou que só valem para a fiação física do 3D. */
const COBERTOS = new Set([
  'quadro-modulo-sem-circuito', 'quadro-circuito-sem-modulo', 'quadro-modulo-sem-alimentacao', 'quadro-dps-sem-terra',
  'quadro-dr-neutro-sem-barramento', 'quadro-fase-desbalanceada', 'quadro-terminal-sobrecarregado',
  'quadro-dr-neutro-barramento-errado',
  // Somar as correntes dos disjuntores não diz nada: eles não carregam todos juntos.
  'quadro-soma-correntes-geral',
]);

const TIPOS_DISJUNTOR = new Set(['1P', '2P', '3P', '4P', '1P_N', 'DIN_ALTO']);

export function conferirQuadro(p: Project, c: Component, dimensionamento: DimensionamentoDoQuadro = {}): ItemConferenciaQuadro[] {
  const out: ItemConferenciaQuadro[] = [];
  const modulos = c.modulos ?? [];
  const circuitos = Object.values(p.circuitosEletricos ?? {}).filter((x) => x.quadroId === c.id);
  const chegada = chegadaDoQuadro(p, c);
  const nomeDe = (m: ModuloQuadro): string => m.rotulo?.trim() || (m.circuitoId ? p.circuitosEletricos?.[m.circuitoId]?.nome : '') || '';

  const geral = modulos.find((m) => m.tipo === 'GERAL' || m.tipo === 'SECCIONADOR' || m.tipo === 'CAIXA_MOLDADA');
  if (modulos.length > 0 || circuitos.length > 0) {
    if (!geral) out.push({ codigo: 'sem_geral', severidade: 'erro' });
    else if (geral.polos < chegada.fases) out.push({ codigo: 'geral_polos', severidade: 'aviso', moduloId: geral.id, dados: { polos: geral.polos, fases: chegada.fases } });
    if (!modulos.some((m) => m.tipo === 'DPS')) out.push({ codigo: 'sem_dps', severidade: 'aviso' });
  }

  const protegidoPorDr = new Set<Id>();
  for (const m of modulos) {
    if (!m.circuitoId) continue;
    if (drDoModuloQuadro(modulos, m)) protegidoPorDr.add(m.circuitoId);
  }
  for (const dr of modulos.filter((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P')) {
    for (const id of [dr.circuitoId, ...(dr.circuitosIds ?? [])]) if (id) protegidoPorDr.add(id);
    if (!dr.circuitoId && (dr.circuitosIds ?? []).length === 0) out.push({ codigo: 'dr_sem_circuitos', severidade: 'aviso', moduloId: dr.id });
    else if (!barramentosDoQuadro(c).some((b) => b.funcao === 'neutro' && b.origemDrId === dr.id)) out.push({ codigo: 'dr_sem_barra', severidade: 'aviso', moduloId: dr.id, dados: { nome: nomeDe(dr), tipo: dr.tipo } });
    const cargaDr = avaliarCargaDoDrNoQuadro(p, c, dr);
    if (cargaDr && dr.corrente < cargaDr.necessariaA - 1e-9) {
      out.push({
        codigo: 'dr_abaixo_carga', severidade: 'aviso', moduloId: dr.id,
        dados: { nome: nomeDe(dr), corrente: dr.corrente, carga: Math.round(cargaDr.necessariaA * 10) / 10 },
      });
    }
  }
  const semDr = circuitos.filter((x) => x.tipo.startsWith('tomadas') && !protegidoPorDr.has(x.id));
  if (semDr.length > 0) out.push({ codigo: 'sem_dr', severidade: 'aviso', circuitoId: semDr[0]!.id, dados: { nomes: semDr.map((x) => x.nome).join(', ') } });

  const tabela = tabelasDoProjeto(p).correntePorSecao;
  const protecoes = new Map<Id, ModuloQuadro>();
  for (const m of modulos) if (m.circuitoId && TIPOS_DISJUNTOR.has(m.tipo)) protecoes.set(m.circuitoId, m);
  for (const x of circuitos) {
    const m = protecoes.get(x.id) ?? modulos.find((q) => q.circuitoId === x.id && q.tipo !== 'DR2P' && q.tipo !== 'DR4P');
    if (!m) {
      out.push({ codigo: 'circuito_sem_disjuntor', severidade: 'erro', circuitoId: x.id, dados: { nome: x.nome } });
      continue;
    }
    if (!TIPOS_DISJUNTOR.has(m.tipo)) continue;
    const secao = dimensionamento[x.id]?.secaoMm2 ?? null;
    const linha = secao === null ? undefined : tabela.find((l) => Math.abs(l.secaoMm2 - secao) < 1e-9);
    if (linha && m.corrente > linha.correnteA + 1e-9) {
      out.push({ codigo: 'disjuntor_acima_cabo', severidade: 'erro', moduloId: m.id, circuitoId: x.id, dados: { nome: x.nome, corrente: m.corrente, secao: secao!, limite: linha.correnteA } });
    }
    const carga = x.tensao > 0 ? x.pontos.reduce((s, q) => s + q.potenciaVA * (q.fator ?? 1), 0) / x.tensao : 0;
    if (m.corrente < carga - 1e-9) out.push({ codigo: 'disjuntor_abaixo_carga', severidade: 'aviso', moduloId: m.id, circuitoId: x.id, dados: { nome: x.nome, corrente: m.corrente, carga: Math.round(carga * 10) / 10 } });
    const polos = polosDoCircuitoNaChegada(x.tensao, chegada);
    if (m.polos < polos) out.push({ codigo: 'polos_do_circuito', severidade: 'erro', moduloId: m.id, circuitoId: x.id, dados: { nome: x.nome, tensao: x.tensao, polos } });
  }

  // Um item por módulo (ou por barra) com os fios que faltam, e outro com os que não vêm da chegada.
  const faltas = new Map<string, { moduloId?: Id; circuitoId?: Id; pontoId: string; papeis: Set<string>; n: number; barra: boolean; ligada: boolean }>();
  for (const n of necessidadesDoQuadro(p, c)) {
    if (n.atendida) continue;
    // O fio que segue para o circuito conta na peça que o protege.
    const moduloId = n.moduloId ?? modulos.find((m) => n.pontoId.startsWith(`circuito_${n.circuitoId}_${m.id}_`))?.id;
    const chave = moduloId ? `${moduloId}|${n.ligada}` : n.pontoId;
    const f = faltas.get(chave) ?? { ...(moduloId ? { moduloId } : {}), ...(n.circuitoId ? { circuitoId: n.circuitoId } : {}), pontoId: n.pontoId, papeis: new Set<string>(), n: 0, barra: n.barramentoId !== undefined, ligada: n.ligada };
    f.papeis.add(n.papel);
    f.n += 1;
    faltas.set(chave, f);
  }
  for (const f of faltas.values()) {
    const m = f.moduloId ? modulos.find((q) => q.id === f.moduloId) : undefined;
    if (m && ehModuloPassivoQuadro(m.tipo)) continue;
    out.push({
      codigo: m ? (f.ligada ? 'sem_alimentacao' : 'falta_fio') : f.barra ? 'barra_sem_alimentacao' : 'falta_terra_caixa',
      severidade: 'erro',
      pontoId: f.pontoId,
      ...(f.moduloId ? { moduloId: f.moduloId } : {}),
      ...(f.circuitoId ? { circuitoId: f.circuitoId } : {}),
      dados: { nome: m ? nomeDe(m) : '', tipo: m?.tipo ?? '', papeis: [...f.papeis].sort().join(','), n: f.n },
    });
  }

  // Bornes com mais condutores do que aceitam (projetos montados à mão) e a ponte que um pente substituiria.
  const pontos = pontosDeConexaoDoQuadro(p, c);
  const porPonto = new Map(pontos.map((x) => [x.id, x]));
  const porModulo = new Map(modulos.map((m) => [m.id, m]));
  const ligacoes = c.ligacoesQuadro ?? [];
  const ctx = contextoDeCapacidade(p, c);
  for (const pt of pontos) {
    const n = condutoresNoBorne(ctx, pt, ligacoes);
    const max = capacidadeDoBorne(ctx, pt);
    const onde = { pontoId: pt.id, ...(pt.moduloId !== undefined ? { moduloId: pt.moduloId } : {}) };
    if (n > max) out.push({ codigo: 'borne_com_fios_demais', severidade: 'erro', ...onde, dados: { n, max } });
    // Borne do geral e de DR é feito para dois condutores; o aviso é para disjuntor de circuito.
    else if (n === 2 && (pt.categoria === 'modulo_entrada' || pt.categoria === 'modulo_saida') && TIPOS_DISJUNTOR.has(porModulo.get(pt.moduloId ?? '')?.tipo ?? '')) {
      // Derivar o DPS ou a barra de distribuição do borne é o esperado; ponte entre duas peças é o que um pente evita.
      const derivacoes = ligacoes.filter((l) => l.origem === pt.id || l.destino === pt.id).filter((l) => {
        const outro = porPonto.get(l.origem === pt.id ? l.destino : l.origem);
        return ehEloDePente(l) || outro?.categoria === 'barramento_entrada' || porModulo.get(outro?.moduloId ?? '')?.tipo === 'DPS';
      }).length;
      const m = porModulo.get(pt.moduloId ?? '');
      if (derivacoes === 0 && m) out.push({ codigo: 'pontes', severidade: 'aviso', ...onde, dados: { nome: nomeDe(m), tipo: m.tipo } });
    }
  }
  for (const pt of pontos) {
    const soma = secaoSomadaNoBorne(pt, ligacoes);
    const max = secaoMaximaDoBorne(pt, porModulo.get(pt.moduloId ?? ''));
    if (soma > max) out.push({ codigo: 'soma_no_borne', severidade: 'erro', pontoId: pt.id, ...(pt.moduloId !== undefined ? { moduloId: pt.moduloId } : {}), dados: { soma, max } });
  }
  // Protetor contra surto que continua energizado com o geral desligado: sem proteção própria e sem como isolar.
  const dps = modulos.filter((m) => m.tipo === 'DPS');
  if (geral && dps.length > 0) {
    const semGeral = pontosAlimentados(pontos, chegada.fases, ligacoes, new Set([geral.id]));
    const antes = pontos.find((x) => x.categoria === 'modulo_entrada' && x.papel === 'fase' && dps.some((m) => m.id === x.moduloId) && semGeral.has(x.id));
    if (antes) out.push({ codigo: 'dps_antes_do_geral', severidade: 'aviso', pontoId: antes.id, moduloId: antes.moduloId! });
  }
  for (const m of dps) if (!m.poloNeutro) out.push({ codigo: 'dps_sem_neutro', severidade: 'aviso', moduloId: m.id });
  // Área molhada ou externa costuma pedir diferencial: sem o dado do ambiente, vale o nome do circuito.
  const molhados = circuitos.filter((x) => !x.tipo.startsWith('tomadas') && !protegidoPorDr.has(x.id) && /extern|jardim|piscina|banh|lavanderia|varanda/i.test(x.nome));
  if (molhados.length > 0) out.push({ codigo: 'molhado_sem_dr', severidade: 'aviso', circuitoId: molhados[0]!.id, dados: { nomes: molhados.map((x) => x.nome).join(', ') } });
  for (const x of problemasDosPentes(p, c, porPonto, chegada.fases)) out.push({ codigo: `pente_${x.motivo}`, severidade: 'erro', moduloId: x.moduloId, dados: { nome: nomeDe(porModulo.get(x.moduloId)!), tipo: porModulo.get(x.moduloId)!.tipo } });
  for (const x of problemasDeProtecao(c, pontos, chegada.fases)) {
    const m = porModulo.get(x.moduloId ?? '');
    out.push({ codigo: x.codigo, severidade: 'erro', pontoId: x.pontoId, ...(m ? { moduloId: m.id, dados: { nome: nomeDe(m), tipo: m.tipo } } : {}) });
  }
  // A corrente pede um cabo maior do que o borne recebe.
  const apertados = ligacoes.flatMap((l) => {
    const o = porPonto.get(l.origem);
    const d = porPonto.get(l.destino);
    if (!o || !d || ehEloDePente(l)) return [];
    const pecas = [o, d].map((pt) => (pt.moduloId === undefined ? undefined : porModulo.get(pt.moduloId)));
    // O fio do protetor contra surto não segue a corrente do disjuntor, mas tem de caber no borne como os outros.
    const pelaCorrente = pecas.some((m) => m?.tipo === 'DPS') ? 0 : secaoSugeridaPorCorrenteA(correnteDaConexaoQuadro(o, d, porModulo, 0));
    const pede = Math.max(l.secaoMm2, pelaCorrente);
    const max = Math.min(secaoMaximaDoBorne(o, pecas[0]), secaoMaximaDoBorne(d, pecas[1]));
    return pede > max ? [{ id: l.id, pede, max }] : [];
  });
  if (apertados.length > 0) {
    const pior = apertados.reduce((a, b) => (b.pede / b.max > a.pede / a.max ? b : a));
    out.push({ codigo: 'secao_nao_cabe', severidade: 'erro', dados: { n: apertados.length, pede: pior.pede, max: pior.max, ligacaoId: pior.id } });
  }

  // Espaço de reserva: folga de pelo menos um quinto do que já está ocupado.
  const d = dimensoesMontagemDoQuadro(p, c);
  const total = Array.from({ length: d.trilhos }, (_, i) => posicoesDoTrilhoEm(d, i + 1)).reduce((s, x) => s + x, 0);
  const ocupacao = ocupacaoDosModulos(modulos, d);
  const usados = modulos.filter((m) => !ehModuloPassivoQuadro(m.tipo) && ocupacao.has(m.id)).reduce((s, m) => s + polosOcupados(m), 0);
  if (usados > 0 && total - usados < Math.ceil(usados * 0.2)) out.push({ codigo: 'sem_reserva', severidade: 'aviso', dados: { livres: Math.max(0, total - usados), ocupados: usados } });

  for (const m of modulos) {
    if (!m.circuitoId || m.fase === undefined || !TIPOS_DISJUNTOR.has(m.tipo)) continue;
    if ((['R', 'S', 'T'] as const).indexOf(m.fase) >= chegada.fases) out.push({ codigo: 'fase_ausente', severidade: 'erro', moduloId: m.id, dados: { nome: nomeDe(m), tipo: m.tipo, fase: m.fase } });
  }

  // Disjuntor sem circuito pode ser reserva, mas costuma ser esquecimento.
  for (const m of modulos) {
    if (TIPOS_DISJUNTOR.has(m.tipo) && !m.circuitoId) out.push({ codigo: 'disjuntor_sem_circuito', severidade: 'aviso', moduloId: m.id, dados: { nome: nomeDe(m), tipo: m.tipo } });
  }

  // Equilíbrio só entre as fases que de fato chegam (ou que já têm carga).
  const carga = cargaDasFasesDoQuadro(p, modulos, chegada.fases);
  const limite = configuracaoDeMontagem(p, c).limiteDesbalanceamentoPct;
  if (carga.desequilibrioPct > limite + 1e-9) {
    out.push({
      codigo: 'desequilibrio',
      severidade: 'aviso',
      dados: { cargas: carga.presentes.map((f) => `L${'RST'.indexOf(f) + 1} ${Math.round(carga.porFase[f])} VA`).join(' · '), pct: Math.round(carga.desequilibrioPct), limite: Math.round(limite) },
    });
  }

  const antigos = [
    ...validarMontagemQuadro(p, c),
    ...problemasDoInteriorQuadro(p, c),
  ];
  const vistos = new Set<string>();
  for (const a of antigos) {
    if (COBERTOS.has(a.codigo) || vistos.has(`${a.codigo}|${a.mensagem}`)) continue;
    vistos.add(`${a.codigo}|${a.mensagem}`);
    out.push({
      codigo: a.codigo,
      severidade: a.severidade,
      mensagem: a.mensagem,
      ...('moduloId' in a && a.moduloId ? { moduloId: a.moduloId } : {}),
      ...('ligacaoId' in a && a.ligacaoId ? { dados: { ligacaoId: a.ligacaoId } } : {}),
    });
  }
  return out.sort((x, y) => (x.severidade === y.severidade ? 0 : x.severidade === 'erro' ? -1 : 1));
}
