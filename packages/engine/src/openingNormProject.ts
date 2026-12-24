import { categoryById, isOpening, normaDe, normalizarTexto, openingHeight, openingTypeById, usoDoAmbiente, type OpeningType, type Project, type Room, type UsoAmbiente, type ValidationIssue } from '@hestia/model';
import type { Lang } from './i18nMessages.ts';
import { openingNormIssues, PORTA_VAO_LIVRE_MIN_LARGURA_M, type PortaNormaInput } from './openingNormIssues.ts';
import { criarRotulos } from './rotuloPeca.ts';

/** Vidro classificado como seguro (laminado ou temperado); `undefined` quando o tipo não informa o vidro. */
const vidroSeguroDe = (t: OpeningType): boolean | undefined => (t.glassKind === undefined ? undefined : t.glassKind === 'laminated' || t.glassKind === 'tempered');

/** Porta com painel de vidro: folha de vidro (`glass`, `fullglass`). */
const comVidroDe = (t: OpeningType): boolean => t.leafStyle === 'glass' || t.leafStyle === 'fullglass';

type UsoDeclarado = 'residencial' | 'outro' | 'indefinido';

/**
 * Uso da edificação declarado: o projeto só o guarda no perfil de guarda-corpo escolhido (campo "Uso"). "Geral", o
 * padrão, não declara nada.
 */
function usoDeclarado(p: Project): UsoDeclarado {
  const { uso } = normaDe(p, null);
  if (uso === 'geral') return 'indefinido';
  return uso === 'residencial' ? 'residencial' : 'outro';
}

/** Junções de um nome de ambiente integrado ("Sala e Cozinha"). */
const PARTES_DO_NOME = /\s+(?:e|and|y|und|et|i)\s+|[/+,&]/i;

/** Usos do ambiente: o da categoria; sem categoria reconhecida, o de cada parte do nome. */
function usosDaSala(p: Project, sala: Room): UsoAmbiente[] {
  const categoria = categoryById(p, sala.categoryId)?.name;
  const inteiro = usoDoAmbiente(sala.name, sala.categoryId, categoria).uso;
  if (sala.categoryId) return [inteiro];
  return [inteiro, ...sala.name.split(PARTES_DO_NOME).map((parte) => usoDoAmbiente(parte, undefined).uso)];
}

/** Sem uso declarado, um quarto (ou suíte) e uma cozinha indicam uma moradia. */
function pareceMoradia(p: Project): boolean {
  const usos = new Set(Object.values(p.elements).flatMap((e) => (e.kind === 'room' ? usosDaSala(p, e) : [])));
  return usos.has('quarto') && usos.has('cozinha');
}

/** Nome que indica ambiente acessível: na dúvida sobre a rota, a porta segue com o mínimo geral. */
const NOME_ACESSIVEL = /\b(acessivel|accessible|adaptado|pcd|pne)\b/;

/** A porta liga um banheiro (categoria ou nome) e nenhum dos ambientes se declara acessível. */
function deBanheiroComum(p: Project, ambientes: readonly string[]): boolean {
  const salas = ambientes.flatMap((id) => {
    const sala = p.elements[id];
    return sala?.kind === 'room' ? [sala] : [];
  });
  if (salas.some((s) => NOME_ACESSIVEL.test(normalizarTexto(s.name)))) return false;
  return salas.some((s) => usoDoAmbiente(s.name, s.categoryId, categoryById(p, s.categoryId)?.name).uso === 'banho');
}

/**
 * Dados normativos de cada PORTA do projeto, resolvidos do modelo (docs/estudo-esquadrias/24, §3). Vão livre = o próprio vão do tipo, SEM
 * descontar o batente (cota superior: porta 0,90 x 2,10 não avisa; descontar o batente faria todo vão 2,10 avisar, e o catálogo usa o
 * vão como medida nominal. A faixa de verificações do diálogo, `openingChecks`, é mais rigorosa). Soleira vem de `threshold`. A rota acessível não existe
 * no modelo: fica indefinida, então o aviso de soleira não dispara até haver esse dado. Vidro: sem `glassKind` não há aviso.
 */
export function portasParaNorma(p: Project): PortaNormaInput[] {
  const out: PortaNormaInput[] = [];
  const rotulos = criarRotulos(p);
  const uso = usoDeclarado(p);
  const residencial = uso === 'residencial' || (uso === 'indefinido' && pareceMoradia(p));
  for (const o of Object.values(p.elements)) {
    if (!isOpening(o)) continue;
    const t = openingTypeById(p, o.typeId);
    if (!t || t.kind !== 'door') continue;
    out.push({
      id: o.id,
      vaoLivreLarguraM: t.width,
      vaoLivreAlturaM: openingHeight(t, o),
      soleiraMm: t.threshold ? (t.threshold.flush ? 0 : t.threshold.thickness * 1000) : null,
      comVidro: comVidroDe(t),
      vidroSeguro: vidroSeguroDe(t),
      // Só as portas estreitas precisam saber o ambiente.
      ...(t.width < PORTA_VAO_LIVRE_MIN_LARGURA_M && deBanheiroComum(p, rotulos.ambientesDoVao(o.id))
        ? { banheiroResidencial: residencial, faltaDeclararUso: !residencial && uso === 'indefinido' }
        : {}),
    });
  }
  return out;
}

/** Avisos normativos de porta do projeto (nunca bloqueiam; valores de resumo público). Ligado ao fluxo de avisos do editor. */
export function openingNormProjectIssues(p: Project, lang: Lang = 'pt'): ValidationIssue[] {
  const portas = portasParaNorma(p);
  const rotulos = criarRotulos(p);
  // O nome só é montado para as portas que têm aviso.
  return openingNormIssues(portas, lang).map((aviso) => {
    const porta = aviso.elementId;
    return porta ? { ...aviso, message: aviso.message.replace(`Porta ${porta}`, () => rotulos.abertura(porta)) } : aviso;
  });
}
