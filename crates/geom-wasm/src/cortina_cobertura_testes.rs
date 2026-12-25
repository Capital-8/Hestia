//! Conferência geométrica da elevação da parede cortina sob topo variável: montantes, bordas, painéis visíveis e vãos cobrem a área sob o topo uma só
//! vez, e todo contorno poligonal é simples. Roda casos fixos e uma bateria aleatória de semente fixa.

use crate::cortina_pecas::testes::*;
use crate::cortina_pecas::{resolver, Geom};
use crate::cortina_tipos::*;
use crate::cortina_perfil::top_at;
use crate::cortina_porta::FOLGA_FOLHA;
use crate::cortina_topo_testes::{cruz, lados, simples, Pol};
use crate::secoes_cortina::{PerfilTopoLinha, SegmentoRemovidoLinha};

const TOL_AREA: f64 = 1e-6;

fn ret(s0: f64, s1: f64, z0: f64, z1: f64) -> Pol {
    vec![[s0, z0], [s1, z0], [s1, z1], [s0, z1]]
}

pub(crate) fn pecas(g: &Geom) -> Vec<Pol> {
    let mut v: Vec<Pol> = Vec::new();
    for p in &g.pecas {
        let w = p.m.largura / 2.0;
        v.push(if p.eixo == EIXO_U { ret(p.pos - w, p.pos + w, p.de, p.ate) } else { ret(p.de, p.ate, p.pos - w, p.pos + w) });
    }
    v.extend(g.pecas_pol.iter().map(|p| p.poligono.clone()));
    v.extend(g.paineis.iter().filter(|p| p.tem_area()).map(|p| ret(p.s0, p.s1, p.z0, p.z1)));
    v.extend(g.paineis_pol.iter().map(|p| p.poligono.clone()));
    v.extend(g.esquadrias.iter().filter(|e| e.s1 > e.s0 && e.z1 > e.z0).map(|e| ret(e.s0, e.s1, e.z0, e.z1)));
    assert!(g.pecas_esq.is_empty(), "a bateria usa só perfis retangulares");
    v
}

/// Intervalos de `z` que o polígono ocupa na vertical `x` (que não passa por vértice).
fn cortes(p: &Pol, x: f64) -> Vec<(f64, f64)> {
    let mut z: Vec<f64> = lados(p).filter(|(a, b)| (a[0] - x) * (b[0] - x) < 0.0).map(|(a, b)| a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])).collect();
    z.sort_by(f64::total_cmp);
    z.chunks(2).filter(|c| c.len() == 2).map(|c| (c[0], c[1])).collect()
}

fn uniao(mut v: Vec<(f64, f64)>) -> Vec<(f64, f64)> {
    v.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut out: Vec<(f64, f64)> = Vec::new();
    for (a, b) in v {
        match out.last_mut() {
            Some(u) if a <= u.1 => u.1 = u.1.max(b),
            _ => out.push((a, b)),
        }
    }
    out
}

/// Num degrau sobre um montante interno ele vai plano até o lado mais alto: ali o contorno da elevação é o topo mais alto na largura dele.
fn com_degraus(g: &Geom, topo: &[[f64; 2]]) -> Pol {
    let mut t: Pol = topo.to_vec();
    for i in 1..g.nu() {
        let (antes, depois) = (top_at(&t, g.us[i], -1), top_at(&t, g.us[i], 1));
        if (antes - depois).abs() <= EPS_CONTAGEM || !(0..g.nv()).any(|k| g.seg_com_montante(EIXO_U, i, k)) {
            continue;
        }
        let meia = g.largura_u(i) / 2.0;
        let (esq, dir, alto) = (g.us[i] - meia, g.us[i] + meia, antes.max(depois));
        let (ze, zd) = (top_at(&t, esq, -1), top_at(&t, dir, 1));
        let mut novo: Pol = t.iter().copied().filter(|q| q[0] < esq - 1e-9).collect();
        novo.extend([[esq, ze], [esq, alto], [dir, alto], [dir, zd]]);
        novo.extend(t.iter().copied().filter(|q| q[0] > dir + 1e-9));
        t = novo;
    }
    t
}

#[derive(Debug, Default, Clone, Copy)]
pub(crate) struct Medida {
    /// Área contada mais de uma vez.
    pub(crate) sobreposta: f64,
    /// Área sob o topo sem peça nem painel, em buracos com pelo menos 2 cm de altura (abaixo disso o painel é descartado de propósito).
    pub(crate) falta: f64,
    /// Área de peça fora da região sob o topo.
    pub(crate) fora: f64,
    pub(crate) nao_simples: usize,
}

/// Altura abaixo da qual uma sobra não vira painel.
const SOBRA: f64 = 0.02;

/// Mede por faixas verticais entre todos os vértices e cruzamentos: dentro de cada faixa os lados não se cruzam, então o meio dá a área exata.
pub(crate) fn medir(g: &Geom) -> Medida {
    let v = pecas(g);
    let mut teto: Pol = vec![[0.0, 0.0], [g.l, 0.0]];
    match &g.topo {
        Some(t) => teto.extend(com_degraus(g, t).iter().rev().map(|q| [q[0], q[1].min(g.h)])),
        None => teto.extend([[g.l, g.h], [0.0, g.h]]),
    }
    let todos: Vec<([f64; 2], [f64; 2])> = v.iter().chain([&teto]).flat_map(lados).collect();
    let mut xs: Vec<f64> = todos.iter().map(|l| l.0[0]).collect();
    for (i, &(a, b)) in todos.iter().enumerate() {
        for &(c, d) in &todos[i + 1..] {
            if cruz(a, b, c) * cruz(a, b, d) < 0.0 && cruz(c, d, a) * cruz(c, d, b) < 0.0 {
                let t = cruz(c, d, a) / (cruz(c, d, a) - cruz(c, d, b));
                xs.push(a[0] + t * (b[0] - a[0]));
            }
        }
    }
    xs.sort_by(f64::total_cmp);
    xs.dedup_by(|a, b| (*a - *b).abs() < 1e-10);
    let contornos = g.pecas_pol.iter().map(|p| &p.poligono).chain(g.paineis_pol.iter().flat_map(|p| [&p.poligono, &p.poligono_bruto]));
    let mut m = Medida { nao_simples: contornos.filter(|p| !simples(p)).count(), ..Medida::default() };
    // A folga entre a folha e a face do montante é vazia de propósito: não conta como buraco.
    let folgas: Vec<Pol> = g.esquadrias.iter().filter(|e| e.tem_vao()).flat_map(|e| [ret(e.s0 - FOLGA_FOLHA, e.s0, e.z0, e.z1), ret(e.s1, e.s1 + FOLGA_FOLHA, e.z0, e.z1)]).collect();
    xs.extend(folgas.iter().flatten().map(|q| q[0]));
    xs.sort_by(f64::total_cmp);
    xs.dedup_by(|a, b| (*a - *b).abs() < 1e-10);
    let soma = |v: &[(f64, f64)]| v.iter().map(|i| i.1 - i.0).sum::<f64>();
    for w in xs.windows(2) {
        let (largura, x) = (w[1] - w[0], (w[0] + w[1]) / 2.0);
        let ocupado: Vec<(f64, f64)> = v.iter().flat_map(|p| cortes(p, x)).collect();
        let (total, junto, sob) = (soma(&ocupado), uniao(ocupado), cortes(&teto, x));
        let dentro: f64 = junto.iter().flat_map(|a| sob.iter().map(|b| (a.1.min(b.1) - a.0.max(b.0)).max(0.0))).sum();
        m.sobreposta += (total - soma(&junto)) * largura;
        m.fora += (soma(&junto) - dentro) * largura;
        for &(base, cima) in &sob {
            let mut z = base;
            let coberto = uniao(junto.iter().copied().chain(folgas.iter().flat_map(|p| cortes(p, x))).collect());
            for &(a, b) in coberto.iter().filter(|i| i.1 > base && i.0 < cima).chain([&(cima, cima)]) {
                if a - z >= SOBRA - 1e-9 {
                    m.falta += (a - z) * largura;
                }
                z = z.max(b);
            }
        }
    }
    m
}

/// Gerador congruente de semente fixa.
pub(crate) struct Sorte(pub(crate) u64);

impl Sorte {
    pub(crate) fn ate(&mut self, n: u64) -> u64 {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) % n
    }
}

/// Um caso: cortina de 2, 4 ou 6 m, grade folgada, topo de 2 a 5 pontos (com degraus), bordas e travessas variadas e trechos de montante removidos.
fn caso(semente: u64) -> (crate::cena::Cena, String) {
    let mut r = Sorte(semente.wrapping_mul(2_654_435_761));
    let l = [2.0, 4.0, 6.0][r.ate(3) as usize];
    let h = [2.0, 3.0, 4.0][r.ate(3) as usize];
    let nu = 1 + r.ate(if l > 2.0 { 4 } else { 2 }) as u32;
    let nv = 1 + r.ate(3) as u32;
    let mut e = Espec::novo(EixoEfetivo::numero(nu), EixoEfetivo::numero(nv));
    if r.ate(8) == 0 {
        e.mont[5] = crate::esquema::ID_AUSENTE;
    }
    if r.ate(8) == 0 {
        e.mont[4] = crate::esquema::ID_AUSENTE;
    }
    if r.ate(3) == 0 {
        e.prioridade = PRIORIDADE_HORIZONTAL;
    }
    let mut pts: Vec<(f64, f64)> = Vec::new();
    let passos = (l / 0.25) as u64;
    let mut ts: Vec<u64> = (0..2 + r.ate(4)).map(|_| r.ate(passos + 1)).collect();
    ts.sort_unstable();
    ts.dedup();
    for t in ts {
        let alt = |r: &mut Sorte| if r.ate(8) == 0 { 0.01 } else { 0.4 + 0.05 * r.ate((20.0 * h) as u64 - 7) as f64 };
        let t = t as f64 * 0.25;
        pts.push((t, alt(&mut r)));
        if r.ate(6) == 0 {
            pts.push((t, alt(&mut r)));
        }
    }
    if pts.len() < 2 {
        pts = vec![(0.0, h / 2.0), (l, h)];
    }
    let mut c = cena_simples(&e, l, h);
    for (k, &(t, z)) in pts.iter().enumerate() {
        c.cortina.perfis_topo.insert((k + 1) as u32, PerfilTopoLinha { cortina: 1, ordem: k as u32, t, h: z });
    }
    let mut removidas = Vec::new();
    if nu > 1 && r.ate(4) == 0 {
        let linha = 1 + r.ate(u64::from(nu) - 1) as u32;
        for k in 0..nv {
            removidas.push((linha, k));
            c.cortina.segmentos_removidos.insert(k + 1, SegmentoRemovidoLinha { cortina: 1, eixo: EIXO_U, extra: false, linha, pos_norm: f64::from(linha) / f64::from(nu), n: nu, k, nk: nv, mid: (f64::from(k) + 0.5) / f64::from(nv) });
        }
    }
    let texto = format!("l={l} h={h} nu={nu} nv={nv} mont={:?} prio={} removidos={removidas:?} topo={pts:?}", e.mont, e.prioridade);
    (c, texto)
}

#[test]
fn bateria_aleatoria_cobre_a_area_sob_o_topo_uma_so_vez() {
    let mut ruins = Vec::new();
    for s in 0..4000 {
        let (c, texto) = caso(s);
        let g = resolver(&c, 0).expect("resolver").remove(0).g.expect("geom");
        let m = medir(&g);
        if m.sobreposta > TOL_AREA || m.falta > TOL_AREA || m.fora > TOL_AREA || m.nao_simples > 0 {
            ruins.push(format!("semente {s}: {m:?} {texto}"));
        }
    }
    assert!(ruins.is_empty(), "{} casos, o primeiro: {}", ruins.len(), ruins[0]);
}
