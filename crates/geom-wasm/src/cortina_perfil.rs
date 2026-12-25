//! Perfil superior variável da parede cortina: topo em polilinha `(t, h)`, com trechos inclinados e degraus. Aqui ficam a leitura do topo, a altura em
//! cada `u` e o recorte de painéis e montantes sob ele.

use crate::cortina_tipos::TOL_POS;
use crate::secoes_cortina::SecoesCortina;

/// Área com sinal de um polígono simples em `(s, z)` (positiva se anti-horário).
pub fn area_poligono_sz(p: &[[f64; 2]]) -> f64 {
    if p.len() < 3 {
        return 0.0;
    }
    let s: f64 = (0..p.len()).map(|k| {
        let q = p[(k + 1) % p.len()];
        p[k][0] * q[1] - q[0] * p[k][1]
    }).sum();
    s / 2.0
}

/// Altura mínima aceita num ponto do perfil (1 cm).
const ALTURA_PERFIL_MIN: f64 = 0.01;

/// Sobra de painel com altura máxima menor que esta não vira peça (m).
const SOBRA_MINIMA: f64 = 0.02;

/// Altura do topo em `u`. Num degrau, `side < 0` dá a altura da esquerda e `side > 0`, a da direita; fora das pontas vale a altura da ponta.
pub fn top_at(p: &[[f64; 2]], u: f64, side: i32) -> f64 {
    // `k` = primeiro ponto depois de `u`, visto do lado pedido; os pontos em `u` ficam antes (direita) ou depois (esquerda) do corte.
    let k = p.partition_point(|q| if side < 0 { q[0] < u - 1e-9 } else { q[0] <= u + 1e-9 });
    if k == 0 {
        return p.first().map_or(0.0, |q| q[1]);
    }
    if k == p.len() {
        return p[k - 1][1];
    }
    let (a, b) = (p[k - 1], p[k]);
    if (b[0] - a[0]).abs() < 1e-9 {
        return b[1];
    }
    // Multiplica antes de dividir: a ordem das contas decide os empates na sobra mínima de 2 cm.
    let du = b[0] - a[0];
    a[1] + (b[1] - a[1]) * (u - a[0]).clamp(0.0, du.max(0.0)) / du
}

/// Topo restrito a `[ua, ub]`: a altura em `ua` (pela direita), os vértices de dentro (os dois de cada degrau) e a altura em `ub` (pela esquerda).
pub fn trecho(p: &[[f64; 2]], ua: f64, ub: f64) -> Vec<[f64; 2]> {
    let mut v = vec![[ua, top_at(p, ua, 1)]];
    v.extend(p.iter().filter(|q| q[0] > ua + 1e-9 && q[0] < ub - 1e-9).copied());
    v.push([ub, top_at(p, ub, -1)]);
    v
}

/// Remove pontos duplicados e pontos interiores colineares da polilinha `(t, h)`, preservando degraus verticais e extremos.
pub fn simplificar_perfil(pts: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut dedup: Vec<[f64; 2]> = Vec::with_capacity(pts.len());
    for &p in pts {
        if let Some(&ult) = dedup.last() {
            if (p[0] - ult[0]).abs() < 1e-9 && (p[1] - ult[1]).abs() < 1e-9 {
                continue;
            }
            if dedup.len() >= 2 && (p[0] - ult[0]).abs() < 1e-9 && (ult[0] - dedup[dedup.len() - 2][0]).abs() < 1e-9 {
                *dedup.last_mut().unwrap() = p;
                continue;
            }
        }
        dedup.push(p);
    }
    let mut out: Vec<[f64; 2]> = Vec::with_capacity(dedup.len());
    for p in dedup {
        while out.len() >= 2 {
            let a = out[out.len() - 2];
            let b = out[out.len() - 1];
            if b[0] > a[0] + 1e-9 && p[0] > b[0] + 1e-9 {
                let h_lin = a[1] + (p[1] - a[1]) * (b[0] - a[0]) / (p[0] - a[0]);
                if (b[1] - h_lin).abs() < 1e-6 {
                    out.pop();
                    continue;
                }
            }
            break;
        }
        out.push(p);
    }
    out
}

/// Topo da cortina `id` no trecho efetivo `r0..r0 + l` do eixo (comprimento cheio `l_raw`), em coordenadas locais `0..=l`; `None` sem topo próprio.
pub fn perfil_da_cortina(sec: &SecoesCortina, id: u32, r0: f64, l_raw: f64, l: f64) -> Option<Vec<[f64; 2]>> {
    let mut linhas: Vec<_> = sec.perfis_topo.values().filter(|x| x.cortina == id).collect();
    if linhas.len() < 2 {
        return None;
    }
    linhas.sort_by(|a, b| a.t.total_cmp(&b.t).then(a.ordem.cmp(&b.ordem)));
    let pts: Vec<[f64; 2]> = linhas.iter().map(|x| [x.t.clamp(0.0, l_raw), x.h.max(ALTURA_PERFIL_MIN)]).collect();
    // Os pontos do trecho ficam todos (um degrau bem na ponta guarda os dois lados); onde nenhum cai na ponta, entra a altura ali, constante fora do topo.
    let fim = r0 + l;
    let mut local: Vec<[f64; 2]> = pts.iter().filter(|q| q[0] > r0 - 1e-9 && q[0] < fim + 1e-9).map(|q| [q[0] - r0, q[1]]).collect();
    if local.first().is_none_or(|q| q[0] > 1e-9) {
        local.insert(0, [0.0, top_at(&pts, r0, 1)]);
    }
    if local.last().is_none_or(|q| q[0] < l - 1e-9) {
        local.push([l, top_at(&pts, fim, -1)]);
    }
    Some(simplificar_perfil(&local))
}

/// Área total da elevação sob a polilinha de perfil `p` (m²).
pub fn area_sob_perfil(p: &[[f64; 2]]) -> f64 {
    p.windows(2).map(|w| 0.5 * (w[0][1] + w[1][1]) * (w[1][0] - w[0][0]).max(0.0)).sum()
}

/// Limpa vértices repetidos e colineares de um polígono simples em `(s, z)` e garante orientação anti-horária.
pub fn limpar_sz(mut p: Vec<[f64; 2]>) -> Vec<[f64; 2]> {
    p.dedup_by(|a, b| (a[0] - b[0]).abs() < 1e-9 && (a[1] - b[1]).abs() < 1e-9);
    while p.len() > 1 && (p[0][0] - p[p.len() - 1][0]).abs() < 1e-9 && (p[0][1] - p[p.len() - 1][1]).abs() < 1e-9 {
        p.pop();
    }
    let mut mudou = true;
    while mudou && p.len() > 3 {
        mudou = false;
        let n = p.len();
        for k in 0..n {
            let (a, b, c) = (p[(k + n - 1) % n], p[k], p[(k + 1) % n]);
            let cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
            if cr.abs() < 1e-11 {
                p.remove(k);
                mudou = true;
                break;
            }
        }
    }
    if area_poligono_sz(&p) < 0.0 {
        p.reverse();
    }
    p
}

/// Perfil `snapped` limitado por tetos planos: `tetos` são `(u0, u1, z)` (colunas em que a fileira de cima da região existe: ali o painel da região para na
/// linha, não no perfil). Devolve a polilinha `(t, h)` = mínimo entre o perfil e o teto de cada coluna, com degraus onde o teto muda.
pub fn limitar_perfil(snapped: &[[f64; 2]], tetos: &[(f64, f64, f64)]) -> Vec<[f64; 2]> {
    if tetos.is_empty() || snapped.len() < 2 {
        return snapped.to_vec();
    }
    let mut ts: Vec<f64> = snapped.iter().map(|q| q[0]).collect();
    for &(a, b, _) in tetos {
        ts.push(a);
        ts.push(b);
    }
    ts.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    ts.dedup_by(|a, b| (*a - *b).abs() < 1e-9);
    let (t_ini, t_fim) = (snapped[0][0], snapped[snapped.len() - 1][0]);
    ts.retain(|&t| t >= t_ini - 1e-9 && t <= t_fim + 1e-9);
    let teto_em = |u: f64| tetos.iter().filter(|&&(a, b, _)| u > a - 1e-9 && u < b + 1e-9).map(|&(_, _, z)| z).fold(f64::INFINITY, f64::min);
    let mut out: Vec<[f64; 2]> = Vec::new();
    for w in ts.windows(2) {
        let (t0, t1) = (w[0], w[1]);
        if t1 - t0 < 1e-9 {
            continue;
        }
        let (y0, y1) = (top_at(snapped, t0, 1), top_at(snapped, t1, -1));
        let c = teto_em((t0 + t1) / 2.0);
        let (z0, z1) = (y0.min(c), y1.min(c));
        out.push([t0, z0]);
        // O perfil cruza o teto dentro do trecho: um vértice no cruzamento.
        if (y0 - c) * (y1 - c) < 0.0 {
            let u = t0 + (t1 - t0) * (c - y0) / (y1 - y0);
            out.push([u, c]);
        }
        out.push([t1, z1]);
    }
    simplificar_perfil(&out)
}

/// Único recorte do módulo: a área entre a cota `za` e a polilinha `teto` (crescente em `u`), no intervalo que ela cobre. Onde o teto passa abaixo de `za`
/// o contorno segue a própria cota. O contorno começa no canto de baixo à esquerda, sem limpeza de vértices (cada chamador escolhe o começo e passa por
/// `limpar_sz`). `None` se não houver largura ou se a altura máxima acima de `za` for menor que `altura_min`.
fn recorte_sob(teto: &[[f64; 2]], za: f64, altura_min: f64) -> Option<Vec<[f64; 2]>> {
    let (ua, ub) = (teto.first()?[0], teto.last()?[0]);
    let alto = teto.iter().map(|q| q[1] - za).fold(f64::NEG_INFINITY, f64::max);
    if ub - ua <= 1e-9 || alto < altura_min {
        return None;
    }
    let mut cima: Vec<[f64; 2]> = vec![[ua, teto[0][1].max(za)]];
    for w in teto.windows(2) {
        let (p, q) = (w[0], w[1]);
        if (p[1] - za) * (q[1] - za) < 0.0 {
            cima.push([p[0] + (q[0] - p[0]) * (za - p[1]) / (q[1] - p[1]), za]);
        }
        cima.push([q[0], q[1].max(za)]);
    }
    // Trechos das pontas em que o teto não passa de `za` não entram: a base começa e termina onde há altura.
    let na_cota = |q: &[f64; 2]| q[1] <= za;
    let ini = cima.windows(2).take_while(|w| na_cota(&w[0]) && na_cota(&w[1])).count();
    let fim = cima.len() - cima.windows(2).rev().take_while(|w| na_cota(&w[0]) && na_cota(&w[1])).count();
    let cima = &cima[ini..fim];
    let mut poli = vec![[cima.first()?[0], za], [cima.last()?[0], za]];
    poli.extend(cima.iter().rev().copied());
    Some(poli)
}

/// Contorno limpo, ou `None` se não sobrar um polígono.
fn poligono(p: Vec<[f64; 2]>) -> Option<Vec<[f64; 2]>> {
    let p = limpar_sz(p);
    (p.len() >= 3).then_some(p)
}

/// Os trechos seguidos de `teto` que ficam acima de `za`, cada um com as pontas na própria cota. Encostar na cota já separa.
fn trechos_acima(teto: &[[f64; 2]], za: f64) -> Vec<Vec<[f64; 2]>> {
    let acima = |q: [f64; 2]| q[1] > za + 1e-9;
    let cruza = |p: [f64; 2], q: [f64; 2]| {
        let f = ((za - p[1]) / (q[1] - p[1])).clamp(0.0, 1.0);
        [p[0] + f * (q[0] - p[0]), za]
    };
    let mut out: Vec<Vec<[f64; 2]>> = Vec::new();
    let mut atual: Vec<[f64; 2]> = teto.first().filter(|&&q| acima(q)).map(|&q| vec![q]).unwrap_or_default();
    for w in teto.windows(2) {
        let (p, q) = (w[0], w[1]);
        match (acima(p), acima(q)) {
            (true, true) => atual.push(q),
            (true, false) => {
                atual.push(cruza(p, q));
                out.push(std::mem::take(&mut atual));
            }
            (false, true) => atual = vec![cruza(p, q), q],
            (false, false) => {}
        }
    }
    if !atual.is_empty() {
        out.push(atual);
    }
    out
}

/// As partes de um painel de região `[ua, ub]` entre a cota `za` e o topo, descontando `off_top`: uma só, salvo quando o topo desce até a cota no meio
/// da faixa. Cada parte é um polígono simples; as que não chegam à sobra mínima não entram.
pub fn clip_region_under_profile(ua: f64, ub: f64, za: f64, snapped: &[[f64; 2]], off_top: f64) -> Vec<Vec<[f64; 2]>> {
    let teto: Vec<[f64; 2]> = trecho(snapped, ua, ub).iter().map(|q| [q[0], q[1] - off_top]).collect();
    let mut trechos = trechos_acima(&teto, za);
    if trechos.len() < 2 {
        trechos = vec![teto];
    }
    trechos
        .into_iter()
        .filter_map(|t| {
            let mut p = recorte_sob(&t, za, SOBRA_MINIMA)?;
            // Sob uma reta só, o contorno começa no canto de baixo à esquerda; com quebra no meio, no da direita.
            if t.len() > 2 {
                p.rotate_left(1);
            }
            poligono(p)
        })
        .collect()
}

/// Os contornos de um montante vertical entre `z_bot` e o topo, sem passar de `z_cap`: `topo` é o trecho do topo entre as faces do montante, que ele
/// segue com as quebras e os degraus. São dois quando o topo desce até `z_bot` no meio da largura.
pub fn clip_mullion_top(topo: &[[f64; 2]], z_bot: f64, z_cap: f64) -> Vec<Vec<[f64; 2]>> {
    // Onde o topo cruza o limite entra um vértice: limitar só as pontas cortaria um triângulo.
    let mut teto: Vec<[f64; 2]> = topo.first().map(|q| [q[0], q[1].min(z_cap)]).into_iter().collect();
    for w in topo.windows(2) {
        let (p, q) = (w[0], w[1]);
        if (p[1] - z_cap) * (q[1] - z_cap) < 0.0 {
            teto.push([p[0] + (z_cap - p[1]) / (q[1] - p[1]) * (q[0] - p[0]), z_cap]);
        }
        teto.push([q[0], q[1].min(z_cap)]);
    }
    let mut trechos = trechos_acima(&teto, z_bot);
    if trechos.len() < 2 {
        trechos = vec![teto];
    }
    trechos
        .into_iter()
        .filter_map(|t| {
            let mut p = recorte_sob(&t, z_bot, TOL_POS)?;
            // O contorno do montante começa no canto de baixo à direita.
            p.rotate_left(1);
            poligono(p)
        })
        .collect()
}

#[cfg(test)]
mod testes {
    use super::*;
    use crate::cortina_malha::{montar, testes::fechada_e_orientada};
    use crate::cortina_pecas::{resolver, testes::*};
    use crate::cortina_planta::planta;
    use crate::cortina_quant::quant_cortina;
    use crate::cortina_tipos::*;
    use crate::secoes_a3::TipoAbertura;
    use crate::secoes_cortina::{CelulaAberturaLinha, PerfilTopoLinha};

    fn com_perfil(mut c: crate::cena::Cena, pts: &[(f64, f64)]) -> crate::cena::Cena {
        for (k, &(t, h)) in pts.iter().enumerate() {
            c.cortina.perfis_topo.insert((k + 1) as u32, PerfilTopoLinha { cortina: 1, ordem: k as u32, t, h });
        }
        c
    }

    fn volume(v: &[[f64; 3]], t: &[[u32; 3]]) -> f64 {
        t.iter()
            .map(|tri| {
                let (a, b, c) = (v[tri[0] as usize], v[tri[1] as usize], v[tri[2] as usize]);
                (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6.0
            })
            .sum()
    }

    #[test]
    fn top_at_interpola_e_trata_degraus() {
        let p = vec![[0.0, 2.0], [2.0, 2.0], [2.0, 3.5], [4.0, 3.5]];
        assert!((top_at(&p, 0.0, 1) - 2.0).abs() < 1e-9);
        assert!((top_at(&p, 2.0, -1) - 2.0).abs() < 1e-9);
        assert!((top_at(&p, 2.0, 1) - 3.5).abs() < 1e-9);
        assert!((top_at(&p, 4.0, -1) - 3.5).abs() < 1e-9);

        let empena = vec![[0.0, 2.88], [0.88675, 3.145], [1.7735, 3.41], [2.66025, 3.145], [3.547, 2.88]];
        let simp = simplificar_perfil(&empena);
        assert_eq!(simp.len(), 3, "pontos médios colineares são removidos: {simp:?}");
        assert!((simp[1][0] - 1.7735).abs() < 1e-9);
    }

    #[test]
    fn empena_duas_aguas_insere_cumeeira_e_gera_malha_fechada_e_quantitativos() {
        // Caso real de projeto.hestia.json (w_650b03241kj): 3,547 m, grade U a cada 1,5 m (linhas 1,5 e 3,0) e empena 2,88 -> 3,41 -> 2,88.
        let e = Espec::novo(EixoEfetivo::distancia_fixa(1.5, JUSTIF_INICIO), EixoEfetivo::distancia_fixa(3.6, JUSTIF_INICIO));
        let l = 3.5469974584784083;
        let pts = [(0.0, 2.8826), (0.88675, 3.1486), (1.7735, 3.4146), (2.66025, 3.1486), (l, 2.8826)];
        for invertida in [false, true] {
            let mut cena = com_perfil(cena_simples(&e, l, 3.4146), &pts);
            cena.cortina.cortinas.get_mut(&1).unwrap().invertida = invertida;
            let res = resolver(&cena, 0).expect("resolver");
            let g = res[0].g.as_ref().expect("geom");
            // Cumeeira (1,7735) está > 1,5 * 0,05 = 0,075 m longe de 1,5 e 3,0 -> inserida na grade U!
            assert_eq!(g.us.len(), 5, "4 vãos: [0, 1.5, 1.7735, 3.0, L]: {:?}", g.us);
            assert!(g.us.iter().any(|&u| (u - 1.7735).abs() < 1e-4));
            // Montante na cumeeira (linha 2) tem topo em pico (5 vértices no polígono).
            let cumeeira = g.pecas_pol.iter().find(|p| p.eixo == EIXO_U && p.linha == 2).expect("montante da cumeeira");
            assert_eq!(cumeeira.poligono.len(), 5, "pico no topo do montante da cumeeira: {:?}", cumeeira.poligono);
            // 4 travessas inclinadas de borda superior.
            let topo_borda: Vec<_> = g.pecas_pol.iter().filter(|p| p.papel == PAPEL_BORDA_TOPO).collect();
            assert_eq!(topo_borda.len(), 4);
            // 4 painéis poligonais recortados sob as duas águas.
            assert_eq!(g.paineis_pol.len(), 4);
            assert!(g.paineis.is_empty());

            // Malha 3D: cada peça e painel poligonal é um sólido fechado e orientado com volume positivo.
            for p in &g.pecas_pol {
                let (y0, y1) = (p.m.desloc - p.m.prof() / 2.0, p.m.desloc + p.m.prof() / 2.0);
                let (v, t) = crate::cortina_malha::extrudar_sz(g, &p.poligono, y0, y1);
                assert!(fechada_e_orientada(&v, &t), "peca_pol papel={} invertida={invertida}", p.papel);
                assert!(volume(&v, &t) > 0.0);
            }
            for p in &g.paineis_pol {
                let (y0, y1) = (p.p.desloc - p.p.espessura / 2.0, p.p.desloc + p.p.espessura / 2.0);
                let (v, t) = crate::cortina_malha::extrudar_sz(g, &p.poligono_bruto, y0, y1);
                assert!(fechada_e_orientada(&v, &t), "painel_pol invertida={invertida}");
                assert!(volume(&v, &t) > 0.0);
            }
            let m = montar(&res, 2).expect("malha");
            assert!(!m.grupos.is_empty());
            for gr in &m.grupos {
                assert!(volume(&gr.vertices, &gr.triangulos) > 0.0, "volume positivo papel={} invertida={invertida}", gr.papel);
            }

            // Quantitativos: comprimento real inclinado da borda superior e área visível + montantes = área sob o perfil.
            let q = quant_cortina(&res);
            let bt = q.iter().find(|x| x.papel == PAPEL_BORDA_TOPO).expect("borda topo");
            let len_horiz_total: f64 = topo_borda.iter().map(|p| {
                let (s0, s1, _, _) = p.caixa_sz();
                s1 - s0
            }).sum();
            assert!(bt.comprimento > len_horiz_total + 0.01, "comprimento inclinado {} > horizontal {}", bt.comprimento, len_horiz_total);
            let area_mont: f64 = q.iter().filter(|x| x.papel <= PAPEL_BORDA_TOPO).map(|x| x.area_liquida).sum();
            let area_vidro = q.iter().find(|x| x.papel == PAPEL_PAINEL_VIDRO).expect("vidro").area_liquida;
            let area_sis = q.iter().find(|x| x.papel == PAPEL_SISTEMA).expect("sistema").area;
            assert!((area_mont + area_vidro - area_sis).abs() < 1e-4, "conservação de área: {area_mont} + {area_vidro} vs {area_sis}");
        }
    }

    #[test]
    fn uma_agua_inclinada_descarta_travessas_acima_do_contorno_e_restos_pequenos() {
        // Parede de 4 m com uma água de 1,0 m a 3,2 m; grade U=2 (2 m) e travessas horizontais em z = 1,0 e z = 2,0.
        // Vão 0 [0..2]: topo 1,0..2,1 (low = 1,0) -> nenhuma travessa interna cabe (1,0 + 0,025 > 1,0 - 0,05 - 0,05 = 0,90).
        // Vão 1 [2..4]: topo 2,1..3,2 (low = 2,1) -> travessa em z = 1,0 cabe (1,025 <= 2,0); z = 2,0 não cabe (2,025 > 2,0).
        let e = Espec::novo(EixoEfetivo::numero(2), EixoEfetivo::manual(&[1.0, 2.0], ANCORA_INICIO));
        let cena = com_perfil(cena_simples(&e, 4.0, 3.2), &[(0.0, 1.0), (4.0, 3.2)]);
        let res = resolver(&cena, 0).expect("resolver");
        let g = res[0].g.as_ref().expect("geom");
        let int_h: Vec<_> = g.pecas.iter().filter(|p| p.papel == PAPEL_INT_H).collect();
        assert_eq!(int_h.len(), 1, "só a travessa z=1,0 do vão 1 fica abaixo do topo");
        assert_eq!(int_h[0].k, 1);
        assert_eq!(g.paineis.len(), 1, "painel retangular [2..4]x[0..1] abaixo da travessa");
        assert_eq!(g.paineis_pol.len(), 2, "dois painéis trapezoidais no topo");
        for p in &g.pecas_pol {
            let (y0, y1) = (p.m.desloc - p.m.prof() / 2.0, p.m.desloc + p.m.prof() / 2.0);
            let (v, t) = crate::cortina_malha::extrudar_sz(g, &p.poligono, y0, y1);
            assert!(fechada_e_orientada(&v, &t));
            assert!(volume(&v, &t) > 0.0);
        }
        for p in &g.paineis_pol {
            let (y0, y1) = (p.p.desloc - p.p.espessura / 2.0, p.p.desloc + p.p.espessura / 2.0);
            let (v, t) = crate::cortina_malha::extrudar_sz(g, &p.poligono_bruto, y0, y1);
            assert!(fechada_e_orientada(&v, &t));
            assert!(volume(&v, &t) > 0.0);
        }
        let m = montar(&res, 1).expect("malha");
        for gr in &m.grupos {
            assert!(volume(&gr.vertices, &gr.triangulos) > 0.0);
        }
        assert!(!planta(&res, 0.5, 2).is_empty());

        // Sobra menor que 20 mm é descartada: perfil de 0,10 a 0,11 m com borda base 0,05 e borda topo 0,05 -> altura livre <= 0,01 m < 0,02 m.
        let e2 = Espec::novo(EixoEfetivo::numero(1), EixoEfetivo::numero(1));
        let cena2 = com_perfil(cena_simples(&e2, 2.0, 0.11), &[(0.0, 0.10), (2.0, 0.11)]);
        let res2 = resolver(&cena2, 0).expect("resolver");
        let g2 = res2[0].g.as_ref().expect("geom");
        assert!(g2.paineis.is_empty() && g2.paineis_pol.is_empty(), "resto < 0,02 m descartado");
    }

    #[test]
    fn perfil_em_degrau_mantem_montante_na_cota_mais_alta_e_dobra_encaixa_em_1_5_largura() {
        // Grade U=2 (linha em 2,0 m); degrau em 2,03 m (distância 0,03 <= 1,5 * 0,05 = 0,075) -> encaixa na linha 2,0!
        let e = Espec::novo(EixoEfetivo::numero(2), EixoEfetivo::manual(&[1.5, 2.5], ANCORA_INICIO));
        let cena = com_perfil(cena_simples(&e, 4.0, 3.5), &[(0.0, 2.0), (2.03, 2.0), (2.03, 3.5), (4.0, 3.5)]);
        let res = resolver(&cena, 0).expect("resolver");
        let g = res[0].g.as_ref().expect("geom");
        assert_eq!(g.us, vec![0.0, 2.0, 4.0], "degrau a 0,03 m encaixou na linha 2,0 m");
        // Montante central (linha 1) sobe até o lado mais alto (3,5 m).
        let max_central = g.pecas.iter().filter(|p| p.eixo == EIXO_U && p.linha == 1).map(|p| p.ate).fold(0.0, f64::max);
        assert!((max_central - 3.5).abs() < 1e-6);
        // Travessas internas: vão 0 (topo 2,0) mantém só 1,5; vão 1 (topo 3,5) mantém 1,5 e 2,5.
        assert_eq!(g.pecas.iter().filter(|p| p.papel == PAPEL_INT_H).count(), 3);
    }

    #[test]
    fn porta_em_celula_abaixo_do_topo_e_em_celula_cortada_nao_entra_em_panico() {
        let e = Espec::novo(EixoEfetivo::numero(2), EixoEfetivo::manual(&[2.2], ANCORA_INICIO));
        let mut cena = com_perfil(cena_simples(&e, 4.0, 4.5), &[(0.0, 0.5), (4.0, 4.5)]);
        cena.a3.tipos.insert(1, TipoAbertura { largura: 0.9, altura: 2.1, peitoril: 0.0, folga_w: 0.0, folga_h: 0.0, folhas: 1, plano: 0, janela: false, fechamento: 0, tem_alizar: false, estilo_batente: 0, modo_prof: 0, prof_pedida: 0.0, larg_batente: 0.05, esp_folha: 0.04 });
        // Porta na célula (1, 0) [2..4]x[0..2.2] (abaixo do topo 2..3.5) e porta na célula (0, 0) [0..2]x[0..2.2] (cortada pelo topo 0.5..2.0).
        cena.cortina.aberturas_celula.insert(1, CelulaAberturaLinha { cortina: 1, i: 1, j: 0, s: 0.75, z: 0.3, nu: 2, nv: 2, tipo: 1, flip_mao: false, flip_sentido: false, grade: false, alinhamento: 0, soleira: f64::NAN });
        cena.cortina.aberturas_celula.insert(2, CelulaAberturaLinha { cortina: 1, i: 0, j: 0, s: 0.25, z: 0.3, nu: 2, nv: 2, tipo: 1, flip_mao: false, flip_sentido: false, grade: false, alinhamento: 0, soleira: f64::NAN });
        let res = resolver(&cena, 0).expect("resolver sem panico");
        let g = res[0].g.as_ref().expect("geom");
        assert_eq!(g.esquadrias.len(), 2);
        let p_ok = g.esquadrias.iter().find(|x| x.i == 1).unwrap();
        assert!(p_ok.tem_vao() && p_ok.altura() > 2.0);
        let p_cortada = g.esquadrias.iter().find(|x| x.i == 0).unwrap();
        assert!(p_cortada.altura() <= 0.5);
        let _ = montar(&res, 1).expect("malha sem panico");
        let _ = quant_cortina(&res);
    }
}
