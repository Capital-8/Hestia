import { applyTransform, type Transform } from '@hestia/geom';
import { isComponent, type Id, type Project } from '@hestia/model';
import { componentGhostItemsNasPoses } from './componentGhost.ts';
import { juntarPlanos, membrosDe, patchDoMembro, planejarCopia, planejarTransformacao } from './mepConjunto.ts';
import { fantasmaDoTrecho } from './tuboApoio.ts';
import { aplicarPlanoTrecho, ensaiarPlano, itensDoPlanoTrecho, textoDoPlanoTrecho, type PlanoTrecho } from './tuboPegadoresPlano.ts';
import { trechoDoProjeto } from './tuboTrecho.ts';
import type { PreviewItem, ToolEnv } from './types.ts';

/*
 * Girar, Espelhar, Matriz e Copiar sobre CONJUNTOS MEP (ficha F6a, PARTE 2). As ferramentas de parede/croqui só chamam estas duas
 * funções (uma linha cada): `previaMep` desenha o fantasma e `prepararMep` ensaia o plano e devolve a gravação, que entra na mesma
 * transação da ferramenta (um passo de desfazer, junto com as paredes da seleção, se houver).
 */

type Ambiente = Pick<ToolEnv, 'project' | 'selection'>;

export interface OpcoesMep {
  /** Cópia (Matriz, Copiar, girar/espelhar com cópia) em vez de mover o conjunto. */
  copiar?: boolean;
  /** Solta as ligações para fora do conjunto (opção "Desconectar" da ferramenta). */
  solta?: boolean;
  /** Deslocamento em cota (m), para Alinhar e Deslocar na vertical. */
  dz?: number;
  rotulo?: string;
}

/** Instâncias de componente da seleção (tubos, conexões, caixas, dispositivos). */
export const membrosMep = (env: Ambiente): Id[] => membrosDe(env.project(), env.selection()).map((c) => c.id);

/** Plano da ferramenta para os passos `passos` (uma transformação por cópia; sem cópia vale só o primeiro). */
export function planoMep(p: Project, ids: readonly Id[], passos: readonly Transform[], opc: OpcoesMep = {}): PlanoTrecho {
  if (opc.copiar) return juntarPlanos(passos.map((t) => planejarCopia(p, ids, t, opc.dz ?? 0)));
  return passos[0] ? planejarTransformacao(p, ids, passos[0], opc.dz ?? 0, { solta: opc.solta }) : planejarTransformacao(p, [], { kind: 'translate', d: { x: 0, y: 0 } });
}

function itensDoMembro(p: Project, id: Id, tr: Transform, dz: number): PreviewItem[] {
  const m = p.elements[id];
  if (!isComponent(m)) return [];
  const patch = patchDoMembro(p, m, tr, dz);
  if (!patch) return [];
  const t = trechoDoProjeto(p, id);
  if (t) {
    const mover = (q: readonly [number, number, number]): [number, number, number] => {
      const r = applyTransform(tr, { x: q[0], y: q[1] });
      return [r.x, r.y, q[2] + dz];
    };
    return fantasmaDoTrecho(p, t.tubo.dn, mover(t.a), mover(t.b));
  }
  return componentGhostItemsNasPoses(p, new Map([[id, { x: patch.x ?? m.x, y: patch.y ?? m.y, rotation: patch.rotation ?? m.rotation }]]));
}

/** Prévia viva: o conjunto no destino (fantasma) e o motivo em vermelho se inviável; a barra de status diz o motivo. */
export function previaMep(env: Pick<ToolEnv, 'project' | 'selection' | 'say'>, passos: readonly Transform[], opc: OpcoesMep = {}): PreviewItem[] {
  const ids = membrosMep(env);
  if (ids.length === 0) return [];
  const p = env.project();
  const plano = planoMep(p, ids, passos, opc);
  if (plano.bloqueado !== undefined) env.say(`Bloqueado: ${plano.bloqueado}${plano.sugestao ? ' ' + plano.sugestao : ''}`);
  return [...passos.flatMap((t) => ids.flatMap((id) => itensDoMembro(p, id, t, opc.dz ?? 0))), ...itensDoPlanoTrecho(p, plano)];
}

export type PreparoMep = { ok: false } | { ok: true; gravar: () => void };

/**
 * `null` se a seleção não tem componente. Senão ensaia o plano num projeto descartável (rede sem afastada/incompatível/colada):
 * recusado, diz o motivo e devolve `{ ok: false }`; aceito, `gravar()` aplica dentro da transação aberta pela ferramenta.
 */
export function prepararMep(env: ToolEnv, passos: readonly Transform[], opc: OpcoesMep = {}): PreparoMep | null {
  const ids = membrosMep(env);
  if (ids.length === 0) return null;
  const rotulo = opc.rotulo ?? (opc.copiar ? 'Copiar' : 'Transformar');
  const plano = planoMep(env.project(), ids, passos, opc);
  const ens = ensaiarPlano(env, plano, rotulo);
  if (!ens.ok) {
    env.say(`Bloqueado: ${ens.motivo}`);
    return { ok: false };
  }
  return {
    ok: true,
    gravar: () => {
      // Já ensaiado acima: repetir o ensaio dobraria o custo em lotes grandes (500 componentes).
      const r = aplicarPlanoTrecho(env, plano, rotulo, { ensaiar: false });
      if (!r.ok) {
        env.say(`Bloqueado: ${r.motivo}`);
        return;
      }
      const texto = textoDoPlanoTrecho(plano);
      if (texto !== '') {
        if (env.alert) env.alert(texto);
        else env.say(texto);
      }
    },
  };
}
