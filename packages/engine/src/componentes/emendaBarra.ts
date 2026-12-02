import { familiaDaBiblioteca, type Component, type Familia, type Project } from '@hestia/model';
import { avaliarEncontro, type RegrasConexao } from './conexoesAutomaticas.ts';
import { posicionarConexao } from './posicaoConexao.ts';
import { escolherEmenda } from './barras.ts';
import { lerTuboMov } from './movimentoLigadoRede.ts';
import { regrasDoTubo, tipoDaFamiliaDeTubo } from './tiposTubulacao.ts';

/*
 * Emenda de barra no projeto (fase 4, ficha F6c): recuos da luva de emenda e a pergunta 'este tubo pode ser emendado em barras?'. As
 * ferramentas de edição (pegadores, Mover, comprimento digitável, Estender, Unir) deixam de bloquear por `L` máximo quando a resposta é sim e
 * recalculam as barras (`tuboReplanejar.ts`); com 'não' (eletroduto DN 32 sem luva, corrugado) o bloqueio continua, com motivo e sugestão.
 */

function famDe(p: Project, id: string): Familia | undefined {
  return id === '' ? undefined : (p.componentFamilies?.[id] ?? familiaDaBiblioteca(id) ?? undefined);
}

/** Recuos (m) COM sinal de cada barra na luva de emenda em linha reta de bitola `dn`. `null` se o tipo não tem a luva dessa bitola (ex.: eletroduto DN 32 da Krona). */
export function recuosDaEmenda(p: Project, regras: RegrasConexao | null, dn: number): [number, number] | null {
  if (!regras) return null;
  const r = avaliarEncontro({ a: [-1, 0, 0], b: [0, 0, 0], dn }, 'b', { a: [0, 0, 0], b: [1, 0, 0], dn }, 'a', regras);
  const fam = r.conexao?.tipo === 'luva' ? famDe(p, r.conexao.familiaId) : undefined;
  const pos = r.conexao && fam ? posicionarConexao(fam, [0, 0, 0], r.conexao) : null;
  return pos ? [pos.recuosComSinal[0] ?? 0, pos.recuosComSinal[1] ?? 0] : null;
}

/** Emenda do tipo para o tubo `c` (trecho reto): 'luva' (com a luva da bitola), 'bolsa_direta', ou `null` se não há emenda possível. */
export function emendaDoTubo(p: Project, c: Component): 'luva' | 'bolsa_direta' | null {
  const t = lerTuboMov(p, c);
  const tipo = tipoDaFamiliaDeTubo(c.familyId);
  if (!t || !tipo || tipo.semConexoes) return null;
  const regras = regrasDoTubo(c.familyId, t.a.dominio);
  if (!regras) return null;
  const encaixes = [t.a.encaixe?.tipo, t.b.encaixe?.tipo];
  const e = escolherEmenda(tipo, encaixes.includes('bolsa') && encaixes.includes('ponta'));
  if (!e.ok) return null;
  return e.emenda === 'luva' && recuosDaEmenda(p, regras, t.dn) === null ? null : e.emenda;
}

/** O tubo `c` (trecho reto) tem emenda possível entre barras: tipo com barra, e luva da bitola ou bolsa direta. */
export const emendaPossivel = (p: Project, c: Component): boolean => emendaDoTubo(p, c) !== null;
