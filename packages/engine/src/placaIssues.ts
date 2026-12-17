import { pointInPolygon, type Vec2 } from '@hestia/geom';
import {
  ceilingPolygon,
  ceilingsOnLevel,
  ceilingTypeThickness,
  isComponent,
  isOpening,
  isWall,
  levelElevation,
  peDireitoDoNivel,
  wallBaseElevation,
  wallMaxHeight,
  type Component,
  type Element,
  type Id,
  type Project,
  type ValidationIssue,
} from '@hestia/model';
import { ehComponentePlaca, alturaMinimaBasePlacaMm } from './componentes/placaPosicionamento.ts';
import { resolverComponente } from './componentes/instancia.ts';
import { levelFrames, openingGeometry } from './resolve.ts';

/*
 * Avisos das placas de sinalização na lista de problemas do projeto (não bloqueiam nada):
 * sobre janela, sobre folha de porta, sobre outro equipamento ou outra placa, acima do teto e base abaixo do mínimo.
 * A placa suspensa também ganha um aviso informativo (há quem não permita). Textos nos sete idiomas.
 */

export type CodigoAvisoPlaca =
  | 'placa-sobre-janela'
  | 'placa-sobre-folha-porta'
  | 'placa-sobre-equipamento'
  | 'placa-sobre-outra-placa'
  | 'placa-acima-do-teto'
  | 'placa-base-abaixo-do-minimo'
  | 'placa-suspensa';

type Idioma = 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl';

const TEXTOS: Record<Idioma, Record<CodigoAvisoPlaca, string>> = {
  pt: {
    'placa-sobre-janela': 'Placa {placa} está sobre a janela {alvo}.',
    'placa-sobre-folha-porta': 'Placa {placa} está sobre a folha da porta {alvo}.',
    'placa-sobre-equipamento': 'Placa {placa} está sobre outro equipamento {alvo}.',
    'placa-sobre-outra-placa': 'Placa {placa} está sobre outra placa {alvo}.',
    'placa-acima-do-teto': 'Placa {placa} fica acima do teto: topo em {topo} mm, limite {limite} mm.',
    'placa-base-abaixo-do-minimo': 'Base da placa {placa} em {base} mm, abaixo do mínimo de {minimo} mm.',
    'placa-suspensa': 'Placa {placa} é do tipo suspensa: há quem não permita essa montagem; confira antes de entregar.',
  },
  en: {
    'placa-sobre-janela': 'Sign {placa} is over window {alvo}.',
    'placa-sobre-folha-porta': 'Sign {placa} is over the door leaf {alvo}.',
    'placa-sobre-equipamento': 'Sign {placa} is over another equipment item {alvo}.',
    'placa-sobre-outra-placa': 'Sign {placa} is over another sign {alvo}.',
    'placa-acima-do-teto': 'Sign {placa} is above the ceiling: top at {topo} mm, limit {limite} mm.',
    'placa-base-abaixo-do-minimo': 'Base of sign {placa} at {base} mm, below the minimum of {minimo} mm.',
    'placa-suspensa': 'Sign {placa} is hanging: some do not allow this mounting; check before issuing.',
  },
  es: {
    'placa-sobre-janela': 'La placa {placa} está sobre la ventana {alvo}.',
    'placa-sobre-folha-porta': 'La placa {placa} está sobre la hoja de la puerta {alvo}.',
    'placa-sobre-equipamento': 'La placa {placa} está sobre otro equipo {alvo}.',
    'placa-sobre-outra-placa': 'La placa {placa} está sobre otra placa {alvo}.',
    'placa-acima-do-teto': 'La placa {placa} queda por encima del techo: parte superior en {topo} mm, límite {limite} mm.',
    'placa-base-abaixo-do-minimo': 'Base de la placa {placa} en {base} mm, por debajo del mínimo de {minimo} mm.',
    'placa-suspensa': 'La placa {placa} es colgante: hay quien no permite este montaje; compruébelo antes de entregar.',
  },
  de: {
    'placa-sobre-janela': 'Schild {placa} liegt über dem Fenster {alvo}.',
    'placa-sobre-folha-porta': 'Schild {placa} liegt über dem Türblatt {alvo}.',
    'placa-sobre-equipamento': 'Schild {placa} liegt über einem anderen Gerät {alvo}.',
    'placa-sobre-outra-placa': 'Schild {placa} liegt über einem anderen Schild {alvo}.',
    'placa-acima-do-teto': 'Schild {placa} liegt über der Decke: Oberkante bei {topo} mm, Grenze {limite} mm.',
    'placa-base-abaixo-do-minimo': 'Unterkante von Schild {placa} bei {base} mm, unter dem Minimum von {minimo} mm.',
    'placa-suspensa': 'Schild {placa} ist hängend: manche erlauben diese Befestigung nicht; vor der Ausgabe prüfen.',
  },
  fr: {
    'placa-sobre-janela': 'Le panneau {placa} est au-dessus de la fenêtre {alvo}.',
    'placa-sobre-folha-porta': 'Le panneau {placa} est au-dessus du vantail de porte {alvo}.',
    'placa-sobre-equipamento': 'Le panneau {placa} est au-dessus d\'un autre équipement {alvo}.',
    'placa-sobre-outra-placa': 'Le panneau {placa} est au-dessus d\'un autre panneau {alvo}.',
    'placa-acima-do-teto': 'Le panneau {placa} est au-dessus du plafond : haut à {topo} mm, limite {limite} mm.',
    'placa-base-abaixo-do-minimo': 'Base du panneau {placa} à {base} mm, sous le minimum de {minimo} mm.',
    'placa-suspensa': 'Le panneau {placa} est suspendu : certains n\'autorisent pas ce montage ; à vérifier avant diffusion.',
  },
  it: {
    'placa-sobre-janela': 'Il cartello {placa} è sopra la finestra {alvo}.',
    'placa-sobre-folha-porta': 'Il cartello {placa} è sopra l\'anta della porta {alvo}.',
    'placa-sobre-equipamento': 'Il cartello {placa} è sopra un altro apparecchio {alvo}.',
    'placa-sobre-outra-placa': 'Il cartello {placa} è sopra un altro cartello {alvo}.',
    'placa-acima-do-teto': 'Il cartello {placa} è sopra il soffitto: sommità a {topo} mm, limite {limite} mm.',
    'placa-base-abaixo-do-minimo': 'Base del cartello {placa} a {base} mm, sotto il minimo di {minimo} mm.',
    'placa-suspensa': 'Il cartello {placa} è sospeso: alcuni non ammettono questo montaggio; verificare prima di emettere.',
  },
  pl: {
    'placa-sobre-janela': 'Tablica {placa} znajduje się nad oknem {alvo}.',
    'placa-sobre-folha-porta': 'Tablica {placa} znajduje się nad skrzydłem drzwi {alvo}.',
    'placa-sobre-equipamento': 'Tablica {placa} znajduje się nad innym urządzeniem {alvo}.',
    'placa-sobre-outra-placa': 'Tablica {placa} znajduje się nad inną tablicą {alvo}.',
    'placa-acima-do-teto': 'Tablica {placa} znajduje się nad sufitem: góra na {topo} mm, limit {limite} mm.',
    'placa-base-abaixo-do-minimo': 'Podstawa tablicy {placa} na {base} mm, poniżej minimum {minimo} mm.',
    'placa-suspensa': 'Tablica {placa} jest podwieszana: niektórzy nie dopuszczają takiego montażu; sprawdź przed wydaniem.',
  },
};

function texto(lang: Idioma, codigo: CodigoAvisoPlaca, args: Record<string, string | number>): string {
  const base = (TEXTOS[lang] ?? TEXTOS.pt)[codigo];
  return base.replace(/\{(\w+)\}/g, (todo, nome: string) => (nome in args ? String(args[nome]) : todo));
}

interface Caixa3D {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
}

function caixaDoComponente(p: Project, c: Component): Caixa3D | null {
  const { pecas } = resolverComponente(p, c);
  let minX = Infinity; let minY = Infinity; let minZ = Infinity;
  let maxX = -Infinity; let maxY = -Infinity; let maxZ = -Infinity;
  let tem = false;
  const cos = Math.cos(c.rotation);
  const sin = Math.sin(c.rotation);
  for (const peca of pecas) {
    if (peca.vazio) continue;
    tem = true;
    const x0 = peca.origem[0]!;
    const y0 = peca.origem[1]!;
    const z0 = peca.origem[2]!;
    const x1 = x0 + peca.extensao[0]!;
    const y1 = y0 + peca.extensao[1]!;
    const z1 = z0 + peca.extensao[2]!;
    minZ = Math.min(minZ, z0 + c.z);
    maxZ = Math.max(maxZ, z1 + c.z);
    for (const [lx, ly] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const) {
      const ex = c.mirrored ? -lx : lx;
      const wx = c.x + ex * cos - ly * sin;
      const wy = c.y + ex * sin + ly * cos;
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy > maxY) maxY = wy;
    }
  }
  return tem ? { minX, minY, minZ, maxX, maxY, maxZ } : null;
}

function sobrepoe(a: Caixa3D, b: Caixa3D, tol = 1e-4): boolean {
  return a.minX < b.maxX - tol && a.maxX > b.minX + tol
    && a.minY < b.maxY - tol && a.maxY > b.minY + tol
    && a.minZ < b.maxZ - tol && a.maxZ > b.minZ + tol;
}

interface CaixaAbertura {
  id: Id;
  kind: 'door' | 'window';
  caixa: Caixa3D;
}

function caixasDasAberturas(p: Project, levelId: Id): CaixaAbertura[] {
  const out: CaixaAbertura[] = [];
  const frames = new Map(levelFrames(p, levelId).map((f) => [f.wall.id, f] as const));
  for (const o of Object.values(p.elements)) {
    if (!isOpening(o)) continue;
    const f = frames.get(o.hostId);
    if (!f) continue;
    const g = openingGeometry(p, o, f);
    if (f.arc) continue;
    const z0 = f.wall.baseOffset + g.sill;
    const z1 = z0 + g.height;
    const meiaU = g.width / 2;
    const meiaN = g.thickness / 2;
    // A placa montada na face fica rente ao plano da parede: 50 mm de margem normal (e em planta) conta o vão sob ela.
    const margem = 0.05;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const su of [-meiaU - margem, meiaU + margem]) {
      for (const sn of [-meiaN - margem, meiaN + margem]) {
        xs.push(g.center.x + g.u.x * su + g.n.x * sn);
        ys.push(g.center.y + g.u.y * su + g.n.y * sn);
      }
    }
    out.push({
      id: o.id,
      kind: o.kind,
      caixa: { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), minZ: z0, maxZ: z1 },
    });
  }
  return out;
}

function tetoRelativoMm(p: Project, levelId: Id, ponto: Vec2): number {
  let menor = Infinity;
  for (const c of ceilingsOnLevel(p, levelId)) {
    if (!pointInPolygon(ponto, ceilingPolygon(c))) continue;
    const tipo = p.ceilingTypes[c.typeId];
    const rel = c.heightOffset - (tipo ? ceilingTypeThickness(tipo) : 0);
    if (rel < menor) menor = rel;
  }
  if (Number.isFinite(menor)) return menor * 1000;
  return peDireitoDoNivel(p, levelId) * 1000;
}

/** Lista de avisos das placas do projeto (sem bloquear). Funções puras, sem lançar. */
export function placaIssues(p: Project, lang: string = 'pt'): ValidationIssue[] {
  const idioma = (lang in TEXTOS ? lang : 'pt') as Idioma;
  const out: ValidationIssue[] = [];
  const placas = Object.values(p.elements).filter((e): e is Component => isComponent(e) && ehComponentePlaca(p, e));
  if (placas.length === 0) return out;
  const caixas = new Map<Id, Caixa3D | null>();
  const caixaDe = (c: Component): Caixa3D | null => {
    if (!caixas.has(c.id)) caixas.set(c.id, caixaDoComponente(p, c));
    return caixas.get(c.id) ?? null;
  };
  const aberturasPorNivel = new Map<Id, CaixaAbertura[]>();
  for (const placa of placas) {
    const caixa = caixaDe(placa);
    if (!caixa) continue;
    const nomePlaca = placa.mark || placa.id;
    const aviso = (codigo: CodigoAvisoPlaca, args: Record<string, string | number>, alvoId?: Id): void => {
      out.push({
        severity: 'warning',
        code: codigo,
        message: texto(idioma, codigo, args),
        elementId: placa.id,
        ...(alvoId ? { ids: [placa.id, alvoId] } : {}),
      });
    };
    // Sobre janela ou folha de porta.
    if (!aberturasPorNivel.has(placa.levelId)) aberturasPorNivel.set(placa.levelId, caixasDasAberturas(p, placa.levelId));
    for (const ab of aberturasPorNivel.get(placa.levelId) ?? []) {
      if (!sobrepoe(caixa, ab.caixa)) continue;
      const el = p.elements[ab.id] as Element | undefined;
      const alvo = (el && 'mark' in el && el.mark) ? String(el.mark) : ab.id;
      if (ab.kind === 'window') aviso('placa-sobre-janela', { placa: nomePlaca, alvo }, ab.id);
      else aviso('placa-sobre-folha-porta', { placa: nomePlaca, alvo }, ab.id);
    }
    // Sobre outro equipamento ou outra placa.
    for (const outro of Object.values(p.elements)) {
      if (!isComponent(outro) || outro.id === placa.id || outro.levelId !== placa.levelId) continue;
      if (placa.hospedeiro?.tipo === 'componente' && placa.hospedeiro.id === outro.id) continue;
      const cOutro = caixaDe(outro);
      if (!cOutro || !sobrepoe(caixa, cOutro)) continue;
      const alvo = outro.mark || outro.id;
      const outroEhPlaca = ehComponentePlaca(p, outro);
      aviso(outroEhPlaca ? 'placa-sobre-outra-placa' : 'placa-sobre-equipamento', { placa: nomePlaca, alvo }, outro.id);
    }
    // Acima do teto (forro que cobre o ponto ou o pé-direito do nível).
    const pontoPlano = { x: (caixa.minX + caixa.maxX) / 2, y: (caixa.minY + caixa.maxY) / 2 };
    let limiteMm = tetoRelativoMm(p, placa.levelId, pontoPlano);
    const dono = placa.hospedeiro?.tipo === 'parede' ? p.elements[placa.hospedeiro.id] : undefined;
    if (dono && isWall(dono)) {
      const topoParedeMm = (wallBaseElevation(p, dono) - levelElevation(p, dono.levelId) + wallMaxHeight(p, dono)) * 1000;
      limiteMm = Math.min(limiteMm, topoParedeMm);
    }
    const topoMm = Math.round(caixa.maxZ * 1000);
    if (topoMm > limiteMm + 1e-3) aviso('placa-acima-do-teto', { placa: nomePlaca, topo: topoMm, limite: Math.round(limiteMm) });
    // Base abaixo do mínimo.
    const baseMm = Math.round(caixa.minZ * 1000);
    const minimoMm = Math.round(alturaMinimaBasePlacaMm(p));
    if (baseMm < minimoMm - 1e-3) aviso('placa-base-abaixo-do-minimo', { placa: nomePlaca, base: baseMm, minimo: minimoMm });
    // Montagem suspensa: aviso editável de que há quem não permita.
    const env = resolverComponente(p, placa).env;
    if (String(env.montagem ?? 'parede') === 'suspensa') aviso('placa-suspensa', { placa: nomePlaca });
  }
  return out;
}
