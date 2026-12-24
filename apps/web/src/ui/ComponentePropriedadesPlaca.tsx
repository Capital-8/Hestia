import { useMemo, useState, type ReactElement } from 'react';
import { resolverComponente } from '@hestia/engine';
import {
  CONTEUDOS_PLACA,
  FACES_PLACA,
  MONTAGENS_PLACA,
  MODOS_FACE,
  TAMANHOS_PADRAO_PLACA,
  TECNOLOGIAS_FACE,
  avisoIdiomaTextoPlaca,
  faceParaSvg,
  facePlaca,
  type Component,
  type ConteudoPlaca,
  type FaceDaPlaca,
  type Familia,
  type Lang,
  type ModoFace,
  type MontagemPlaca,
  type TecnologiaFace,
} from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { useT, type Dict } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Group, Row } from './fields.tsx';
import { Aviso, Botao, CampoNumero, CampoTexto, Dica, Lista, Segmentado } from './kit/index.ts';
import { aplicarTextoPlacaTodasIguais, aplicarTamanhoPlaca, completarConteudosDaPlaca, ehFamiliaPlaca, reposicionarPlacaMontagem, tamanhoPresetDe } from './placaPropriedades.ts';
import { aplicarValorDeParametro, comumDe, metrosParaMilimetros, milimetrosParaMetros } from './componentPropAcoes.ts';
import './placaPropriedades.css';

/*
 * Painel da placa de sinalização: escolha do conteúdo com miniatura, modo, tecnologia, face, montagem, tamanho
 * (padrões + livre), os dois textos e "aplicar o texto às placas iguais". Usa só os controles do kit, cada mudança é
 * uma transação (um desfazer) e as opções vêm da própria lista única de conteúdos/tamanhos do modelo.
 */

interface Props {
  familia: Familia;
  components: readonly Component[];
}

const MINIATURAS = new Map<string, string>();

function miniaturaDe(conteudo: ConteudoPlaca, lang: Lang, tecnologia: TecnologiaFace): string {
  const chave = `${conteudo}|${lang}|${tecnologia}`;
  const guardada = MINIATURAS.get(chave);
  if (guardada !== undefined) return guardada;
  const svg = faceParaSvg(facePlaca({ conteudo, modo: 'figura', lang, largura: 160, altura: 100, tecnologia }));
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  MINIATURAS.set(chave, url);
  return url;
}

const executar = (acao: () => void): void => {
  try {
    acao();
  } catch (e) {
    useUi.setState({ status: e instanceof Error ? e.message : { key: 'mov_op_recusada' } });
  }
};

export function ComponentePropriedadesPlaca({ familia, components }: Props): ReactElement | null {
  const p = useProject();
  const { t, lang } = useT();
  const [erro, setErro] = useState<string | null>(null);
  const [avisoAplicar, setAvisoAplicar] = useState<string | null>(null);
  const ids = useMemo(() => components.map((c) => c.id), [components]);
  const resolvidos = useMemo(() => components.map((c) => resolverComponente(p, c).env), [p, components]);
  const base = resolvidos.length > 0 ? resolvidos : [{}];
  const comum = <T,>(obter: (e: Record<string, unknown>) => T) => comumDe(base, obter);
  const conteudo = comum((e) => String(e.conteudo ?? 'saida_direita')) as { valor: ConteudoPlaca; misto: boolean };
  const modo = comum((e) => String(e.modo ?? 'figura')) as { valor: ModoFace; misto: boolean };
  const tecnologia = comum((e) => String(e.tecnologia ?? 'fotoluminescente')) as { valor: TecnologiaFace; misto: boolean };
  const face = comum((e) => String(e.face ?? 'simples')) as { valor: FaceDaPlaca; misto: boolean };
  const montagem = comum((e) => String(e.montagem ?? 'parede')) as { valor: MontagemPlaca; misto: boolean };
  const largura = comum((e) => (typeof e.L === 'number' ? e.L : 300));
  const altura = comum((e) => (typeof e.A === 'number' ? e.A : 150));
  const hInst = comum((e) => (typeof e.hInst === 'number' ? e.hInst : 0));
  const fluxo = comum((e) => (typeof e.fluxo === 'number' ? e.fluxo : 30));
  const potencia = comum((e) => (typeof e.potencia === 'number' ? e.potencia : 3));
  const alturaAnot = comum((e) => (typeof e.alturaAnot === 'number' ? e.alturaAnot : hInst.valor / 1000));
  const texto = comum((e) => (typeof e.texto === 'string' ? e.texto : ''));
  const texto2 = comum((e) => (typeof e.texto2 === 'string' ? e.texto2 : ''));
  const langProjeto: Lang = p.lang ?? lang;
  const tecnologiaMistaOuValor: TecnologiaFace = tecnologia.misto ? 'fotoluminescente' : tecnologia.valor;
  const miniaturas = useMemo(
    () => CONTEUDOS_PLACA.map((c) => ({
      conteudo: c,
      url: miniaturaDe(c, langProjeto, tecnologiaMistaOuValor),
      rotulo: t(`placa_c_${c}` as keyof Dict),
    })),
    [langProjeto, tecnologiaMistaOuValor, t],
  );
  if (components.length === 0) return null;
  const conteudoEfetivo: ConteudoPlaca = conteudo.misto ? 'saida_direita' : conteudo.valor;

  const gravar = (id: string, valor: string | number): void => {
    if (id === 'montagem' && typeof valor === 'string' && ids.every((cid) => reposicionarPlacaMontagem(editor.store, cid, valor as MontagemPlaca))) {
      setErro(null);
      setAvisoAplicar(null);
      return;
    }
    let r = { ok: true } as ReturnType<typeof aplicarValorDeParametro>;
    editor.store.transaction('mov_undo_parametro', () => {
      if (id === 'conteudo') completarConteudosDaPlaca(editor.store, ids, String(valor));
      r = aplicarValorDeParametro(editor.store, ids, id, valor);
    });
    if (!r.ok) setErro(r.erro);
    else { setErro(null); setAvisoAplicar(null); }
  };
  const textoEfetivo = texto.misto ? '' : texto.valor;
  const avisoIdioma = avisoIdiomaTextoPlaca(conteudoEfetivo, textoEfetivo, langProjeto);
  const preset = largura.misto || altura.misto ? 'livre' : tamanhoPresetDe(largura.valor, altura.valor);
  const opcoesTamanho = [
    ...TAMANHOS_PADRAO_PLACA.map((x) => ({ valor: x.id, rotulo: `${x.largura} × ${x.altura} mm` })),
    { valor: 'livre', rotulo: t('placa_tamanho_livre') },
  ];

  const trocarPreset = (idTamanho: string): void => {
    const presetEscolhido = TAMANHOS_PADRAO_PLACA.find((x) => x.id === idTamanho);
    if (!presetEscolhido) return;
    executar(() => {
      if (aplicarTamanhoPlaca(editor.store, ids, presetEscolhido.largura, presetEscolhido.altura)) {
        setErro(null);
        setAvisoAplicar(null);
      }
    });
  };

  if (!ehFamiliaPlaca(familia)) return null;

  return (
    <>
      <Group title={t('placa_grp_placa')} stateKey="placa-sinalizacao">
        <Row label={t('placa_conteudo')}>
          <div className="placa-grade" role="group" aria-label={t('placa_conteudo')}>
            {miniaturas.map((m) => (
              <button
                key={m.conteudo}
                type="button"
                className={`placa-mini${!conteudo.misto && conteudo.valor === m.conteudo ? ' on' : ''}`}
                aria-pressed={!conteudo.misto && conteudo.valor === m.conteudo}
                aria-label={m.rotulo}
                title={m.rotulo}
                onClick={() => gravar('conteudo', m.conteudo)}
              >
                <img src={m.url} alt="" />
                <span className="placa-mini-txt">{m.rotulo}</span>
              </button>
            ))}
          </div>
        </Row>
        <Row label={t('placa_modo')}>
          <Segmentado
            ariaLabel={t('placa_modo')}
            value={modo.misto ? 'figura' : modo.valor}
            opcoes={MODOS_FACE.map((x) => ({ valor: x, rotulo: t(x === 'figura' ? 'placa_modo_figura' : x === 'texto' ? 'placa_modo_texto' : 'placa_modo_figura_texto') }))}
            onChange={(v) => gravar('modo', v)}
          />
        </Row>
        <Row label={t('placa_montagem')} htmlFor="p-placa-montagem">
          <Lista
            id="p-placa-montagem"
            ariaLabel={t('placa_montagem')}
            value={montagem.misto ? 'parede' : montagem.valor}
            opcoes={MONTAGENS_PLACA.map((x) => ({
              valor: x,
              rotulo: t(x === 'sobre_porta' ? 'placa_mont_sobre_porta' : x === 'bandeira' ? 'placa_mont_bandeira' : x === 'suspensa' ? 'placa_mont_suspensa' : 'placa_mont_parede'),
            }))}
            onChange={(v) => gravar('montagem', v)}
          />
        </Row>
        <Row label={t('placa_tamanho')} htmlFor="p-placa-tamanho">
          <Lista
            id="p-placa-tamanho"
            ariaLabel={t('placa_tamanho')}
            value={preset}
            opcoes={opcoesTamanho}
            onChange={trocarPreset}
            ajustar
          />
        </Row>
        <Row label={t('placa_texto')} htmlFor="p-placa-texto">
          <CampoTexto
            id="p-placa-texto"
            value={texto.misto ? '' : texto.valor}
            mixed={texto.misto}
            onCommit={(v) => gravar('texto', v)}
          />
        </Row>
        <Row label={t('placa_texto2')} htmlFor="p-placa-texto2">
          <CampoTexto
            id="p-placa-texto2"
            value={texto2.misto ? '' : texto2.valor}
            mixed={texto2.misto}
            onCommit={(v) => gravar('texto2', v)}
          />
        </Row>
        {!montagem.misto && montagem.valor === 'suspensa' && <Aviso nivel="aviso">{t('placa_pos_suspensa')}</Aviso>}
        {avisoIdioma && <Aviso nivel="aviso">{t('placa_aviso_idioma')}</Aviso>}
      </Group>
      <Group title={t('m31_mais_opcoes')} stateKey="placa-mais-opcoes" open={false}>
        <Row label={t('placa_tecnologia')}>
          <Segmentado
            ariaLabel={t('placa_tecnologia')}
            value={tecnologia.misto ? 'fotoluminescente' : tecnologia.valor}
            opcoes={TECNOLOGIAS_FACE.map((x) => ({ valor: x, rotulo: t(x === 'iluminada' ? 'placa_tec_ilum' : 'placa_tec_foto') }))}
            onChange={(v) => gravar('tecnologia', v)}
          />
        </Row>
        <Row label={t('placa_face')}>
          <Segmentado
            ariaLabel={t('placa_face')}
            value={face.misto ? 'simples' : face.valor}
            opcoes={FACES_PLACA.map((x) => ({ valor: x, rotulo: t(x === 'dupla' ? 'placa_face_dupla' : 'placa_face_simples') }))}
            onChange={(v) => gravar('face', v)}
          />
        </Row>
        <Row label={t('placa_largura')} htmlFor="p-placa-largura">
          <CampoNumero
            id="p-placa-largura"
            quantity="length"
            min={0.001}
            max={6}
            value={largura.misto ? null : milimetrosParaMetros(largura.valor)}
            mixed={largura.misto}
            onCommit={(v) => gravar('L', metrosParaMilimetros(v))}
          />
        </Row>
        <Row label={t('placa_altura')} htmlFor="p-placa-altura">
          <CampoNumero
            id="p-placa-altura"
            quantity="length"
            min={0.001}
            max={6}
            value={altura.misto ? null : milimetrosParaMetros(altura.valor)}
            mixed={altura.misto}
            onCommit={(v) => gravar('A', metrosParaMilimetros(v))}
          />
        </Row>
        <Row label={t('placa_h_inst')} htmlFor="p-placa-hinst">
          <CampoNumero
            id="p-placa-hinst"
            quantity="length"
            min={0}
            max={3}
            value={hInst.misto ? null : milimetrosParaMetros(hInst.valor)}
            mixed={hInst.misto}
            onCommit={(v) => gravar('hInst', metrosParaMilimetros(v))}
          />
        </Row>
        {(tecnologia.misto || tecnologia.valor === 'iluminada') && (
          <>
            <Row label={t('placa_fluxo')} htmlFor="p-placa-fluxo">
              <CampoNumero
                id="p-placa-fluxo"
                min={0}
                max={5000}
                value={fluxo.misto ? null : fluxo.valor}
                mixed={fluxo.misto}
                onCommit={(v) => gravar('fluxo', v)}
              />
            </Row>
            <Row label={t('placa_potencia')} htmlFor="p-placa-potencia">
              <CampoNumero
                id="p-placa-potencia"
                min={0}
                max={500}
                value={potencia.misto ? null : potencia.valor}
                mixed={potencia.misto}
                onCommit={(v) => gravar('potencia', v)}
              />
            </Row>
            <Row label={t('placa_altura_anot')} htmlFor="p-placa-altura-anot">
              <CampoNumero
                id="p-placa-altura-anot"
                quantity="length"
                min={0}
                max={20}
                value={alturaAnot.misto ? null : alturaAnot.valor}
                mixed={alturaAnot.misto}
                onCommit={(v) => gravar('alturaAnot', v)}
              />
            </Row>
          </>
        )}
        {erro && <Aviso nivel="erro">{erro}</Aviso>}
        <Dica>{t('placa_aplicar_texto_dica')}</Dica>
        <div className="placa-linha">
          <Botao
            variante="small"
            title={t('placa_aplicar_texto_dica')}
            onClick={() => {
              executar(() => {
                const n = aplicarTextoPlacaTodasIguais(editor.store, ids);
                setAvisoAplicar(t('placa_aplicar_texto_status', { n }));
              });
            }}
          >
            {t('placa_aplicar_texto')}
          </Botao>
        </div>
        {avisoAplicar && <Dica>{avisoAplicar}</Dica>}
      </Group>
    </>
  );
}
