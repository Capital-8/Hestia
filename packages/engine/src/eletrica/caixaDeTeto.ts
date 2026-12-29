import { familiaDaBiblioteca, isComponent, levelElevation, newId, peDireitoDoNivel, type Command, type Component, type Familia, type Id, type Project } from '@hestia/model';
import { resolverComponente } from '../componentes/instancia.ts';
import { classeDoPonto } from './classeEletrica.ts';
import { ALTURA_MINIMA_DO_TETO_M, lajeAcima } from './lajeSobre.ts';

/*
 * Caixa octogonal no forro (0.2.9): a luminária de teto liga em CAIXA, não direto em outra luminária. Ao colocar uma luminária de
 * teto, a caixa entra sozinha acima dela, na cota do forro do nível, e a luminária passa a morar nela (`Component.caixaId`), como a
 * tomada mora na caixa 4x2. A caixa acompanha o ponto que o USUÁRIO colocou: o programa nunca sugere ponto elétrico. A ferramenta
 * pode desligar o automático (opção "Caixa octogonal no forro"). Puro: devolve os comandos, quem grava é a ferramenta/painel.
 *
 * Com laje de concreto acima, a caixa vai NA LAJE (com ou sem forro): deitada, boca para baixo rente à face inferior, corpo dentro da
 * espessura e entradas laterais para os eletrodutos. Sem laje acima, fica em pé junto ao pé-direito, como antes. A luminária não muda.
 */

export const FAMILIA_CAIXA_OCTOGONAL = 'fam_caixa_octogonal';

/** Sem laje acima: recuo (m) da base da caixa abaixo do pé-direito. */
const RECUO_NO_FORRO_M = 0.05;

export interface PlanoCaixaDeTeto {
  /** Comandos na ordem que o modelo aceita: família da caixa (se faltar), caixa, vínculo luminária → caixa. */
  comandos: Command[];
  caixaId: Id;
  /** Posição e cota (m) da caixa criada. */
  x: number;
  y: number;
  z: number;
  /** A laje acima é mais fina que a caixa: ela fica rente ao topo (sobra por baixo), nunca por cima. */
  aviso?: 'laje_mais_fina_que_a_caixa';
}

/** Folga (m) abaixo da luminária ao procurar a laje dela (luminária embutida na própria laje). */
const FOLGA_DA_LUMINARIA_M = 0.15;

const medida = (env: Readonly<Record<string, unknown>>, nome: string, padrao: number): number => (typeof env[nome] === 'number' && Number.isFinite(env[nome]) ? (env[nome] as number) : padrao);

/** A luminária é de teto (a família diz como se prende ao forro) e é um ponto de luz? */
export function ehLuminariaDeTeto(p: Project, c: Component): boolean {
  const familia = p.componentFamilies?.[c.familyId];
  return familia?.montagemTeto !== undefined && classeDoPonto(p, c) === 'luminaria';
}

/**
 * Onde fica a caixa de teto embutida com laje de concreto sobre `centro`: `z` local ao pavimento (face inferior da caixa rente à
 * face inferior da laje). Laje mais fina que a caixa (`fina`): rente ao topo, para nunca sobrar por cima. `null` sem laje acima ou
 * para peça que não é caixa de teto.
 */
export function cotaDaCaixaNaLaje(p: Project, familia: Familia, levelId: Id, centro: { x: number; y: number }, zMinLocal = ALTURA_MINIMA_DO_TETO_M): { z: number; fina: boolean } | null {
  if (familia.montagemTeto?.modo !== 'embutida' || familia.ifc?.classe !== 'IFCJUNCTIONBOX') return null;
  const base = levelElevation(p, levelId);
  const laje = lajeAcima(p, centro, base + zMinLocal);
  if (!laje) return null;
  const tipo = familia.tipos.find((t) => t.id === familia.tipoPadrao);
  const P = (typeof tipo?.valores.P === 'number' ? tipo.valores.P : 50) / 1000;
  const fina = laje.topo - laje.fundo < P - 1e-9;
  return { z: Math.round(((fina ? laje.topo - P : laje.fundo) - base) * 1e6) / 1e6, fina };
}

/**
 * Plano da caixa de forro para a luminária, ou `null` quando não se aplica: não é luminária de teto, já mora numa caixa que existe,
 * ou a caixa octogonal não está na biblioteca. O centro da caixa fica sobre o centro da luminária (a família tem origem no canto) e a
 * caixa gira junto.
 */
export function planejarCaixaDeTeto(p: Project, luminaria: Component, novoId: (prefixo: string) => Id = newId): PlanoCaixaDeTeto | null {
  if (!ehLuminariaDeTeto(p, luminaria)) return null;
  if (luminaria.caixaId !== undefined && isComponent(p.elements[luminaria.caixaId])) return null;
  const familia: Familia | undefined = p.componentFamilies?.[FAMILIA_CAIXA_OCTOGONAL] ?? familiaDaBiblioteca(FAMILIA_CAIXA_OCTOGONAL);
  if (!familia) return null;
  const env = resolverComponente(p, luminaria).env;
  const cx = medida(env, 'L', 0) / 2000;
  const cy = medida(env, 'P', 0) / 2000;
  const cos = Math.cos(luminaria.rotation);
  const sen = Math.sin(luminaria.rotation);
  const sx = luminaria.mirrored ? -cx : cx;
  const centro = { x: luminaria.x + sx * cos - cy * sen, y: luminaria.y + sx * sen + cy * cos };
  // A caixa tem origem no canto (L × P): metade do corpo para cada lado do centro, girando com a luminária.
  const tipo = familia.tipos.find((t) => t.id === familia.tipoPadrao);
  const medidaDoTipo = (nome: string, padrao: number): number => {
    const v = tipo?.valores[nome];
    return (typeof v === 'number' ? v : padrao) / 1000;
  };
  const L = medidaDoTipo('L', 100);
  const P = medidaDoTipo('P', 50);
  const A = medidaDoTipo('A', 100);
  const laje = cotaDaCaixaNaLaje(p, familia, luminaria.levelId, centro, luminaria.z - FOLGA_DA_LUMINARIA_M);
  // Deitada (`inclinacao` de um quarto de volta nos dois eixos): a largura A vai para X, L para Y e a profundidade P para cima, com a
  // tampa (boca) embaixo. Em pé, L fica em X e P em Y.
  const [dx, dy] = laje ? [A / 2, L / 2] : [L / 2, P / 2];
  const z = laje ? laje.z : peDireitoDoNivel(p, luminaria.levelId) - RECUO_NO_FORRO_M;
  const caixa: Component = {
    id: novoId('cm'),
    kind: 'component',
    familyId: familia.id,
    typeId: null,
    levelId: luminaria.levelId,
    order: 0,
    x: centro.x - (dx * cos - dy * sen),
    y: centro.y - (dx * sen + dy * cos),
    z: Math.round(z * 1e6) / 1e6,
    rotation: luminaria.rotation,
    ...(laje ? { inclinacao: [Math.PI / 2, Math.PI / 2] as [number, number] } : {}),
    mirrored: false,
    mark: '',
  };
  const { order: _ordem, ...semOrdem } = caixa;
  void _ordem;
  const comandos: Command[] = [];
  if (p.componentFamilies?.[familia.id] === undefined) comandos.push({ type: 'upsertFamily', family: structuredClone(familia) });
  comandos.push({ type: 'addComponent', component: semOrdem }, { type: 'setCaixaDoDispositivo', dispositivoId: luminaria.id, caixaId: caixa.id });
  return { comandos, caixaId: caixa.id, x: caixa.x, y: caixa.y, z: caixa.z, ...(laje?.fina ? { aviso: 'laje_mais_fina_que_a_caixa' as const } : {}) };
}
