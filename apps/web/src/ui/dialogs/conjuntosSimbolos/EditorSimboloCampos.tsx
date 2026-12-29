import {
  ALTURA_MINIMA_TEXTO_PAPEL_MM, substituirPrimitivoDesenho,
  type DesenhoSimbolo, type PontoSimbolo, type PrimitivoDesenhoSimbolo,
} from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { Alternar, Botao, CampoNumero, CampoTexto } from '../../kit/index.ts';
import { FormaSimbolo } from './EditorSimboloForma.tsx';
import { numeroCurto, ROTULO_PRIMITIVO } from './editorSimboloApoio.ts';

/*
 * Campos do primitivo selecionado (primeiro da seleção): coordenadas, raios, ângulos, texto, vértices e bandeiras.
 * Cada commit grava UM passo pelo editor; altura de texto nunca fica abaixo de 1,4 mm de papel.
 */

function Num({ rotulo, valor, onChange, desabilitado }: { rotulo: string; valor: number; onChange: (v: number) => void; desabilitado?: boolean }): ReactElement {
  return (
    <label className="ed-campo">
      <span className="ed-rotulo">{rotulo}</span>
      <CampoNumero value={valor} decimals={3} onCommit={onChange} disabled={desabilitado} />
    </label>
  );
}

function comPonto(p: PrimitivoDesenhoSimbolo, k: number, eixo: 0 | 1, valor: number): PrimitivoDesenhoSimbolo {
  const copia = JSON.parse(JSON.stringify(p)) as PrimitivoDesenhoSimbolo;
  const v = numeroCurto(valor);
  const trocar = (pt: PontoSimbolo): PontoSimbolo => (eixo === 0 ? [v, pt[1]] : [pt[0], v]);
  switch (copia.tipo) {
    case 'linha':
    case 'retangulo':
      if (k === 0) copia.de = trocar(copia.de); else copia.ate = trocar(copia.ate);
      break;
    case 'polilinha':
    case 'poligono':
    case 'preenchimento':
    case 'hachura':
      if (copia.pontos[k]) copia.pontos[k] = trocar(copia.pontos[k]!);
      break;
    case 'circulo':
    case 'arco':
    case 'elipse':
      copia.centro = trocar(copia.centro);
      break;
    case 'texto':
      copia.posicao = trocar(copia.posicao);
      break;
  }
  return copia;
}

export interface EditorSimboloCamposProps {
  desenho: DesenhoSimbolo;
  indice: number;
  desabilitado?: boolean;
  aoAplicar: (novo: DesenhoSimbolo) => void;
}

export function EditorSimboloCampos({ desenho, indice, desabilitado, aoAplicar }: EditorSimboloCamposProps): ReactElement {
  const { t } = useT();
  const p = desenho.primitivos[indice];
  if (!p) return <p className="ed-dica">{t('es_sem_selecao')}</p>;

  const gravar = (novo: PrimitivoDesenhoSimbolo): void => {
    const d = substituirPrimitivoDesenho(desenho, indice, novo);
    if (d !== desenho) aoAplicar(d);
  };

  const vertices = (lista: PontoSimbolo[], min: number): ReactElement => (
    <div className="ed-vertices">
      {lista.map((pt, k) => (
        <div key={k} className="ed-vertice">
          <strong className="ed-rotulo">{t('es_vertice', { n: k + 1 })}</strong>
          <Num rotulo={t('es_x')} valor={pt[0]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, k, 0, v))} />
          <Num rotulo={t('es_y')} valor={pt[1]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, k, 1, v))} />
          <Botao variante="small" disabled={desabilitado || lista.length <= min} onClick={() => {
            const copia = JSON.parse(JSON.stringify(p)) as PrimitivoDesenhoSimbolo;
            if (copia.tipo === 'polilinha' || copia.tipo === 'poligono' || copia.tipo === 'preenchimento' || copia.tipo === 'hachura') {
              copia.pontos = copia.pontos.filter((_, j) => j !== k);
              gravar(copia);
            }
          }}>{t('es_remover_vertice')}</Botao>
        </div>
      ))}
      <Botao variante="small" disabled={desabilitado} onClick={() => {
        const copia = JSON.parse(JSON.stringify(p)) as PrimitivoDesenhoSimbolo;
        if (copia.tipo === 'polilinha' || copia.tipo === 'poligono' || copia.tipo === 'preenchimento' || copia.tipo === 'hachura') {
          const ultimo = copia.pontos[copia.pontos.length - 1] ?? [0, 0];
          copia.pontos = [...copia.pontos, [numeroCurto(ultimo[0] + 1), numeroCurto(ultimo[1])]];
          gravar(copia);
        }
      }}>{t('es_adicionar_vertice')}</Botao>
    </div>
  );

  return (
    <div className="ed-campos">
      <div className="ed-campos-titulo">
        <FormaSimbolo primitivo={p} chave="mini" />
        <strong>{t('es_primitivo_n', { n: indice + 1, tipo: t(ROTULO_PRIMITIVO[p.tipo]) })}</strong>
      </div>
      {(p.tipo === 'linha' || p.tipo === 'retangulo') && (
        <div className="ed-grade">
          <Num rotulo={`${t('es_de')} ${t('es_x')}`} valor={p.de[0]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, 0, 0, v))} />
          <Num rotulo={`${t('es_de')} ${t('es_y')}`} valor={p.de[1]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, 0, 1, v))} />
          <Num rotulo={`${t('es_ate')} ${t('es_x')}`} valor={p.ate[0]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, 1, 0, v))} />
          <Num rotulo={`${t('es_ate')} ${t('es_y')}`} valor={p.ate[1]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, 1, 1, v))} />
        </div>
      )}
      {(p.tipo === 'circulo' || p.tipo === 'arco' || p.tipo === 'elipse') && (
        <div className="ed-grade">
          <Num rotulo={`${t('es_centro')} ${t('es_x')}`} valor={p.centro[0]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, 0, 0, v))} />
          <Num rotulo={`${t('es_centro')} ${t('es_y')}`} valor={p.centro[1]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, 0, 1, v))} />
          {p.tipo === 'elipse' ? (
            <>
              <Num rotulo={t('es_raio_x')} valor={p.raioX} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, raioX: Math.max(0.05, v) })} />
              <Num rotulo={t('es_raio_y')} valor={p.raioY} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, raioY: Math.max(0.05, v) })} />
              <Num rotulo={t('es_rotacao')} valor={p.rotacaoGraus ?? 0} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, rotacaoGraus: v })} />
            </>
          ) : (
            <Num rotulo={t('es_raio')} valor={p.raio} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, raio: Math.max(0.05, v) })} />
          )}
          {p.tipo === 'arco' && (
            <>
              <Num rotulo={t('es_angulo_ini')} valor={p.deGraus} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, deGraus: v })} />
              <Num rotulo={t('es_angulo_fim')} valor={p.ateGraus} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, ateGraus: v })} />
            </>
          )}
        </div>
      )}
      {p.tipo === 'polilinha' && (
        <>
          <div className="ed-linha">
            <Alternar checked={p.fechada === true} disabled={desabilitado} onChange={(v) => gravar({ ...p, ...(v ? { fechada: true } : { fechada: undefined }) })}>
              {t('es_fechada')}
            </Alternar>
          </div>
          {vertices(p.pontos, 2)}
        </>
      )}
      {(p.tipo === 'poligono' || p.tipo === 'preenchimento') && (
        <>
          {vertices(p.pontos, 3)}
          <div className="ed-linha">
            <Alternar checked={p.borda !== false} disabled={desabilitado} onChange={(v) => gravar({ ...p, borda: v })}>{t('es_borda')}</Alternar>
            {p.tipo === 'preenchimento' && (
              <Alternar checked={p.preenchimento !== false} disabled={desabilitado} onChange={(v) => gravar({ ...p, preenchimento: v })}>{t('es_preenchimento')}</Alternar>
            )}
          </div>
        </>
      )}
      {p.tipo === 'hachura' && (
        <>
          <div className="ed-grade">
            <Num rotulo={t('es_espacamento')} valor={p.espacamento ?? 1.5} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, espacamento: Math.max(0.1, v) })} />
            <Num rotulo={t('es_angulo_hachura')} valor={p.anguloGraus ?? 45} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, anguloGraus: v })} />
          </div>
          {vertices(p.pontos, 3)}
        </>
      )}
      {p.tipo === 'texto' && (
        <div className="ed-grade">
          <Num rotulo={`${t('es_posicao')} ${t('es_x')}`} valor={p.posicao[0]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, 0, 0, v))} />
          <Num rotulo={`${t('es_posicao')} ${t('es_y')}`} valor={p.posicao[1]} desabilitado={desabilitado} onChange={(v) => gravar(comPonto(p, 0, 1, v))} />
          <label className="ed-campo">
            <span className="ed-rotulo">{t('es_texto')}</span>
            <CampoTexto value={p.texto} disabled={desabilitado} onCommit={(v) => { if (v.trim() !== '') gravar({ ...p, texto: v.slice(0, 120) }); }} />
          </label>
          <Num rotulo={t('es_altura_texto')} valor={p.altura} desabilitado={desabilitado} onChange={(v) => gravar({ ...p, altura: Math.max(ALTURA_MINIMA_TEXTO_PAPEL_MM, v) })} />
        </div>
      )}
    </div>
  );
}
