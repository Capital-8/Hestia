import type { ReactElement } from 'react';
import { ancoraDoPonteiro, ancorasAlvo, ancorasDaSelecao, caixaDaSelecao, faceAlvo, penalidadeDeLado, type Ancora, type MoveTool, type ToolEnv } from '@hestia/tools';
import { formatQuantity, unitsOf } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { cantoEscondido, ContornoDaCaixa } from './CaixaAncoragem.tsx';
import { contornosDe } from './dadosSelecao.ts';
import { caminho, Fantasma } from './fantasma.tsx';
import type { Projetor, Pt } from './projecao.ts';

/** Captura (px) do cursor numa marca. */
const PEGA = 10;

const ambiente = (): ToolEnv =>
  ({
    project: () => editor.project,
    levelId: () => useUi.getState().levelId,
    selection: () => useUi.getState().selection,
    metersPerPixel: () => 1 / (editor.viewport()?.zoom ?? 60),
  }) as ToolEnv;

export interface Marca {
  a: Ancora;
  em: Pt;
}

/** Marcas visíveis: antes do ponto base, os da caixa da seleção; depois, só o ponto de destino junto do cursor. */
export function marcasDoGesto(projetor: Projetor, tool: MoveTool, ponteiro: Pt | null): { marcas: Marca[]; sob: Marca | null } {
  const { base, copia } = tool.gesto();
  const env = ambiente();
  const lista = base ? (ponteiro ? ancorasAlvo(env, copia) : []) : ancorasDaSelecao(env, projetor.em3d);
  const marcas: Marca[] = [];
  let sob: Marca | null = null;
  let menor = PEGA;
  let lado = Infinity;
  for (const a of base ? [] : lista) {
    const em = projetor.tela(a, a.z);
    if (!em) continue;
    marcas.push({ a, em });
    const dist = ponteiro ? Math.hypot(em.x - ponteiro.x, em.y - ponteiro.y) : Infinity;
    if (projetor.em3d && dist < menor) {
      menor = dist;
      sob = { a, em };
    }
  }
  if (!projetor.em3d) {
    // Planta: a mesma captura usada em toda parte (inclui a face de parede do lado do cursor).
    const q = ponteiro && projetor.chao(ponteiro, 0);
    const a = q ? ancoraDoPonteiro(env, q, base !== null, copia) : null;
    const em = a && projetor.tela(a, a.z);
    if (a && em) sob = { a, em };
  } else if (base && ponteiro) {
    for (const a of lista) {
      const em = projetor.tela(a, a.z);
      const dist = em ? Math.hypot(em.x - ponteiro.x, em.y - ponteiro.y) : Infinity;
      if (!em || dist >= PEGA) continue;
      // Entre os pontos ao alcance, vale o da face de parede do lado em que o cursor está.
      const q = a.lados ? projetor.chao(ponteiro, a.z) : null;
      const n = q ? penalidadeDeLado(a, q) : 0;
      if (n < lado || (n === lado && dist < menor)) {
        menor = dist;
        lado = n;
        sob = { a, em };
      }
    }
    // Sem ponto ao alcance: qualquer ponto da face da parede serve de destino.
    const q = sob ? null : projetor.chao(ponteiro, base.z);
    const perto = q && projetor.chao({ x: ponteiro.x + PEGA, y: ponteiro.y }, base.z);
    const face = q && perto ? faceAlvo(env, q, Math.hypot(perto.x - q.x, perto.y - q.y), copia) : null;
    const em = face && projetor.tela(face, base.z);
    if (face && em) sob = { a: { ...face, z: base.z }, em };
  }
  // No destino não há nuvem de marcas: só o ponto em que o cursor vai encaixar.
  if (base && sob) marcas.push(sob);
  return { marcas, sob };
}

/** Marcas abertas de ancoragem e, na 3D, o fantasma no destino com a distância. */
export function Ancoras({ projetor, tool, ponteiro }: { projetor: Projetor; tool: MoveTool; ponteiro: Pt | null }): ReactElement {
  const { lang } = useT();
  const { base, destino, copia } = tool.gesto();
  const { marcas, sob } = marcasDoGesto(projetor, tool, ponteiro);
  const d = base && destino ? { x: destino.x - base.x, y: destino.y - base.y } : null;
  const de = base && projetor.tela(base, base.z);
  const ate = destino && projetor.tela(destino, destino.z);
  const digitado = useUi.getState().typed;
  const caixa = caixaDaSelecao(editor.project, useUi.getState().selection);
  return (
    <>
      <svg className="sel-svg">
        {projetor.em3d && d && (
          <>
            {!copia && <Fantasma projetor={projetor} contornos={contornosDe(editor.project, useUi.getState().selection)} classe="sel-antigo" />}
            <Fantasma projetor={projetor} contornos={contornosDe(editor.project, useUi.getState().selection)} levar={(p) => ({ x: p.x + d.x, y: p.y + d.y })} classe="sel-novo" />
            {de && ate && <path className="sel-guia" d={caminho([de, ate], false)} />}
          </>
        )}
        {caixa && <ContornoDaCaixa projetor={projetor} caixa={caixa} />}
        {marcas.map((m, i) => {
          const aqui = m.em.x === sob?.em.x && m.em.y === sob.em.y;
          const oculta = !base && caixa && cantoEscondido(projetor, caixa, i);
          return <rect key={i} className={`sel-marca${aqui ? ' sel-marca--sob' : oculta ? ' sel-marca--oculta' : ''}`} {...quadrado(m.em, aqui ? 13 : 7)} rx={1} />;
        })}
        {de && <circle className="sel-base" cx={de.x} cy={de.y} r={5} />}
      </svg>
      {projetor.em3d && d && ate && (
        <span className="sel-valor sel-valor--fixo" style={{ left: ate.x + 40, top: ate.y - 22 }}>
          {digitado || formatQuantity(unitsOf(editor.project), 'length', Math.hypot(d.x, d.y), { lang })}
        </span>
      )}
    </>
  );
}

const quadrado = (c: Pt, lado: number): { x: number; y: number; width: number; height: number } => ({ x: c.x - lado / 2, y: c.y - lado / 2, width: lado, height: lado });
