import { adicionarPontoCaminho, definirRaio, moverPontoCaminho, removerPontoCaminho, type Caminho, type Ponto3 } from '@hestia/model';
import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { CampoCorpo } from './FamiliaCorpoCampo.tsx';
import { arrastarPontoCaminho, projetarCaminhoTela, type Ponto3Numerico } from './familiaCaminhoTela.ts';
import { executarCorpo, pontoComEixo, pontoDeslocado } from './familiaCorpo.ts';
import { useResolucao } from './familiaStore.ts';

/*
 * Tabela de pontos do caminho de uma varredura: x, y, z e o raio de curva do vértice interior. Cada célula grava sozinha
 * (Enter ou sair do campo) e a recusa do modelo aparece no campo. Reordenar = remover o ponto e reinseri-lo na posição
 * vizinha; a curva do vértice é preservada quando ele continua interior. Acima da tabela, o caminho aparece na tela em
 * planta (X, Y) e os pontos podem ser arrastados com o ponteiro (0.2.9); Z e fórmulas continuam na tabela.
 */

interface Props {
  corpoId: string;
  caminho: Caminho;
}

const CAIXA_TELA = { largura: 280, altura: 180, margem: 16 } as const;

export function FamiliaCorpoCaminho({ corpoId, caminho }: Props): ReactElement {
  const { t } = useT();
  const { pontos } = caminho;
  const n = pontos.length;
  const raios = caminho.raios ?? [];

  const adicionar = (): void => {
    const ultimo = pontos[n - 1];
    if (ultimo === undefined) return;
    executarCorpo('Adicionar ponto ao caminho', (f) => adicionarPontoCaminho(f, corpoId, pontoDeslocado(ultimo)));
  };

  return (
    <div className="fam-corpo-caminho">
      <div className="fam-gh">{t('fam_corpo_caminho')}</div>
      <CaminhoNaTela corpoId={corpoId} caminho={caminho} />
      <table className="fam-corpo-tabela">
        <thead>
          <tr>
            <th>#</th>
            <th>x</th>
            <th>y</th>
            <th>z</th>
            <th>raio</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {pontos.map((ponto, i) => (
            <LinhaPonto
              key={i}
              corpoId={corpoId}
              indice={i}
              ponto={ponto}
              total={n}
              raio={i >= 1 && i <= n - 2 ? raios[i - 1] ?? '0' : null}
            />
          ))}
        </tbody>
      </table>
      <div className="fam-corpo-acoes">
        <button type="button" className="fam-bt" onClick={adicionar} disabled={n >= 64}>{t('fam_corpo_ponto_adicionar')}</button>
      </div>
    </div>
  );
}

/** Planta do caminho com os pontos arrastáveis; usa a resolução (m → mm) para não reavaliar as fórmulas na mão. */
function CaminhoNaTela({ corpoId, caminho }: { corpoId: string; caminho: Caminho }): ReactElement | null {
  const { t } = useT();
  const resolucao = useResolucao();
  const corpo = resolucao.corpos?.find((c) => c.id === corpoId);
  const forma = corpo?.forma;
  const plano = forma !== undefined && (forma.tipo === 'varredura' || forma.tipo === 'varreduraMesclada') ? forma.caminho.pontos : [];
  const pontosMm: Ponto3Numerico[] = [];
  for (let i = 0; i + 2 < plano.length; i += 3) pontosMm.push([plano[i]! * 1000, plano[i + 1]! * 1000, plano[i + 2]! * 1000]);
  const projecao = projetarCaminhoTela(pontosMm, CAIXA_TELA);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [arrasto, setArrasto] = useState<{ indice: number; clientX: number; clientY: number } | null>(null);
  const [previa, setPrevia] = useState<{ indice: number; x: number; y: number } | null>(null);

  if (pontosMm.length < 2 || projecao.pontos.length < 2) return null;

  const iniciar = (evento: ReactPointerEvent<SVGCircleElement>, ponto: { indice: number; x: number; y: number }): void => {
    evento.currentTarget.setPointerCapture(evento.pointerId);
    setArrasto({ indice: ponto.indice, clientX: evento.clientX, clientY: evento.clientY });
    setPrevia(ponto);
  };

  const mover = (evento: ReactPointerEvent<SVGSVGElement>): void => {
    if (arrasto === null) return;
    const retangulo = svgRef.current?.getBoundingClientRect();
    if (retangulo === undefined || retangulo.width <= 0) return;
    const pxPorUnidade = retangulo.width / CAIXA_TELA.largura;
    const base = projecao.pontos[arrasto.indice];
    if (base === undefined) return;
    setPrevia({
      indice: arrasto.indice,
      x: base.x + (evento.clientX - arrasto.clientX) / pxPorUnidade,
      y: base.y + (evento.clientY - arrasto.clientY) / pxPorUnidade,
    });
  };

  const soltar = (evento: ReactPointerEvent<SVGSVGElement>): void => {
    if (arrasto === null) return;
    const retangulo = svgRef.current?.getBoundingClientRect();
    const pxPorMm = retangulo !== undefined && retangulo.width > 0 ? (retangulo.width / CAIXA_TELA.largura) * projecao.escala : 0;
    const ponto = caminho.pontos[arrasto.indice];
    setArrasto(null);
    setPrevia(null);
    if (pxPorMm <= 0 || ponto === undefined) return;
    const deltaXmm = (evento.clientX - arrasto.clientX) / pxPorMm;
    const deltaYmm = -(evento.clientY - arrasto.clientY) / pxPorMm;
    if (Math.abs(deltaXmm) < 0.5 && Math.abs(deltaYmm) < 0.5) return;
    executarCorpo('Mover ponto do caminho', (f) => moverPontoCaminho(f, corpoId, arrasto.indice, arrastarPontoCaminho(ponto, deltaXmm, deltaYmm)));
  };

  const desenhados = projecao.pontos.map((ponto) => (previa !== null && previa.indice === ponto.indice ? { ...ponto, x: previa.x, y: previa.y } : ponto));
  return (
    <div className="fam-corpo-caminho-tela">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${CAIXA_TELA.largura} ${CAIXA_TELA.altura}`}
        role="img"
        aria-label={t('fam_corpo_caminho_tela')}
        onPointerMove={mover}
        onPointerUp={soltar}
        onPointerCancel={() => { setArrasto(null); setPrevia(null); }}
      >
        <polyline className="fam-corpo-caminho-linha" points={desenhados.map((p) => `${p.x},${p.y}`).join(' ')} />
        {desenhados.map((ponto) => (
          <circle
            key={ponto.indice}
            className={`fam-corpo-caminho-ponto${arrasto?.indice === ponto.indice ? ' on' : ''}`}
            cx={ponto.x}
            cy={ponto.y}
            r={5}
            onPointerDown={(evento) => iniciar(evento, ponto)}
          />
        ))}
      </svg>
      <div className="fam-hint">{t('fam_corpo_caminho_tela_dica')}</div>
    </div>
  );
}

interface LinhaProps {
  corpoId: string;
  indice: number;
  ponto: Ponto3;
  total: number;
  /** Raio do vértice; `null` quando o ponto é ponta (não tem curva). */
  raio: string | null;
}

function LinhaPonto({ corpoId, indice, ponto, total, raio }: LinhaProps): ReactElement {
  const { t } = useT();
  const eixos: Array<0 | 1 | 2> = [0, 1, 2];

  const mover = (eixo: 0 | 1 | 2, texto: string): string | null =>
    executarCorpo('Mover ponto do caminho', (f) => moverPontoCaminho(f, corpoId, indice, pontoComEixo(ponto, eixo, texto)));

  const reordenar = (delta: number): void => {
    const alvo = indice + delta;
    const raioAntes = raio !== null && raio !== '0' ? raio : null;
    executarCorpo('Reordenar ponto do caminho', (f) => {
      const erro = removerPontoCaminho(f, corpoId, indice) ?? adicionarPontoCaminho(f, corpoId, ponto, alvo);
      if (erro !== null) return erro;
      if (raioAntes !== null && alvo >= 1 && alvo <= total - 2) return definirRaio(f, corpoId, alvo, raioAntes);
      return null;
    });
  };

  return (
    <tr>
      <td className="mono">{indice}</td>
      {eixos.map((eixo) => (
        <td key={eixo}>
          <CampoCorpo
            key={ponto[eixo]}
            id={`fcp-${corpoId}-${indice}-${eixo}`}
            rotulo={['x', 'y', 'z'][eixo] ?? ''}
            valor={ponto[eixo]}
            gravar={(texto) => mover(eixo, texto)}
            celula
          />
        </td>
      ))}
      <td>
        {raio === null ? <span className="fam-mut">—</span> : (
          <CampoCorpo
            key={raio}
            id={`fcp-${corpoId}-${indice}-raio`}
            rotulo="raio"
            valor={raio}
            gravar={(texto) => executarCorpo('Definir raio da curva', (f) => definirRaio(f, corpoId, indice, texto))}
            celula
          />
        )}
      </td>
      <td className="fam-corpo-linha-acoes">
        <button type="button" className="fam-bt" title={t('fam_corpo_ponto_subir')} disabled={indice === 0} onClick={() => reordenar(-1)}>↑</button>
        <button type="button" className="fam-bt" title={t('fam_corpo_ponto_descer')} disabled={indice >= total - 1} onClick={() => reordenar(1)}>↓</button>
        <button type="button" className="fam-bt" title={t('fam_corpo_ponto_remover')} disabled={total <= 2} onClick={() => executarCorpo('Remover ponto do caminho', (f) => removerPontoCaminho(f, corpoId, indice))}>×</button>
      </td>
    </tr>
  );
}
