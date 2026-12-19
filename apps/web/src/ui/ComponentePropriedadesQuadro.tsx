import { useMemo, useState, type ReactElement } from 'react';
import {
  ID_QUADRO_ELETRICO,
  MODULOS_DIN,
  TIPOS_MODULO_QUADRO,
  parametrosDeMontagemDoQuadro,
  posicoesPorTrilhoDe,
  problemasDosModulosQuadro,
  trilhosPorModulosDin,
  type Component,
  type Familia,
  type ModuloQuadro,
  type TipoModuloQuadro,
} from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Aviso, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao, Vazio } from './kit/index.ts';
import './quadroPropriedades.css';

/*
 * Painel "Montagem interna" do quadro de distribuição (ficha elet-quadro): lista os módulos DIN da instância com botões
 * de adicionar, remover, subir e descer. Cada ação é um comando próprio (`addModuloQuadro`, `removeModuloQuadro`,
 * `moveModuloQuadro`) e entra no desfazer/refazer. Só usa os controles do kit e os textos dos sete idiomas.
 */

interface Props {
  familia: Familia;
  components: readonly Component[];
}

const TIPOS: readonly TipoModuloQuadro[] = TIPOS_MODULO_QUADRO;

function proximoId(modulos: readonly ModuloQuadro[]): string {
  const usados = new Set(modulos.map((m) => m.id));
  let n = 1;
  while (usados.has(`m${n}`)) n += 1;
  return `m${n}`;
}

const polosPadrao = (tipo: TipoModuloQuadro): number =>
  tipo === '1P' ? 1 : tipo === '2P' || tipo === 'DR2P' ? 2 : tipo === '3P' || tipo === 'GERAL' ? 3 : tipo === 'DR4P' ? 4 : 1;

export function ComponentePropriedadesQuadro({ familia, components }: Props): ReactElement | null {
  const p = useProject();
  const { t } = useT();
  const [tipo, setTipo] = useState<TipoModuloQuadro>('1P');
  const [polos, setPolos] = useState(1);
  const [corrente, setCorrente] = useState(16);
  const [circuito, setCircuito] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const unica = components.length === 1 ? components[0] : undefined;
  const montagem = useMemo(() => {
    const base = unica ?? components[0];
    const q = base ? parametrosDeMontagemDoQuadro(p, base) : { modulosDIN: 12, montagem: 'embutir' as const };
    return { ...q, trilhos: trilhosPorModulosDin(q.modulosDIN), porTrilho: posicoesPorTrilhoDe(q.modulosDIN) };
  }, [p, unica, components]);

  if (familia.id !== ID_QUADRO_ELETRICO) return null;
  const modulos = unica?.modulos ?? [];

  const executar = (acao: () => void): void => {
    try {
      acao();
      setErro(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErro(msg);
      useUi.setState({ status: msg });
    }
  };

  const adicionar = (): void => {
    if (!unica) return;
    const id = proximoId(modulos);
    const novo: ModuloQuadro = {
      id,
      tipo,
      polos,
      corrente,
      ...(circuito.trim() !== '' ? { circuitoId: circuito.trim() } : {}),
    };
    const problema = problemasDosModulosQuadro([...modulos, novo])[0];
    if (problema) {
      setErro(problema.mensagem);
      useUi.setState({ status: problema.mensagem });
      return;
    }
    executar(() => editor.store.exec({ type: 'addModuloQuadro', quadroId: unica.id, modulo: novo }));
    setCircuito('');
  };

  const remover = (moduloId: string): void => {
    if (!unica) return;
    executar(() => editor.store.exec({ type: 'removeModuloQuadro', quadroId: unica.id, moduloId }));
  };

  const mover = (moduloId: string, indice: number): void => {
    if (!unica || indice < 0 || indice >= modulos.length) return;
    executar(() => editor.store.exec({ type: 'moveModuloQuadro', quadroId: unica.id, moduloId, indice }));
  };

  const rotuloTipo = (m: TipoModuloQuadro): string => t(`qx_tipo_${m}` as keyof Dict);

  return (
    <Secao titulo={t('qx_grp_montagem')} recolhivel aberta estadoId="quadro.montagem-interna">
      {!unica ? (
        <Dica>{t('qx_uma_instancia')}</Dica>
      ) : (
        <>
          <div className="qp-resumo">{t('qx_resumo', { n: modulos.length, t: montagem.trilhos, p: MODULOS_DIN.includes(montagem.modulosDIN as (typeof MODULOS_DIN)[number]) ? montagem.modulosDIN : montagem.porTrilho * montagem.trilhos })}</div>
          {modulos.length === 0 ? (
            <Vazio>{t('qx_vazio')}</Vazio>
          ) : (
            <ul className="qp-lista">
              {modulos.map((m, i) => (
                <li className="qp-item" key={m.id}>
                  <div className="qp-item-txt">
                    <span className="qp-item-nome">{t('qx_modulo', { n: i + 1 })} · {rotuloTipo(m.tipo)}</span>
                    <span className="qp-item-meta">
                      {t('qx_polos')}: {m.polos} · {t('qx_corrente')}: {m.corrente} A · {m.circuitoId ? m.circuitoId : t('qx_circuito_nenhum')}
                    </span>
                  </div>
                  <div className="qp-item-acoes">
                    <Botao variante="small" disabled={i === 0} onClick={() => mover(m.id, i - 1)}>{t('qx_subir')}</Botao>
                    <Botao variante="small" disabled={i === modulos.length - 1} onClick={() => mover(m.id, i + 1)}>{t('qx_descer')}</Botao>
                    <Botao variante="small" onClick={() => remover(m.id)}>{t('qx_remover')}</Botao>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="qp-form">
            <LinhaCampo rotulo={t('qx_tipo')}>
              {(id) => (
                <Lista
                  id={id}
                  value={tipo}
                  opcoes={TIPOS.map((tipoOpcao) => ({ valor: tipoOpcao, rotulo: rotuloTipo(tipoOpcao) }))}
                  onChange={(v) => {
                    const escolhido = TIPOS.find((x) => x === v) ?? '1P';
                    setTipo(escolhido);
                    setPolos(polosPadrao(escolhido));
                  }}
                />
              )}
            </LinhaCampo>
            <LinhaCampo rotulo={t('qx_polos')}>
              {(id) => <CampoNumero id={id} value={polos} decimals={0} min={1} max={4} onCommit={setPolos} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('qx_corrente')}>
              {(id) => <CampoNumero id={id} value={corrente} decimals={1} min={0.5} max={2000} onCommit={setCorrente} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('qx_circuito')}>
              {(id) => <CampoTexto id={id} value={circuito} onCommit={setCircuito} placeholder={t('qx_circuito_nenhum')} />}
            </LinhaCampo>
            <div className="qp-form-acoes">
              <Botao variante="primary" onClick={adicionar}>{t('qx_adicionar')}</Botao>
            </div>
          </div>
          <Dica>{t('qx_dica')}</Dica>
          {erro && <Aviso nivel="erro">{erro}</Aviso>}
        </>
      )}
    </Secao>
  );
}
