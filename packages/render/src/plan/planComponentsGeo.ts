import { ringArea, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { projetarCorposPlanta, projetarCorposPlantaComFuros, type CorpoResolvido, type DetalhePlanta, type PecaResolvida, type ResolucaoFamilia } from '@hestia/engine';
import { MAPA_ACABAMENTOS, matrizDoComponente, materialDoAcabamento, materialDoCatalogoUnico, resolverMaterialVisualCorpo, resolverMaterialVisualPeca, type Component, type PapelPeca, type Project } from '@hestia/model';
import { MATERIAIS_DE_COMPONENTE } from '../model3d/componentSolids.ts';

/** Cor (hex) do acabamento que o 3D usa para o papel da peça: overrides `acabCorpo/acabPorta/acabTampo`, material especial ou padrão do papel. */
export function corDoPapel(c: Component, papel: PapelPeca, materialPeca?: string): string | undefined {
  const id = resolverMaterialVisualPeca(c, papel, materialPeca);
  return MATERIAIS_DE_COMPONENTE[id]?.color ?? (MAPA_ACABAMENTOS[id] ? materialDoAcabamento(MAPA_ACABAMENTOS[id]!).color : undefined) ?? materialDoCatalogoUnico(id)?.color;
}

/** Cor (hex) do material dos corpos do componente: o primeiro corpo sólido manda, como no 3D do projeto. */
export function corDosCorpos(p: Pick<Project, 'materials'>, res: Pick<ResolucaoFamilia, 'corpos'>): string | undefined {
  const corpo = (res.corpos ?? []).find((c) => !c.vazio);
  if (corpo === undefined) return undefined;
  const id = resolverMaterialVisualCorpo(corpo.material, p.materials, (m) => MAPA_ACABAMENTOS[m] !== undefined);
  return MATERIAIS_DE_COMPONENTE[id]?.color
    ?? materialDoCatalogoUnico(id)?.color
    ?? (MAPA_ACABAMENTOS[id] ? materialDoAcabamento(MAPA_ACABAMENTOS[id]!).color : undefined);
}

/** Peça de vidro: material da peça com "vidro" ou acabamento resolvido do grupo vidro. */
export function pecaDeVidro(c: Component, q: PecaResolvida): boolean {
  if (q.material !== null && /vidro/i.test(q.material)) return true;
  return MAPA_ACABAMENTOS[resolverMaterialVisualPeca(c, q.papel, q.material ?? undefined)]?.grupo === 'vidro';
}

/** Ponto local do móvel (espelhado em x quando `mirrored`, depois girado) no mundo. */
export function pontoNoMundo(c: Component, lx: number, ly: number): Vec2 {
  const cos = Math.cos(c.rotation);
  const sen = Math.sin(c.rotation);
  const sx = c.mirrored ? -lx : lx;
  return { x: c.x + sx * cos - ly * sen, y: c.y + sx * sen + ly * cos };
}

export function anelRetangulo(c: Component, x0: number, y0: number, x1: number, y1: number): Ring {
  const ring = [pontoNoMundo(c, x0, y0), pontoNoMundo(c, x1, y0), pontoNoMundo(c, x1, y1), pontoNoMundo(c, x0, y1)];
  if (ringArea(ring) < 0) ring.reverse();
  return ring;
}

/** Contorno da peça vista de cima: polígono real (eixo z) ou o retângulo da projeção (`extensao` x × y, qualquer eixo). */
export function anelDaPecaEmPlanta(c: Component, peca: PecaResolvida): Ring {
  const [ox, oy] = peca.origem;
  if (peca.eixo === 'z' && peca.contorno !== null && peca.contorno.length >= 6) {
    const ring: Ring = [];
    for (let i = 0; i + 1 < peca.contorno.length; i += 2) ring.push(pontoNoMundo(c, ox + peca.contorno[i]!, oy + peca.contorno[i + 1]!));
    if (ringArea(ring) < 0) ring.reverse();
    return ring;
  }
  const [ex, ey] = peca.extensao;
  return anelRetangulo(c, ox, oy, ox + ex, oy + ey);
}

/**
 * Silhueta (mundo) dos corpos da família na planta, um anel anti-horário por contorno; `[]` sem corpos ou no nível grosseiro (B3).
 * Usa a matriz 3D da instância (ficha B3b): um tubo inclinado sai deitado na planta.
 */
export function aneisDosCorpos(c: Component, res: Pick<ResolucaoFamilia, 'corpos'>, detalhe: DetalhePlanta): Ring[] {
  const corpos = res.corpos ?? [];
  if (corpos.length === 0) return [];
  const aneis: Ring[] = [];
  for (const poly of projetarCorposPlanta(corpos, detalhe, matrizDoComponente(c))) {
    const ring: Ring = [];
    for (let i = 0; i + 1 < poly.length; i += 2) ring.push({ x: poly[i]!, y: poly[i + 1]! });
    if (ring.length < 3) continue;
    if (ringArea(ring) < 0) ring.reverse();
    aneis.push(ring);
  }
  return aneis;
}

interface InfoLeito {
  /** Só os trilhos (longarinas): o desenho simplificado em escala pequena mantém as laterais. */
  longarinas: CorpoResolvido[];
  /** Menor folga entre travessas vizinhas do mesmo ramo, em metros. */
  folgaM: number;
}

const INFO_LEITO = new WeakMap<CorpoResolvido[], InfoLeito | null>();

function centroDoCorpo(c: CorpoResolvido): [number, number, number] | null {
  const f = c.forma;
  if (f.tipo !== 'extrusao') return null;
  const r = c.rotacao;
  const z = f.comprimento / 2;
  return [c.origem[0] + r[2]! * z, c.origem[1] + r[5]! * z, c.origem[2] + r[8]! * z];
}

/** Intervalo da projeção do corpo ao longo de `u` (vetor unitário em coordenadas da família). */
function intervaloDoCorpo(c: CorpoResolvido, u: readonly [number, number, number]): [number, number] | null {
  const f = c.forma;
  if (f.tipo !== 'extrusao') return null;
  const r = c.rotacao;
  let min = Infinity, max = -Infinity;
  for (const z of [0, f.comprimento]) {
    for (let i = 0; i + 1 < f.perfil.externo.length; i += 2) {
      const x = f.perfil.externo[i]!, y = f.perfil.externo[i + 1]!;
      const wx = r[0]! * x + r[1]! * y + r[2]! * z + c.origem[0];
      const wy = r[3]! * x + r[4]! * y + r[5]! * z + c.origem[1];
      const wz = r[6]! * x + r[7]! * y + r[8]! * z + c.origem[2];
      const d = wx * u[0] + wy * u[1] + wz * u[2];
      if (d < min) min = d;
      if (d > max) max = d;
    }
  }
  return Number.isFinite(min) ? [min, max] : null;
}

/** Leito de cabos reconhecido pelos trilhos e travessas dos corpos; guarda a folga entre degraus e as longarinas. */
function infoLeito(corpos: CorpoResolvido[]): InfoLeito | null {
  const guardado = INFO_LEITO.get(corpos);
  if (guardado !== undefined) return guardado;
  const longarinas = corpos.filter((c) => c.id.startsWith('trilho'));
  const travessas = corpos.filter((c) => c.id.startsWith('travessa'));
  if (longarinas.length === 0 || travessas.length === 0) {
    INFO_LEITO.set(corpos, null);
    return null;
  }
  const porId = new Map<string, CorpoResolvido[]>();
  for (const t of travessas) {
    const g = porId.get(t.id);
    if (g) g.push(t); else porId.set(t.id, [t]);
  }
  let folgaM = Infinity;
  for (const grupo of porId.values()) {
    if (grupo.length < 2) continue;
    const centros = grupo.map(centroDoCorpo);
    for (let i = 0; i < grupo.length; i++) {
      const a = centros[i];
      if (!a) continue;
      for (let j = i + 1; j < grupo.length; j++) {
        const b = centros[j];
        if (!b) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
        const dist = Math.hypot(dx, dy, dz);
        if (!(dist > 0)) continue;
        const u: [number, number, number] = [dx / dist, dy / dist, dz / dist];
        const ia = intervaloDoCorpo(grupo[i]!, u);
        const ib = intervaloDoCorpo(grupo[j]!, u);
        const folga = ia && ib ? Math.max(0, ib[0] - ia[1]) : dist;
        if (folga < folgaM) folgaM = folga;
      }
    }
  }
  const info: InfoLeito = { longarinas, folgaM };
  INFO_LEITO.set(corpos, info);
  return info;
}

/**
 * Silhueta (mundo) dos corpos da família na planta, com os furos internos (MultiPolygon: anel externo anti-horário e
 * furos horários). Usa a matriz 3D da instância: um tubo inclinado sai deitado na planta. Em escala de papel pequena
 * (`escala` = denominador 1:N), quando as travessas do leito ficariam a menos de 1 mm uma da outra, o desenho simplifica
 * mantendo só os trilhos (longarinas).
 */
export function poligonosDosCorpos(c: Component, res: Pick<ResolucaoFamilia, 'corpos'>, detalhe: DetalhePlanta, escala?: number): MultiPolygon {
  const corpos = res.corpos ?? [];
  if (corpos.length === 0) return [];
  let usados: CorpoResolvido[] = corpos;
  if (escala !== undefined && escala > 0) {
    const info = infoLeito(corpos);
    if (info && Number.isFinite(info.folgaM) && (info.folgaM * 1000) / escala < 1) usados = info.longarinas;
  }
  const saida: MultiPolygon = [];
  for (const poly of projetarCorposPlantaComFuros(usados, detalhe, matrizDoComponente(c))) {
    const aneis: Ring[] = [];
    for (let k = 0; k < poly.length; k++) {
      const flat = poly[k]!;
      const ring: Ring = [];
      for (let i = 0; i + 1 < flat.length; i += 2) ring.push({ x: flat[i]!, y: flat[i + 1]! });
      if (ring.length < 3) continue;
      const positivo = ringArea(ring) > 0;
      if (positivo !== (k === 0)) ring.reverse();
      aneis.push(ring);
    }
    if (aneis.length > 0) saida.push(aneis);
  }
  return saida;
}
