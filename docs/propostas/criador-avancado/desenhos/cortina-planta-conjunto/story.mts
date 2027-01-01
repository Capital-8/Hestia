// Quadros de montagem: as formas saem do motor do Hestia; a tela em volta e proposta. Ver STORY.md
import { writeFileSync } from 'node:fs';
import * as M from '../../../../../packages/model/src/index.ts';
import * as N from '../../../../../packages/engine/src/index.ts';
import { buildComponentSolids, MATERIAIS_DE_COMPONENTE } from '../../../../../packages/render/src/model3d/componentSolids.ts';
import { obterTexturasAcabamento } from '../../../../../packages/render/src/model3d/texturasMobiliario.ts';
import { bancada } from '../../../../../apps/web/src/actions/criador/apoioTeste.ts';
export { M, N, bancada };
const g: any = M; const D = (process.env.CRIADOR_SAIDA ?? 'test-results/criador') + '/'; type P3 = [number, number, number];
export type Anot = { t: 'alca'; p: P3 } | { t: 'seta'; de: P3; ate: P3; texto?: string } | { t: 'cota'; de: P3; ate: P3; texto: string } | { t: 'selo'; p: P3; texto: string; lado?: 'cima' | 'baixo' | 'esq' | 'dir' } | { t: 'linha'; pts: P3[]; pontos?: boolean; fechada?: boolean; cor?: 'azul' | 'laranja' } | { t: 'plano'; pts: P3[] } | { t: 'caixa'; min: P3; max: P3 };
export interface Quadro { titulo: string; ferramenta: string; modo: 'modelar' | 'configurar'; familia: any; novo?: string[]; zoom?: number; alvo?: P3; esconder?: string[]; anot?: Anot[]; az?: number; el?: number }
const base0 = (id: string) => (MATERIAIS_DE_COMPONENTE as any)[id] ?? g.materialDoCatalogoUnico(id);
const EXTRA: any = { folha: { color: '#2f6a3a', gloss: 0.45, opacity: 1, id: 'sel2' }, barro: { color: '#b5694a', gloss: 0.08, opacity: 1, id: 'sel2' }, terra: { color: '#3b2a20', gloss: 0.02, opacity: 1, id: 'sel2' }, caule: { color: '#6b5a3c', gloss: 0.1, opacity: 1, id: 'sel2' }, parede: { color: '#e9e6df', gloss: 0.03, opacity: 1, id: 'sel2' } };
function material(id: string): any {
  if (EXTRA[id]) return EXTRA[id];
  if (id === 'sel') return { color: '#4f93ec', gloss: 0.25, opacity: 1, id: 'sel' };
  const veio = g.lerVeio(id); if (veio) { const b = material(veio.base); return b && g.materialComVeio(b, veio.tipo, veio.variante, id); }
  const mapa = g.lerMapeamento(id); if (mapa) { const b = base0(mapa.base); return b && g.materialComMapeamento(b, mapa.mapeamento, id); }
  return base0(id);
}
const feitos = new Set<string>();
function gravaTex(nome: string, t: any): string { if (!t) return '-'; const n = nome.replace(/[^a-z0-9]/gi, '_'); if (!feitos.has(n)) { const w = t.image.width, h = t.image.height; const b = Buffer.alloc(8 + w * h * 3); b.writeUInt32LE(w, 0); b.writeUInt32LE(h, 4); for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) b[8 + i * 3 + k] = t.image.data[i * 4 + k]; writeFileSync(D + 'tex/' + n + '.raw', b); feitos.add(n); } return n; }
function cena(nome: string, familia: any, novo: string[], esconder: string[]): number {
  const fam = structuredClone(familia); const some = (x: any) => !esconder.includes(x.id);
  fam.corpos = (fam.corpos ?? []).filter(some).map((c: any) => (novo.includes(c.id) ? { ...c, material: 'sel' } : c));
  for (const c of fam.corpos) if (novo.includes(c.id) && c.forma?.materiais) delete c.forma.materiais;
  fam.pecas = (fam.pecas ?? []).filter(some).map((c: any) => (novo.includes(c.id) ? { ...c, material: 'sel', aparencia: undefined, faces: undefined } : c));
  const p = g.createEmptyProject('t'); p.materials = { ...(p.materials ?? {}), sel: { ...(Object.values(p.materials ?? {})[0] as any), id: 'sel', name: 'sel', color: '#4f93ec' } }; for (const k of Object.keys(EXTRA)) p.materials[k] = { ...p.materials.sel, id: k, name: k, color: EXTRA[k].color };
  p.componentFamilies = Object.fromEntries([...g.BIBLIOTECA_BASE].map((f: any) => [f.id, f])); p.componentFamilies[fam.id] = fam; const lv = p.levels[0].id;
  p.elements.c1 = { id: 'c1', kind: 'component', familyId: fam.id, typeId: fam.tipoPadrao ?? fam.tipos?.[0]?.id ?? null, levelId: lv, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c1' };
  const lotes: any[] = (fam.corpos.length + fam.pecas.length === 0) ? [] : (buildComponentSolids(p, lv) as any);
  const env = (N as any).resolverFamilia(fam).env ?? {}; const centro = fam.origem === 'centro'; const dx = centro ? (env.L ?? 0) / 2 : 0, dy = centro ? (env.P ?? 0) / 2 : 0;
  let nt = 0; const mats: string[] = ['nada #888888 0.8 0 1 #000000 0 0 - - - - 1 0 0 0']; const partes: Float32Array[] = [new Float32Array(19)];
  for (const l of lotes) {
    const m = material(l.materialId) ?? { color: '#a9a9a6', gloss: 0.1 }; const receita = m?.aparencia?.textura?.imagemId; const tx = (receita?.startsWith('comp_') ? obterTexturasAcabamento(receita) : null) ?? (m?.id && !m.id.startsWith('sel') ? obterTexturasAcabamento(m.id) : null);
    let c = m.color ?? '#999999', rough = g.rugosidadeDoContratoCanonica(m.gloss ?? 0.1, m.aparencia?.rugosidade), metal = m.id?.startsWith('sel') ? 0 : g.metalDoMaterial(m), op = tx?.opacity ?? m.opacity ?? 1; let cor = '-', bump = '-', norm = '-', rg = '-', esc = 1, rot = 0, ox = 0, oy = 0, tipo = 0; const T = m.aparencia?.textura;
    if (tx?.map && (receita?.startsWith('comp_') || !receita)) { const k = (receita ?? m.id).split('~')[0]; cor = gravaTex('p_' + k, tx.map); bump = gravaTex('b_' + k, tx.bumpMap); rough = tx.roughness; metal = tx.metalness; c = '#ffffff'; esc = T?.escalaMetros > 0 ? T.escalaMetros : 1 / 1.35; rot = (T?.rotacao ?? 0) * Math.PI / 180 + (tx.map.rotation ?? 0); ox = tx.map.offset.x; oy = tx.map.offset.y; tipo = 1; }
    else if (receita) { const n = receita.replace('basica:', ''); cor = 'w_' + n; norm = 'w_' + n + '_NormalGL'; rg = 'w_' + n + '_Roughness'; c = '#ffffff'; esc = T.escalaMetros; rot = (T.rotacao ?? 0) * Math.PI / 180; ox = T.deslocamento[0] / esc; oy = T.deslocamento[1] / esc; tipo = 2; }
    const em = m.aparencia?.emissivo; const ec = em && em.forca > 0 ? [em.cor, em.forca] : ['#000000', 0];
    mats.push([String(l.materialId).replace(/\s/g, '_'), c, rough, metal, op, ec[0], ec[1], tipo, cor, bump, norm, rg, esc, rot, ox, oy].join(' '));
    const n = l.indices.length / 3; const a = new Float32Array(n * 19); const mi = mats.length - 1;
    for (let t = 0; t < n; t++) { a[t * 19] = mi; for (let k = 0; k < 3; k++) { const v = l.indices[t * 3 + k]; for (let e = 0; e < 3; e++) { a[t * 19 + 1 + k * 3 + e] = l.positions[v * 3 + e] + (e === 0 ? dx : e === 1 ? dy : 0); a[t * 19 + 10 + k * 3 + e] = l.normals[v * 3 + e]; } } }
    partes.push(a); nt += n;
  }
  writeFileSync(D + 'cenas/' + nome + '.txt', mats.join('\n') + '\n'); writeFileSync(D + 'cenas/' + nome + '.bin', Buffer.concat(partes.map((x) => Buffer.from(x.buffer)))); return nt;
}
/** medidas em mm: caixa que a camera enquadra. */
export function historia(nome: string, caixa: { L: number; P: number; A: number; az?: number; el?: number; zoom?: number }) {
  const q: any[] = [];
  return {
    quadro(x: Quadro) { const n = `st_${nome}_${q.length + 1}`; const nt = cena(n, x.familia, x.novo ?? [], x.esconder ?? []); q.push({ ...x, familia: undefined, cena: n, nt }); console.log(n, nt, 'triangulos'); },
    gravar() { writeFileSync(D + `cenas/st_${nome}.json`, JSON.stringify({ nome, caixa, quadros: q })); },
  };
}
export const vazio = () => ({ ...g.criarFamiliaCaixaria({ nome: 'vazio', id: 'fam_vazio' }), caixaria: undefined, pecas: [], corpos: [], ferragens: [] });
