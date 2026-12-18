/**
 * Desenha os detalhes do preventivo (e o plano de emergência) em SVG, para conferir a olho antes de entregar.
 * Uso: npx vite-node scripts/preventivo-svg.mts <pasta> [escala] [idioma]
 * Cada detalhe sai em <pasta>/<id>.svg numa caixa do tamanho do conteúdo; converta para PNG com o Chrome
 * (google-chrome --headless --screenshot=x.png --window-size=LxA arquivo.svg).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createEmptyProject, DETALHES_PREVENTIVO } from '@hestia/model';
import { desenhoDoDetalhe, type SheetDrawList } from '@hestia/render';

const [, , pasta = 'prev-svg', escalaArg, lang = 'pt'] = process.argv;
mkdirSync(pasta, { recursive: true });
const PX = Number(process.env.PX ?? 6);

export function svgDeParts(parts: Pick<SheetDrawList['groups'][number], 'fills' | 'paths' | 'texts'>, w: number, h: number): string {
  const y = (v: number): number => (h - v) * PX;
  const x = (v: number): number => v * PX;
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${w * PX}" height="${h * PX}" viewBox="0 0 ${w * PX} ${h * PX}" font-family="Helvetica, Arial, sans-serif"><rect width="100%" height="100%" fill="#fff"/>`];
  for (const f of parts.fills) for (const poly of f.polygons) out.push(`<path d="${poly.map((r) => `M${r.map((q) => `${x(q.x)},${y(q.y)}`).join('L')}Z`).join(' ')}" fill="${f.color}"/>`);
  for (const s of parts.paths) out.push(`<path d="M${s.pts.map((q) => `${x(q.x)},${y(q.y)}`).join('L')}${s.closed ? 'Z' : ''}" fill="none" stroke="${s.color}" stroke-width="${s.widthMm * PX}" stroke-linejoin="round"${s.dashMm ? ` stroke-dasharray="${s.dashMm[0] * PX},${s.dashMm[1] * PX}"` : ''}/>`);
  for (const t of parts.texts) out.push(`<text x="${x(t.at.x)}" y="${y(t.at.y)}" font-size="${t.sizeMm * PX}" fill="${t.color}" text-anchor="${t.center ? 'middle' : 'start'}" transform="rotate(${-t.rotation} ${x(t.at.x)} ${y(t.at.y)})">${t.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`);
  out.push('</svg>');
  return out.join('');
}

const p = createEmptyProject('svg');
void p;
for (const def of DETALHES_PREVENTIVO) {
  const escala = escalaArg ? Number(escalaArg) : def.escala;
  const d = desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: def.id }, escala, lang as 'pt', ',');
  const w = (d.caixa.maxX - d.caixa.minX) * d.k + 12;
  const h = (d.caixa.maxY - d.caixa.minY) * d.k + 12;
  const dx = 6 - d.caixa.minX * d.k;
  const dy = 6 - d.caixa.minY * d.k;
  const mv = (q: { x: number; y: number }): { x: number; y: number } => ({ x: q.x + dx, y: q.y + dy });
  const o = d.out;
  const parts = {
    fills: o.fills.map((f) => ({ ...f, polygons: f.polygons.map((poly) => poly.map((ring) => ring.map(mv))) })),
    paths: o.paths.map((s) => ({ ...s, pts: s.pts.map(mv) })),
    texts: o.texts.map((t) => ({ ...t, at: mv(t.at) })),
  };
  writeFileSync(`${pasta}/${def.id}.svg`, svgDeParts(parts, w, h));
  console.log(def.id, `1:${escala}`, `${w.toFixed(0)}x${h.toFixed(0)} mm`, `${o.paths.length} traços, ${o.texts.length} textos, ${o.fills.length} áreas`);
}

// ---------------------------------------------------------------- plano de emergência (casa de teste do preventivo)
if (process.env.PLANO !== '0') {
  const { casaDeTresComodos, comComponentes, componenteDeTeste } = await import('@hestia/engine');
  const { BIBLIOTECA_MEP } = await import('@hestia/model');
  const { buildSheetDrawList } = await import('@hestia/render');
  const lib = (id: string) => BIBLIOTECA_MEP.find((f) => f.id === id)!;
  const ids = ['fam_inc_extintor_pqs', 'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_recalque', 'fam_inc_acionador_manual', 'fam_inc_voce_aqui', 'fam_inc_ponto_encontro', 'fam_inc_placa_saida'];
  const s = casaDeTresComodos({ portaDivisoriaY: 2, portaLesteX: 7.5, familias: ids.map(lib) });
  s.exec({ type: 'addOpening', opening: { id: 'saida', kind: 'door', typeId: 'ot_p90', hostId: 'ext_3', offset: 4, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } });
  const proj = comComponentes(s, [
    componenteDeTeste('e1', 'fam_inc_extintor_pqs', 1, 7.4),
    componenteDeTeste('e2', 'fam_inc_extintor_pqs', 9.4, 5),
    componenteDeTeste('h1', 'fam_inc_hidrante_abrigo', 6.5, 0.4),
    componenteDeTeste('a1', 'fam_inc_acionador_manual', 4.7, 2.3),
    componenteDeTeste('a2', 'fam_inc_acionador_manual', 9.6, 0.5),
    componenteDeTeste('r1', 'fam_inc_hidrante_recalque', 11.5, 2),
    componenteDeTeste('va', 'fam_inc_voce_aqui', 2.5, 4),
    componenteDeTeste('pe', 'fam_inc_ponto_encontro', 12, 6),
    componenteDeTeste('ps', 'fam_inc_placa_saida', 9, 7.9),
  ]);
  s.exec({ type: 'addRotaFuga', rota: { id: 'rf1', nivelId: 'lv_0', nome: 'Rota 1', pontos: [[2500, 4000], [4000, 2000], [5000, 2000], [6000, 2000], [6000, 100]], saidaId: 'saida' } });
  void proj;
  const SEC = { id: 'sh', number: 'P-01', name: 'Plano de emergência', size: 'A3', orientation: 'landscape', margin: 10, titleBlock: { project: 'Teste', client: '', author: '', date: '', revision: '0' }, viewports: [{ id: 'vp1', view: { kind: 'planoEmergencia', levelId: 'lv_0' }, at: { x: 20, y: 60 }, size: { w: 330, h: 200 }, scale: 50 }] } as const;
  s.exec({ type: 'addSheet', sheet: SEC as never });
  const lista = buildSheetDrawList(s.project, 'sh', lang as 'pt')!;
  const merged = { fills: lista.groups.flatMap((g) => g.fills), paths: lista.groups.flatMap((g) => g.paths), texts: lista.groups.flatMap((g) => g.texts) };
  writeFileSync(`${pasta}/plano-emergencia.svg`, svgDeParts(merged, lista.widthMm, lista.heightMm));
  console.log('plano-emergencia', `${lista.widthMm}x${lista.heightMm}`, merged.paths.length, 'traços');
}
