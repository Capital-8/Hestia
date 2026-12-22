import { fatoresDeIdade, obterEspecieVegetacao, type EspecieVegetacao, type IdadeVegetacao } from './catalogo.ts';
import { buildNovaLod, ehEspecieNova } from './geradorNovas.ts';
import { buildArvoreLod } from './geradorArvore.ts';
import { buildArbustoLod, buildPalmeiraLod } from './geradorOutros.ts';
import { buildForracaoLod, buildVasoLod } from './geradorRasteiras.ts';
import type { GeometriaMalhaVegetacao, MalhaVegetacaoCompleta, OpcoesGeracaoVegetacao } from './geradorBase.ts';

export type {
  GeometriaMalhaVegetacao,
  GrupoMalhaVegetacao,
  MalhaVegetacaoCompleta,
  OpcoesGeracaoVegetacao,
  SlotVegetacao,
  UvRect,
} from './geradorBase.ts';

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
