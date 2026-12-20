import { ESPESSURA_PADRAO_SIMBOLO_MM, linhasDeHachura, type PontoSimbolo, type PrimitivoDesenhoSimbolo } from '@hestia/model';
import type { ReactElement } from 'react';

/*
 * Forma SVG de um primitivo do desenho (mm de papel; Y invertido). Usada pela tela de edição e pela prévia para que
 * as duas mostrem exatamente o mesmo desenho. Cor pela classe da paleta (CSS) e espessura em mm de papel no atributo.
 */

const xy = (x: number, y: number): [number, number] => [x, -y];

function caminhoArco(cx: number, cy: number, r: number, inicio: number, fim: number): string {
  const passos = 24;
  const partes: string[] = [];
  for (let i = 0; i <= passos; i++) {
    const a = ((inicio + ((fim - inicio) * i) / passos) * Math.PI) / 180;
    const [x, y] = xy(cx + r * Math.cos(a), cy + r * Math.sin(a));
    partes.push(`${i === 0 ? 'M' : 'L'}${x} ${y}`);
  }
  return partes.join(' ');
}

function pontosElipse(cx: number, cy: number, rx: number, ry: number, rotGraus: number): string {
  const rot = (rotGraus * Math.PI) / 180;
  const cos = Math.cos(rot); const sen = Math.sin(rot);
  const partes: string[] = [];
  for (let i = 0; i < 36; i++) {
    const a = (2 * Math.PI * i) / 36;
    const x = rx * Math.cos(a); const y = ry * Math.sin(a);
    const [sx, sy] = xy(cx + x * cos - y * sen, cy + x * sen + y * cos);
    partes.push(`${sx},${sy}`);
  }
  return partes.join(' ');
}

const pontos = (lista: readonly PontoSimbolo[]): string => lista.map(([x, y]) => xy(x, y).join(',')).join(' ');

export interface FormaSimboloProps {
  primitivo: PrimitivoDesenhoSimbolo;
  chave?: string;
  classeExtra?: string;
}

export function FormaSimbolo({ primitivo: p, chave, classeExtra = '' }: FormaSimboloProps): ReactElement {
  const w = p.traco ?? ESPESSURA_PADRAO_SIMBOLO_MM;
  const cor = p.cor ?? 'tinta';
  const base = `ed-prim ed-cor-${cor}${p.tracejado ? ' ed-tracejado' : ''}${classeExtra ? ` ${classeExtra}` : ''}`;
  const dash = p.tracejado ? { strokeDasharray: `${w * 3} ${w * 2}` } : {};
  switch (p.tipo) {
    case 'linha': {
      const [x1, y1] = xy(p.de[0], p.de[1]);
      const [x2, y2] = xy(p.ate[0], p.ate[1]);
      return <g key={chave} className={base}><line className="ed-stroke" x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={w} {...dash} /></g>;
    }
    case 'polilinha':
      return (
        <g key={chave} className={base}>
          {p.fechada
            ? <polygon className="ed-stroke" points={pontos(p.pontos)} strokeWidth={w} {...dash} />
            : <polyline className="ed-stroke" points={pontos(p.pontos)} strokeWidth={w} {...dash} />}
        </g>
      );
    case 'retangulo': {
      const x = Math.min(p.de[0], p.ate[0]);
      const y = Math.min(p.de[1], p.ate[1]);
      const wdt = Math.abs(p.ate[0] - p.de[0]);
      const hgt = Math.abs(p.ate[1] - p.de[1]);
      return <g key={chave} className={base}><rect className="ed-stroke" x={x} y={-(y + hgt)} width={wdt} height={hgt} strokeWidth={w} {...dash} /></g>;
    }
    case 'circulo': {
      const [cx, cy] = xy(p.centro[0], p.centro[1]);
      return <g key={chave} className={base}><circle className="ed-stroke" cx={cx} cy={cy} r={p.raio} strokeWidth={w} {...dash} /></g>;
    }
    case 'arco': {
      return <g key={chave} className={base}><path className="ed-stroke" d={caminhoArco(p.centro[0], p.centro[1], p.raio, p.deGraus, p.ateGraus)} strokeWidth={w} {...dash} /></g>;
    }
    case 'elipse': {
      return <g key={chave} className={base}><polyline className="ed-stroke" points={pontosElipse(p.centro[0], p.centro[1], p.raioX, p.raioY, p.rotacaoGraus ?? 0)} strokeWidth={w} {...dash} /></g>;
    }
    case 'poligono':
      return (
        <g key={chave} className={base}>
          <polygon className={`ed-fill${p.borda === false ? ' ed-fill-sem-borda' : ''}`} points={pontos(p.pontos)} strokeWidth={w} {...dash} />
        </g>
      );
    case 'preenchimento': {
      const cheio = p.preenchimento !== false;
      const borda = p.borda === true;
      return (
        <g key={chave} className={base}>
          <polygon className={cheio ? `ed-fill${borda ? '' : ' ed-fill-sem-borda'}` : (borda ? 'ed-stroke' : 'ed-vazio')} points={pontos(p.pontos)} strokeWidth={w} {...dash} />
        </g>
      );
    }
    case 'texto': {
      const [x, y] = xy(p.posicao[0], p.posicao[1]);
      return <g key={chave} className={base}><text className="ed-texto" x={x} y={y} fontSize={p.altura} {...dash}>{p.texto}</text></g>;
    }
    case 'hachura': {
      const linhas = linhasDeHachura(p.pontos, p.espacamento ?? 1.5, p.anguloGraus ?? 45);
      return (
        <g key={chave} className={base}>
          {linhas.map(([a, b], i) => {
            const [x1, y1] = xy(a[0], a[1]);
            const [x2, y2] = xy(b[0], b[1]);
            return <line key={i} className="ed-stroke" x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={w} {...dash} />;
          })}
        </g>
      );
    }
  }
}
