import { dominioDaFamiliaDeTubo } from '@hestia/engine';
import { familiaDoComponente, type Component, type Project } from '@hestia/model';
import { FONTE_ETIQUETA_MM } from './planEtiquetasMep.ts';
import { estiloDoSistema } from './planTubo.ts';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';

export const SIGLA_DO_DOMINIO: Readonly<Record<string, string>> = {
  agua_fria: 'AF', agua_quente: 'AQ', esgoto: 'ES', ventilacao: 'VE', pluvial: 'PL', gas: 'GN', incendio: 'IN',
  ar_insuflamento: 'AI', ar_retorno: 'AR', refrigerante: 'RF', eletroduto: 'ED', eletrocalha: 'EC', eletrica_forca: 'EF', eletrica_dados: 'ED',
};

export function dominioDoComponente(p: Project, c: Component): string | undefined {
  const fam = p.componentFamilies?.[c.familyId];
  const daLig = fam?.ligacoes?.find((l) => l.dominio)?.dominio;
  return daLig ?? dominioDaFamiliaDeTubo(c.familyId, p) ?? undefined;
}

/** Nome curto da conexão: tipo abreviado (tê, joelho, redução...) com sigla do sistema e DN; sem nome longo de família. */
export function nomeCurtoDaConexao(familiaId: string, nome: string): string {
  const t = `${familiaId} ${nome}`.toLowerCase();
  if (/juncao|junção/.test(t)) return 'Junção 45°';
  if (/\bte\b|tê/.test(t)) return 'Tê';
  if (/reducao|redução|bucha/.test(t)) return 'Redução';
  if (/joelho|curva/.test(t)) return /45/.test(t) ? 'Joelho 45°' : 'Joelho 90°';
  if (/luva/.test(t)) return 'Luva';
  if (/tampao|tampão|cap/.test(t)) return 'Tampão';
  const primeira = (nome.trim().split(/\s+/)[0] ?? '').replace(/[()]/g, '');
  return primeira.length > 0 && primeira.length <= 16 ? primeira : '';
}

/** Etiqueta curta da conexão: sistema (sigla), tipo e DN; ausente quando nada informa. */
export function etiquetaDaConexao(p: Project, c: Component, escala: number): LabelOp | null {
  const fam = familiaDoComponente(p, c);
  const nome = fam?.nome?.trim() ?? '';
  const dn = c.values?.DN;
  const sigla = SIGLA_DO_DOMINIO[dominioDoComponente(p, c) ?? ''] ?? '';
  const curto = nomeCurtoDaConexao(c.familyId, nome);
  const partes = [sigla, curto, typeof dn === 'number' ? `DN ${Math.round(dn)}` : ''].filter((t) => t !== '');
  // Só onde informa: precisa dizer o tipo/bitola e não vira nome longo repetido.
  if (curto === '' && typeof dn !== 'number') return null;
  return { at: { x: c.x, y: c.y }, text: partes.join(' ').trim(), tone: 'soft', center: true, papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 3, ux: 0, uy: -1 } } };
}

export const NOME_PRUMADA: Readonly<Record<string, string>> = {
  fam_prumada_af: 'Água fria', fam_prumada_aq: 'Água quente', fam_prumada_esgoto: 'Esgoto', fam_prumada_vent: 'Ventilação',
  fam_prumada_pluvial: 'Pluvial', fam_prumada_gas: 'Gás', fam_prumada_inc: 'Incêndio',
};

/** Símbolo de prumada em planta: anel destacado, cruz e seta de sentido (sobe/desce) com nome, DN e sentido. */
export function desenharSimboloPrumada(p: Project, c: Component, theme: PlanTheme, strokes: StrokeOp[], labels: LabelOp[]): void {
  if (!c.familyId.startsWith('fam_prumada_')) return;
  const dn = typeof c.values?.DN === 'number' ? c.values.DN : Number((c.typeId ?? '').replace(/^dn/, '')) || 0;
  const dominio = dominioDoComponente(p, c);
  const cor = estiloDoSistema(dominio).color ?? theme.inkSoft;
  const r = Math.max(0.03, dn / 2000);
  const anel = Array.from({ length: 20 }, (_, i) => {
    const a = (2 * Math.PI * i) / 20;
    return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
  });
  const interno = Array.from({ length: 12 }, (_, i) => {
    const a = (2 * Math.PI * i) / 12;
    return { x: c.x + r * 0.38 * Math.cos(a), y: c.y + r * 0.38 * Math.sin(a) };
  });
  strokes.push({ pts: anel, closed: true, widthPx: 1.6, color: cor, alpha: 1 });
  strokes.push({ pts: interno, closed: true, widthPx: 1, color: cor, alpha: 1 });
  // Cruz do símbolo + seta (para cima = sobe; para baixo = desce).
  strokes.push({ pts: [{ x: c.x - r, y: c.y }, { x: c.x + r, y: c.y }], closed: false, widthPx: 1, color: cor, alpha: 0.9 });
  const desce = dominio === 'esgoto' || dominio === 'ventilacao' || dominio === 'pluvial';
  const sobe = !desce;
  const base = sobe ? c.y - r : c.y + r;
  const ponta = sobe ? c.y + r : c.y - r;
  strokes.push({ pts: [{ x: c.x, y: base }, { x: c.x, y: ponta }], closed: false, widthPx: 1, color: cor, alpha: 0.9 });
  const s = sobe ? -1 : 1;
  strokes.push({ pts: [{ x: c.x, y: ponta }, { x: c.x - r * 0.45, y: ponta + s * r * 0.55 }], closed: false, widthPx: 1, color: cor, alpha: 1 });
  strokes.push({ pts: [{ x: c.x, y: ponta }, { x: c.x + r * 0.45, y: ponta + s * r * 0.55 }], closed: false, widthPx: 1, color: cor, alpha: 1 });
  const nome = NOME_PRUMADA[c.familyId] ?? 'Prumada';
  const partes = [nome, dn > 0 ? `DN ${dn}` : '', sobe ? 'sobe' : 'desce'].filter((t) => t !== '');
  labels.push({ at: { x: c.x + r + 0.02, y: c.y }, text: partes.join(' · '), tone: 'soft', fontPx: 10, center: false, color: cor });
}

