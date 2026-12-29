import { ligacoesDeComando } from '@hestia/engine';
import { coresPorComponente, type ComandoEletrico, type Id, type Project } from '@hestia/model';
import { FONTE_ETIQUETA_MM, PRIORIDADE_ETIQUETA, type EtiquetaMep } from './planEtiquetasMep.ts';
import type { LabelOp, StrokeOp } from './types.ts';

/*
 * Camada fixa dos comandos de iluminação na planta (ficha M56): a linha tracejada do interruptor até cada luminária que ele
 * acende. Antes ela só aparecia na prévia da ferramenta Interruptor; agora faz parte da geometria da planta, então imprime,
 * exporta e aparece também com outras ferramentas ativas. É informação lógica: não cria eletroduto nem circuito.
 *
 * A visibilidade vem de fora, no conjunto `hidden` que a planta já resolve (Hide in View, tom da disciplina e filtro de
 * sistemas): a linha só existe quando as DUAS pontas estão desenhadas normalmente. Assim ela acompanha a planta elétrica
 * (elétrica normal) e some na planta de outra disciplina (elétrica em meio-tom ou oculta), sem regra por nome de disciplina.
 */

/** Espessura (px de tela) da linha de comando. */
export const LARGURA_LINHA_COMANDO_PX = 1;
/** Tracejado [traço, vão] em pixels: lê-se como comando, sem confundir com eletroduto. */
export const TRACEJADO_LINHA_COMANDO: readonly [number, number] = [4, 2];
const ALFA_LINHA_COMANDO = 0.9;

/**
 * Linhas tracejadas dos comandos do pavimento, na cor do circuito da luminária (ou na cor padrão da planta, quando a
 * luminária não tem circuito). Comando com interruptor ou luminária ocultos não gera linha.
 */
export function linhasDeComandoNaPlanta(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, corPadrao: string): StrokeOp[] {
  const ligacoes = ligacoesDeComando(p, levelId);
  if (ligacoes.length === 0) return [];
  // Uma passada pelos circuitos para a cor de cada luminária (não uma consulta por linha), só quando há comando.
  const cores = coresPorComponente(p);
  const linhas: StrokeOp[] = [];
  for (const ligacao of ligacoes) {
    if (hidden?.has(ligacao.interruptorId) || hidden?.has(ligacao.luminariaId)) continue;
    linhas.push({
      pts: [ligacao.de, ligacao.para],
      closed: false,
      widthPx: LARGURA_LINHA_COMANDO_PX,
      color: cores.get(ligacao.luminariaId) ?? corPadrao,
      alpha: ALFA_LINHA_COMANDO,
      dash: [TRACEJADO_LINHA_COMANDO[0], TRACEJADO_LINHA_COMANDO[1]],
      role: 'comando',
    });
  }
  return linhas;
}

/** Letra minúscula do grupo: 0 → 'a', 25 → 'z', 26 → 'aa'... */
function letraDoIndice(indice: number): string {
  let n = indice + 1;
  let letra = '';
  while (n > 0) {
    n -= 1;
    letra = String.fromCharCode(97 + (n % 26)) + letra;
    n = Math.floor(n / 26);
  }
  return letra;
}

interface EntradaLetras {
  comandos: unknown;
  elementos: unknown;
  ids: Id[];
  niveis: Array<string | undefined>;
  letras: ReadonlyMap<Id, string>;
}

const CACHE_LETRAS = new WeakMap<object, Map<string, EntradaLetras>>();
const LETRAS_VAZIAS: ReadonlyMap<Id, string> = new Map();
const estatisticasLetras = { calculos: 0, acertos: 0 };

/** Contadores para os testes de fluidez: quantas vezes as letras de comando foram calculadas e quantas vieram do cache. */
export function estatisticasLetrasComando(): { calculos: number; acertos: number } {
  return { ...estatisticasLetras };
}

export function zerarEstatisticasLetrasComando(): void {
  estatisticasLetras.calculos = 0;
  estatisticasLetras.acertos = 0;
}

/** O cache ainda vale? Mover ou inserir outro elemento não muda o nível dos elementos envolvidos, então reaproveita. */
function letrasAindaValem(p: Project, entrada: EntradaLetras): boolean {
  if (entrada.comandos !== p.comandosEletricos) return false;
  if (entrada.elementos === p.elements) return true;
  for (let i = 0; i < entrada.ids.length; i++) {
    const e = p.elements[entrada.ids[i]!];
    const nivel = e?.kind === 'component' ? e.levelId : undefined;
    if (nivel !== entrada.niveis[i]) return false;
  }
  return true;
}

/** Próximo texto de cada comando: o código do arquivo quando há; senão a próxima letra que nenhum código já usa. */
function nomeadorDeComandos(comandos: readonly ComandoEletrico[]): (cmd: ComandoEletrico) => string {
  const usados = new Set(comandos.map((c) => c.codigo?.trim().toLowerCase()).filter(Boolean));
  let indice = 0;
  return (cmd) => {
    const codigo = cmd.codigo?.trim();
    if (codigo) return codigo;
    let letra = letraDoIndice(indice++);
    while (usados.has(letra)) letra = letraDoIndice(indice++);
    return letra;
  };
}

/** Letra de cada comando com interruptor e luminária no pavimento (ordem estável pelo id do comando). */
export function letrasPorComando(p: Project, levelId: Id): Map<Id, string> {
  const out = new Map<Id, string>();
  const noNivel = (id: Id): boolean => {
    const e = p.elements[id];
    return e?.kind === 'component' && e.levelId === levelId;
  };
  const comandos = Object.values(p.comandosEletricos ?? {}).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const nomear = nomeadorDeComandos(comandos);
  for (const cmd of comandos) {
    const temInterruptor = [cmd.interruptorId, ...(cmd.interruptoresExtras ?? [])].some(noNivel);
    if (temInterruptor && cmd.luminariaIds.some(noNivel)) out.set(cmd.id, nomear(cmd));
  }
  return out;
}

function calcularLetras(p: Project, levelId: Id): Map<Id, string> {
  const comandos = Object.values(p.comandosEletricos ?? {}).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const porElemento = new Map<Id, Set<string>>();
  const nomear = nomeadorDeComandos(comandos);
  for (const cmd of comandos) {
    const noNivel = (id: Id): boolean => {
      const e = p.elements[id];
      return e?.kind === 'component' && e.levelId === levelId;
    };
    const interruptores = [cmd.interruptorId, ...(cmd.interruptoresExtras ?? [])].filter(noNivel);
    const luminarias = cmd.luminariaIds.filter(noNivel);
    if (interruptores.length === 0 || luminarias.length === 0) continue;
    const letra = nomear(cmd);
    for (const id of [...interruptores, ...luminarias]) {
      let conjunto = porElemento.get(id);
      if (!conjunto) {
        conjunto = new Set();
        porElemento.set(id, conjunto);
      }
      conjunto.add(letra);
    }
  }
  const out = new Map<Id, string>();
  for (const id of [...porElemento.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) out.set(id, [...porElemento.get(id)!].sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).join(', '));
  return out;
}

/**
 * Letras de comando do pavimento (opcional e desligado, configuração `settings.etiquetasMep.letraComando`): cada grupo de
 * luminárias acionado em conjunto ganha uma letra minúscula estável (ordem por id do comando), repetida em cada luminária
 * e em cada interruptor que o aciona; interruptor de várias teclas junta as letras. Em cache pelas referências imutáveis
 * dos comandos e dos elementos envolvidos: uma passada, sem consulta por elemento.
 */
export function letrasDeComando(p: Project, levelId: Id): ReadonlyMap<Id, string> {
  const comandos = p.comandosEletricos;
  if (!comandos || Object.keys(comandos).length === 0) return LETRAS_VAZIAS;
  const porNivel = CACHE_LETRAS.get(comandos);
  const guardada = porNivel?.get(levelId);
  if (guardada && letrasAindaValem(p, guardada)) {
    estatisticasLetras.acertos += 1;
    return guardada.letras;
  }
  estatisticasLetras.calculos += 1;
  const letras = calcularLetras(p, levelId);
  const ids = [...letras.keys()];
  const niveis = ids.map((id) => {
    const e = p.elements[id];
    return e?.kind === 'component' ? e.levelId : undefined;
  });
  const entrada: EntradaLetras = { comandos, elementos: p.elements, ids, niveis, letras };
  if (porNivel) porNivel.set(levelId, entrada);
  else CACHE_LETRAS.set(comandos, new Map([[levelId, entrada]]));
  return letras;
}

/** Etiquetas da letra de comando em cada luminária e interruptor do nível; ocultos pela vista não etiquetam. */
export function etiquetasDeComando(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, escala: number): EtiquetaMep[] {
  const out: EtiquetaMep[] = [];
  for (const [id, texto] of letrasDeComando(p, levelId)) {
    if (hidden?.has(id)) continue;
    const e = p.elements[id];
    if (e?.kind !== 'component' || e.levelId !== levelId) continue;
    const label: LabelOp = {
      at: { x: e.x, y: e.y },
      text: texto,
      tone: 'info',
      bold: true,
      center: true,
      papel: { escala, fontMm: FONTE_ETIQUETA_MM, desvio: { mm: 3, ux: 0, uy: -1 } },
    };
    out.push({ label, prioridade: PRIORIDADE_ETIQUETA.letraComando, componenteId: e.id, campo: 'letraComando' });
  }
  return out;
}
