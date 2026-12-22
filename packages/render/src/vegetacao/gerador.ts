import { fatoresDeIdade, obterEspecieVegetacao, type EspecieVegetacao, type IdadeVegetacao } from './catalogo.ts';
import { ConstrutorMalha } from './construtorMalha.ts';
import { buildNovaLod, ehEspecieNova } from './geradorNovas.ts';
import { buildArvoreLod } from './geradorArvore.ts';
import { buildArbustoLod, buildPalmeiraLod } from './geradorOutros.ts';
import {
  hashSeed,
  mix3,
  mulberry32,
  type GeometriaMalhaVegetacao,
  type MalhaVegetacaoCompleta,
  type OpcoesGeracaoVegetacao,
  type Vec3,
} from './geradorBase.ts';

export type {
  GeometriaMalhaVegetacao,
  GrupoMalhaVegetacao,
  MalhaVegetacaoCompleta,
  OpcoesGeracaoVegetacao,
  SlotVegetacao,
  UvRect,
} from './geradorBase.ts';

function buildForracaoLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const crownCenter: Vec3 = [0, 0, -0.35];
  const count = lod === 0 ? 22 : lod === 1 ? 12 : 8;
  const cLen = Math.min(0.28, R * 0.72) * (lod === 0 ? 1 : lod === 1 ? 1.05 : 1.10);

  for (let i = 0; i < count; i++) {
    const rng = mulberry32(hashSeed(sp.id, variacao, 100 + i));
    const r = R * 0.78 * (count <= 8 ? (i % 2 === 0 ? 0.96 : 0.45) : Math.sqrt(count > 1 ? i / (count - 1) : 0));
    const th = count <= 8 ? (i / count) * Math.PI * 2 + variacao : i * 2.399963 + variacao;
    const base: Vec3 = [Math.cos(th) * r, Math.sin(th) * r, 0.01];
    const yaw = th + (rng() - 0.5) * (count <= 8 ? 0.25 : 0.9);
    const pitch = sp.id === 'barba_de_serpente' ? 0.52 + rng() * 0.45 : 0.18 + rng() * 0.28;
    builder.addCuppedLeafCard(
      'folha',
      base,
      [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)],
      [-Math.sin(yaw), Math.cos(yaw), 0],
      cLen * (0.85 + 0.3 * rng()),
      cLen * (sp.id === 'barba_de_serpente' ? 0.38 : 0.78),
      0.24,
      0.32,
      crownCenter,
      0.45,
    );
    if (sp.texturaFlor && floracao > 0 && (i === 0 || rng() < sp.razaoFlores * floracao)) {
      builder.addCuppedLeafCard(
        'flor',
        [base[0], base[1], H * (i === 0 ? 0.85 : 0.6 + 0.35 * rng())],
        [Math.cos(yaw + 1.0), Math.sin(yaw + 1.0), 0.75],
        [-Math.sin(yaw + 1.0), Math.cos(yaw + 1.0), 0],
        cLen * 0.45,
        cLen * 0.45,
        0.15,
        0.0,
        crownCenter,
        0.4,
      );
    }
  }
  return builder.build();
}

function buildVasoLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
): GeometriaMalhaVegetacao {
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const potH = Math.min(0.40, H * 0.32);
  const potR = Math.min(0.24, Math.max(0.14, R * 0.42));
  builder.addLathePot('vaso', 'solo', potR * 0.72, potR, potH, lod === 0 ? 18 : lod === 1 ? 12 : 8);

  const zStart = potH * 0.85;
  const leafSpanH = H - zStart;
  const nBlades = lod === 0 ? 18 : lod === 1 ? 11 : 6;

  if (sp.id === 'espada_de_sao_jorge') {
    for (let i = 0; i < nBlades; i++) {
      const rng = mulberry32(hashSeed(sp.id, variacao, 300 + i));
      const th = nBlades <= 6 ? (i / nBlades) * Math.PI * 2 + variacao : i * 2.399963 + variacao;
      const rad = potR * 0.58 * Math.sqrt(i / nBlades);
      const base: Vec3 = [Math.cos(th) * rad, Math.sin(th) * rad, zStart];
      const lean = 0.08 + rng() * 0.14;
      const bLen = leafSpanH * (0.68 + 0.36 * rng());
      builder.addCuppedLeafCard(
        'folha',
        base,
        [Math.cos(th) * lean, Math.sin(th) * lean, 1],
        [-Math.sin(th), Math.cos(th), 0],
        bLen,
        0.095,
        0.26,
        0.0,
        [0, 0, zStart],
        0.15,
      );
    }
    return builder.build();
  }

  if (sp.id === 'samambaia') {
    const segs = lod === 0 ? 6 : 4;
    for (let i = 0; i < nBlades; i++) {
      const rng = mulberry32(hashSeed(sp.id, variacao, 400 + i));
      const th = nBlades <= 6 ? (i / nBlades) * Math.PI * 2 + variacao : i * 2.399963 + variacao;
      const pitch = 0.18 + (nBlades > 1 ? i / (nBlades - 1) : 0) * 0.72;
      const fLen = R * (i === nBlades - 1 ? 0.96 : 0.78 + 0.25 * rng());
      builder.addArchedPalmFrond('folha', [Math.cos(th) * potR * 0.3, Math.sin(th) * potR * 0.3, zStart + 0.04], th, pitch, fLen, 0.22, 0.82, segs, (rng() - 0.5) * 0.35);
    }
    return builder.build();
  }

  // Costela-de-adão: hastes arqueadas e amplas folhas fenestradas voltadas para a luz
  const nMonstera = Math.min(nBlades, lod === 0 ? 12 : lod === 1 ? 8 : 6);
  for (let i = 0; i < nMonstera; i++) {
    const rng = mulberry32(hashSeed(sp.id, variacao, 500 + i));
    const th = nMonstera <= 6 ? (i / nMonstera) * Math.PI * 2 + variacao : i * 2.399963 + variacao;
    const base: Vec3 = [Math.cos(th) * potR * 0.25, Math.sin(th) * potR * 0.25, zStart];
    const hStem = leafSpanH * (i === 0 ? 0.88 : 0.45 + 0.45 * rng());
    const reach = R * (0.42 + 0.38 * rng());
    const tip: Vec3 = [Math.cos(th) * reach, Math.sin(th) * reach, zStart + hStem];
    builder.addTaperedTube('casca', [base, mix3(base, tip, 0.55), tip], [0.014, 0.011, 0.008], lod === 0 ? 5 : 3, 1.0, 1.0);
    const lLen = R * (0.46 + 0.22 * rng());
    builder.addCuppedLeafCard(
      'folha',
      tip,
      [Math.cos(th), Math.sin(th), -0.18 + rng() * 0.3],
      [-Math.sin(th), Math.cos(th), 0],
      lLen,
      lLen * 0.86,
      0.24,
      0.42,
      [0, 0, zStart],
      0.25,
    );
  }
  return builder.build();
}

function buildLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  if (ehEspecieNova(sp.id)) return buildNovaLod(sp, H, D, variacao, lod, floracao);
  switch (sp.grupo) {
    case 'arvores':
      return buildArvoreLod(sp, H, D, variacao, lod, floracao);
    case 'palmeiras':
      return buildPalmeiraLod(sp, H, D, variacao, lod);
    case 'arbustos':
      return buildArbustoLod(sp, H, D, variacao, lod, floracao);
    case 'forracoes':
      return buildForracaoLod(sp, H, D, variacao, lod, floracao);
    case 'vasos':
      return buildVasoLod(sp, H, D, variacao, lod);
  }
}

/** Memória curta das malhas geradas (a mesma espécie/LOD não é reconstruída a cada atualização da cena). */
const MALHAS = new Map<string, MalhaVegetacaoCompleta>();
const MALHAS_MAX = 48;

export function gerarMalhaVegetacao(opts: OpcoesGeracaoVegetacao): MalhaVegetacaoCompleta {
  const sp = obterEspecieVegetacao(opts.especieId);
  const idade: IdadeVegetacao = opts.idade ?? 'adulta';
  const f = fatoresDeIdade(idade);
  const alturaM = Math.max(sp.alturaMinM * 0.5, Math.min(sp.alturaMaxM * 1.4, opts.alturaM ?? sp.alturaPadraoM * f.scaleH));
  const diametroCopaM = Math.max(0.25, opts.diametroCopaM ?? sp.diametroCopaM * f.scaleCopa * (alturaM / (sp.alturaPadraoM * f.scaleH)));
  const variacao = Math.abs(Math.floor(opts.variacao ?? 0)) % 3;
  const floracao = opts.floracao ?? 1.0;
  const chave = `${sp.id}|${idade}|${alturaM}|${diametroCopaM}|${variacao}|${floracao}`;
  const guardada = MALHAS.get(chave);
  if (guardada) {
    // LRU simples: renova a posição da entrada usada.
    MALHAS.delete(chave);
    MALHAS.set(chave, guardada);
    return guardada;
  }
  const malha: MalhaVegetacaoCompleta = {
    especieId: sp.id,
    variacao,
    idade,
    alturaM,
    diametroCopaM,
    lod0: buildLod(sp, alturaM, diametroCopaM, variacao, 0, floracao),
    lod1: buildLod(sp, alturaM, diametroCopaM, variacao, 1, floracao),
    lod2: buildLod(sp, alturaM, diametroCopaM, variacao, 2, floracao),
  };
  MALHAS.set(chave, malha);
  if (MALHAS.size > MALHAS_MAX) {
    const primeira = MALHAS.keys().next().value;
    if (primeira !== undefined) MALHAS.delete(primeira);
  }
  return malha;
}
