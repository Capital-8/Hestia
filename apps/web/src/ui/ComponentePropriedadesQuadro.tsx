import { useMemo, useState, type ReactElement } from 'react';
import {
  ANGULO_ESPELHO_QUADRO_MAX,
  ANGULO_PORTA_QUADRO_MAX,
  ID_QUADRO_ELETRICO,
  MODULOS_DIN,
  TIPOS_MODULO_QUADRO_TODOS,
  colisaoDaPortaDoQuadro,
  correntesDoTipoModulo,
  correntePadraoDoTipo,
  parametrosDeMontagemDoQuadro,
  polosPadraoDoTipo,
  posicoesPorTrilhoDe,
  problemasDosModulosQuadro,
  trilhosPorModulosDin,
  valoresDaPortaDoQuadro,
  type Component,
  type Familia,
  type ModuloQuadro,
  type TipoModuloQuadro,
} from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Alternar, Aviso, Botao, CampoNumero, CampoTexto, Deslizante, Dica, LinhaCampo, Lista, Secao, Vazio } from './kit/index.ts';
import { aplicarValorDeParametro, alternarEspelhoDoQuadro, alternarPortaDoQuadro } from './componentPropAcoes.ts';
import { QuadroMontagemSecao } from './QuadroMontagemSecao.tsx';
import './quadroPropriedades.css';

/*
 * Painel "Montagem" do quadro de distribuição: vista frontal 2D com arrastar do catálogo, edição com desfazer,
 * auto-montagem com resumo antes de aplicar, validações, lista de materiais e o painel interno anterior (lista de
 * módulos e porta/espelho). Só controles do kit e textos dos sete idiomas.
 */

interface Props {
  familia: Familia;
  components: readonly Component[];
}

const TIPOS: readonly TipoModuloQuadro[] = TIPOS_MODULO_QUADRO_TODOS;
const SESSAO_PORTA = { chave: 'quadro-porta-angulo' } as const;
const SESSAO_ESPELHO = { chave: 'quadro-espelho-angulo' } as const;

function proximoId(modulos: readonly ModuloQuadro[]): string {
  const usados = new Set(modulos.map((m) => m.id));
  let n = 1;
  while (usados.has(`m${n}`)) n += 1;
  return `m${n}`;
}

export function ComponentePropriedadesQuadro({ familia, components }: Props): ReactElement | null {
  const p = useProject();
  const { t } = useT();
  const [tipo, setTipo] = useState<TipoModuloQuadro>('1P');
  const [polos, setPolos] = useState(1);
  const [corrente, setCorrente] = useState(16);
  const [circuito, setCircuito] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const unica = components.length === 1 ? components[0] : undefined;
  const montagem = useMemo(() => {
    const base = unica ?? components[0];
    const q = base ? parametrosDeMontagemDoQuadro(p, base) : { modulosDIN: 12, montagem: 'embutir' as const };
    return { ...q, trilhos: trilhosPorModulosDin(q.modulosDIN), porTrilho: posicoesPorTrilhoDe(q.modulosDIN) };
  }, [p, unica, components]);
  const modulos = unica?.modulos ?? [];
  const correntes = correntesDoTipoModulo(tipo, corrente);

  if (familia.id !== ID_QUADRO_ELETRICO) return null;
  const porta = unica ? valoresDaPortaDoQuadro(p, unica) : null;
  const colisao = unica ? colisaoDaPortaDoQuadro(p, unica) : null;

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

  const mostrarErro = (msg: string): void => {
    setErro(msg);
    useUi.setState({ status: msg });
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
      mostrarErro(problema.mensagem);
      return;
    }
    executar(() => editor.store.exec({ type: 'addModuloQuadro', quadroId: unica.id, modulo: novo }));
    setCircuito('');
  };

  const remover = (moduloId: string): void => {
    if (!unica) return;
    executar(() => editor.store.exec({ type: 'removeModuloQuadro', quadroId: unica.id, moduloId }));
    if (selecionadoId === moduloId) setSelecionadoId(null);
  };

  const mover = (moduloId: string, indice: number): void => {
    if (!unica || indice < 0 || indice >= modulos.length) return;
    executar(() => editor.store.exec({ type: 'moveModuloQuadro', quadroId: unica.id, moduloId, indice }));
  };

  const rotuloTipo = (m: TipoModuloQuadro): string => t(`qx_tipo_${m}` as keyof Dict);

  const gravarParametro = (paramId: string, valor: string | number | boolean, sessao?: object): void => {
    if (!unica) return;
    const r = aplicarValorDeParametro(editor.store, [unica.id], paramId, valor, sessao);
    if (!r.ok) mostrarErro(r.erro);
    else setErro(null);
  };

  const alternarPorta = (): void => {
    if (!unica) return;
    executar(() => alternarPortaDoQuadro(editor.store, [unica.id]));
  };

  const alternarEspelho = (): void => {
    if (!unica) return;
    executar(() => alternarEspelhoDoQuadro(editor.store, [unica.id]));
  };

  return (
    <>
    <QuadroMontagemSecao
      projeto={p}
      componente={unica}
      mostrarInterior={!!porta?.mostrarInterior || (porta?.anguloPorta ?? 0) > 0}
      onAlternarInterior={() => gravarParametro('mostrarInterior', !(porta?.mostrarInterior ?? false))}
    />
    <Secao titulo={t('qx_grp_porta')} recolhivel aberta estadoId="quadro.porta-espelho">
      {!unica || !porta ? (
        <Dica>{t('qx_uma_instancia')}</Dica>
      ) : (
        <>
          <div className="qp-acoes">
            <Botao variante="secondary" ligado={porta.anguloPorta > 0 || porta.mostrarInterior} onClick={alternarPorta}>
              {porta.anguloPorta > 0 || porta.mostrarInterior ? t('qx_fechar_porta') : t('qx_abrir_porta')}
            </Botao>
            <Botao variante="secondary" ligado={porta.anguloEspelho > 0} onClick={alternarEspelho}>
              {porta.anguloEspelho > 0 ? t('qx_fechar_espelho') : t('qx_abrir_espelho')}
            </Botao>
          </div>
          <LinhaCampo rotulo={t('qx_angulo_porta')} unidade="°">
            {(id) => (
              <Deslizante
                id={id}
                className="qp-range"
                min={0}
                max={ANGULO_PORTA_QUADRO_MAX}
                step={1}
                value={porta.anguloPorta}
                ariaLabel={t('qx_angulo_porta')}
                onChange={(v) => gravarParametro('anguloPorta', v, SESSAO_PORTA)}
              />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('qx_lado_dobradica')}>
            {(id) => (
              <Lista
                id={id}
                value={porta.ladoDobradica}
                opcoes={[
                  { valor: 'esquerda', rotulo: t('qx_lado_esquerda') },
                  { valor: 'direita', rotulo: t('qx_lado_direita') },
                ]}
                onChange={(v) => gravarParametro('ladoDobradica', v === 'direita' ? 'direita' : 'esquerda')}
              />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('qx_porta_transparente')}>
            {(id) => (
              <Alternar id={id} checked={porta.portaTransparente} ariaLabel={t('qx_porta_transparente')} onChange={(v) => gravarParametro('portaTransparente', v)} />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('qx_angulo_espelho')} unidade="°">
            {(id) => (
              <Deslizante
                id={id}
                className="qp-range"
                min={0}
                max={ANGULO_ESPELHO_QUADRO_MAX}
                step={1}
                value={porta.anguloEspelho}
                ariaLabel={t('qx_angulo_espelho')}
                onChange={(v) => gravarParametro('anguloEspelho', v, SESSAO_ESPELHO)}
              />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('qx_lado_espelho')}>
            {(id) => (
              <Lista
                id={id}
                value={porta.ladoEspelho}
                opcoes={[
                  { valor: 'lateral', rotulo: t('qx_lado_espelho_lateral') },
                  { valor: 'superior', rotulo: t('qx_lado_espelho_superior') },
                ]}
                onChange={(v) => gravarParametro('ladoEspelho', v === 'superior' ? 'superior' : 'lateral')}
              />
            )}
          </LinhaCampo>
          <Dica>{t('qx_dica_espelho')}</Dica>
          {colisao?.colide && <Aviso nivel="aviso">{t('qx_colisao_porta')}</Aviso>}
        </>
      )}
    </Secao>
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
                    setPolos(polosPadraoDoTipo(escolhido));
                    setCorrente(correntePadraoDoTipo(escolhido));
                  }}
                />
              )}
            </LinhaCampo>
            <LinhaCampo rotulo={t('qx_polos')}>
              {(id) => <CampoNumero id={id} value={polos} decimals={0} min={1} max={4} onCommit={setPolos} />}
            </LinhaCampo>
            <LinhaCampo rotulo={t('qx_corrente')}>
              {(id) => (
                <Lista
                  id={id}
                  value={String(corrente)}
                  opcoes={correntes.map((a) => ({ valor: String(a), rotulo: `${a} A` }))}
                  onChange={(v) => setCorrente(Number(v))}
                />
              )}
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
    </>
  );
}
