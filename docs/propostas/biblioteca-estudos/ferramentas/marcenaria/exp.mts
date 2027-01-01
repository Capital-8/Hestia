// uso: vite-node exp.mts -- RAIZ PREFIXO lista.json ; lista: [{id, tipo?, valores?, nome, semPapeis?: ['porta'], semIds?: [...]}]; cena = PREFIXO+nome
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const raiz = process.argv.at(-3)!, pre = process.argv.at(-2)!; const im = (p: string) => import(/* @vite-ignore */ pathToFileURL(`${raiz}/${p}`).href);
const g: any = await im('packages/model/src/index.ts'); const { buildComponentSolids, MATERIAIS_DE_COMPONENTE } = await im('packages/render/src/model3d/componentSolids.ts'); const { obterTexturasAcabamento } = await im('packages/render/src/model3d/texturasMobiliario.ts'); const D = '/tmp/oficina/';
const lista = JSON.parse(readFileSync(process.argv.at(-1)!, 'utf8'));
const base0 = (id: string) => (MATERIAIS_DE_COMPONENTE as any)[id] ?? g.materialDoCatalogoUnico(id);
function material(id: string): any {
  const veio = g.lerVeio(id); if (veio) { const b = material(veio.base); return b && g.materialComVeio(b, veio.tipo, veio.variante, id); }
  const mapa = g.lerMapeamento(id); if (mapa) { const b = base0(mapa.base); return b && g.materialComMapeamento(b, mapa.mapeamento, id); }
  return base0(id);
}
const feitos = new Set<string>();
function gravaTex(nome: string, t: any): string { if (!t) return '-'; const n = nome.replace(/[^a-z0-9]/gi, '_'); if (!feitos.has(n)) { const w = t.image.width, h = t.image.height; const b = Buffer.alloc(8 + w * h * 3); b.writeUInt32LE(w, 0); b.writeUInt32LE(h, 4); for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) b[8 + i * 3 + k] = t.image.data[i * 4 + k]; writeFileSync(D + 'tex/' + n + '.raw', b); feitos.add(n); } return n; }
const semMat = new Set<string>(); const resumo: any[] = [];
for (const it of lista) {
  const p = g.createEmptyProject('t'); let fam = g.familiaDaBiblioteca(it.id); const poda = (h: any) => ({ ...structuredClone(h), pecas: h.pecas.filter((q: any) => !(it.semPapeis ?? []).includes(q.papel) && !(it.semIds ?? []).includes(q.id)), corpos: (h.corpos ?? []).filter((q: any) => !(it.semIds ?? []).includes(q.id)) }); if (fam) fam = poda(fam); if (!fam) { console.log('sem família', it.id); continue; }
  p.componentFamilies = Object.fromEntries([...g.BIBLIOTECA_BASE].map((f: any) => [f.id, poda(f)])); p.componentFamilies[fam.id] = fam;
  const lv = p.levels[0].id;
  p.elements.c1 = { id: 'c1', kind: 'component', familyId: fam.id, typeId: it.tipo ?? fam.tipoPadrao ?? fam.tipos[0]?.id ?? null, levelId: lv, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c1', ...(it.valores ? { values: it.valores } : {}) };
  let lotes: any[]; try { lotes = buildComponentSolids(p, lv) as any; } catch (e) { console.log('ERRO', it.id, String(e).slice(0, 200)); continue; }
  let nt = 0; const mats: string[] = []; const partes: Float32Array[] = [];
  for (const l of lotes) {
    const m = material(l.materialId); if (!m) semMat.add(l.materialId);
    const receita = m?.aparencia?.textura?.imagemId; const tx = (receita?.startsWith('comp_') ? obterTexturasAcabamento(receita) : null) ?? (m?.id ? obterTexturasAcabamento(m.id) : null);
    let c = m?.color ?? '#999999', rough = g.rugosidadeDoContratoCanonica(m?.gloss ?? 0.1, m?.aparencia?.rugosidade), metal = m ? g.metalDoMaterial(m) : 0, op = tx?.opacity ?? m?.opacity ?? 1;
    let cor = '-', bump = '-', norm = '-', rg = '-', esc = 1, rot = 0, ox = 0, oy = 0, tipo = 0;
    const T = m?.aparencia?.textura;
    if (tx?.map && (receita?.startsWith('comp_') || !receita)) { cor = gravaTex('p_' + (tx.map as any).uuid.slice(0, 0) + (receita ?? m.id).split('~')[0], tx.map); bump = gravaTex('b_' + (receita ?? m.id).split('~')[0], tx.bumpMap); rough = tx.roughness; metal = tx.metalness; c = '#ffffff'; esc = T?.escalaMetros > 0 ? T.escalaMetros : 1 / 1.35; rot = (T?.rotacao ?? 0) * Math.PI / 180 + (tx.map.rotation ?? 0); ox = tx.map.offset.x; oy = tx.map.offset.y; tipo = 1; }
    else if (receita) { const n = receita.replace('basica:', ''); cor = 'w_' + n; norm = 'w_' + n + '_NormalGL'; rg = 'w_' + n + '_Roughness'; c = '#ffffff'; esc = T.escalaMetros; rot = (T.rotacao ?? 0) * Math.PI / 180; ox = T.deslocamento[0] / esc; oy = T.deslocamento[1] / esc; tipo = 2; }
    const em = m?.aparencia?.emissivo; const ec = em && em.forca > 0 ? [em.cor, em.forca] : ['#000000', 0];
    mats.push([l.materialId.replace(/\s/g, '_'), c, rough, metal, op, ec[0], ec[1], tipo, cor, bump, norm, rg, esc, rot, ox, oy].join(' '));
    const n = l.indices.length / 3; const a = new Float32Array(n * 19); const mi = mats.length - 1;
    for (let t = 0; t < n; t++) { a[t * 19] = mi; for (let k = 0; k < 3; k++) { const v = l.indices[t * 3 + k]; for (let e = 0; e < 3; e++) { a[t * 19 + 1 + k * 3 + e] = l.positions[v * 3 + e]; a[t * 19 + 10 + k * 3 + e] = l.normals[v * 3 + e]; } } }
    partes.push(a); nt += n;
  }
  const nome = it.nome ?? it.id;
  writeFileSync(D + 'cenas/' + pre + nome + '.txt', mats.join('\n') + '\n');
  writeFileSync(D + 'cenas/' + pre + nome + '.bin', Buffer.concat(partes.map((x) => Buffer.from(x.buffer))));
  resumo.push({ nome, nt, mats: lotes.map((l) => l.materialId) });
}
if (semMat.size) console.log('sem material:', [...semMat]);
writeFileSync(D + 'cenas/_resumo.json', JSON.stringify(resumo)); console.log(resumo.length, 'cenas');
