import type { EspecieVegetacao } from './catalogoTipos.ts';
import { hashSeed, mulberry32, type GeometriaMalhaVegetacao } from './geradorBase.ts';
import { ConstrutorNovas, type Lod } from './geradorNovasBase.ts';
import { construirCopa, type PerfilCopa } from './geradorNovasCopa.ts';
import { construirAraucariaModelo, construirCarvalhoModelo } from './geradorModelo.ts';
import { construirModelo, type PerfilModelo } from './geradorModeloMedio.ts';
import {
  construirChorao,
  construirCipreste,
  construirCoqueiro,
  construirJasmimManga,
  construirPinheiro,
} from './geradorNovasFormas.ts';

type RngDe = (chave: number) => () => number;
type Construcao = (b: ConstrutorNovas, H: number, D: number, raio: number, floracao: number, rngDe: RngDe) => void;

const copa =
  (p: PerfilCopa): Construcao =>
  (b, H, D, raio, floracao, rngDe) =>
    construirCopa(b, p, H, D, raio, floracao, rngDe);

const modelo =
  (p: PerfilModelo): Construcao =>
  (b, H, D, raio, floracao, rngDe) =>
    construirModelo(b, p, H, D, raio, floracao, rngDe);

const CONSTRUTORES: Readonly<Record<string, Construcao>> = {
  araucaria: (b, H, D, raio, _f, rngDe) => construirAraucariaModelo(b, H, D, raio, rngDe),
  pinheiro_conico: (b, H, D, raio, _f, rngDe) => construirPinheiro(b, H, D, raio, rngDe),
  cipreste_colunar: (b, H, D, raio, _f, rngDe) => construirCipreste(b, H, D, raio, rngDe),
  salgueiro_chorao: (b, H, D, raio, _f, rngDe) => construirChorao(b, H, D, raio, rngDe),
  jasmim_manga: construirJasmimManga,
  coqueiro: (b, H, D, raio, _f, rngDe) => construirCoqueiro(b, H, D, raio, rngDe),
  flamboyant: copa({
    envelope: 'guardasol', baseCopa: 0.46, garfo: 0.24, fustes: 1, torto: 0.14, primarios: 7, tufos: 92, raioTufo: 0.16, achatar: 0.42,
    cartoes: 24, comp: 0.78, larg: 0.68, elevacao: 0.05, variacaoElev: 0.5, raiz: 0.7,
    flor: { onde: 'topo', fracao: 0.62, cartoes: 14, comp: 0.62, larg: 0.62, elevacao: 0.15, fora: 1.05 },
  }),
  sibipiruna: copa({
    envelope: 'domo', baseCopa: 0.32, garfo: 0.25, fustes: 1, torto: 0.12, primarios: 7, tufos: 104, raioTufo: 0.19, achatar: 0.72,
    cartoes: 22, comp: 0.68, larg: 0.6, elevacao: 0.12, variacaoElev: 0.9,
    flor: { onde: 'topo', fracao: 0.45, cartoes: 7, comp: 0.55, larg: 0.45, elevacao: 1.3, fora: 1.08 },
  }),
  jacaranda_mimoso: copa({
    envelope: 'vaso', baseCopa: 0.38, garfo: 0.28, fustes: 1, torto: 0.2, primarios: 6, tufos: 78, raioTufo: 0.2, achatar: 0.66,
    cartoes: 20, comp: 0.72, larg: 0.6, elevacao: 0.1, variacaoElev: 0.8,
    flor: { onde: 'todo', fracao: 0.7, cartoes: 16, comp: 0.62, larg: 0.6, elevacao: 0.45, fora: 1.1 },
  }),
  carvalho: (b, H, D, raio, _f, rngDe) => construirCarvalhoModelo(b, H, D, raio, rngDe),
  eucalipto: copa({
    envelope: 'irregular', baseCopa: 0.46, garfo: 0.5, fustes: 1, torto: 0.14, primarios: 6, tufos: 62, raioTufo: 0.24, achatar: 1.2,
    cartoes: 30, comp: 0.66, larg: 0.54, elevacao: -1.15, variacaoElev: 0.6, raiz: 0.25,
  }),
  // espécies do primeiro grupo que ainda liam como bolas
  oiti: modelo({
    base: 0.3, garfo: 0.22, fustes: 1, torto: 0.3, pernadas: 5, massas: 34, massa: [0.2, 0.32], achata: 0.82, borda: 0.44, cume: 0.89,
    raminhos: 8600, tam: 0.46, largura: 0.95, elevacao: -0.1, grossura: 1.1,
  }),
  jabuticabeira: modelo({
    base: 0.24, garfo: 0.12, fustes: 5, torto: 0.35, pernadas: 2, massas: 32, massa: [0.17, 0.29], achata: 0.85, borda: 0.4, cume: 0.88,
    raminhos: 7200, tam: 0.3, largura: 0.95, elevacao: 0.05, grossura: 1.15,
    noTronco: { quantos: 110, raio: 0.03 },
  }),
  mangueira: modelo({
    base: 0.17, garfo: 0.15, fustes: 1, torto: 0.35, pernadas: 5, massas: 34, massa: [0.24, 0.34], achata: 0.82, borda: 0.34, cume: 0.88,
    raminhos: 6200, tam: 0.98, largura: 0.9, elevacao: -0.5,
    frutos: { quantos: 40, raio: 0.065, alongado: 1.4 },
  }),
  // um tronco curto, grosso e retorcido; copa irregular e arejada de folhas miúdas e prateadas
  oliveira: modelo({
    base: 0.34, garfo: 0.19, fustes: 1, torto: 0.75, pernadas: 4, massas: 22, massa: [0.22, 0.34], achata: 0.78, borda: 0.48, cume: 0.88,
    raminhos: 6400, tam: 0.38, largura: 0.85, elevacao: 0.05, grossura: 1.35,
  }),
  manaca_da_serra: modelo({
    base: 0.28, garfo: 0.16, fustes: 2, torto: 0.4, pernadas: 3, massas: 26, massa: [0.2, 0.32], achata: 0.82, borda: 0.44, cume: 0.9,
    raminhos: 4600, tam: 0.38, largura: 0.95, elevacao: -0.05, grossura: 1.25,
    flor: { cachos: 850, tam: 0.27, largura: 1, emPe: false, desde: -0.35 },
  }),
  // vários fustes lisos abrindo em vaso, com cachos cônicos em pé na ponta dos galhos
  reseda: modelo({
    base: 0.34, garfo: 0.18, fustes: 4, torto: 0.3, pernadas: 2, massas: 30, massa: [0.14, 0.26], achata: 0.78, borda: 0.46, cume: 0.85,
    raminhos: 4200, tam: 0.28, largura: 0.95, elevacao: 0.05, grossura: 1.2,
    flor: { cachos: 220, tam: 0.42, largura: 0.72, emPe: true, desde: 0.05 },
  }),
  pitangueira: copa({
    envelope: 'domo', baseCopa: 0.18, garfo: 0.14, fustes: 4, torto: 0.2, primarios: 8, tufos: 74, raioTufo: 0.2, achatar: 0.85,
    cartoes: 20, comp: 0.3, larg: 0.3, elevacao: 0.2, variacaoElev: 1.3,
    flor: { onde: 'todo', fracao: 0.62, cartoes: 6, comp: 0.36, larg: 0.36, elevacao: -0.4, fora: 1.12 },
  }),
  pau_brasil: copa({
    envelope: 'domo', baseCopa: 0.36, garfo: 0.3, fustes: 1, torto: 0.12, primarios: 6, tufos: 62, raioTufo: 0.2, achatar: 0.75,
    cartoes: 24, comp: 0.38, larg: 0.34, elevacao: 0.05, variacaoElev: 0.8,
    flor: { onde: 'topo', fracao: 0.4, cartoes: 6, comp: 0.3, larg: 0.3, elevacao: 0.9, fora: 1.08 },
  }),
  bordo_vermelho: copa({
    envelope: 'domo', baseCopa: 0.28, garfo: 0.24, fustes: 1, torto: 0.2, primarios: 7, tufos: 82, raioTufo: 0.19, achatar: 0.55,
    cartoes: 22, comp: 0.42, larg: 0.42, elevacao: -0.05, variacaoElev: 0.55,
  }),
};

export function ehEspecieNova(id: string): boolean {
  return id in CONSTRUTORES;
}

function construir(sp: EspecieVegetacao, H: number, D: number, variacao: number, lod: Lod, floracao: number): ConstrutorNovas {
  const b = new ConstrutorNovas(lod);
  const rngDe: RngDe = (chave) => mulberry32(hashSeed(sp.id, variacao, chave));
  const raio = sp.troncoDiametroM * 0.5 * Math.pow(H / sp.alturaPadraoM, 0.85);
  CONSTRUTORES[sp.id]!(b, H, D, raio, floracao, rngDe);
  return b;
}

/** Fatores que levam o desenho à altura e à copa pedidas, medidos no nível de perto. */
const FATORES = new Map<string, [number, number]>();

export function buildNovaLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: Lod,
  floracao: number,
): GeometriaMalhaVegetacao {
  const b = construir(sp, H, D, variacao, lod, floracao);
  const chave = `${sp.id}|${H}|${D}|${variacao}|${floracao}`;
  let f = FATORES.get(chave);
  if (!f) {
    const perto = (lod === 0 ? b : construir(sp, H, D, variacao, 0, floracao)).caixa();
    f = [D / Math.max(0.1, perto.largura), H / Math.max(0.1, perto.topo)];
    if (FATORES.size > 64) FATORES.clear();
    FATORES.set(chave, f);
  }
  b.ajustar(f[0], f[1]);
  return b.build();
}
