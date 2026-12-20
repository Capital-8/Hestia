import { useMemo, type ReactElement } from 'react';
import { gerarArmaduraEstrutural, type Element, type Project } from '@hestia/model';
import { useProject } from '../editor/controller.ts';
import { fmtNum, useT } from '../editor/i18n.ts';
import { Row } from './fields.tsx';

export interface ResumoArmaduraSelecao {
  barras: number;
  pesoKg: number;
  /** Por bitola (mm, chave textual), em ordem numérica crescente. */
  porBitola: Array<{ bitolaMm: string; barras: number; metros: number; pesoKg: number }>;
  avisos: string[];
}

/** Soma as barras e o peso (por bitola) da armadura gerada para os elementos dados. */
export function resumirArmaduraDosElementos(project: Project, elementos: readonly Element[]): ResumoArmaduraSelecao {
  let barras = 0;
  let pesoKg = 0;
  const porBitola = new Map<string, { barras: number; metros: number; pesoKg: number }>();
  const avisos: string[] = [];
  for (const el of elementos) {
    const gerado = gerarArmaduraEstrutural(project, el);
    barras += gerado.barras.length;
    pesoKg += gerado.resumo.pesoTotalKg;
    for (const [bitola, r] of Object.entries(gerado.resumo.porBitola)) {
      const atual = porBitola.get(bitola) ?? { barras: 0, metros: 0, pesoKg: 0 };
      // A quantidade de barras por bitola não vem no resumo do modelo: conta nas barras geradas do elemento.
      atual.barras += gerado.barras.filter((b) => String(b.bitolaMm) === bitola).length;
      atual.metros += r.metros;
      atual.pesoKg += r.pesoKg;
      porBitola.set(bitola, atual);
    }
    for (const a of gerado.avisos) {
      // Avisos de "sem regras"/"tipo não estrutural" são o caso normal de tipos não armados: não poluem o painel.
      if (/não possui regras|não está marcado como estrutural|não suporta armadura/.test(a)) continue;
      avisos.push(a);
    }
  }
  return {
    barras,
    pesoKg,
    porBitola: [...porBitola.entries()]
      .map(([bitolaMm, v]) => ({ bitolaMm, ...v }))
      .sort((a, b) => Number(a.bitolaMm) - Number(b.bitolaMm) || a.bitolaMm.localeCompare(b.bitolaMm)),
    avisos,
  };
}

/** Linha de propriedades com a contagem/peso da armadura do(s) elemento(s) selecionado(s). */
export function ArmaduraResumoLinha({ elementos }: { elementos: readonly Element[] }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const chave = elementos.map((e) => `${e.id}:${(e as { typeId?: string }).typeId ?? ''}`).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a chave por id/tipo identifica a seleção; o projeto `p` cobre edições de tipo.
  const resumo = useMemo(() => resumirArmaduraDosElementos(p, elementos), [p, chave]);
  const kg = (v: number): string => `${fmtNum(v, 2, lang)} kg`;
  const bitolas = resumo.porBitola.map((b) => `Ø${b.bitolaMm.replace('.', lang === 'en' ? '.' : ',')} ${kg(b.pesoKg)}`);
  const texto = resumo.barras === 0
    ? t('arm_prop_vazio')
    : `${t(resumo.barras === 1 ? 'arm_barras_um' : 'arm_barras_varias', { n: resumo.barras })} · ${kg(resumo.pesoKg)}${bitolas.length > 0 ? ` (${bitolas.join(' · ')})` : ''}`;
  const detalhe = [
    ...resumo.porBitola.map((b) => `Ø${b.bitolaMm} mm: ${b.barras} ${t(b.barras === 1 ? 'arm_barras_um' : 'arm_barras_varias', { n: b.barras })}, ${fmtNum(b.metros, 2, lang)} m, ${kg(b.pesoKg)}`),
    ...resumo.avisos,
  ].join('\n');
  return (
    <Row label={t('arm_titulo')}>
      <span className="val" title={detalhe || undefined}>{texto}</span>
    </Row>
  );
}
