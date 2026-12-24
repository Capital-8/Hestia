import { ROTULO_DISTRIBUICAO } from '@hestia/model';
import type { Component, Project } from '@hestia/model';
import type { Dict, useT } from '../../editor/i18n.ts';
import type { Esquema } from './esquemaTipos.ts';
import { chaveDaChegada } from './UsoDoQuadro.tsx';

/* Nomes curtos dos bornes, como o eletricista fala: "Chuveiro · L1", "Barra Neutro · 4", "Chegada do medidor · N". */

type Traduzir = ReturnType<typeof useT>['t'];

/** Rótulo gravado nas barras de fase que a janela cria sozinha. */
export { ROTULO_DISTRIBUICAO };
const FASE_DA_BARRA: Readonly<Record<string, string>> = { faseR: 'L1', faseS: 'L2', faseT: 'L3' };

/** Nome da barra como se lê: o da pessoa; senão de onde ela é alimentada e a fase ("Geral L1", "DR L2"), numerada se repetir. */
export function nomeDaBarra(b: { funcao: string; rotulo?: string; dedicadaDr?: string; origemDrId?: string; indice?: number }, t: ReturnType<typeof useT>['t']): string {
  const proprio = b.rotulo?.trim();
  const fase = FASE_DA_BARRA[b.funcao];
  const numero = b.indice !== undefined ? ` ${b.indice}` : '';
  if (fase !== undefined && (!proprio || proprio === ROTULO_DISTRIBUICAO)) {
    const dr = (b.dedicadaDr ?? b.origemDrId) !== undefined;
    return `${t(dr ? 'qmj_peca_dr_2p' : 'qmj_peca_geral')} ${fase}${numero}`;
  }
  if (proprio) return `${proprio}${numero}`;
  return `${b.funcao === 'neutro' ? t('qmj_barra_neutro') : b.funcao === 'terra' ? t('qmj_barra_terra') : t('qmj_barra')}${numero}`;
}

export function nomearTerminais(e: Esquema, p: Project, c: Component, t: Traduzir): Esquema {
  const modulos = new Map((c.modulos ?? []).map((m) => [m.id, m]));
  const donoDoModulo = (id: string): string => {
    const m = modulos.get(id);
    if (!m) return id;
    if (m.tipo === 'GERAL' || m.tipo === 'CAIXA_MOLDADA') return t('qmj_peca_geral');
    if (m.tipo === 'DPS') return t('qmj_peca_dps_1p');
    if (m.tipo === 'DR2P' || m.tipo === 'DR4P') return t('qmj_peca_dr_2p');
    return m.rotulo?.trim() || (m.circuitoId ? p.circuitosEletricos?.[m.circuitoId]?.nome : undefined) || t('qmj_peca_disjuntor_1p').replace(/ .*$/, '');
  };
  const terminais = new Map([...e.terminais].map(([id, b]) => {
    let nome = b.nome;
    // Textos curtos desenhados junto do borne.
    const rotuloDesenhado = b.categoria === 'terra_carcaca' ? `⏚ ${t('qmj_borne_caixa')}` : b.semUso ? t('qmj_borne_sem_uso') : b.rotulo;
    if (b.categoria === 'entrada_geral') nome = t('qmj_borne_nome', { dono: t(chaveDaChegada(p, c.id)), borne: b.rotulo });
    else if (b.categoria === 'terra_carcaca') nome = t('qmj_carcaca');
    else if (b.categoria === 'barramento' || b.categoria === 'barramento_entrada') {
      const barra = e.barras.find((x) => x.id === b.barramentoId);
      const rotulo = barra ? nomeDaBarra(barra, t) : t('qmj_papel_fase');
      nome = t('qmj_borne_barra', { barra: rotulo, n: b.categoria === 'barramento' ? id.slice(id.lastIndexOf('_t') + 2) : t('qmj_borne_barra_entrada') });
    } else if (b.categoria === 'circuito') {
      nome = t('qmj_borne_nome', { dono: t('qmj_saida_circuito', { nome: p.circuitosEletricos?.[b.circuitoId ?? '']?.nome ?? b.circuitoId ?? '' }), borne: b.papel === 'neutro' ? 'N' : b.papel === 'terra' ? 'PE' : b.rotulo.replace(/^.*-T/, 'L') });
    } else if (b.moduloId) nome = t('qmj_borne_nome', { dono: donoDoModulo(b.moduloId), borne: b.rotulo });
    return [id, { ...b, nome: b.semUso ? `${nome} (${t('qmj_borne_sem_uso')})` : nome, rotulo: rotuloDesenhado }] as const;
  }));
  return { ...e, terminais };
}

/** Identificador interno → nome que a pessoa reconhece (peça ou circuito). */
export function nomesDasPecas(p: Project, c: Component, e: Esquema, t: Traduzir): ReadonlyMap<string, string> {
  const out = new Map<string, string>([...e.terminais].map(([id, b]) => [id, b.nome]));
  for (const l of c.ligacoesQuadro ?? []) out.set(l.id, `${out.get(l.origem) ?? l.origem} → ${out.get(l.destino) ?? l.destino}`);
  for (const b of e.barras) out.set(b.id, nomeDaBarra(b, t));
  for (const x of Object.values(p.circuitosEletricos ?? {})) out.set(x.id, x.nome);
  for (const m of c.modulos ?? []) {
    out.set(m.id, m.rotulo?.trim() || (m.circuitoId ? p.circuitosEletricos?.[m.circuitoId]?.nome : undefined) || t(`qx_tipo_${m.tipo}` as keyof Dict));
  }
  return out;
}
