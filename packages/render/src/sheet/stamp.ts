import type { Project, Sheet, StampFieldEl, StampFieldKey, StampTemplate, StampTextEl } from '@hestia/model';
import { resolveStampTemplate, stampFieldValue, stampPlacement } from '@hestia/model';
import { t as translate, type DictKey, type Lang } from '../i18n.ts';
import { fitImageBox } from './freeItems.ts';
import type { ViewportParts } from './types.ts';

/**
 * Desenho do carimbo a partir do modelo (`StampTemplate`): a mesma lista serve a tela, o PDF e o DXF. O modelo clássico
 * reproduz traço a traço o carimbo fixo das versões anteriores.
 */
const paperInk = '#16181c';
const LINE_MM = 0.25;
const FRAME_MM = 0.5;
/** Largura média de um caractere (fração da altura). */
const CHAR_W = 0.6;
const MIN_SIZE_MM = 1;

const rectPts = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Rótulos curtos dos campos, por idioma (chaves do modelo, sem depender do dicionário do app). */
const LABELS: Record<Lang, Record<StampFieldKey, string>> = {
  pt: { project: 'Projeto', client: 'Cliente', address: 'Endereço', author: 'Autor', responsible: 'Responsável técnico', responsibleRegistration: 'Registro do responsável técnico', responsible2: 'Segundo responsável técnico', responsible2Registration: 'Registro do segundo responsável', sheetNumber: 'Nº da prancha', sheetName: 'Prancha', sheetTitle: 'Prancha', revision: 'Revisão', date: 'Data', scale: 'Escala', discipline: 'Disciplina', status: 'Status', analysisStatus: 'Situação da análise', preventiveTitle: 'Título do projeto preventivo', free: 'Observações' },
  en: { project: 'Project', client: 'Client', address: 'Address', author: 'Author', responsible: 'Responsible professional', responsibleRegistration: 'Responsible professional registration', responsible2: 'Second responsible professional', responsible2Registration: 'Second responsible registration', sheetNumber: 'Sheet no.', sheetName: 'Sheet', sheetTitle: 'Sheet', revision: 'Revision', date: 'Date', scale: 'Scale', discipline: 'Discipline', status: 'Status', analysisStatus: 'Analysis status', preventiveTitle: 'Preventive project title', free: 'Notes' },
  es: { project: 'Proyecto', client: 'Cliente', address: 'Dirección', author: 'Autor', responsible: 'Responsable técnico', responsibleRegistration: 'Registro del responsable técnico', responsible2: 'Segundo responsable técnico', responsible2Registration: 'Registro del segundo responsable', sheetNumber: 'N.º de hoja', sheetName: 'Hoja', sheetTitle: 'Hoja', revision: 'Revisión', date: 'Fecha', scale: 'Escala', discipline: 'Disciplina', status: 'Estado', analysisStatus: 'Situación del análisis', preventiveTitle: 'Título del proyecto preventivo', free: 'Observaciones' },
  de: { project: 'Projekt', client: 'Auftraggeber', address: 'Adresse', author: 'Autor', responsible: 'Fachverantwortlicher', responsibleRegistration: 'Registrierung des Fachverantwortlichen', responsible2: 'Zweiter Fachverantwortlicher', responsible2Registration: 'Registrierung des zweiten Fachverantwortlichen', sheetNumber: 'Blatt-Nr.', sheetName: 'Blatt', sheetTitle: 'Blatt', revision: 'Revision', date: 'Datum', scale: 'Maßstab', discipline: 'Fachbereich', status: 'Status', analysisStatus: 'Analyse-Status', preventiveTitle: 'Titel des Brandschutzprojekts', free: 'Hinweise' },
  fr: { project: 'Projet', client: 'Client', address: 'Adresse', author: 'Auteur', responsible: 'Responsable technique', responsibleRegistration: 'Numéro d’inscription du responsable technique', responsible2: 'Second responsable technique', responsible2Registration: 'Numéro d’inscription du second responsable', sheetNumber: 'N° de planche', sheetName: 'Planche', sheetTitle: 'Planche', revision: 'Révision', date: 'Date', scale: 'Échelle', discipline: 'Discipline', status: 'Statut', analysisStatus: 'Statut de l’analyse', preventiveTitle: 'Titre du projet incendie', free: 'Remarques' },
  it: { project: 'Progetto', client: 'Cliente', address: 'Indirizzo', author: 'Autore', responsible: 'Responsabile tecnico', responsibleRegistration: 'Registrazione del responsabile tecnico', responsible2: 'Secondo responsabile tecnico', responsible2Registration: 'Registrazione del secondo responsabile', sheetNumber: 'N. tavola', sheetName: 'Tavola', sheetTitle: 'Tavola', revision: 'Revisione', date: 'Data', scale: 'Scala', discipline: 'Disciplina', status: 'Stato', analysisStatus: 'Stato dell’analisi', preventiveTitle: 'Titolo del progetto antincendio', free: 'Note' },
  pl: { project: 'Projekt', client: 'Klient', address: 'Adres', author: 'Autor', responsible: 'Osoba odpowiedzialna', responsibleRegistration: 'Rejestr osoby odpowiedzialnej', responsible2: 'Druga osoba odpowiedzialna technicznie', responsible2Registration: 'Rejestr drugiej osoby odpowiedzialnej', sheetNumber: 'Nr arkusza', sheetName: 'Arkusz', sheetTitle: 'Arkusz', revision: 'Rewizja', date: 'Data', scale: 'Skala', discipline: 'Dyscyplina', status: 'Status', analysisStatus: 'Status analizy', preventiveTitle: 'Tytuł projektu przeciwpożarowego', free: 'Uwagi' },
};

/** Rótulo curto de um campo no idioma (usado também pela interface do editor de carimbo). */
export const stampFieldLabel = (key: StampFieldKey, lang: Lang = 'pt'): string => LABELS[lang][key];

/** Os seis campos do carimbo antigo têm texto "Rótulo: valor" já traduzido nos 7 idiomas. */
const LEGACY_KEYS: Partial<Record<StampFieldKey, DictKey>> = {
  project: 'rn_sheet_tb_project',
  client: 'rn_sheet_tb_client',
  author: 'rn_sheet_tb_author',
  date: 'rn_sheet_tb_date',
  revision: 'rn_sheet_tb_revision',
  scale: 'rn_sheet_tb_scale',
};

function fieldText(e: StampFieldEl, value: string, lang: Lang): string {
  if (e.label === '' || e.field === 'sheetTitle') return value;
  if (e.label !== undefined) return `${e.label}: ${value}`;
  const legacy = LEGACY_KEYS[e.field];
  return legacy ? translate(lang, legacy, { value }) : `${LABELS[lang][e.field]}: ${value}`;
}

/** Texto e tamanho finais: com `fit`, o texto encolhe até caber na largura da caixa (nunca abaixo de 1 mm). */
function fitSize(e: Pick<StampTextEl, 'sizeMm' | 'fit' | 'w'>, content: string, sx: number): number {
  if (!e.fit || content.length === 0) return e.sizeMm;
  const need = content.length * e.sizeMm * CHAR_W;
  const have = e.w * sx;
  return need <= have ? e.sizeMm : Math.max(MIN_SIZE_MM, (have / need) * e.sizeMm);
}

/** Escalas usadas na prancha, ou "sem escala", quando o carimbo mostra o campo Escala. */
export type ScaleTextOf = (s: Sheet) => string;

/**
 * Acrescenta o carimbo da prancha às partes (fundo, contorno, elementos, tabela de revisões, logotipo).
 * `scaleText` é o resumo das escalas das vistas, usado quando a prancha não tem nota de escala própria.
 */
export function stampParts(out: ViewportParts, p: Project, s: Sheet, scaleText: string, lang: Lang, tpl: StampTemplate = resolveStampTemplate(p, s)): void {
  const pl = stampPlacement(tpl, s);
  const { main, box, sx, sy } = pl;
  if (tpl.fill !== false) out.fills.push({ polygons: [[rectPts(box.x, box.y, box.x + box.w, box.y + box.h)]], color: '#ffffff' });
  const frame = tpl.frameMm ?? FRAME_MM;
  if (frame > 0) out.paths.push({ pts: rectPts(box.x, box.y, box.x + box.w, box.y + box.h), closed: true, widthMm: frame, color: paperInk });
  const X = (x: number): number => main.x + x * sx;
  const Y = (y: number): number => main.y + y * sy;
  const put = (e: StampTextEl | StampFieldEl, content: string): void => {
    if (content === '') return;
    const size = fitSize(e, content, sx);
    const align = e.align ?? 'left';
    const base = Y(e.y) + (e.dy ?? Math.max(0.3, (e.h * sy - size) / 2));
    const x = align === 'center' ? X(e.x + e.w / 2) : align === 'right' ? X(e.x + e.w) - content.length * size * CHAR_W : X(e.x);
    out.texts.push({ at: { x, y: base }, text: content, sizeMm: size, rotation: 0, center: align === 'center', color: paperInk });
  };
  for (const e of tpl.elements) {
    switch (e.kind) {
      case 'line':
        out.paths.push({ pts: [{ x: X(e.x1), y: Y(e.y1) }, { x: X(e.x2), y: Y(e.y2) }], closed: false, widthMm: e.widthMm || LINE_MM, color: paperInk });
        break;
      case 'rect': {
        const pts = rectPts(X(e.x), Y(e.y), X(e.x + e.w), Y(e.y + e.h));
        if (e.fill) out.fills.push({ polygons: [[pts]], color: e.fill });
        if (e.widthMm > 0) out.paths.push({ pts, closed: true, widthMm: e.widthMm, color: paperInk });
        break;
      }
      case 'text':
        put(e, e.textKey ? LABELS[lang][e.textKey] : e.text);
        break;
      case 'field':
        put(e, fieldText(e, stampFieldValue(e.field, s, scaleText), lang));
        break;
      case 'logo': {
        const src = e.src ?? s.logo;
        if (src) (out.images ??= []).push(fitImageBox(src, { x: X(e.x), y: Y(e.y), w: e.w * sx, h: e.h * sy }));
        break;
      }
    }
  }
  const rev = tpl.revisions;
  if (rev) {
    const top = pl.anchor.startsWith('top');
    (s.revisions ?? []).forEach((r, i) => {
      const bottom = top ? main.y - (i + 1) * rev.rowMm : box.y + box.h - (i + 1) * rev.rowMm;
      const sz = rev.sizeMm;
      out.texts.push({ at: { x: X(rev.cols[0]), y: bottom + 3 }, text: translate(lang, 'rn_sheet_tb_rev', { tag: r.tag }), sizeMm: sz, rotation: 0, center: false, color: paperInk });
      out.texts.push({ at: { x: X(rev.cols[1]), y: bottom + 3 }, text: r.date, sizeMm: sz, rotation: 0, center: false, color: paperInk });
      out.texts.push({ at: { x: X(rev.cols[2]), y: bottom + 3 }, text: r.description, sizeMm: sz, rotation: 0, center: false, color: paperInk });
      out.paths.push({ pts: [{ x: box.x, y: bottom }, { x: box.x + box.w, y: bottom }], closed: false, widthMm: LINE_MM, color: paperInk });
    });
  }
}

/**
 * Prévia do carimbo sozinho, para o editor: o bloco ocupa uma folha do tamanho dele (origem no canto inferior esquerdo
 * do bloco), com os dados da prancha `s` (ou de uma prancha de exemplo). Nada de revisões nem de vistas.
 */
export function stampPreviewParts(p: Project, tpl: StampTemplate, s: Sheet, lang: Lang = 'pt'): ViewportParts {
  const out: ViewportParts = { fills: [], paths: [], texts: [] };
  const alone: Sheet = { ...s, size: 'A4', orientation: 'portrait', margin: 0, paperMm: { w: tpl.w, h: tpl.h }, revisions: undefined, viewports: [], stamp: { templateId: tpl.id, anchor: 'bottom-right' } };
  stampParts(out, p, alone, s.titleBlock.scaleNote?.trim() || '1:100', lang, { ...tpl, stretch: undefined });
  return out;
}
