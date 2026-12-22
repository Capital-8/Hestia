import type { EspecieVegetacao } from './catalogo.ts';
import { ConstrutorMalha } from './construtorMalha.ts';
import {
  add3,
  cross3,
  hashSeed,
  len3,
  mix3,
  mulberry32,
  norm3,
  pickQuadUvRect,
  sampleCurve,
  scale3,
  sub3,
  type GeometriaMalhaVegetacao,
  type SlotVegetacao,
  type UvRect,
  type Vec3,
} from './geradorBase.ts';

export function addSprayCluster(
  builder: ConstrutorMalha,
  slot: SlotVegetacao,
  tip: Vec3,
  branchDir: Vec3,
  crownCenter: Vec3,
  cardLen: number,
  cardWid: number,
  cardsCount: number,
  rng: () => number,
  domeBlend = 0.65,
  scatterR = 0.0,
  useQuadAtlas = false,
): void {
  const b = norm3(branchDir);
  for (let c = 0; c < cardsCount; c++) {
    const yaw = (c / cardsCount) * Math.PI * 2 + (rng() - 0.5) * 0.65;
    const tilt = -0.14 + rng() * 0.92;
    const dir: Vec3 = norm3([
      Math.cos(yaw) * Math.cos(tilt) + b[0] * 0.28,
      Math.sin(yaw) * Math.cos(tilt) + b[1] * 0.28,
      Math.sin(tilt) + b[2] * 0.22,
    ]);
    const right = norm3(cross3(dir, [0, 0, 1]));
    const rightEff = len3(right) > 1e-4 ? right : ([1, 0, 0] as Vec3);
    const rollAng = (rng() - 0.5) * 0.9;
    const rotRight = norm3(add3(scale3(rightEff, Math.cos(rollAng)), scale3(cross3(dir, rightEff), Math.sin(rollAng))));
    const jr = scatterR > 0 ? (rng() - 0.5) * scatterR : 0;
    const ja = rng() * Math.PI * 2;
    const centerShift: Vec3 = [Math.cos(ja) * jr, Math.sin(ja) * jr, (rng() - 0.45) * scatterR * 0.6];
    const offset = add3(scale3(dir, -cardLen * (0.14 + rng() * 0.14)), centerShift);
    const scale = 0.84 + rng() * 0.38;
    const uvRect: UvRect = useQuadAtlas && slot === 'folha' ? pickQuadUvRect(rng) : [0, 0, 1, 1];
    builder.addCuppedLeafCard(
      slot,
      add3(tip, offset),
      dir,
      rotRight,
      cardLen * scale,
      cardWid * scale,
      0.34 + rng() * 0.22,
      -0.28 + rng() * 0.42,
      crownCenter,
      domeBlend,
      uvRect,
    );
  }
}

/** Cacho terminal volumoso de flores 3D individuais em trombeta (Ipê-amarelo). */
function addTrumpetFlowerCacho(
  builder: ConstrutorMalha,
  center: Vec3,
  axis: Vec3,
  crownCenter: Vec3,
  nFlores: number,
  radius: number,
  detail: 0 | 1 | 2,
  rng: () => number,
): void {
  const ax = norm3(axis);
  for (let i = 0; i < nFlores; i++) {
    const f = (i + 0.5) / nFlores;
    const phi = i * 2.399963 + (rng() - 0.5) * 0.45;
    const cosTh = Math.max(-0.35, 1.0 - 1.38 * f);
    const sinTh = Math.sqrt(Math.max(0, 1.0 - cosTh * cosTh));
    const radialDir: Vec3 = [Math.cos(phi) * sinTh, Math.sin(phi) * sinTh, cosTh];
    const dir = norm3(mix3(radialDir, ax, 0.25));
    const ref: Vec3 = Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const side = norm3(cross3(dir, ref));
    const baseOff = add3(scale3(dir, radius * (0.18 + 0.62 * Math.sqrt(f))), scale3(side, (rng() - 0.5) * radius * 0.45));
    const bOrigin = add3(center, baseOff);
    const flowerScale = detail === 2 ? 1.45 + rng() * 0.35 : detail === 1 ? 1.20 + rng() * 0.32 : 1.05 + rng() * 0.30;
    builder.addTrumpetBlossom('flor', bOrigin, dir, flowerScale, detail, crownCenter);
  }
}

export function buildArvoreLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  const skelRng = mulberry32(hashSeed(sp.id, variacao, 0));
  const nodeRng = (key: number) => mulberry32(hashSeed(sp.id, variacao, key));
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const trunkR = sp.troncoDiametroM * 0.5 * Math.pow(H / sp.alturaPadraoM, 0.85);
  const crownCenter: Vec3 = [0, 0, H * 0.64];
  const isJabu = sp.id === 'jabuticabeira';
  const isIpe = sp.id === 'ipe_amarelo' || sp.id === 'ipe_roxo';
  const isIpeAmarelo = sp.id === 'ipe_amarelo';
  const useQuadAtlas = isIpe;

  // Todos os LODs compartilham o mesmo tronco-base (seg=12, segs curva=4) e o mesmo esqueleto de galhos
  const radialSeg = 12;
  const branchRadial = lod === 2 ? 3 : lod === 1 ? 4 : 6;
  // Ipê: tronco único forte ramificando estritamente acima de 2,2 m
  const splitZ = isJabu ? H * 0.18 : isIpe ? Math.max(2.35, H * 0.31) : H * 0.32;

  const leanX = (skelRng() - 0.5) * H * 0.045;
  const leanY = (skelRng() - 0.5) * H * 0.045;
  const swayX = (skelRng() - 0.5) * H * 0.025;
  const swayY = (skelRng() - 0.5) * H * 0.025;
  const rawTrunkPts: Vec3[] = [
    [0, 0, 0],
    [swayX * 0.6, swayY * 0.6, splitZ * 0.36],
    [leanX * 0.65 + swayX * 0.4, leanY * 0.65 + swayY * 0.4, splitZ * 0.72],
    [leanX, leanY, splitZ * 1.04],
  ];
  const rawTrunkRads = [trunkR * 1.35, trunkR * 0.96, trunkR * 0.82, trunkR * 0.68];
  const trunkCurve = sampleCurve(rawTrunkPts, rawTrunkRads, 4);
  builder.addTaperedTube('casca', trunkCurve.pts, trunkCurve.rads, radialSeg, 2.0, 0.48, isJabu ? 0.14 : 0.36);

  // Contagens estruturais fixas nos 3 LODs para manter exatamente o mesmo tronco, galhos e silhueta.
  const nPrimary = isJabu ? 5 : isIpeAmarelo ? 7 : isIpe ? 5 : 7;
  const forkTop: Vec3 = rawTrunkPts[rawTrunkPts.length - 1]!;
  const forkStart: Vec3 = isIpe
    ? [leanX * 0.9, leanY * 0.9, Math.max(2.22, splitZ * 0.92)]
    : rawTrunkPts[2]!;

  if (isJabu && lod <= 1) {
    const fRng = nodeRng(900);
    const nFrutos = lod === 0 ? 52 : 22;
    for (let f = 0; f < nFrutos; f++) {
      const zF = H * (0.14 + fRng() * 0.32);
      const aF = fRng() * Math.PI * 2;
      const rF = trunkR * (0.68 + 0.12 * (1 - zF / H));
      builder.addIcoSphereDot('fruto', [leanX * 0.6 + Math.cos(aF) * rF, leanY * 0.6 + Math.sin(aF) * rF, zF], 0.022);
    }
  }

  const blossomProb = sp.texturaFlor ? Math.max(0, Math.min(1, sp.razaoFlores * floracao)) : 0;
  const flowerDetail: 0 | 1 | 2 = lod === 0 ? 0 : lod === 1 ? 1 : 2;
  const cardBaseLen = lod === 0 ? Math.min(0.86, R * 0.29) : lod === 1 ? Math.min(1.06, R * 0.36) : Math.min(1.28, R * 0.44);
  const cardsPerTwig = isIpeAmarelo ? (lod === 0 ? 2 : 1) : lod === 0 ? 6 : lod === 1 ? 4 : 2;
  const nSec = isIpeAmarelo ? 5 : 4;
  const nTer = isIpeAmarelo ? 4 : 3;
  const pCurveSegs = lod === 0 ? 4 : lod === 1 ? 3 : 2;
  const sCurveSegs = lod === 0 ? 3 : 2;

  for (let p = 0; p < nPrimary; p++) {
    const phi = p * 2.399963 + variacao * 1.15 + (skelRng() - 0.5) * 0.24;
    const forkT = 0.25 + 0.75 * (p / Math.max(1, nPrimary - 1));
    const pOrigin = mix3(forkStart, forkTop, forkT);
    const horizSpread = R * (isIpe ? 0.86 : 0.68) * (0.86 + 0.18 * skelRng());
    const zRise = (H - pOrigin[2]) * (isIpeAmarelo ? 0.34 + 0.24 * skelRng() : isIpe ? 0.42 + 0.26 * skelRng() : 0.56 + 0.30 * skelRng());
    const pMidJitter = skelRng() - 0.5;
    // Sai aberto cedo para formar copa larga arredondada e sem feixe vertical fechado
    const pMid1: Vec3 = [
      pOrigin[0] + Math.cos(phi) * horizSpread * (isIpe ? 0.48 : 0.30),
      pOrigin[1] + Math.sin(phi) * horizSpread * (isIpe ? 0.48 : 0.30),
      pOrigin[2] + zRise * 0.28,
    ];
    const pMid2: Vec3 = [
      pOrigin[0] + Math.cos(phi + 0.16 * pMidJitter) * horizSpread * 0.76,
      pOrigin[1] + Math.sin(phi + 0.16 * pMidJitter) * horizSpread * 0.76,
      pOrigin[2] + zRise * 0.72,
    ];
    const pEnd: Vec3 = [
      pOrigin[0] + Math.cos(phi) * horizSpread,
      pOrigin[1] + Math.sin(phi) * horizSpread,
      Math.min(H * 0.82, pOrigin[2] + zRise),
    ];
    const pRad = trunkR * 0.44;
    // Curva de referência idêntica nos 3 LODs para que os pontos de âncora dos ramos secundários coincidam.
    const pCurveRef = sampleCurve([pOrigin, pMid1, pMid2, pEnd], [pRad, pRad * 0.76, pRad * 0.52, pRad * 0.28], 4);
    const pCurve = pCurveSegs === 4 ? pCurveRef : sampleCurve([pOrigin, pMid1, pMid2, pEnd], [pRad, pRad * 0.76, pRad * 0.52, pRad * 0.28], pCurveSegs);
    builder.addTaperedTube('casca', pCurve.pts, pCurve.rads, branchRadial, 1.5, 0.5);

    for (let s = 0; s < nSec; s++) {
      const sSpanT = (isIpeAmarelo ? 0.14 : 0.30) + (isIpeAmarelo ? 0.86 : 0.70) * (s / Math.max(1, nSec - 1));
      const anchorIdx = Math.min(pCurveRef.pts.length - 1, Math.floor(sSpanT * (pCurveRef.pts.length - 1)));
      const anchor = pCurveRef.pts[anchorIdx]!;
      const sAngle = phi + (s - (nSec - 1) * 0.5) * 0.85 + (skelRng() - 0.5) * 0.32;
      const sLen = R * (0.36 + 0.22 * skelRng());
      const sUp = (H - anchor[2]) * (0.32 + 0.42 * skelRng());
      const sMid: Vec3 = [
        anchor[0] + Math.cos(sAngle) * sLen * 0.52,
        anchor[1] + Math.sin(sAngle) * sLen * 0.52,
        Math.min(H * 0.94, anchor[2] + sUp * 0.62),
      ];
      const sEnd: Vec3 = [
        anchor[0] + Math.cos(sAngle) * sLen,
        anchor[1] + Math.sin(sAngle) * sLen,
        Math.min(H * 0.96, anchor[2] + sUp),
      ];
      const sRadBase = pRad * (0.48 - 0.14 * sSpanT);
      const sCurve = sampleCurve([anchor, sMid, sEnd], [sRadBase, sRadBase * 0.62, sRadBase * 0.28], sCurveSegs);
      builder.addTaperedTube('casca', sCurve.pts, sCurve.rads, Math.max(3, branchRadial - 1), 1.0, 0.6);

      const sRng = nodeRng(1000 + p * 100 + s * 17);
      if (isIpeAmarelo) {
        if (blossomProb > 0.15) {
          addTrumpetFlowerCacho(builder, sMid, sub3(sMid, anchor), crownCenter, lod === 0 ? 10 : lod === 1 ? 8 : 5, 0.16, flowerDetail, sRng);
          addTrumpetFlowerCacho(builder, sEnd, sub3(sEnd, sMid), crownCenter, lod === 0 ? 12 : lod === 1 ? 9 : 6, 0.19, flowerDetail, sRng);
        }
        if (lod <= 1 && (blossomProb < 0.7 || sRng() < 0.24)) {
          addSprayCluster(builder, 'folha', sMid, sub3(sMid, anchor), crownCenter, cardBaseLen * 0.65, cardBaseLen * 0.56, 2, sRng, 0.55, cardBaseLen * 0.20, true);
        }
      } else {
        addSprayCluster(
          builder,
          'folha',
          sMid,
          sub3(sMid, anchor),
          crownCenter,
          cardBaseLen * 1.05,
          cardBaseLen * 0.88,
          lod === 0 ? 5 : lod === 1 ? 3 : 2,
          sRng,
          0.55,
          cardBaseLen * 0.34,
          useQuadAtlas,
        );
      }

      for (let t = 0; t < nTer; t++) {
        const tAngle = sAngle + (t - (nTer - 1) * 0.5) * 0.80 + (skelRng() - 0.5) * 0.36;
        const tLen = R * (0.18 + 0.15 * skelRng());
        const tUpFrac = 0.20 + 0.36 * skelRng();
        const tStart = mix3(anchor, sEnd, 0.32 + 0.68 * (t / Math.max(1, nTer - 1)));
        const tMid: Vec3 = [
          tStart[0] + Math.cos(tAngle) * tLen * 0.5,
          tStart[1] + Math.sin(tAngle) * tLen * 0.5,
          Math.min(H * 0.97, tStart[2] + tLen * 0.28),
        ];
        const tTip: Vec3 = [
          tStart[0] + Math.cos(tAngle) * tLen,
          tStart[1] + Math.sin(tAngle) * tLen,
          Math.min(H * 0.98, tStart[2] + tLen * tUpFrac),
        ];
        if (lod === 0) {
          builder.addTaperedTube('casca', [tStart, tMid, tTip], [sRadBase * 0.38, sRadBase * 0.22, sRadBase * 0.10], 3, 1.0, 0.8);
        }
        const tRng = nodeRng(5000 + p * 300 + s * 40 + t * 7);
        if (isIpeAmarelo) {
          // Ipê-amarelo floresce quase sem folhas: poucos brotos verdes nos ramos internos + cachos densos nos mesmos pontos nos 3 LODs
          if (tRng() < (lod === 2 ? 0.12 : 0.22)) {
            addSprayCluster(builder, 'folha', tStart, sub3(tTip, tStart), crownCenter, cardBaseLen * 0.68, cardBaseLen * 0.58, cardsPerTwig, tRng, 0.60, cardBaseLen * 0.20, true);
          }
          if (blossomProb > 0) {
            addTrumpetFlowerCacho(builder, tTip, sub3(tTip, tStart), crownCenter, lod === 0 ? 12 : lod === 1 ? 9 : 6, 0.18, flowerDetail, tRng);
            addTrumpetFlowerCacho(builder, tMid, sub3(tTip, tStart), crownCenter, lod === 0 ? 10 : lod === 1 ? 8 : 5, 0.16, flowerDetail, tRng);
            const bSideYaw = tAngle + (t % 2 === 0 ? 0.85 : -0.85);
            const bTip: Vec3 = [
              tMid[0] + Math.cos(bSideYaw) * 0.34,
              tMid[1] + Math.sin(bSideYaw) * 0.34,
              Math.min(H * 0.98, tMid[2] + 0.18),
            ];
            if (lod === 0) {
              builder.addTaperedTube('casca', [tMid, bTip], [sRadBase * 0.18, sRadBase * 0.08], 3, 1.0, 0.9);
            }
            addTrumpetFlowerCacho(builder, bTip, sub3(bTip, tMid), crownCenter, lod === 0 ? 9 : lod === 1 ? 7 : 5, 0.16, flowerDetail, tRng);
          }
        } else {
          // Folhagem verde estrutural densa no ramo terminal
          addSprayCluster(
            builder,
            'folha',
            mix3(tStart, tTip, 0.65),
            sub3(tTip, tStart),
            crownCenter,
            cardBaseLen,
            cardBaseLen * 0.84,
            cardsPerTwig,
            tRng,
            0.62,
            cardBaseLen * 0.30,
            useQuadAtlas,
          );
          // Pompons terminais concentrados de flores agrupadas nas pontas externas dos galhos
          const isOuterTip = s >= 1 && t >= nTer - 2;
          if (blossomProb > 0 && (isOuterTip ? tRng() < blossomProb * 1.15 : tRng() < blossomProb * 0.55)) {
            addSprayCluster(
              builder,
              'flor',
              tTip,
              sub3(tTip, tStart),
              crownCenter,
              cardBaseLen * 0.86,
              cardBaseLen * 0.78,
              lod === 0 ? 7 : lod === 1 ? 5 : 3,
              tRng,
              0.70,
              cardBaseLen * 0.16,
              false,
            );
          }
        }
      }
    }
  }
  // Líder central ascendente + galhos superiores fechando toda a cúpula arredondada sem depressão em V
  const leaderMid: Vec3 = [forkTop[0] + leanX * 0.15, forkTop[1] + leanY * 0.15, H * 0.58];
  const leaderTop: Vec3 = [forkTop[0] + leanX * 0.25, forkTop[1] + leanY * 0.25, H * 0.78];
  const leaderCurve = sampleCurve([forkTop, leaderMid, leaderTop], [trunkR * 0.44, trunkR * 0.30, trunkR * 0.18], lod === 0 ? 3 : 2);
  builder.addTaperedTube('casca', leaderCurve.pts, leaderCurve.rads, branchRadial, 1.2, 0.5);
  const leaderRng = nodeRng(9000);
  if (isIpeAmarelo) {
    if (blossomProb > 0.15) {
      addTrumpetFlowerCacho(builder, leaderTop, [0, 0, 1], crownCenter, lod === 0 ? 12 : lod === 1 ? 9 : 6, 0.22, flowerDetail, leaderRng);
    }
    if (lod === 0) {
      addSprayCluster(builder, 'folha', leaderMid, [0, 0, 1], crownCenter, cardBaseLen * 0.75, cardBaseLen * 0.65, 2, leaderRng, 0.58, cardBaseLen * 0.25, true);
    }
  } else {
    addSprayCluster(builder, 'folha', leaderMid, [0, 0, 1], crownCenter, cardBaseLen * 1.10, cardBaseLen * 0.92, cardsPerTwig, leaderRng, 0.60, cardBaseLen * 0.38, useQuadAtlas);
    addSprayCluster(builder, 'folha', leaderTop, [0, 0, 1], crownCenter, cardBaseLen * 1.12, cardBaseLen * 0.94, cardsPerTwig + 1, leaderRng, 0.65, cardBaseLen * 0.40, useQuadAtlas);
  }

  const nApex = isIpeAmarelo ? 12 : 6;
  for (let a = 0; a < nApex; a++) {
    const aPhi = a * 2.399963 + variacao + 0.5;
    const aReach = R * (a === 0 ? 0.10 : 0.22 + 0.52 * (a / nApex));
    const aZFrac = a === 0 ? 0.99 : 0.88 + 0.10 * skelRng();
    const apexMid: Vec3 = [leaderTop[0] + Math.cos(aPhi) * aReach * 0.48, leaderTop[1] + Math.sin(aPhi) * aReach * 0.48, H * 0.84];
    const apexTop: Vec3 = [leaderTop[0] + Math.cos(aPhi) * aReach, leaderTop[1] + Math.sin(aPhi) * aReach, H * aZFrac];
    const apexCurve = sampleCurve([leaderMid, apexMid, apexTop], [trunkR * 0.26, trunkR * 0.16, trunkR * 0.08], lod === 0 ? 3 : 2);
    builder.addTaperedTube('casca', apexCurve.pts, apexCurve.rads, Math.max(3, branchRadial - 1), 1.0, 0.6);
    const aRng = nodeRng(12000 + a * 31);
    if (isIpeAmarelo && blossomProb > 0.15) {
      addTrumpetFlowerCacho(builder, apexMid, [Math.cos(aPhi), Math.sin(aPhi), 0.7], crownCenter, lod === 0 ? 11 : lod === 1 ? 8 : 5, 0.18, flowerDetail, aRng);
      addTrumpetFlowerCacho(builder, apexTop, [0, 0, 1], crownCenter, lod === 0 ? 12 : lod === 1 ? 9 : 6, 0.20, flowerDetail, aRng);
      const subTip: Vec3 = [apexTop[0] + Math.cos(aPhi + 0.7) * 0.36, apexTop[1] + Math.sin(aPhi + 0.7) * 0.36, Math.min(H * 0.99, apexTop[2] - 0.10)];
      if (lod === 0) {
        builder.addTaperedTube('casca', [apexMid, subTip], [trunkR * 0.12, trunkR * 0.05], 3, 1.0, 0.9);
      }
      addTrumpetFlowerCacho(builder, subTip, sub3(subTip, apexMid), crownCenter, lod === 0 ? 10 : lod === 1 ? 8 : 5, 0.18, flowerDetail, aRng);
    } else {
      addSprayCluster(builder, 'folha', apexMid, [Math.cos(aPhi), Math.sin(aPhi), 0.7], crownCenter, cardBaseLen * 1.12, cardBaseLen * 0.92, cardsPerTwig, aRng, 0.65, cardBaseLen * 0.38, useQuadAtlas);
      addSprayCluster(builder, 'folha', apexTop, [0, 0, 1], crownCenter, cardBaseLen * 1.08, cardBaseLen * 0.90, cardsPerTwig, aRng, 0.68, cardBaseLen * 0.34, useQuadAtlas);
      if (blossomProb > 0.15) {
        addSprayCluster(builder, 'flor', add3(apexTop, [0, 0, 0.10]), [Math.cos(aPhi) * 0.3, Math.sin(aPhi) * 0.3, 1], crownCenter, cardBaseLen * 0.90, cardBaseLen * 0.82, lod === 0 ? 7 : lod === 1 ? 4 : 2, aRng, 0.72, cardBaseLen * 0.18, false);
      }
    }
  }

  // Ipê-amarelo: ramos baixos-médios fechando a saia da cúpula dourada sem vão em V
  if (isIpeAmarelo && blossomProb > 0.15) {
    const nSkirt = 7;
    for (let k = 0; k < nSkirt; k++) {
      const kAng = (k / nSkirt) * Math.PI * 2 + variacao * 0.4 + 0.35;
      const skStart = mix3(forkTop, leaderMid, 0.45);
      const skEndZ = 0.43 + 0.08 * skelRng();
      const skMid: Vec3 = [skStart[0] + Math.cos(kAng) * R * 0.44, skStart[1] + Math.sin(kAng) * R * 0.44, H * 0.47];
      const skEnd: Vec3 = [skStart[0] + Math.cos(kAng) * R * 0.76, skStart[1] + Math.sin(kAng) * R * 0.76, H * skEndZ];
      builder.addTaperedTube('casca', [skStart, skMid, skEnd], [trunkR * 0.24, trunkR * 0.15, trunkR * 0.07], Math.max(3, branchRadial - 1), 1.0, 0.7);
      const kRng = nodeRng(15000 + k * 29);
      addTrumpetFlowerCacho(builder, skMid, sub3(skMid, skStart), crownCenter, lod === 0 ? 10 : lod === 1 ? 8 : 5, 0.18, flowerDetail, kRng);
      addTrumpetFlowerCacho(builder, skEnd, sub3(skEnd, skMid), crownCenter, lod === 0 ? 12 : lod === 1 ? 9 : 6, 0.20, flowerDetail, kRng);
    }
  }

  return builder.build();
}

