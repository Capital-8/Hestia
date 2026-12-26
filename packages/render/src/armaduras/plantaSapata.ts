import {
  findFootingType,
  findPileType,
  footingElevationSpan,
  separadorDecimalDetalhamento,
  type Lang,
  footingPileWorld,
  footingPolygon,
  type ArmaduraBarra,
  type ArmaduraDef,
  type Footing,
  type Project,
} from '@hestia/model';
import { armaduraDoElementoCache } from './cache.ts';
import {
  EPS,
  barraMaisProximaDeZ,
  caixaDePontos,
  circulo,
  comprimento2D,
  eixoVertical,
  extremosDoSegmento,
  projetarXY,
  type ChamadaPlantaArmadura,
  type PontoPlantaArmadura,
  type PrimitivaPlantaArmadura,
} from './plantaComum.ts';

function formatarNumero(v: number, lang: Lang = 'pt'): string {
  if (!Number.isFinite(v)) return '0';
  const texto = String(Math.round(v * 100) / 100);
  return separadorDecimalDetalhamento(lang) === ',' ? texto.replace('.', ',') : texto; // units-ok: número puro da ferragem (cm/mm por convenção); separador do idioma
}

function textoDaRegra(
  regra: ArmaduraDef,
  posicao: number,
  barrasCorrespondentes: readonly ArmaduraBarra[],
  lang: Lang = 'pt',
): string {
  const qtd =
    regra.quantidade !== undefined
      ? Math.max(1, Math.round(regra.quantidade))
      : Math.max(1, barrasCorrespondentes.length);
  let texto = `${qtd} N${posicao} Ø${formatarNumero(regra.bitolaMm, lang)}`;
  if (regra.espacamentoCm !== undefined) texto += ` c/${formatarNumero(regra.espacamentoCm, lang)}`;
  if (barrasCorrespondentes.length > 0) {
    const media = barrasCorrespondentes.reduce((s, b) => s + (Number.isFinite(b.comprimentoM) ? b.comprimentoM : 0), 0) / barrasCorrespondentes.length;
    if (media > 1e-6) texto += ` C=${Math.round(media * 100)}`;
  }
  return texto;
}

function barrasDaRegraDeSapata(
  regra: ArmaduraDef,
  barras: readonly ArmaduraBarra[],
): ArmaduraBarra[] {
  const out: ArmaduraBarra[] = [];
  for (const b of barras) {
    if (b.papel !== regra.papel) continue;
    if (Math.abs(b.bitolaMm - regra.bitolaMm) > 1e-6) continue;
    if (regra.papel === 'malha') {
      const pts = projetarXY(b);
      const ext = extremosDoSegmento(pts);
      if (ext) {
        const dx = Math.abs(ext[1].x - ext[0].x);
        const dy = Math.abs(ext[1].y - ext[0].y);
        const horizontal = dx >= dy;
        const querX = regra.direcao !== 'y' && regra.direcao !== 'vertical';
        if (regra.direcao !== undefined && querX !== horizontal) continue;
      }
    }
    out.push(b);
  }
  return out;
}

export function primitivasDaSapata(
  project: Project,
  footing: Footing,
  out: { primitivas: PrimitivaPlantaArmadura[]; chamadas: ChamadaPlantaArmadura[]; avisos: string[] },
): void {
  const tipo = findFootingType(project, footing.typeId);
  const arm = armaduraDoElementoCache(project, footing);
  out.avisos.push(...arm.avisos);
  const poly = footingPolygon(footing, tipo);
  const caixaFooting = caixaDePontos(poly.map((p) => ({ x: p.x, y: p.y })));
  const ehBloco = tipo.shape === 'blocoEstaca';

  const estacas: Array<{ indice: number; centro: PontoPlantaArmadura; raio: number }> = [];
  if (ehBloco) {
    for (let i = 0; i < (tipo.piles ?? []).length; i++) {
      const pl = tipo.piles![i]!;
      const pt = findPileType(project, pl.pileTypeId);
      estacas.push({ indice: i, centro: footingPileWorld(footing, pl), raio: pt.radiusM });
    }
  }

  const pertenceAEstaca = (barra: ArmaduraBarra): number => {
    if (estacas.length === 0) return -1;
    const pts = projetarXY(barra);
    if (pts.length === 0) return -1;
    for (const e of estacas) {
      if (!(e.raio > 0)) continue;
      if (pts.every((p) => Math.hypot(p.x - e.centro.x, p.y - e.centro.y) <= e.raio + 0.02)) return e.indice;
    }
    return -1;
  };

  const barrasPorEstaca = new Map<number, ArmaduraBarra[]>();
  const barrasDaSapata: ArmaduraBarra[] = [];
  for (const b of arm.barras) {
    const idx = pertenceAEstaca(b);
    if (idx >= 0) {
      const arr = barrasPorEstaca.get(idx) ?? [];
      arr.push(b);
      barrasPorEstaca.set(idx, arr);
    } else {
      barrasDaSapata.push(b);
    }
  }

  // Estacas no bloco: contorno do fuste + gaiola em seção (longitudinais em círculos e estribo mais alto).
  for (const e of estacas) {
    if (!(e.raio > 0)) continue;
    const idPile = `${footing.id}:estaca:${e.indice}`;
    const ptsEstaca = barrasPorEstaca.get(e.indice) ?? [];
    const bitolaEstribo = ptsEstaca.find((b) => b.papel === 'estribo')?.bitolaMm ?? 0;
    out.primitivas.push({
      tipo: 'linha',
      id: `${idPile}:contorno`,
      elementoId: footing.id,
      elementoKind: 'footing',
      papel: 'estribo',
      bitolaMm: bitolaEstribo,
      material: 'contorno',
      pontos: circulo(e.centro.x, e.centro.y, e.raio),
      fechada: true,
      espessuraM: bitolaEstribo / 1000,
      contorno: true,
    });
    const longPile = ptsEstaca.filter((b) => b.papel === 'longitudinal');
    for (const b of longPile) {
      const eixo = eixoVertical(b);
      if (!eixo) continue;
      out.primitivas.push({
        tipo: 'dot',
        id: `${b.id}:planta:estaca`,
        barraId: b.id,
        elementoId: footing.id,
        elementoKind: 'footing',
        papel: b.papel,
        ...(b.face !== undefined ? { face: b.face } : {}),
        bitolaMm: b.bitolaMm,
        material: b.material,
        x: eixo.x,
        y: eixo.y,
        diametroM: b.bitolaMm / 1000,
      });
    }
    const estPile = ptsEstaca.filter((b) => b.papel === 'estribo');
    const topo = barraMaisProximaDeZ(estPile, footingElevationSpan(project, footing, tipo).z0);
    if (topo) {
      const pts = projetarXY(topo);
      if (pts.length >= 2) {
        out.primitivas.push({
          tipo: 'linha',
          id: `${topo.id}:planta:estaca`,
          barraId: topo.id,
          elementoId: footing.id,
          elementoKind: 'footing',
          papel: topo.papel,
          ...(topo.face !== undefined ? { face: topo.face } : {}),
          bitolaMm: topo.bitolaMm,
          material: topo.material,
          pontos: pts,
          fechada: false,
          espessuraM: topo.bitolaMm / 1000,
        });
      }
    }
  }

  const estribosHorizontais: ArmaduraBarra[] = [];
  const estribosVerticais: ArmaduraBarra[] = [];
  let malhaIdx = 0;
  let arranqueIdx = 0;
  const span = footingElevationSpan(project, footing, tipo);

  for (const b of barrasDaSapata) {
    if (b.papel === 'malha') {
      const pts = projetarXY(b);
      if (pts.length < 2 || comprimento2D(pts) <= EPS) continue;
      if (pts.length === 2) {
        const a = pts[0]!;
        const c = pts[1]!;
        const dx = c.x - a.x;
        const dy = c.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len > EPS) {
          const ux = dx / len;
          const uy = dy / len;
          const nx = -uy;
          const ny = ux;
          const g = b.ganchos?.[0];
          const h = Math.min(0.15, Math.max(0.03, Math.max(g?.comprimentoRetoM ?? 0, (b.bitolaMm * 10) / 1000)));
          const inicio = { x: a.x + nx * h, y: a.y + ny * h };
          const fim = { x: c.x + nx * h, y: c.y + ny * h };
          const pontos = [inicio, a, c, fim];
          out.primitivas.push({
            tipo: 'linha',
            id: `${b.id}:planta:malha:${malhaIdx}`,
            barraId: b.id,
            elementoId: footing.id,
            elementoKind: 'footing',
            papel: b.papel,
            ...(b.face !== undefined ? { face: b.face } : {}),
            bitolaMm: b.bitolaMm,
            material: b.material,
            pontos,
            fechada: false,
            espessuraM: b.bitolaMm / 1000,
          });
        }
      } else {
        out.primitivas.push({
          tipo: 'linha',
          id: `${b.id}:planta:malha:${malhaIdx}`,
          barraId: b.id,
          elementoId: footing.id,
          elementoKind: 'footing',
          papel: b.papel,
          ...(b.face !== undefined ? { face: b.face } : {}),
          bitolaMm: b.bitolaMm,
          material: b.material,
          pontos: pts,
          fechada: false,
          espessuraM: b.bitolaMm / 1000,
        });
      }
      malhaIdx += 1;
    } else if (b.papel === 'arranque') {
      const pts = projetarXY(b);
      if (pts.length >= 2 && comprimento2D(pts) > EPS) {
        out.primitivas.push({
          tipo: 'linha',
          id: `${b.id}:planta:arranque:${arranqueIdx}`,
          barraId: b.id,
          elementoId: footing.id,
          elementoKind: 'footing',
          papel: b.papel,
          ...(b.face !== undefined ? { face: b.face } : {}),
          bitolaMm: b.bitolaMm,
          material: b.material,
          pontos: pts,
          fechada: false,
          espessuraM: b.bitolaMm / 1000,
        });
      }
      const eixo = eixoVertical(b);
      if (eixo) {
        out.primitivas.push({
          tipo: 'dot',
          id: `${b.id}:planta:arranque:${arranqueIdx}:dot`,
          barraId: b.id,
          elementoId: footing.id,
          elementoKind: 'footing',
          papel: b.papel,
          ...(b.face !== undefined ? { face: b.face } : {}),
          bitolaMm: b.bitolaMm,
          material: b.material,
          x: eixo.x,
          y: eixo.y,
          diametroM: b.bitolaMm / 1000,
        });
      }
      arranqueIdx += 1;
    } else if (b.papel === 'estribo' || b.papel === 'borda') {
      estribosHorizontais.push(b);
    } else if (b.papel === 'estriboVertical' || b.papel === 'diagonalX') {
      estribosVerticais.push(b);
    }
  }

  if (estribosHorizontais.length > 0) {
    const topo = barraMaisProximaDeZ(estribosHorizontais, span.z1);
    if (topo) {
      const pts = projetarXY(topo);
      if (pts.length >= 2) {
        out.primitivas.push({
          tipo: 'linha',
          id: `${topo.id}:planta:estribo`,
          barraId: topo.id,
          elementoId: footing.id,
          elementoKind: 'footing',
          papel: topo.papel,
          ...(topo.face !== undefined ? { face: topo.face } : {}),
          bitolaMm: topo.bitolaMm,
          material: topo.material,
          pontos: pts,
          fechada: false,
          espessuraM: topo.bitolaMm / 1000,
        });
      }
    }
  }
  for (const b of estribosVerticais) {
    const pts = projetarXY(b);
    if (pts.length < 2 || comprimento2D(pts) <= EPS) continue;
    out.primitivas.push({
      tipo: 'linha',
      id: `${b.id}:planta:cage`,
      barraId: b.id,
      elementoId: footing.id,
      elementoKind: 'footing',
      papel: b.papel,
      ...(b.face !== undefined ? { face: b.face } : {}),
      bitolaMm: b.bitolaMm,
      material: b.material,
      pontos: pts,
      fechada: false,
      espessuraM: b.bitolaMm / 1000,
    });
  }

  // Chamadas de espaçamento/quantidade das regras da sapata/bloco.
  const regrasChamadas = arm.regras
    .map((regra, i) => ({ regra, pos: i + 1 }))
    .filter(({ regra }) => regra.papel === 'malha' || regra.papel === 'arranque' || regra.papel === 'estribo' || regra.papel === 'borda');
  if (regrasChamadas.length > 0 && caixaFooting) {
    regrasChamadas.forEach(({ regra, pos }, k) => {
      const correspondentes = barrasDaRegraDeSapata(regra, barrasDaSapata);
      const texto = textoDaRegra(regra, pos, correspondentes, project.lang ?? 'pt');
      const y = caixaFooting.minY + ((k + 0.5) / regrasChamadas.length) * Math.max(1e-3, caixaFooting.maxY - caixaFooting.minY);
      out.chamadas.push({
        id: `${footing.id}:chamada:${pos}`,
        elementoId: footing.id,
        papel: regra.papel,
        at: { x: caixaFooting.maxX + 0.06, y },
        texto,
      });
    });
  }
}
