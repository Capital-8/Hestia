import type { EspecieVegetacao } from './catalogo.ts';
import { ConstrutorMalha } from './construtorMalha.ts';
import { addSprayCluster } from './geradorArvore.ts';
import {
  add3,
  hashSeed,
  mix3,
  mulberry32,
  sampleCurve,
  sub3,
  type GeometriaMalhaVegetacao,
  type Vec3,
} from './geradorBase.ts';

export function buildPalmeiraLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
): GeometriaMalhaVegetacao {
  const skelRng = mulberry32(hashSeed(sp.id, variacao, 0));
  const nodeRng = (key: number) => mulberry32(hashSeed(sp.id, variacao, key));
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const radialSeg = lod === 0 ? 14 : lod === 1 ? 8 : 5;
  const segsPerFrond = lod === 0 ? 9 : lod === 1 ? 6 : 3;

  if (sp.id === 'areca_bambu') {
    const nCanes = 6;
    for (let c = 0; c < nCanes; c++) {
      const ang = (c / nCanes) * Math.PI * 2 + variacao * 0.8 + (skelRng() - 0.5) * 0.35;
      const dist0 = c === 0 ? 0.0 : 0.06 + skelRng() * 0.10;
      const ch = H * (c === 0 ? 0.96 : 0.52 + 0.44 * skelRng());
      const spread = R * 0.24 * (0.3 + 0.7 * (ch / H));
      const p0: Vec3 = [Math.cos(ang) * dist0, Math.sin(ang) * dist0, 0];
      const p1: Vec3 = [p0[0] + Math.cos(ang) * spread * 0.45, p0[1] + Math.sin(ang) * spread * 0.45, ch * 0.52];
      const p2: Vec3 = [p0[0] + Math.cos(ang) * spread, p0[1] + Math.sin(ang) * spread, ch * 0.84];
      const rStem = sp.troncoDiametroM * 0.5 * (0.7 + 0.35 * (ch / H));
      const cCurve = sampleCurve([p0, p1, p2], [rStem * 1.1, rStem * 0.85, rStem * 0.55], lod === 2 ? 2 : 3);
      builder.addTaperedTube('casca', cCurve.pts, cCurve.rads, Math.max(4, radialSeg - 6), 1.0, 1.2);
      const cRng = nodeRng(200 + c);
      const nF = 5;
      for (let f = 0; f < nF; f++) {
        const yaw = ang + (f / nF) * Math.PI * 2 + (cRng() - 0.5) * 0.4;
        const tier = f % 3;
        const pitch = tier === 0 ? 0.88 : tier === 1 ? 0.52 : 0.25;
        const flen = R * (0.70 + 0.28 * cRng());
        builder.addArchedPalmFrond('folha', p2, yaw, pitch, flen, flen * 0.40, 0.48, segsPerFrond, (cRng() - 0.5) * 0.35);
      }
    }
    return builder.build();
  }

  // Palmeira de tronco único: todos os LODs (0, 1, 2) usam exatamente a mesma geometria de tronco/palmito (seg=16, anéis=14) para zero tronco preto a 40 m no BVH (LOD1)
  const isImperial = sp.id === 'palmeira_imperial';
  const hasCapitel = Boolean(sp.texturaCapitel);
  const trunkTopZ = isImperial ? H * 0.70 : hasCapitel ? H * 0.72 : H * 0.82;
  const bendX = (skelRng() - 0.5) * (sp.id === 'jeriva' ? H * 0.08 : H * 0.022);
  const bendY = (skelRng() - 0.5) * (sp.id === 'jeriva' ? H * 0.08 : H * 0.022);
  const trunkR = sp.troncoDiametroM * 0.5 * Math.pow(H / sp.alturaPadraoM, 0.78);
  const palmRadialSeg = 16;

  const nRings = 14;
  const pts: Vec3[] = [];
  const rads: number[] = [];
  for (let i = 0; i <= nRings; i++) {
    const t = i / nRings;
    pts.push([bendX * Math.sin(t * Math.PI * 0.65), bendY * Math.sin(t * Math.PI * 0.65), trunkTopZ * t]);
    const entasis = isImperial ? Math.sin(t * Math.PI) * 0.08 : 0;
    const baseBulb = Math.pow(Math.max(0, 1 - t * 4.5), 2) * (isImperial ? 0.48 : 0.28);
    rads.push(trunkR * (1 + baseBulb + entasis - 0.32 * t));
  }
  builder.addTaperedTube('casca', pts, rads, palmRadialSeg, 2.0, 0.45, 0.0);

  let crownOrigin: Vec3 = pts[pts.length - 1]!;
  if (hasCapitel) {
    // Palmito verde-liso bem visível (1,9-2,15 m na adulta de 18,5 m) entre o topo do tronco e a copa
    const capH = isImperial ? Math.max(1.80, Math.min(2.25, H * 0.115)) : Math.max(1.55, Math.min(2.10, H * 0.105));
    const capMid: Vec3 = [crownOrigin[0] + bendX * 0.04, crownOrigin[1] + bendY * 0.04, trunkTopZ + capH * 0.48];
    const capTop: Vec3 = [crownOrigin[0] + bendX * 0.08, crownOrigin[1] + bendY * 0.08, trunkTopZ + capH];
    const trunkTopR = rads[rads.length - 1]!;
    const capCurve = sampleCurve([crownOrigin, capMid, capTop], [trunkTopR * 0.98, trunkTopR * 1.10, trunkTopR * 0.86], 4);
    builder.addTaperedTube('capitel', capCurve.pts, capCurve.rads, palmRadialSeg, 1.0, 0.9);
    crownOrigin = capTop;
  }

  const totalFronds = isImperial ? 20 : 18;
  const frondLen = R * 1.06;
  const frondWid = frondLen * (isImperial ? 0.33 : 0.34);
  const stations = lod === 0 ? 13 : lod === 1 ? 9 : 5;

  for (let f = 0; f < totalFronds; f++) {
    const fRng = nodeRng(500 + f);
    const tier = f / totalFronds;
    const yaw = f * 2.399963 + variacao * 1.3 + (skelRng() - 0.5) * 0.14;
    if (isImperial) {
      // Copa larga (8,5-10 m): mesmas 20 frondes nos 3 LODs variando apenas resolução de ráquis e folíolos
      const isLower = tier < 0.34;
      const isMid = tier >= 0.34 && tier < 0.72;
      const isCenter = f === totalFronds - 1;
      const riseM = isCenter ? 3.45 : isLower ? 1.25 + skelRng() * 0.30 : isMid ? 2.15 + skelRng() * 0.40 : 3.05 + skelRng() * 0.40;
      const dropM = isCenter ? 0.45 : isLower ? 1.95 + skelRng() * 0.30 : isMid ? 1.50 + skelRng() * 0.30 : 0.95 + skelRng() * 0.25;
      const zOff = 0.08 + tier * 0.24;
      const fOrigin: Vec3 = [crownOrigin[0], crownOrigin[1], crownOrigin[2] + zOff];
      const fLenEff = frondLen * (isCenter ? 0.62 : isLower ? 0.98 + 0.10 * skelRng() : isMid ? 0.94 + 0.10 * skelRng() : 0.74 + 0.12 * skelRng());
      const fTwist = (skelRng() - 0.5) * 0.30;
      builder.addPlumosePalmFrond(
        'capitel',
        'folha',
        fOrigin,
        yaw,
        riseM,
        fLenEff,
        frondWid * (lod === 2 ? 1.35 : 1.0),
        dropM,
        lod === 0 ? 10 : lod === 1 ? 6 : 3,
        stations,
        fTwist,
        fRng,
      );
    } else {
      const pitch = tier < 0.24 ? -0.02 + skelRng() * 0.18 : tier < 0.64 ? 0.40 + skelRng() * 0.24 : tier < 0.90 ? 0.84 + skelRng() * 0.22 : 1.22 + skelRng() * 0.14;
      const archDrop = tier < 0.24 ? 0.72 : tier < 0.64 ? 0.52 : tier < 0.90 ? 0.36 : 0.22;
      const zOff = (tier - 0.10) * (hasCapitel ? 0.24 : 0.12);
      const fOrigin: Vec3 = [crownOrigin[0], crownOrigin[1], crownOrigin[2] + zOff];
      const fLenEff = frondLen * (tier < 0.82 ? 0.92 + 0.16 * skelRng() : 0.70 + 0.16 * skelRng());
      const fTwist = (skelRng() - 0.5) * 0.42;
      builder.addArchedPalmFrond('folha', fOrigin, yaw, pitch, fLenEff, frondWid, archDrop, segsPerFrond, fTwist);
    }
  }
  return builder.build();
}

export function buildArbustoLod(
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
  const crownCenter: Vec3 = [0, 0, H * 0.48];

  if (sp.id === 'dracena') {
    const canes = 3;
    for (let c = 0; c < canes; c++) {
      const yaw0 = (c / canes) * Math.PI * 2 + variacao * 0.9;
      const ch = H * (c === 0 ? 0.94 : 0.54 + 0.26 * skelRng());
      const spread = c === 0 ? 0.04 : R * 0.30;
      const p0: Vec3 = [Math.cos(yaw0) * 0.03, Math.sin(yaw0) * 0.03, 0];
      const p1: Vec3 = [Math.cos(yaw0) * spread * 0.6, Math.sin(yaw0) * spread * 0.6, ch * 0.42];
      const p2: Vec3 = [Math.cos(yaw0) * spread, Math.sin(yaw0) * spread, ch * 0.72];
      const cCurve = sampleCurve([p0, p1, p2], [0.038, 0.030, 0.022], lod === 0 ? 3 : 2);
      builder.addTaperedTube('casca', cCurve.pts, cCurve.rads, lod === 0 ? 6 : 4, 1.0, 0.8);
      const cRng = nodeRng(300 + c);
      const blades = lod === 0 ? 24 : lod === 1 ? 15 : 9;
      for (let b = 0; b < blades; b++) {
        const tier = b / blades;
        const yaw = b * 2.399963 + c;
        const pitch = 0.18 + tier * 0.88;
        const bLen = R * (0.68 + 0.26 * cRng());
        builder.addCuppedLeafCard(
          'folha',
          add3(p2, [0, 0, tier * 0.16]),
          [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)],
          [-Math.sin(yaw), Math.cos(yaw), 0],
          bLen,
          0.115 * (lod === 2 ? 1.25 : 1.0),
          0.32,
          0.35 * (1 - tier),
          p2,
          0.25,
        );
      }
    }
    return builder.build();
  }

  // Arbustos ramificados (mesmos caules e raminhos nos 3 LODs para manter silhueta e volume)
  const isClusia = sp.id === 'clusia';
  const useQuadAtlas = isClusia;
  const nStems = isClusia ? 7 : 6;
  const stemR = sp.troncoDiametroM * 0.48;
  const cardsPerTip = lod === 0 ? (isClusia ? 7 : 5) : lod === 1 ? 5 : 3;
  const cardLen = lod === 0 ? Math.min(0.45, R * 0.50) : lod === 1 ? Math.min(0.50, R * 0.56) : Math.min(0.55, R * 0.60);
  const blossomProb = sp.texturaFlor ? Math.max(0, Math.min(1, sp.razaoFlores * floracao)) : 0;

  if (isClusia) {
    // Base curta enraizada abrindo diretamente em vários caules lenhosos sinuosos sem haste comprida nua
    builder.addTaperedTube('casca', [[0, 0, 0], [0, 0, H * 0.05]], [stemR * 1.45, stemR * 1.15], 6, 1.0, 0.6);
    // Núcleo interno denso contínuo cobrindo toda a faixa média (0.20 H .. 0.86 H) sem faixa vazia no meio
    const coreN = lod === 0 ? 15 : lod === 1 ? 10 : 7;
    for (let i = 0; i < coreN; i++) {
      const f = i / Math.max(1, coreN - 1);
      const cAng = i * 2.399963 + variacao;
      const cRad = R * (0.12 + 0.34 * ((i % 3) / 2));
      const cZ = H * (0.20 + 0.66 * f);
      addSprayCluster(
        builder,
        'folha',
        [Math.cos(cAng) * cRad, Math.sin(cAng) * cRad, cZ],
        [Math.cos(cAng), Math.sin(cAng), 0.30],
        crownCenter,
        cardLen * 1.04,
        cardLen * 0.92,
        lod === 0 ? 4 : 3,
        nodeRng(1000 + i),
        0.58,
        cardLen * 0.24,
        true,
      );
    }
  }

  for (let s = 0; s < nStems; s++) {
    const yaw = (s / nStems) * Math.PI * 2 + variacao * 0.7 + (skelRng() - 0.5) * 0.32;
    const radOut = R * (s === 0 ? 0.16 : isClusia ? 0.64 + 0.22 * skelRng() : 0.52 + 0.28 * skelRng());
    const tipZ = H * (0.56 + 0.38 * (s === 0 ? 1 : skelRng()));
    const base: Vec3 = isClusia
      ? [Math.cos(yaw) * 0.04, Math.sin(yaw) * 0.04, H * 0.03]
      : [Math.cos(yaw) * 0.05, Math.sin(yaw) * 0.05, 0];
    const crookYaw = yaw + (s % 2 === 0 ? 0.38 : -0.38);
    const mid: Vec3 = [
      Math.cos(crookYaw) * radOut * (isClusia ? 0.72 : 0.64),
      Math.sin(crookYaw) * radOut * (isClusia ? 0.72 : 0.64),
      tipZ * (isClusia ? 0.44 : 0.38),
    ];
    const tip: Vec3 = [Math.cos(yaw) * radOut, Math.sin(yaw) * radOut, tipZ];
    const stCurve = sampleCurve([base, mid, tip], [stemR, stemR * 0.62, stemR * 0.28], 3);
    builder.addTaperedTube('casca', stCurve.pts, stCurve.rads, lod === 2 ? 4 : 6, 1.0, 0.8);

    // Folhagem contínua ao longo de todo o caule lenhoso (base, meio e alto sem faixa vazia)
    const fracs = isClusia ? [0.16, 0.34, 0.52, 0.70, 0.88] : lod <= 1 ? [0.32, 0.58] : [0.50];
    for (let fi = 0; fi < fracs.length; fi++) {
      const ft = fracs[fi]!;
      const idxF = ft * (stCurve.pts.length - 1);
      const i0 = Math.min(stCurve.pts.length - 2, Math.floor(idxF));
      const pUse = mix3(stCurve.pts[i0]!, stCurve.pts[i0 + 1]!, idxF - i0);
      addSprayCluster(
        builder,
        'folha',
        pUse,
        [Math.cos(yaw), Math.sin(yaw), 0.34],
        crownCenter,
        cardLen * 0.96,
        cardLen * 0.88,
        lod === 0 ? 4 : lod === 1 ? 3 : 2,
        nodeRng(2000 + s * 20 + fi),
        0.58,
        cardLen * 0.24,
        useQuadAtlas,
      );
    }

    const nTwigs = 4;
    for (let k = 0; k < nTwigs; k++) {
      const kAng = yaw + (k - (nTwigs - 1) * 0.5) * 0.72 + (skelRng() - 0.5) * 0.35;
      const kR = R * (0.22 + 0.16 * skelRng());
      const kUp = 0.14 + 0.22 * skelRng();
      const twigOrigin = mix3(mid, tip, 0.18 + 0.82 * (k / Math.max(1, nTwigs - 1)));
      const twigTip: Vec3 = [
        twigOrigin[0] + Math.cos(kAng) * kR,
        twigOrigin[1] + Math.sin(kAng) * kR,
        Math.min(H * 0.98, twigOrigin[2] + H * kUp),
      ];
      if (lod === 0 && isClusia) {
        builder.addTaperedTube('casca', [twigOrigin, twigTip], [stemR * 0.32, stemR * 0.14], 3, 1.0, 0.9);
      }
      const kRng = nodeRng(4000 + s * 31 + k * 7);
      const useFl = blossomProb > 0 && kRng() < blossomProb;
      addSprayCluster(builder, 'folha', twigTip, sub3(twigTip, twigOrigin), crownCenter, cardLen, cardLen * 0.90, cardsPerTip, kRng, 0.62, cardLen * 0.28, useQuadAtlas);
      if (useFl) {
        addSprayCluster(builder, 'flor', add3(twigTip, [0, 0, cardLen * 0.10]), sub3(twigTip, twigOrigin), crownCenter, cardLen * 0.92, cardLen * 0.84, lod === 0 ? 4 : 2, kRng, 0.62, cardLen * 0.18, false);
      }
    }
  }
  if (isClusia) {
    // Coroa superior fechada para leitura compacta e orgânica em todos os ângulos e LODs
    addSprayCluster(builder, 'folha', [0, 0, H * 0.82], [0, 0, 1], crownCenter, cardLen * 1.08, cardLen * 0.94, lod === 0 ? 10 : lod === 1 ? 6 : 4, nodeRng(8000), 0.68, R * 0.42, true);
  }
  return builder.build();
}

