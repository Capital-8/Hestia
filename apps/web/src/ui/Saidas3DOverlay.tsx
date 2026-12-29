import type { ReactElement } from 'react';
import type { Camera } from 'three';
import { corCssDoDominio } from '@hestia/render';
import { rotuloDaSaida, type LigacaoAberta } from '@hestia/tools';
import { editor } from '../editor/controller.ts';
import { useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { alvosPorPeca, avisoDaPuxada, estadoDaPuxada } from '../editor/puxarSaida3d.ts';
import { alcas3dNaTela, pontoNaTela, type AlcaNaTela } from '../editor/saidas3dTela.ts';
import './saidas3d.css';

/*
 * Alças das saídas no 3D, desenhadas por cima da cena: tamanho constante na tela e visíveis através da laje.
 */

const ASA_PX = 7;
const ABERTURA = 0.5;
/** Raio (px) do cursor em que o marcador da peça se abre nas saídas dela. */
const ABRE_PX = 45;

interface Props {
  vista: () => { camera: Camera; rect: { width: number; height: number } } | null;
  selecao: readonly string[];
  /** Saída sob o cursor. */
  sobCursor: () => { componentId: string; ligacaoId: string } | null;
}

function caminho(q: AlcaNaTela): string {
  const a = Math.atan2(q.ponta.y - q.porta.y, q.ponta.x - q.porta.x);
  const asa = (giro: number): string => `${q.ponta.x + ASA_PX * Math.cos(a + giro)} ${q.ponta.y + ASA_PX * Math.sin(a + giro)}`;
  const inicio = `${q.porta.x + 4 * Math.cos(a)} ${q.porta.y + 4 * Math.sin(a)}`;
  return `M${inicio}L${q.ponta.x} ${q.ponta.y}M${asa(Math.PI - ABERTURA)}L${q.ponta.x} ${q.ponta.y}L${asa(Math.PI + ABERTURA)}`;
}

function Rotulo({ x, y, texto, esquerda }: { x: number; y: number; texto: string; esquerda: boolean }): ReactElement {
  return (
    <text className="saidas3d-rotulo" x={x + (esquerda ? -10 : 10)} y={y + 4} textAnchor={esquerda ? 'end' : 'start'}>
      {texto}
    </text>
  );
}

interface Legenda { chave: string; x: number; y: number; texto: string; esquerda: boolean }

/** Desce o nome que cairia em cima de outro (saídas vizinhas na tela). Largura estimada pelo número de letras. */
function semSobrepor(nomes: Legenda[]): Legenda[] {
  const faixa = (n: Legenda): [number, number] => (n.esquerda ? [n.x - 10 - n.texto.length * 6, n.x - 10] : [n.x + 10, n.x + 10 + n.texto.length * 6]);
  const postos: Legenda[] = [];
  for (const n of [...nomes].sort((a, b) => a.y - b.y)) {
    let y = n.y;
    for (const o of postos) if (faixa(o)[0] < faixa(n)[1] && faixa(n)[0] < faixa(o)[1] && Math.abs(o.y - y) < 13) y = o.y + 13;
    postos.push({ ...n, y });
  }
  return postos;
}

export function Saidas3DOverlay({ vista, selecao, sobCursor }: Props): ReactElement | null {
  const lang = useI18n((s) => s.lang);
  // A câmera e a alça sob o cursor mudam sem redesenhar a vista inteira; sem peça escolhida nem saída puxada não há o que seguir.
  useUi((s) => (selecao.length === 1 || estadoDaPuxada() ? s.previewTick : 0));
  const sob = sobCursor();
  const v = vista();
  const puxada = estadoDaPuxada();
  if (!v || (!puxada && (editor.activeTool.id !== 'select' || selecao.length !== 1))) return null;
  const rotulo = (l: LigacaoAberta): string => rotuloDaSaida(l.lig.dominio, Math.round(l.lig.dnNominal ?? l.lig.diametro * 1000), lang);
  if (puxada) {
    const origem = puxada.origem;
    // Destino que não aceita a ligação (ou caminho que sai da construção): o motivo aparece antes de soltar.
    const aviso = avisoDaPuxada(puxada);
    const perto = (p: { x: number; y: number }): boolean => Math.hypot(p.x - puxada.cursor.x, p.y - puxada.cursor.y) <= ABRE_PX;
    return (
      <svg className="saidas3d" data-testid="saidas-3d-puxando">
        {alvosPorPeca(v.camera, v.rect).map((peca) => {
          const escolhida = peca.saidas.find((s) => puxada.encaixe?.componentId === s.alvo.componentId && puxada.encaixe.lig.id === s.alvo.lig.id);
          const cor = { color: corCssDoDominio(origem.lig.dominio) };
          if (!escolhida && !perto(peca)) return <circle key={peca.id} className="saidas3d-alvo" style={cor} cx={peca.x} cy={peca.y} r={4} />;
          return (
            <g key={peca.id} style={cor}>
              {peca.saidas.map((s) => (
                <circle key={s.alvo.lig.id} className={s === escolhida ? 'saidas3d-alvo saidas3d-aqui' : 'saidas3d-alvo'} cx={s.x} cy={s.y} r={s === escolhida ? 7 : 3} />
              ))}
              {escolhida && <Rotulo x={escolhida.x} y={escolhida.y - 20} texto={rotulo(escolhida.alvo)} esquerda={false} />}
            </g>
          );
        })}
        {(aviso !== null || !puxada.encaixe) && (
          <text className={aviso !== null ? 'saidas3d-rotulo saidas3d-aviso' : 'saidas3d-rotulo'} x={puxada.cursor.x + 16} y={puxada.cursor.y + 34}>
            {aviso ?? rotulo(origem)}
          </text>
        )}
      </svg>
    );
  }
  const alcas = alcas3dNaTela(editor.project, v.camera, v.rect, selecao[0]!);
  if (alcas.length === 0) return null;
  const todas = alcas.filter((q) => !q.saida.ocupada).length <= 3;
  const centro = pontoNaTela(v.camera, v.rect, alcas[0]!.saida.pos)?.x ?? 0;
  const nomes = semSobrepor(alcas.flatMap((q) => {
    const aqui = sob?.componentId === q.saida.componentId && sob.ligacaoId === q.saida.ligacaoId;
    if (q.saida.ocupada || !(todas || aqui) || (sob && !aqui)) return [];
    return [{ chave: `${q.saida.componentId}:${q.saida.ligacaoId}`, x: q.ponta.x, y: q.ponta.y, texto: rotuloDaSaida(q.saida.dominio, q.saida.dn, lang), esquerda: q.ponta.x < centro - 1 }];
  }));
  return (
    <svg className="saidas3d" data-testid="saidas-3d">
      {alcas.map((q) => {
        const chave = `${q.saida.componentId}:${q.saida.ligacaoId}`;
        if (q.saida.ocupada) return <circle key={chave} className="saidas3d-ocupada" cx={q.porta.x} cy={q.porta.y} r={3} />;
        const aqui = sob?.componentId === q.saida.componentId && sob.ligacaoId === q.saida.ligacaoId;
        const d = caminho(q);
        return (
          <g key={chave} className={aqui ? 'saidas3d-alca saidas3d-aqui' : 'saidas3d-alca'} style={{ color: corCssDoDominio(q.saida.dominio) }}>
            <path className="saidas3d-fundo" d={d} />
            <circle className="saidas3d-fundo" cx={q.porta.x} cy={q.porta.y} r={4} />
            <path d={d} />
            <circle cx={q.porta.x} cy={q.porta.y} r={4} />
          </g>
        );
      })}
      {nomes.map(({ chave, ...n }) => <Rotulo key={chave} {...n} />)}
    </svg>
  );
}
