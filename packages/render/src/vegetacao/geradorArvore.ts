import type { EspecieVegetacao } from './catalogo.ts';
import { ConstrutorMalha } from './construtorMalha.ts';
import { construirCopa, type FormaDeCopa } from './copa.ts';
import { hashSeed, mulberry32, type GeometriaMalhaVegetacao } from './geradorBase.ts';

/** Forma própria de cada árvore. */
const FORMAS: Readonly<Record<string, FormaDeCopa>> = {
  // Ipês: fuste alto e limpo, copa larga e irregular, florida em bolas e quase sem folhas.
  ipe_amarelo: { troncos: 1, forquilha: 0.34, copa: [0.42, 0.66, 1.0], ramos: 7, ancoras: 132, gomos: 0.16, folhas: 7, tamFolha: 0.46, flores: 29, tamFlor: 0.21, florAcima: 0.2, folhasNaFlor: 0, raioGalho: 0.022, raiz: 0.3 },
  ipe_roxo: { troncos: 1, forquilha: 0.36, copa: [0.42, 0.68, 1.0], ramos: 6, ancoras: 115, gomos: 0.2, folhas: 16, tamFolha: 0.5, flores: 11, tamFlor: 0.38, florAcima: 0.2, folhasNaFlor: 3, raioGalho: 0.022, raiz: 0.3 },
  // Jabuticabeira: vários troncos lisos desde o chão e copa fechada, miúda, que desce bastante.
  jabuticabeira: { troncos: 5, forquilha: 0.14, copa: [0.24, 0.57, 1.0], ramos: 5, ancoras: 105, gomos: 0.08, folhas: 28, tamFolha: 0.34, flores: 0, tamFlor: 0, florAcima: 0.2, folhasNaFlor: 0, raioGalho: 0.012, raiz: 0 },
  // Oiti: fuste curto e copa densa, arredondada e larga.
  oiti: { troncos: 1, forquilha: 0.27, copa: [0.29, 0.55, 1.0], ramos: 7, ancoras: 130, gomos: 0.06, folhas: 27, tamFolha: 0.52, flores: 0, tamFlor: 0, florAcima: 0.2, folhasNaFlor: 0, raioGalho: 0.02, raiz: 0.25 },
  // Quaresmeira: ramifica baixo, copa arredondada com as flores salpicadas por fora.
  quaresmeira: { troncos: 3, forquilha: 0.2, copa: [0.31, 0.62, 1.0], ramos: 3, ancoras: 110, gomos: 0.13, folhas: 27, tamFolha: 0.42, flores: 7, tamFlor: 0.33, florAcima: 0.2, folhasNaFlor: 16, raioGalho: 0.015, raiz: 0 },
};

export function buildArvoreLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  const builder = new ConstrutorMalha();
  const forma = FORMAS[sp.id] ?? FORMAS.oiti!;
  construirCopa(sp.id, forma, H, D, sp.troncoDiametroM, sp.alturaPadraoM, variacao, lod, floracao, sp.razaoFlores, builder);
  if (sp.id === 'jabuticabeira' && lod <= 1) {
    // Jabuticabas agarradas nos troncos, até a base da copa.
    const rng = mulberry32(hashSeed(sp.id, variacao, 900));
    const n = lod === 0 ? 90 : 36;
    const trunkR = sp.troncoDiametroM * 0.5;
    for (let f = 0; f < n; f++) {
      const z = H * (0.04 + rng() * 0.2);
      const k = Math.floor(rng() * forma.troncos);
      const az = (k / forma.troncos) * Math.PI * 2 + variacao * 1.3;
      const r = trunkR * 1.3 + (z / H) * D * 0.42;
      builder.addIcoSphereDot('fruto', [Math.cos(az) * r + (rng() - 0.5) * 0.08, Math.sin(az) * r + (rng() - 0.5) * 0.08, z], 0.034 * (lod === 0 ? 1 : 1.4));
    }
  }
  return builder.build();
}
