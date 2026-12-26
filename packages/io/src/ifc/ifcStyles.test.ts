import { describe, expect, it } from 'vitest';
import {
  buildTemplate,
  isOpening,
  isWall,
  openingSill,
  openingType,
  wallBaseElevation,
  wallHeight,
  wallType,
  type Opening,
  type Project,
  type Wall,
} from '@hestia/model';
import { exportIfc } from './ifcExport.ts';
import { stepString } from './ifcStep.ts';
import type { IfcGeometry, IfcOpeningGeo, IfcPolygon, IfcWallGeo } from './ifcTypes.ts';

const TS = '2026-01-01T00:00:00';

/** Geometria "de modelo" (paredes como retângulos do eixo, vãos no eixo), como em `ifcExport.test.ts`. */
function geometryFromModel(p: Project): IfcGeometry {
  const walls: IfcWallGeo[] = [];
  const openings: IfcOpeningGeo[] = [];
  for (const e of Object.values(p.elements)) {
    if (!isWall(e)) continue;
    const th = wallType(p, e).layers.reduce((s, l) => s + l.thickness, 0) || 0.1;
    walls.push({ wallId: e.id, footprints: [[wallRect(e, th)]], baseZ: wallBaseElevation(p, e), height: wallHeight(p, e) });
  }
  for (const e of Object.values(p.elements)) {
    if (!isOpening(e)) continue;
    const host = p.elements[e.hostId] as Wall;
    const t = openingType(p, e);
    const du = { x: host.b.x - host.a.x, y: host.b.y - host.a.y };
    const len = Math.hypot(du.x, du.y);
    const u = { x: du.x / len, y: du.y / len };
    const th = wallType(p, host).layers.reduce((s, l) => s + l.thickness, 0) || 0.1;
    const sillZ = wallBaseElevation(p, host) + openingSill(t, e as Opening);
    openings.push({
      openingId: e.id,
      center: { x: host.a.x + u.x * e.offset, y: host.a.y + u.y * e.offset },
      u,
      width: t.width,
      height: t.height,
      roughWidth: t.width,
      roughHeight: t.height,
      roughBottomZ: sillZ,
      sillZ,
      thickness: th,
    });
  }
  return { walls, openings, floors: [], slabs: [], roofs: [], stairs: [] };
}

/** Retângulo em planta da parede (eixo a→b, espessura `th` para os dois lados). */
function wallRect(w: Wall, th: number): IfcPolygon[number] {
  const dx = w.b.x - w.a.x;
  const dy = w.b.y - w.a.y;
  const len = Math.hypot(dx, dy);
  const nx = (-dy / len) * (th / 2);
  const ny = (dx / len) * (th / 2);
  return [
    { x: w.a.x + nx, y: w.a.y + ny },
    { x: w.b.x + nx, y: w.b.y + ny },
    { x: w.b.x - nx, y: w.b.y - ny },
    { x: w.a.x - nx, y: w.a.y - ny },
  ];
}

const count = (text: string, type: string): number => (text.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length;

/** Linhas `#n=TIPO(...);` do texto, em ordem. */
const entityLines = (text: string, type: string): string[] =>
  [...text.matchAll(new RegExp(`^#\\d+=${type}\\(.*\\);$`, 'gm'))].map((m) => m[0]);

/** Mapa id STEP → corpo da entidade (`TIPO(...)`). */
function entitiesById(text: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const m of text.matchAll(/^#(\d+)=(.*);$/gm)) out.set(Number(m[1]), m[2]!);
  return out;
}

/** Atributos de uma linha STEP, separados por vírgula no nível de fora (respeita texto e listas). */
function attrsOf(line: string): string[] {
  const body = line.slice(line.indexOf('(') + 1, line.lastIndexOf(')'));
  const out: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (quoted) {
      current += ch;
      if (ch === "'") {
        if (body[i + 1] === "'") {
          current += "'";
          i++;
        } else quoted = false;
      }
      continue;
    }
    if (ch === "'") {
      quoted = true;
      current += ch;
    } else if (ch === '(') {
      depth++;
      current += ch;
    } else if (ch === ')') {
      depth--;
      current += ch;
    } else if (ch === ',' && depth === 0) {
      out.push(current.trim());
      current = '';
    } else current += ch;
  }
  out.push(current.trim());
  return out;
}

/** Ids `#n` citados em um atributo (referência simples ou lista). */
const refsIn = (value: string): number[] => [...value.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));

/** Todo `#n` referenciado tem de existir como entidade definida. */
function danglingRefs(text: string): number[] {
  const defined = new Set([...text.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1])));
  // textos entre aspas (ex.: o JSON dos materiais, com cores `#222426`) não são referências
  const semTextos = text.replace(/'(?:[^']|'')*'/g, "''");
  return [...semTextos.matchAll(/#(\d+)/g)].map((m) => Number(m[1])).filter((id) => !defined.has(id));
}

/** Estilo de superfície do material de nome `name` (o que os itens de geometria usam): cor, rendering e atributos. */
function styleOfMaterial(text: string, name: string): { colour: string[]; rendering: string[]; style: string[] } | null {
  const byId = entitiesById(text);
  const style = entityLines(text, 'IFCSURFACESTYLE').find((l) => attrsOf(l)[0] === stepString(name));
  if (!style) return null;
  const rendering = byId.get(refsIn(attrsOf(style)[2]!)[0]!);
  const colour = byId.get(refsIn(attrsOf(rendering!)[0]!)[0]!);
  return { colour: attrsOf(colour!), rendering: attrsOf(rendering!), style: attrsOf(style) };
}

/** Cor `#rrggbb` gravada no próprio `IFCMATERIAL` de nome `name` (`IfcMaterialProperties`), ou `null`. */
function colorOfMaterial(text: string, name: string): string | null {
  const byId = entitiesById(text);
  const material = entityLines(text, 'IFCMATERIAL').find((l) => attrsOf(l)[0] === stepString(name));
  const materialId = material ? /^#(\d+)/.exec(material)![1] : null;
  const props = entityLines(text, 'IFCMATERIALPROPERTIES').find((l) => attrsOf(l)[3] === `#${materialId}`);
  if (!props) return null;
  const cor = refsIn(attrsOf(props)[2]!).map((id) => attrsOf(byId.get(id)!)).find((a) => a[0] === "'Color'");
  return /IFCLABEL\('(#[0-9a-fA-F]{6})'\)/.exec(cor![2]!)![1]!;
}

/** Esquadria detalhada: batente, vidro e peças de concreto e de aço (os materiais só de peça não têm IFCMATERIAL). */
function withParts(p: Project, geo: IfcGeometry): IfcGeometry {
  return {
    ...geo,
    openings: geo.openings.map((g) => {
      const t = openingType(p, p.elements[g.openingId] as Opening);
      const box = (materialId: string, k: number): NonNullable<IfcOpeningGeo['parts']>[number] => ({ t0: -0.1 + k * 0.01, t1: 0.1 + k * 0.01, s0: -0.05, s1: 0.05, z0: 0, z1: 0.1 + k * 0.01, materialId });
      return { ...g, parts: [box(t.frameMaterialId, 0), box(t.glassMaterialId, 1), box('mat_concreto', 2), box('mat_aco', 3)] };
    }),
  };
}

describe('addStyles: estilos de superfície dos materiais', () => {
  const p = buildTemplate('house2');
  const geo = withParts(p, geometryFromModel(p));
  const text = exportIfc(p, geo, { timestamp: TS });

  it('cada material tem a sua cor e cada item de geometria o seu IFCSTYLEDITEM, sem estilo órfão', () => {
    expect(count(text, 'IFCSURFACESTYLE')).toBeGreaterThan(0);
    expect(count(text, 'IFCMATERIALPROPERTIES')).toBe(count(text, 'IFCMATERIAL'));
    expect(count(text, 'IFCSURFACESTYLERENDERING')).toBe(count(text, 'IFCSURFACESTYLE'));
    expect(count(text, 'IFCCOLOURRGB')).toBe(count(text, 'IFCSURFACESTYLE') * 2);
    const byId = entitiesById(text);
    const items = entityLines(text, 'IFCSTYLEDITEM').map((l) => ({ item: refsIn(attrsOf(l)[0]!)[0]!, style: refsIn(attrsOf(l)[1]!)[0]! }));
    // Um estilo por item, todo estilo usado, e as 4 peças de cada esquadria entre os sólidos extrudados estilizados.
    expect(new Set(items.map((i) => i.item)).size).toBe(items.length);
    expect(new Set(items.map((i) => i.style)).size).toBe(count(text, 'IFCSURFACESTYLE'));
    expect(items.filter((i) => byId.get(i.item)!.startsWith('IFCEXTRUDEDAREASOLID(')).length).toBeGreaterThanOrEqual(geo.openings.length * 4);
  });

  it('o vidro (mat_vidro) sai translúcido com a cor do projeto', () => {
    const vidro = styleOfMaterial(text, 'Vidro');
    expect(vidro).not.toBeNull();
    // opacity 0.35 no modelo → Transparency 1 − 0.35 = 0.65.
    expect(Number(vidro!.rendering[1])).toBeCloseTo(0.65, 6);
    expect(Number(vidro!.rendering[1])).toBeGreaterThan(0);
    // #a9d6e5: cor de superfície e cor difusa apontam para a mesma entidade.
    expect(vidro!.colour.slice(1)).toEqual(['0.662745', '0.839216', '0.898039']);
    expect(vidro!.rendering[2]).toBe(vidro!.rendering[0]);
    expect(vidro!.style[0]).toBe(stepString('Vidro'));
    expect(vidro!.style[1]).toBe('.BOTH.');
  });

  it('o concreto (mat_concreto, opacity 1) sai opaco', () => {
    const concreto = styleOfMaterial(text, 'Concreto');
    expect(concreto).not.toBeNull();
    expect(Number(concreto!.rendering[1])).toBe(0);
    expect(concreto!.colour.slice(1)).toEqual(['0.560784', '0.572549', '0.588235']);
  });

  it('a cor da parede externa (bloco cerâmico 19 e as demais camadas) chega ao arquivo', () => {
    const camadas = p.wallTypes.wt_ext19!.layers;
    const bloco = p.materials[camadas.find((l) => p.materials[l.materialId]!.name === 'Bloco cerâmico 19')!.materialId]!;
    expect(bloco.color).toBe('#b45f38');
    // Cada camada do tipo externo tem a sua cor no arquivo, no próprio material (camada sem sólido não tem item a estilizar).
    for (const layer of camadas) {
      const m = p.materials[layer.materialId]!;
      expect(colorOfMaterial(text, m.name), layer.materialId).toBe(m.color);
    }
    // O sólido da parede leva o estilo da camada da face externa, com a cor do projeto.
    const face = p.materials[camadas[0]!.materialId]!;
    const rgb = [1, 3, 5].map((i) => (Number.parseInt(face.color!.slice(i, i + 2), 16) / 255).toFixed(6));
    expect(styleOfMaterial(text, face.name)!.colour.slice(1)).toEqual(rgb);
  });

  it('o brilho (gloss) vira SpecularColour e SpecularHighlight crescentes', () => {
    const vidro = styleOfMaterial(text, 'Vidro')!; // gloss 0.9
    const concreto = styleOfMaterial(text, 'Concreto')!; // gloss 0.1
    const exponent = (attrs: string[]): number => Number(/IFCSPECULAREXPONENT\(([\d.]+)\)/.exec(attrs[7]!)![1]);
    expect(exponent(vidro.rendering)).toBeCloseTo(116, 6);
    expect(exponent(concreto.rendering)).toBeCloseTo(20, 6);
    expect(exponent(vidro.rendering)).toBeGreaterThan(exponent(concreto.rendering));
    const specular = (attrs: string[]): number => Number(attrsOf(entitiesById(text).get(refsIn(attrs[6]!)[0]!)!)[1]);
    expect(specular(vidro.rendering)).toBeCloseTo(0.45, 6);
    expect(specular(concreto.rendering)).toBeCloseTo(0.05, 6);
  });

  it('é determinístico: a mesma entrada dá o mesmo texto', () => {
    expect(exportIfc(p, geo, { timestamp: TS })).toBe(text);
  });

  it('as referências são íntegras e o vínculo da cor com o material é o canônico', () => {
    expect(danglingRefs(text)).toEqual([]);
    const byId = entitiesById(text);
    const coloridos: number[] = [];
    for (const line of entityLines(text, 'IFCMATERIALPROPERTIES')) {
      const a = attrsOf(line);
      // IfcMaterialProperties: Name, Description, Properties, Material.
      expect(a).toHaveLength(4);
      expect(byId.get(Number(a[3]!.slice(1))), line).toMatch(/^IFCMATERIAL\(/);
      coloridos.push(Number(a[3]!.slice(1)));
    }
    for (const line of entityLines(text, 'IFCSTYLEDITEM')) {
      const styles = refsIn(attrsOf(line)[1]!);
      expect(styles).toHaveLength(1);
      expect(byId.get(styles[0]!), line).toMatch(/^IFCSURFACESTYLE\(/);
    }
    // Nenhum material recebe duas cores e só materiais do projeto entram.
    expect(new Set(coloridos).size).toBe(coloridos.length);
    const names = new Set(Object.values(p.materials).map((m) => stepString(m.name)));
    for (const line of entityLines(text, 'IFCSURFACESTYLE')) expect(names.has(attrsOf(line)[0]!), line).toBe(true);
  });

  it('as esquadrias entram com batente e vidro mesmo sem camada de material própria', () => {
    const frames = new Set(geo.openings.map((g) => openingType(p, p.elements[g.openingId] as Opening).frameMaterialId));
    // A linha de esquadrias pode ter tipos com batente de vidro (porta de vidro); o que importa é que todo material
    // citado como batente e o vidro tenham estilo no arquivo.
    for (const id of frames) expect(styleOfMaterial(text, p.materials[id]!.name), id).not.toBeNull();
    expect(styleOfMaterial(text, p.materials.mat_vidro!.name)).not.toBeNull();
  });
});
