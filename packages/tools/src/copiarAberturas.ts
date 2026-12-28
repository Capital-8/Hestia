import { add, dot, mul, openingSymbolPaths, sub, type Vec2 } from '@hestia/geom';
import { frameOfWall, openingGeometry } from '@hestia/engine';
import { isOpening, newId, openingTypeById, wallsOnLevel, type Id, type Opening, type Project } from '@hestia/model';
import { occupiedRanges } from './infer.ts';
import { langOf, t as translate } from './i18n.ts';
import type { PreviewItem, ToolEnv } from './types.ts';

/** Folga além da face para o destino ainda contar como "sobre a parede". */
const PERTO_M = 0.25;

/** Parede e posição onde a cópia cai: a parede reta sob o destino; longe de todas, desliza na própria parede. */
export function destinoDaCopia(p: Project, o: Opening, d: Vec2): { hostId: Id; offset: number; cabe: boolean } | null {
  const host = p.elements[o.hostId];
  const f = frameOfWall(p, o.hostId);
  const tipo = openingTypeById(p, o.typeId);
  if (!host || host.kind !== 'wall' || !f || !tipo) return null;
  const alvo = add(openingGeometry(p, o, f).center, d);
  let hostId = o.hostId;
  let offset = o.offset + dot(d, f.u);
  let comprimento = f.length;
  let melhor = Infinity;
  for (const w of wallsOnLevel(p, host.levelId)) {
    const g = frameOfWall(p, w.id);
    if (!g || g.arc) continue;
    const r = sub(alvo, add(g.a, mul(g.n, (g.sExt + g.sInt) / 2)));
    const s = dot(r, g.u);
    const fora = Math.abs(dot(r, g.n));
    // Empate (cantos) fica com a parede de origem.
    const peso = fora - (w.id === o.hostId ? 0.01 : 0);
    if (s < 0 || s > g.length || fora > g.thickness / 2 + PERTO_M || peso >= melhor) continue;
    melhor = peso;
    hostId = w.id;
    offset = s;
    comprimento = g.length;
  }
  const meia = tipo.width / 2;
  if (comprimento < tipo.width + 0.02) return { hostId, offset, cabe: false };
  const preso = Math.max(meia + 0.01, Math.min(comprimento - meia - 0.01, offset));
  const sill = o.sillOverride ?? tipo.sill;
  const ocupado = occupiedRanges(p, hostId, undefined, [sill, sill + tipo.height])
    .some(([a, b]) => preso + meia > a + 1e-6 && preso - meia < b - 1e-6);
  return { hostId, offset: preso, cabe: !ocupado };
}

/** Copia portas e janelas soltas (sem a parede); onde não cabe, avisa e não cria. Devolve quantas criou. */
export function copiarAberturas(env: ToolEnv, ids: readonly Id[], d: Vec2): number {
  let criadas = 0;
  for (const id of ids) {
    const p = env.project();
    const o = p.elements[id];
    if (!isOpening(o)) continue;
    const destino = destinoDaCopia(p, o, d);
    if (!destino) continue;
    if (!destino.cabe) {
      env.say(translate(langOf(env), 'tl_msg_dim_opening_overlap_other'));
      continue;
    }
    env.exec({ type: 'addOpening', opening: { ...structuredClone(o), id: newId(o.kind === 'door' ? 'dr' : 'wn'), mark: '', hostId: destino.hostId, offset: destino.offset } });
    criadas++;
  }
  return criadas;
}

/** Desenho da cópia no cursor, já na parede em que ela vai cair. */
export function fantasmaAberturas(p: Project, ids: readonly Id[], d: Vec2): PreviewItem[] {
  const itens: PreviewItem[] = [];
  for (const id of ids) {
    const o = p.elements[id];
    if (!isOpening(o)) continue;
    const destino = destinoDaCopia(p, o, d);
    const f = destino?.cabe ? frameOfWall(p, destino.hostId) : null;
    if (!destino || !f) continue;
    const g = openingGeometry(p, { ...o, hostId: destino.hostId, offset: destino.offset }, f);
    for (const st of openingSymbolPaths(g)) {
      const dash = st.dash ? { dashed: true } : {};
      for (let i = 1; i < st.pts.length; i++) itens.push({ kind: 'line', a: st.pts[i - 1]!, b: st.pts[i]!, ...dash });
      if (st.closed && st.pts.length > 2) itens.push({ kind: 'line', a: st.pts[st.pts.length - 1]!, b: st.pts[0]!, ...dash });
    }
  }
  return itens;
}
