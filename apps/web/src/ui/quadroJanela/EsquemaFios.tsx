import { memo, useMemo, type ReactElement } from 'react';
import type { Component } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { corDoFio, temFaixaAmarela } from './cores.ts';
import type { Esquema, FioEsquema, TerminalEsquema } from './esquemaTipos.ts';

/*
 * Camadas de fios e bornes, separadas das peças para que passar o mouse ou mover um fio não redesenhe o quadro inteiro.
 * O caminho em destaque é desenhado numa camada própria por cima e o resto esmaece de uma vez só.
 */

interface PropsDoFio { fio: FioEsquema; componente: Component; esquema: Esquema }

function Tracos({ fio, componente }: { fio: FioEsquema; componente: Component }): ReactElement {
  return (
    <>
      <path className="qmj-fio-halo" d={fio.d} />
      <path className="qmj-fio-cor" d={fio.d} stroke={corDoFio(componente, fio.funcao)} />
      {temFaixaAmarela(componente, fio.funcao) && <path className="qmj-fio-faixa" d={fio.d} />}
    </>
  );
}

const FiosDeBase = memo(function FiosDeBase({ esquema, componente, onSobre, onEscolher }: {
  esquema: Esquema;
  componente: Component;
  onSobre: (atualizar: (atual: string | null) => string | null) => void;
  onEscolher: (id: string) => void;
}): ReactElement {
  return (
    <>
      {esquema.fios.filter((f) => !f.oculto).map((f) => (
        <Fio key={f.id} fio={f} componente={componente} esquema={esquema} onSobre={onSobre} onEscolher={onEscolher} />
      ))}
    </>
  );
});

function Fio({ fio, componente, esquema, onSobre, onEscolher }: PropsDoFio & {
  onSobre: (atualizar: (atual: string | null) => string | null) => void;
  onEscolher: (id: string) => void;
}): ReactElement {
  const decimal = useT().t('qmj_decimal');
  return (
    <g
      className="qmj-fio"
      data-ligacao-id={fio.id}
      data-de={fio.de}
      data-para={fio.para}
      onPointerEnter={() => onSobre(() => fio.id)}
      onPointerLeave={() => onSobre((v) => (v === fio.id ? null : v))}
      onPointerDown={(e) => { e.stopPropagation(); onEscolher(fio.id); }}
    >
      <Tracos fio={fio} componente={componente} />
      <path className="qmj-fio-toque" d={fio.d} />
      {/* units-ok: seção em mm² é unidade fixa de bitola; o separador vem de decimais() */}
      <title>{`${fio.numero !== undefined ? `${fio.numero} · ` : ''}${esquema.terminais.get(fio.de)?.nome ?? fio.de} → ${esquema.terminais.get(fio.para)?.nome ?? fio.para} · ${String(fio.secaoMm2).replace('.', decimal)} mm²`}</title>
    </g>
  );
}

/** Barras de pente: a barra na cor da fase, um dente por disjuntor. Clicar num dente escolhe a ligação dele. */
export const CamadaPentes = memo(function CamadaPentes({ esquema, componente, apagados, onEscolher }: {
  esquema: Esquema;
  componente: Component;
  apagados: boolean;
  onEscolher: (id: string) => void;
}): ReactElement {
  return (
    <g className={`qmj-pentes${apagados ? ' apagados' : ''}`}>
      {esquema.pentes.map((p) => {
        const cor = corDoFio(componente, p.funcao);
        return (
          <g key={p.id} className="qmj-pente" data-pente={p.id}>
            <line className="qmj-pente-barra" x1={p.x0} y1={p.y} x2={p.x1} y2={p.y} stroke={cor} />
            {p.dentes.map((d) => (
              <g
                key={d.x}
                data-dente={d.ligacaoId}
                {...(d.alimentador ? {} : { 'data-ligacao-id': d.ligacaoId })}
                onPointerDown={(e) => { e.stopPropagation(); onEscolher(d.ligacaoId); }}
              >
                <line className="qmj-pente-dente" x1={d.x} y1={p.y} x2={d.x} y2={d.y} stroke={cor} />
                <line className="qmj-fio-toque" x1={d.x} y1={p.y} x2={d.x} y2={d.y} />
              </g>
            ))}
          </g>
        );
      })}
    </g>
  );
});

export function CamadaFios({ esquema, componente, acesos, selecionado, onSobre, onEscolher }: {
  esquema: Esquema;
  componente: Component;
  acesos: ReadonlySet<string>;
  selecionado: string | null;
  onSobre: (atualizar: (atual: string | null) => string | null) => void;
  onEscolher: (id: string) => void;
}): ReactElement {
  const porId = useMemo(() => new Map(esquema.fios.map((f) => [f.id, f])), [esquema]);
  return (
    <>
      <g className={`qmj-fios${acesos.size > 0 ? ' apagados' : ''}`}>
        <FiosDeBase esquema={esquema} componente={componente} onSobre={onSobre} onEscolher={onEscolher} />
      </g>
      <g className="qmj-fios-acesos">
        {[...acesos].flatMap((id) => {
          const f = porId.get(id);
          if (!f) return [];
          // Com o fio em destaque, o número da anilha aparece nas duas pontas.
          const pontas = f.numero !== undefined && !f.oculto ? [f.pontos[0]!, f.pontos[f.pontos.length - 1]!] : [];
          return [
            <g key={id} className={`qmj-fio aceso${selecionado === id ? ' sel' : ''}`} data-aceso={id}>
              <Tracos fio={f} componente={componente} />
              {acesos.size <= 6 && pontas.map((pt, i) => {
                const prox = f.pontos[i === 0 ? 1 : f.pontos.length - 2]!;
                const y = pt[1] + Math.sign(prox[1] - pt[1]) * 20;
                return (
                  <g key={i} className="qmj-anilha">
                    <rect x={pt[0] - 10} y={y - 7} width="20" height="13" rx="3" />
                    <text x={pt[0]} y={y + 3}>{f.numero}</text>
                  </g>
                );
              })}
            </g>,
          ];
        })}
      </g>
    </>
  );
}

function rotuloDoBorne(b: TerminalEsquema): string {
  if (b.categoria === 'circuito') return b.papel === 'neutro' ? 'N' : b.rotulo.replace(/^.*-T/, 'L');
  if (b.categoria === 'barramento') return b.id.slice(b.id.lastIndexOf('_t') + 2);
  if (b.categoria === 'barramento_entrada') return '▸';
  return b.rotulo;
}

/** Distância vertical do nome ao borne, do lado livre de cada um. */
function alturaDoNome(b: TerminalEsquema): number {
  if (b.categoria === 'circuito') return 17;
  if (b.categoria === 'entrada_geral' || b.categoria === 'terra_carcaca') return b.face === 'baixo' ? -11 : 19;
  if (b.categoria.startsWith('barramento')) return b.face === 'cima' ? 19 : -11;
  return b.face === 'cima' ? 17 : -10;
}

export const CamadaBornes = memo(function CamadaBornes({ esquema, componente, fioNaMao, compatibilidade, onBorne, onEscolher, onSobre }: {
  onEscolher: (ligacaoId: string) => void;
  onSobre: (atualizar: (atual: string | null) => string | null) => void;
  esquema: Esquema;
  componente: Component;
  fioNaMao: string | null;
  compatibilidade: ReadonlyMap<string, 'ok' | 'aviso' | 'nao'> | null;
  onBorne: (pontoId: string, gesto: 'apertar' | 'soltar', clientX?: number, clientY?: number) => void;
}): ReactElement {
  return (
    <g className="qmj-bornes">
      {[...esquema.terminais.values()].map((b) => {
        const estado = fioNaMao === b.id ? 'origem' : compatibilidade?.get(b.id);
        return (
          <g
            key={b.id}
            className={`qmj-borne qmj-papel-${b.papel}${b.ligado ? ' ligado' : ''}${b.semUso ? ' sem-uso' : ''}${estado ? ` estado-${estado}` : ''}`}
            data-ponto-id={b.id}
            role="button"
            tabIndex={0}
            aria-label={b.nome}
            onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); onBorne(b.id, 'apertar', e.clientX, e.clientY); }}
            onPointerUp={(e) => { if (e.button !== 0) return; e.stopPropagation(); onBorne(b.id, 'soltar'); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onBorne(b.id, 'apertar'); } }}
            {...(b.fioRecolhido === undefined ? {} : {
              onPointerEnter: () => onSobre(() => b.fioRecolhido!),
              onPointerLeave: () => onSobre((v) => (v === b.fioRecolhido ? null : v)),
            })}
          >
            <title>{b.nome}</title>
            <circle className="qmj-borne-area" cx={b.x} cy={b.y} r="10" />
            <circle className="qmj-borne-ponto" cx={b.x} cy={b.y} r="5" stroke={corDoFio(componente, b.funcao)} {...(b.ligado ? { style: { fill: corDoFio(componente, b.funcao) } } : {})} />
            <text className="qmj-borne-nome" x={b.x} y={b.y + alturaDoNome(b)}>{rotuloDoBorne(b)}</text>
            {b.etiqueta !== undefined && b.etiqueta !== '' && (
              <text
                className="qmj-etiqueta"
                data-etiqueta={b.fioRecolhido}
                x={b.x}
                y={b.y + 29}
                onPointerDown={(e) => { e.stopPropagation(); onEscolher(b.fioRecolhido!); }}
              >
                {b.etiqueta}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
});
