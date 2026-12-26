import type { ProjectStampField, Project, Sheet, StampFieldEl, StampFieldKey, StampFieldRef, StampGridCell, StampTemplate, StampTextEl } from '@hestia/model';
import { customFieldOf, textWidthMm, effectiveTitleBlock, isCustomFieldKey, projectSheets, stampCustomFieldIds, resolveStampTemplate, stampFieldValue, stampGridMapping, stampHasRevisionsCell, stampMapping, stampOptionalRows, stampPlacement } from '@hestia/model';
import { t as translate, type DictKey, type Lang } from '../i18n.ts';
import { fitImageBox } from './freeItems.ts';
import { fitCellText, gridDrawing, type CellContent } from './stampGrid.ts';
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
  pt: { project: 'Projeto', client: 'Cliente', address: 'Endereço', author: 'Autor', responsible: 'Responsável técnico', responsibleRegistration: 'Registro do responsável técnico', responsible2: 'Segundo responsável técnico', responsible2Registration: 'Registro do segundo responsável', sheetNumber: 'Nº da prancha', sheetName: 'Prancha', sheetTitle: 'Prancha', revision: 'Revisão', date: 'Data', scale: 'Escala', discipline: 'Disciplina', status: 'Status', analysisStatus: 'Situação da análise', preventiveTitle: 'Título do projeto preventivo', free: 'Observações', sheetOf: 'Folha', office: 'Escritório', officeContact: 'Contato', builtArea: 'Área construída' },
  en: { project: 'Project', client: 'Client', address: 'Address', author: 'Author', responsible: 'Responsible professional', responsibleRegistration: 'Responsible professional registration', responsible2: 'Second responsible professional', responsible2Registration: 'Second responsible registration', sheetNumber: 'Sheet no.', sheetName: 'Sheet', sheetTitle: 'Sheet', revision: 'Revision', date: 'Date', scale: 'Scale', discipline: 'Discipline', status: 'Status', analysisStatus: 'Analysis status', preventiveTitle: 'Preventive project title', free: 'Notes', sheetOf: 'Sheet of', office: 'Office', officeContact: 'Contact', builtArea: 'Built area' },
  es: { project: 'Proyecto', client: 'Cliente', address: 'Dirección', author: 'Autor', responsible: 'Responsable técnico', responsibleRegistration: 'Registro del responsable técnico', responsible2: 'Segundo responsable técnico', responsible2Registration: 'Registro del segundo responsable', sheetNumber: 'N.º de hoja', sheetName: 'Hoja', sheetTitle: 'Hoja', revision: 'Revisión', date: 'Fecha', scale: 'Escala', discipline: 'Disciplina', status: 'Estado', analysisStatus: 'Situación del análisis', preventiveTitle: 'Título del proyecto preventivo', free: 'Observaciones', sheetOf: 'Hoja de', office: 'Estudio', officeContact: 'Contacto', builtArea: 'Área construida' },
  de: { project: 'Projekt', client: 'Auftraggeber', address: 'Adresse', author: 'Autor', responsible: 'Fachverantwortlicher', responsibleRegistration: 'Registrierung des Fachverantwortlichen', responsible2: 'Zweiter Fachverantwortlicher', responsible2Registration: 'Registrierung des zweiten Fachverantwortlichen', sheetNumber: 'Blatt-Nr.', sheetName: 'Blatt', sheetTitle: 'Blatt', revision: 'Revision', date: 'Datum', scale: 'Maßstab', discipline: 'Fachbereich', status: 'Status', analysisStatus: 'Analyse-Status', preventiveTitle: 'Titel des Brandschutzprojekts', free: 'Hinweise', sheetOf: 'Blatt von', office: 'Büro', officeContact: 'Kontakt', builtArea: 'Bebaute Fläche' },
  fr: { project: 'Projet', client: 'Client', address: 'Adresse', author: 'Auteur', responsible: 'Responsable technique', responsibleRegistration: 'Numéro d’inscription du responsable technique', responsible2: 'Second responsable technique', responsible2Registration: 'Numéro d’inscription du second responsable', sheetNumber: 'N° de planche', sheetName: 'Planche', sheetTitle: 'Planche', revision: 'Révision', date: 'Date', scale: 'Échelle', discipline: 'Discipline', status: 'Statut', analysisStatus: 'Statut de l’analyse', preventiveTitle: 'Titre du projet incendie', free: 'Remarques', sheetOf: 'Feuille', office: 'Bureau', officeContact: 'Contact', builtArea: 'Surface construite' },
  it: { project: 'Progetto', client: 'Cliente', address: 'Indirizzo', author: 'Autore', responsible: 'Responsabile tecnico', responsibleRegistration: 'Registrazione del responsabile tecnico', responsible2: 'Secondo responsabile tecnico', responsible2Registration: 'Registrazione del secondo responsabile', sheetNumber: 'N. tavola', sheetName: 'Tavola', sheetTitle: 'Tavola', revision: 'Revisione', date: 'Data', scale: 'Scala', discipline: 'Disciplina', status: 'Stato', analysisStatus: 'Stato dell’analisi', preventiveTitle: 'Titolo del progetto antincendio', free: 'Note', sheetOf: 'Foglio di', office: 'Studio', officeContact: 'Contatto', builtArea: 'Superficie costruita' },
  pl: { project: 'Projekt', client: 'Klient', address: 'Adres', author: 'Autor', responsible: 'Osoba odpowiedzialna', responsibleRegistration: 'Rejestr osoby odpowiedzialnej', responsible2: 'Druga osoba odpowiedzialna technicznie', responsible2Registration: 'Rejestr drugiej osoby odpowiedzialnej', sheetNumber: 'Nr arkusza', sheetName: 'Arkusz', sheetTitle: 'Arkusz', revision: 'Rewizja', date: 'Data', scale: 'Skala', discipline: 'Dyscyplina', status: 'Status', analysisStatus: 'Status analizy', preventiveTitle: 'Tytuł projektu przeciwpożarowego', free: 'Uwagi', sheetOf: 'Arkusz z', office: 'Biuro', officeContact: 'Kontakt', builtArea: 'Powierzchnia zabudowana' },
};

/** Textos fixos dos selos: aviso de logotipo e cabeçalho das revisões. */
const WORDS: Record<Lang, { logo: string; description: string; by: string; rev: string }> = {
  pt: { logo: 'Logotipo', description: 'Descrição', by: 'Por', rev: 'Rev.' },
  en: { logo: 'Logo', description: 'Description', by: 'By', rev: 'Rev.' },
  es: { logo: 'Logotipo', description: 'Descripción', by: 'Por', rev: 'Rev.' },
  de: { logo: 'Logo', description: 'Beschreibung', by: 'Von', rev: 'Rev.' },
  fr: { logo: 'Logo', description: 'Description', by: 'Par', rev: 'Rév.' },
  it: { logo: 'Logo', description: 'Descrizione', by: 'Da', rev: 'Rev.' },
  pl: { logo: 'Logo', description: 'Opis', by: 'Przez', rev: 'Rew.' },
};

/** Rótulo curto de um campo no idioma (usado também pela interface do editor de carimbo); o criado usa o próprio nome. */
export const stampFieldLabel = (key: StampFieldRef, lang: Lang = 'pt', fields?: readonly ProjectStampField[]): string =>
  isCustomFieldKey(key) ? (customFieldOf(fields, key)?.name ?? '') : LABELS[lang][key];

/** Os seis campos do carimbo antigo têm texto "Rótulo: valor" já traduzido nos 7 idiomas. */
const LEGACY_KEYS: Partial<Record<StampFieldKey, DictKey>> = {
  project: 'rn_sheet_tb_project',
  client: 'rn_sheet_tb_client',
  author: 'rn_sheet_tb_author',
  date: 'rn_sheet_tb_date',
  revision: 'rn_sheet_tb_revision',
  scale: 'rn_sheet_tb_scale',
};

function fieldText(e: StampFieldEl, value: string, lang: Lang, fields: readonly ProjectStampField[] | undefined): string {
  if (isCustomFieldKey(e.field)) {
    const own = customFieldOf(fields, e.field);
    if (!own) return '';
    if (e.label === '') return value;
    return `${e.label ?? own.name}: ${value}`;
  }
  if (e.label === '' || e.field === 'sheetTitle') return value;
  if (e.label !== undefined) return `${e.label}: ${value}`;
  const legacy = LEGACY_KEYS[e.field];
  return legacy ? translate(lang, legacy, { value }) : `${LABELS[lang][e.field]}: ${value}`;
}

/** Texto e tamanho finais: com `fit`, o texto encolhe até caber na largura da caixa (nunca abaixo de 1 mm). */
function fitSize(e: Pick<StampTextEl, 'sizeMm' | 'fit'>, content: string, have: number): number {
  if (!e.fit || content.length === 0) return e.sizeMm;
  const need = content.length * e.sizeMm * CHAR_W;
  return need <= have ? e.sizeMm : Math.max(MIN_SIZE_MM, (have / need) * e.sizeMm);
}

/** Largura média maior em texto todo maiúsculo. */
const charW = (t: string): number => (t === t.toUpperCase() && t !== t.toLowerCase() ? 0.7 : CHAR_W);
const LINE_STEP = 1.15;
/** Quanto a quebra encolhe a caixa quando o texto encostaria numa divisória, e a distância que já conta como encostar. */
const WRAP_CLEAR_MM = 1.2;
const TOUCH_MM = 0.35;

/** Quebra em linhas de até `max` caracteres; `null` se alguma palavra sozinha não couber. */
function breakLines(content: string, max: number): string[] | null {
  const lines: string[] = [];
  for (const word of content.split(/\s+/).filter(Boolean)) {
    if (word.length > max) return null;
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** Linhas e letra para o texto inteiro caber na caixa: primeiro quebra, depois reduz; nada é cortado. */
export function wrapStampText(content: string, sizeMm: number, wMm: number, hMm: number): { lines: string[]; sizeMm: number } {
  const cw = charW(content);
  // Cabe numa linha na letra pedida: o texto sai exatamente como foi escrito (espaços inclusive).
  if (content.length * sizeMm * cw <= wMm + 1e-6 && sizeMm <= Math.max(hMm, MIN_SIZE_MM)) return { lines: [content], sizeMm };
  for (let size = sizeMm; size >= MIN_SIZE_MM; size -= 0.1) {
    const lines = breakLines(content, Math.floor(wMm / (size * cw) + 1e-6));
    if (lines && size * (1 + (lines.length - 1) * LINE_STEP) <= Math.max(hMm, MIN_SIZE_MM)) return { lines, sizeMm: size };
  }
  return { lines: [content], sizeMm: Math.min(sizeMm, wMm / (content.length * cw)) };
}

/** Escalas usadas na prancha, ou "sem escala", quando o carimbo mostra o campo Escala. */
export type ScaleTextOf = (s: Sheet) => string;

/**
 * Acrescenta o carimbo da prancha às partes (fundo, contorno, elementos, tabela de revisões, logotipo).
 * `scaleText` é o resumo das escalas das vistas, usado quando a prancha não tem nota de escala própria.
 */
export function stampParts(out: ViewportParts, p: Project, sheet: Sheet, scaleText: string, lang: Lang, tpl: StampTemplate = resolveStampTemplate(p, sheet), preview = false): void {
  const s: Sheet = { ...sheet, titleBlock: effectiveTitleBlock(p, sheet) };
  const all = projectSheets(p);
  const index = all.findIndex((x) => x.id === s.id);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const sheetOfText = index < 0 ? '01/01' : `${pad(index + 1)}/${pad(all.length)}`;
  const pl = stampPlacement(tpl, s);
  const { main, box } = pl;
  if (tpl.fill !== false) out.fills.push({ polygons: [[rectPts(box.x, box.y, box.x + box.w, box.y + box.h)]], color: '#ffffff' });
  const frame = tpl.frameMm ?? FRAME_MM;
  if (frame > 0) out.paths.push({ pts: rectPts(box.x, box.y, box.x + box.w, box.y + box.h), closed: true, widthMm: frame, color: paperInk });
  const map = stampMapping(tpl, pl);
  const X = map.x;
  const Y = map.y;
  const hline = (x0: number, x1: number, y: number): void => {
    out.paths.push({ pts: [{ x: x0, y }, { x: x1, y }], closed: false, widthMm: LINE_MM, color: paperInk });
  };
  const write = (content: string, x: number, y: number, sizeMm: number, center = false, style: { bold?: boolean; color?: string } = {}): void => {
    out.texts.push({ at: { x, y }, text: content, sizeMm, rotation: 0, center, color: style.color ?? paperInk, ...(style.bold ? { bold: true } : {}) });
  };
  /** Logotipo vazio: o nome do escritório; sem ele, nada é impresso (o aviso só aparece na prévia do editor). */
  const officeName = s.titleBlock.officeName?.trim() ?? '';
  const logoSrc = s.logo ?? p.titleData?.logo;
  /** Divisórias horizontais do desenho, com o contorno. */
  const dividers = [
    ...tpl.elements.flatMap((d) => (d.kind === 'line' && d.y1 === d.y2 ? [{ y: d.y1, x0: Math.min(d.x1, d.x2), x1: Math.max(d.x1, d.x2) }] : [])),
    { y: 0, x0: 0, x1: tpl.w },
    { y: tpl.h, x0: 0, x1: tpl.w },
  ];
  /** O bloco de `n` linhas, centrado na caixa como em `put`, chega a uma divisória? */
  const touches = (e: StampTextEl | StampFieldEl, n: number, size: number, h: number): boolean => {
    const step = size * LINE_STEP;
    const last = Y(e.y) + Math.max(0.3, (h - size - (n - 1) * step) / 2) + size * 0.15;
    const top = last + (n - 1) * step + size * 0.92;
    const foot = last - size * 0.22;
    const middle = Y(e.y) + h / 2;
    return dividers.some((d) => d.x0 < e.x + e.w && d.x1 > e.x && (Y(d.y) >= middle ? top > Y(d.y) - TOUCH_MM : foot < Y(d.y) + TOUCH_MM));
  };
  const put = (e: StampTextEl | StampFieldEl, content: string): void => {
    if (content === '') return;
    const w = X(e.x + e.w) - X(e.x);
    const h = Y(e.y + e.h) - Y(e.y);
    const align = e.align ?? 'left';
    const xOf = (line: string, size: number): number => (align === 'center' ? X(e.x) + w / 2 : align === 'right' ? X(e.x + e.w) - line.length * size * CHAR_W : X(e.x));
    let size = e.wrap ? e.sizeMm : fitSize(e, content, w);
    let lines = [content];
    if (e.wrap) {
      ({ lines, sizeMm: size } = wrapStampText(content, e.sizeMm, w, h));
      // Só quando as linhas encostariam numa divisória de verdade: quebra de novo com folga.
      if (lines.length > 1 && touches(e, lines.length, size, h)) ({ lines, sizeMm: size } = wrapStampText(content, e.sizeMm, w, h - WRAP_CLEAR_MM));
    }
    const step = size * LINE_STEP;
    // Uma linha na letra cheia fica onde sempre ficou (`dy`); o resto se centraliza na caixa.
    const base = lines.length === 1 && e.dy !== undefined && size === e.sizeMm
      ? Y(e.y) + e.dy
      : Y(e.y) + Math.max(0.3, (h - size - (lines.length - 1) * step) / 2) + (lines.length - 1) * step + (lines.length === 1 && e.dy === undefined ? 0 : size * 0.15);
    lines.forEach((line, i) => write(line, xOf(line, size), base - i * step, size, align === 'center'));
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
        put(e, fieldText(e, stampFieldValue(e.field, s, scaleText, sheetOfText, p.stampFields), lang, p.stampFields));
        break;
      case 'grid': {
        /**
         * Só nos selos em Quadro (novos): revisão em branco segue a última da tabela. O que está gravado fica, inclusive o
         * "0" de folha nova, que o arquivo não distingue de um valor digitado. Os selos de antes não mudam.
         */
        const value = (k: StampFieldRef): string => {
          const v = stampFieldValue(k, s, scaleText, sheetOfText, p.stampFields);
          return k === 'revision' && !v.trim() ? (s.revisions?.at(-1)?.tag ?? v) : v;
        };
        const resolve = (c: StampGridCell): CellContent => {
          if (c.special === 'logo') return { label: '', value: '', logo: { ...(logoSrc ? { src: logoSrc } : {}), name: officeName, hint: preview ? WORDS[lang].logo : '' } };
          if (c.special === 'revisions') {
            const head = [WORDS[lang].rev, LABELS[lang].date, WORDS[lang].description, WORDS[lang].by];
            const rows = (s.revisions ?? []).map((r) => [r.tag, r.date, r.description, r.by ?? '']);
            return { label: '', value: '', revisions: { head, rows, rowMm: tpl.revisions?.rowMm ?? 5, sizeMm: tpl.revisions?.sizeMm ?? 2 } };
          }
          if (c.field === undefined) return { label: '', value: c.text ?? '' };
          if (isCustomFieldKey(c.field) && !customFieldOf(p.stampFields, c.field)) return { label: '', value: '' };
          const content: CellContent = { label: c.label ?? stampFieldLabel(c.field, lang, p.stampFields), value: value(c.field) };
          // Na assinatura do responsável o registro vai junto do nome, salvo se o quadro já o mostra em outra célula.
          const registration = c.field === 'responsible' ? 'responsibleRegistration' : c.field === 'responsible2' ? 'responsible2Registration' : null;
          if (c.special === 'signature' && registration && !e.cells.some((o) => o.field === registration)) content.sub = value(registration);
          return content;
        };
        const gm = stampGridMapping(tpl, e, pl);
        const drawing = gridDrawing(e, gm.x, gm.y, resolve);
        for (const f of drawing.fills) out.fills.push({ polygons: [[rectPts(f.x, f.y, f.x + f.w, f.y + f.h)]], color: f.color });
        for (const [x1, y1, x2, y2] of drawing.segments) out.paths.push({ pts: [{ x: x1, y: y1 }, { x: x2, y: y2 }], closed: false, widthMm: e.widthMm, color: paperInk });
        for (const r of drawing.rules) out.paths.push({ pts: [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y2 }], closed: false, widthMm: r.widthMm, color: r.color ?? paperInk });
        for (const im of drawing.images) (out.images ??= []).push(fitImageBox(im.src, im.box));
        for (const t of drawing.texts) write(t.text, t.x, t.y, t.sizeMm, t.center, t);
        break;
      }
      case 'logo': {
        const src = e.src ?? logoSrc;
        const area = { x: X(e.x), y: Y(e.y), w: X(e.x + e.w) - X(e.x), h: Y(e.y + e.h) - Y(e.y) };
        if (src) (out.images ??= []).push(fitImageBox(src, area));
        else if (e.fallback && (officeName || preview)) {
          const wrapped = wrapStampText(officeName || WORDS[lang].logo, officeName ? 5 : 2.5, area.w, area.h);
          const step = wrapped.sizeMm * LINE_STEP;
          wrapped.lines.forEach((line, i) => write(line, area.x + area.w / 2, area.y + area.h / 2 + ((wrapped.lines.length - 1) / 2 - i) * step - wrapped.sizeMm / 3, wrapped.sizeMm, true, officeName ? {} : { color: '#9aa0a6' }));
        }
        break;
      }
    }
  }

  // Linhas opcionais (só as preenchidas), coladas acima do bloco.
  const top = pl.anchor.startsWith('top');
  const optional = stampOptionalRows(tpl, s);
  const optionalH = optional.length * (tpl.optionalRows?.rowMm ?? 0);
  optional.forEach((keys, i) => {
    const rowMm = tpl.optionalRows!.rowMm;
    const bottom = top ? main.y - (i + 1) * rowMm : main.y + main.h + (optional.length - 1 - i) * rowMm;
    const content = keys
      .map((k) => [LABELS[lang][k], stampFieldValue(k, s, scaleText)] as const)
      .filter(([, v]) => v.trim() !== '')
      .map(([l, v], n) => (n === 0 ? `${l}: ${v}` : v))
      .join(' · ');
    const wrapped = wrapStampText(content, tpl.optionalRows!.sizeMm, box.w - 6, rowMm - 0.6);
    const step = wrapped.sizeMm * LINE_STEP;
    wrapped.lines.forEach((line, n) => write(line, box.x + 3, bottom + (rowMm - wrapped.sizeMm) / 2 + ((wrapped.lines.length - 1) / 2 - n) * step, wrapped.sizeMm));
    hline(box.x, box.x + box.w, top ? bottom : bottom + rowMm);
    hline(box.x, box.x + box.w, top ? bottom + rowMm : bottom);
  });

  const rev = tpl.revisions;
  if (!rev || stampHasRevisionsCell(tpl)) return;
  const list = s.revisions ?? [];
  if (rev.header && !rev.area && list.length === 0) return;
  const area = rev.area ? { x: X(rev.area.x), y: Y(rev.area.y), w: X(rev.area.x + rev.area.w) - X(rev.area.x), h: Y(rev.area.y + rev.area.h) - Y(rev.area.y) } : null;
  const x0 = area ? area.x : box.x;
  const x1 = area ? area.x + area.w : box.x + box.w;
  const colX = (c: number): number => (area ? X(rev.area!.x + c) : X(c));
  const cols = [...rev.cols, ...(rev.byCol === undefined ? [] : [rev.byCol])];
  const rows = list.length + (rev.header ? 1 : 0);
  // Em área fixa as linhas apertam quando há muitas revisões: nenhuma some.
  const rowMm = area ? Math.min(rev.rowMm, area.h / Math.max(1, rows)) : rev.rowMm;
  const sz = Math.min(rev.sizeMm, rowMm * 0.6);
  const cellText = (content: string, i: number, bottom: number): void => {
    const from = colX(cols[i]!);
    const next = cols.map(colX).filter((c) => c > from).sort((a, b) => a - b)[0] ?? x1;
    const room = next - from - 1;
    // Sem cabeçalho (selos antigos) o texto que cabe fica exatamente onde sempre ficou.
    if (!rev.header && textWidthMm(content, sz) <= next - from) return write(content, from, bottom + 3, sz);
    const wrapped = rev.header ? wrapStampText(content, sz, room, rowMm - 1.2) : fitCellText(content, sz, room, rowMm - 1);
    const step = wrapped.sizeMm * LINE_STEP;
    wrapped.lines.forEach((line, n) => write(line, from, bottom + (rowMm - wrapped.sizeMm) / 2 + ((wrapped.lines.length - 1) / 2 - n) * step + 0.2, wrapped.sizeMm));
  };
  /** Pé da linha `k`, contada a partir do cabeçalho. */
  let rowBottom: (k: number) => number;
  if (area) rowBottom = (k) => area.y + area.h - (k + 1) * rowMm;
  else if (rev.header) rowBottom = (k) => (top ? main.y - optionalH - (k + 1) * rowMm : main.y + main.h + optionalH + k * rowMm);
  else rowBottom = (k) => (top ? main.y - optionalH - (k + 1) * rowMm : box.y + box.h - (k + 1) * rowMm);
  const lines = (bottom: number): void => {
    hline(x0, x1, bottom);
    if (rev.header) for (const c of cols.slice(1)) out.paths.push({ pts: [{ x: colX(c) - 1, y: bottom }, { x: colX(c) - 1, y: bottom + rowMm }], closed: false, widthMm: LINE_MM, color: paperInk });
  };
  if (rev.header) {
    const bottom = rowBottom(0);
    [WORDS[lang].rev, LABELS[lang].date, WORDS[lang].description, WORDS[lang].by].slice(0, cols.length).forEach((h, i) => cellText(h, i, bottom));
    lines(bottom);
  }
  list.forEach((r, i) => {
    const bottom = rowBottom(i + (rev.header ? 1 : 0));
    const values = [rev.header ? r.tag : translate(lang, 'rn_sheet_tb_rev', { tag: r.tag }), r.date, r.description, r.by ?? ''];
    values.slice(0, cols.length).forEach((v, c) => {
      if (v !== '' || !rev.header) cellText(v, c, bottom);
    });
    lines(bottom);
  });
}

/**
 * Prévia do carimbo sozinho, para o editor: o bloco ocupa uma folha do tamanho dele (origem no canto inferior esquerdo
 * do bloco), com os dados da prancha `s` (ou de uma prancha de exemplo). Nada de revisões nem de vistas.
 */
export function stampPreviewParts(p: Project, tpl: StampTemplate, s: Sheet, lang: Lang = 'pt'): ViewportParts {
  const out: ViewportParts = { fills: [], paths: [], texts: [] };
  // Na prévia, campo criado e ainda sem valor mostra o próprio nome, para se ver onde ele cai.
  const used = new Set(stampCustomFieldIds(tpl));
  const sample = used.size === 0 || !p.stampFields ? p : { ...p, stampFields: p.stampFields.map((f) => (f.value?.trim() || !used.has(f.id) ? f : { ...f, value: `‹${f.name}›` })) };
  const alone: Sheet = { ...s, size: 'A4', orientation: 'portrait', margin: 0, margins: undefined, paperMm: { w: tpl.w, h: tpl.h }, revisions: undefined, viewports: [], stamp: { templateId: tpl.id, anchor: 'bottom-right' } };
  stampParts(out, sample, alone, s.titleBlock.scaleNote?.trim() || '1:100', lang, { ...tpl, stretch: undefined, shrink: false }, true);
  return out;
}
