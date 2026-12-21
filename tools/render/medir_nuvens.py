#!/usr/bin/env python3
"""Descritores quantitativos e painéis comparativos para variedade e transparência de nuvens.

Usa apenas a biblioteca padrão e Pillow (PIL), sem dependências extras.

Exemplo:
  python3 tools/render/medir_nuvens.py \\
    --base /caminho/base.png --new /caminho/new.png --clear /caminho/clear.png \\
    --ref /home/dennylson/hestia-tools/referencia/ceu-alvo-ia-12h.png \\
    --out /caminho/saida --label "partly_12h"
"""

from __future__ import annotations

import argparse
import json
import math
import os
import statistics
from typing import Dict, List, Optional, Tuple

from PIL import Image, ImageDraw, ImageFont


def srgb_to_linear(v: float) -> float:
    if v <= 0.04045:
        return v / 12.92
    return ((v + 0.055) / 1.055) ** 2.4


LUT_LIN = [srgb_to_linear(i / 255.0) for i in range(256)]


def lum_lin(r: float, g: float, b: float) -> float:
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def load_rgb(path: str) -> Tuple[int, int, List[Tuple[int, int, int]]]:
    im = Image.open(path).convert("RGB")
    return im.width, im.height, list(im.getdata())


def estimate_cloud_alpha_map(
    cloudy: List[Tuple[int, int, int]],
    clear: List[Tuple[int, int, int]],
    w: int,
    h: int,
    sky_max_y_frac: float = 0.62,
) -> Tuple[List[float], List[bool]]:
    """Estima alpha efetivo [0, 1] da nuvem sobre o céu limpo no espaço linear sRGB.

    Ignora pixels de geometria (onde a diferença cromática e de luminância é nula mesmo
    acima do horizonte) ou pixels abaixo de `sky_max_y_frac * h`.
    """
    max_y = int(h * sky_max_y_frac)
    alphas = [0.0] * (w * h)
    sky_mask = [False] * (w * h)

    # Normalização de exposição relativa usando pixels de céu azul limpo (baixa diferença de matiz
    # / alta razão B/R) para que mudanças globais de auto-exposição não inflamem o alpha em céu limpo.
    ratios: List[float] = []
    for y in range(0, max_y, 2):
        row = y * w
        for x in range(0, w, 2):
            idx = row + x
            cr, cg, cb = cloudy[idx]
            sr, sg, sb = clear[idx]
            if LUT_LIN[sb] >= 0.06 and LUT_LIN[sb] >= LUT_LIN[sr] * 1.35:
                sl = lum_lin(LUT_LIN[sr], LUT_LIN[sg], LUT_LIN[sb])
                cl = lum_lin(LUT_LIN[cr], LUT_LIN[cg], LUT_LIN[cb])
                if sl > 0.04 and cl > 0.02:
                    # Razão de crominância azul parecida => provável céu limpo
                    r_b_s = LUT_LIN[sb] / max(LUT_LIN[sr], 1e-3)
                    r_b_c = LUT_LIN[cb] / max(LUT_LIN[cr], 1e-3)
                    if abs(r_b_c - r_b_s) / r_b_s < 0.12:
                        ratios.append(cl / sl)
    if ratios:
        ratios.sort()
        k_exp = max(0.25, min(4.0, ratios[len(ratios) // 2]))
    else:
        k_exp = 1.0

    # Estimar cor representativa de nuvem densa (p96 dos pixels mais brilhantes que divergem do céu ajustado).
    bright_candidates: List[Tuple[float, float, float, float]] = []
    for y in range(max_y):
        row = y * w
        for x in range(w):
            idx = row + x
            cr, cg, cb = cloudy[idx]
            sr, sg, sb = clear[idx]
            s_lin = (min(1.0, LUT_LIN[sr] * k_exp), min(1.0, LUT_LIN[sg] * k_exp), min(1.0, LUT_LIN[sb] * k_exp))
            c_lin = (LUT_LIN[cr], LUT_LIN[cg], LUT_LIN[cb])
            dr = c_lin[0] - s_lin[0]
            dg = c_lin[1] - s_lin[1]
            db = c_lin[2] - s_lin[2]
            diff = math.sqrt(dr * dr + dg * dg + db * db)
            cl = lum_lin(*c_lin)
            sl = lum_lin(*s_lin)
            is_sky_clear = (s_lin[2] >= 0.03 and s_lin[2] >= s_lin[0] * 0.45) or sl >= 0.06
            if is_sky_clear:
                sky_mask[idx] = True
                if diff > 0.08 and cl > sl + 0.04:
                    bright_candidates.append((cl, c_lin[0], c_lin[1], c_lin[2]))

    if bright_candidates:
        bright_candidates.sort(key=lambda t: t[0])
        pick = bright_candidates[int(len(bright_candidates) * 0.96)]
        cloud_ref = (pick[1], pick[2], pick[3])
    else:
        cloud_ref = (0.85, 0.85, 0.85)

    for y in range(max_y):
        row = y * w
        for x in range(w):
            idx = row + x
            if not sky_mask[idx]:
                continue
            cr, cg, cb = cloudy[idx]
            sr, sg, sb = clear[idx]
            c = (LUT_LIN[cr], LUT_LIN[cg], LUT_LIN[cb])
            s = (min(1.0, LUT_LIN[sr] * k_exp), min(1.0, LUT_LIN[sg] * k_exp), min(1.0, LUT_LIN[sb] * k_exp))
            v = (cloud_ref[0] - s[0], cloud_ref[1] - s[1], cloud_ref[2] - s[2])
            d = (c[0] - s[0], c[1] - s[1], c[2] - s[2])
            vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]
            proj = (d[0] * v[0] + d[1] * v[1] + d[2] * v[2]) / vv if vv > 1e-4 else 0.0
            sat_s = max(s[2] - s[0], 0.0)
            sat_c = max(c[2] - c[0], 0.0)
            desat = (sat_s - sat_c) / sat_s if sat_s > 0.08 else 0.0
            cl = lum_lin(*c)
            sl = lum_lin(*s)
            dark_cov = (sl - cl) / max(sl, 0.08) if cl < sl - 0.06 else 0.0
            diff = math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2])
            if diff < 0.032:
                alpha = 0.0
            else:
                alpha = max(proj, desat * 0.90 if sat_s > 0.08 else 0.0, min(dark_cov * 1.15, 1.0))
                alpha = max(0.0, min(1.0, alpha))
            alphas[idx] = alpha
    return alphas, sky_mask


def analyze_alpha_map(alphas: List[float], sky_mask: List[bool], w: int, h: int, sky_max_y_frac: float = 0.62) -> Dict:
    max_y = int(h * sky_max_y_frac)
    sky_pixels = 0
    cloud_pixels = 0
    semi_pixels = 0  # 0.10 <= alpha <= 0.60
    thin_pixels = 0  # 0.08 <= alpha < 0.35
    mid_pixels = 0   # 0.35 <= alpha < 0.70
    dense_pixels = 0 # alpha >= 0.70
    cloud_alphas: List[float] = []
    tau_hist = [0] * 20   # bins de 0.0..4.0 (largura 0.2)
    alpha_hist = [0] * 20 # bins de 0.0..1.0 (largura 0.05)

    # Gradientes nas bordas (0.08 <= alpha <= 0.85)
    edge_grads: List[float] = []
    trans_run_lengths: List[int] = []

    for y in range(max_y):
        row = y * w
        in_trans = 0
        for x in range(w):
            idx = row + x
            if not sky_mask[idx]:
                if in_trans > 0:
                    trans_run_lengths.append(in_trans)
                    in_trans = 0
                continue
            sky_pixels += 1
            a = alphas[idx]
            if a >= 0.05:
                cloud_pixels += 1
                cloud_alphas.append(a)
                bi = min(19, int(a * 20))
                alpha_hist[bi] += 1
                tau = -math.log(max(1.0 - min(a, 0.995), 1e-4))
                ti = min(19, int(tau / 0.2))
                tau_hist[ti] += 1
            if 0.10 <= a <= 0.60:
                semi_pixels += 1
            if 0.08 <= a < 0.35:
                thin_pixels += 1
            elif 0.35 <= a < 0.70:
                mid_pixels += 1
            elif a >= 0.70:
                dense_pixels += 1

            if 0.10 <= a <= 0.70:
                in_trans += 1
            elif in_trans > 0:
                if in_trans <= 200:
                    trans_run_lengths.append(in_trans)
                in_trans = 0

            if 0 < x < w - 1 and 0 < y < max_y - 1 and 0.08 <= a <= 0.85:
                if sky_mask[idx - 1] and sky_mask[idx + 1] and sky_mask[idx - w] and sky_mask[idx + w]:
                    gx = 0.5 * (alphas[idx + 1] - alphas[idx - 1])
                    gy = 0.5 * (alphas[idx + w] - alphas[idx - w])
                    edge_grads.append(math.hypot(gx, gy))
        if in_trans > 0 and in_trans <= 200:
            trans_run_lengths.append(in_trans)

    cloud_alphas.sort()
    edge_grads.sort()
    trans_run_lengths.sort()

    def pct(arr: List[float], p: float) -> float:
        if not arr:
            return 0.0
        return arr[min(len(arr) - 1, int(len(arr) * p))]

    denom_sky = max(sky_pixels, 1)
    denom_cloud = max(cloud_pixels, 1)
    return {
        "sky_pixels": sky_pixels,
        "cloud_pixels": cloud_pixels,
        "coverage_total_frac": round(cloud_pixels / denom_sky, 4),
        "semi_transparent_frac_of_cloud": round(semi_pixels / denom_cloud, 4),
        "thin_008_035_frac_of_sky": round(thin_pixels / denom_sky, 4),
        "mid_035_070_frac_of_sky": round(mid_pixels / denom_sky, 4),
        "dense_070_100_frac_of_sky": round(dense_pixels / denom_sky, 4),
        "thin_share_of_cloud": round(thin_pixels / denom_cloud, 4),
        "mid_share_of_cloud": round(mid_pixels / denom_cloud, 4),
        "dense_share_of_cloud": round(dense_pixels / denom_cloud, 4),
        "alpha_p25": round(pct(cloud_alphas, 0.25), 4),
        "alpha_p50": round(pct(cloud_alphas, 0.50), 4),
        "alpha_p75": round(pct(cloud_alphas, 0.75), 4),
        "alpha_p90": round(pct(cloud_alphas, 0.90), 4),
        "edge_grad_p50": round(pct(edge_grads, 0.50), 4),
        "edge_grad_p95": round(pct(edge_grads, 0.95), 4),
        "edge_width_px_p50": round(float(pct(trans_run_lengths, 0.50)), 2),
        "edge_width_px_mean": round(statistics.fmean(trans_run_lengths), 2) if trans_run_lengths else 0.0,
        "alpha_hist_20": alpha_hist,
        "tau_hist_20": tau_hist,
    }


def draw_histogram_png(
    base_metrics: Dict,
    new_metrics: Dict,
    out_path: str,
    title: str,
) -> None:
    W, H = 1280, 520
    im = Image.new("RGB", (W, H), (248, 249, 251))
    draw = ImageDraw.Draw(im)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 16)
        font_b = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 20)
        font_s = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 12)
    except Exception:
        font = ImageFont.load_default()
        font_b = font
        font_s = font

    draw.text((28, 16), title, fill=(24, 32, 44), font=font_b)
    # Legenda
    draw.rectangle([28, 48, 48, 62], fill=(70, 110, 180))
    draw.text((54, 46), "Antes (d41048d60)", fill=(30, 40, 55), font=font)
    draw.rectangle([230, 48, 250, 62], fill=(224, 118, 52))
    draw.text((256, 46), "Depois (multi-regime)", fill=(30, 40, 55), font=font)

    def plot_panel(x0: int, y0: int, pw: int, ph: int, h_base: List[int], h_new: List[int], subtitle: str, xlabels: List[str]) -> None:
        draw.rectangle([x0, y0, x0 + pw, y0 + ph], fill=(255, 255, 255), outline=(210, 215, 224))
        draw.text((x0 + 8, y0 - 24), subtitle, fill=(40, 50, 65), font=font)
        sb = max(sum(h_base), 1)
        sn = max(sum(h_new), 1)
        nb = [v / sb for v in h_base]
        nn = [v / sn for v in h_new]
        ymax = max(max(nb), max(nn), 0.05) * 1.15
        for gi in range(5):
            yy = y0 + ph - int((gi / 4) * (ph - 20))
            draw.line([x0, yy, x0 + pw, yy], fill=(236, 239, 244))
            lbl = f"{ymax * gi / 4 * 100:.0f}%"
            draw.text((x0 - 42, yy - 7), lbl, fill=(100, 110, 125), font=font_s)
        n = len(h_base)
        slot = pw / n
        bw = slot * 0.38
        for i in range(n):
            bh1 = (nb[i] / ymax) * (ph - 20)
            bh2 = (nn[i] / ymax) * (ph - 20)
            bx = x0 + i * slot + slot * 0.1
            draw.rectangle([bx, y0 + ph - bh1, bx + bw, y0 + ph], fill=(70, 110, 180))
            draw.rectangle([bx + bw + 2, y0 + ph - bh2, bx + 2 * bw + 2, y0 + ph], fill=(224, 118, 52))
            if i % 4 == 0 or i == n - 1:
                draw.text((bx, y0 + ph + 6), xlabels[i], fill=(75, 85, 100), font=font_s)

    alpha_labels = [f"{i * 0.05:.2f}" for i in range(20)]
    tau_labels = [f"{i * 0.2:.1f}" for i in range(20)]
    plot_panel(64, 108, 560, 355, base_metrics["alpha_hist_20"], new_metrics["alpha_hist_20"], "Distribuição de Alpha Efetivo nas Nuvens", alpha_labels)
    plot_panel(690, 108, 560, 355, base_metrics["tau_hist_20"], new_metrics["tau_hist_20"], "Distribuição de Profundidade Óptica (-ln(1-alpha))", tau_labels)

    summary = (
        f"Semi-transp (10-60%): {base_metrics['semi_transparent_frac_of_cloud']*100:.1f}% -> {new_metrics['semi_transparent_frac_of_cloud']*100:.1f}%   |   "
        f"Fina (8-35%): {base_metrics['thin_share_of_cloud']*100:.1f}% -> {new_metrics['thin_share_of_cloud']*100:.1f}%   |   "
        f"Densa (>=70%): {base_metrics['dense_share_of_cloud']*100:.1f}% -> {new_metrics['dense_share_of_cloud']*100:.1f}%   |   "
        f"Borda p50: {base_metrics['edge_width_px_p50']:.1f}px -> {new_metrics['edge_width_px_p50']:.1f}px"
    )
    draw.text((28, H - 30), summary, fill=(35, 45, 60), font=font_s)
    im.save(out_path)


def save_side_by_side_panel(items: List[Tuple[str, str]], out_path: str, cell_w: int = 640, cell_h: int = 360) -> None:
    cols = min(len(items), 3)
    rows = math.ceil(len(items) / cols)
    pad = 12
    header = 34
    W = cols * cell_w + (cols + 1) * pad
    H = rows * (cell_h + header) + (rows + 1) * pad
    canvas = Image.new("RGB", (W, H), (22, 26, 32))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 18)
    except Exception:
        font = ImageFont.load_default()
    for i, (label, path) in enumerate(items):
        r = i // cols
        c = i % cols
        x = pad + c * (cell_w + pad)
        y = pad + r * (cell_h + header + pad)
        draw.text((x + 4, y + 6), label, fill=(235, 240, 246), font=font)
        if os.path.exists(path):
            im = Image.open(path).convert("RGB")
            im.thumbnail((cell_w, cell_h), Image.Resampling.LANCZOS)
            ox = x + (cell_w - im.width) // 2
            oy = y + header + (cell_h - im.height) // 2
            canvas.paste(im, (ox, oy))
        else:
            draw.rectangle([x, y + header, x + cell_w, y + header + cell_h], outline=(100, 100, 110))
            draw.text((x + 16, y + header + 24), f"Ausente: {os.path.basename(path)}", fill=(220, 120, 120), font=font)
    canvas.save(out_path)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", required=True)
    ap.add_argument("--new", required=True)
    ap.add_argument("--clear", required=True)
    ap.add_argument("--ref", default="")
    ap.add_argument("--out", required=True)
    ap.add_argument("--label", required=True)
    ap.add_argument("--sky-max-y", type=float, default=0.62)
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    wb, hb, px_base = load_rgb(args.base)
    wn, hn, px_new = load_rgb(args.new)
    wc, hc, px_clear = load_rgb(args.clear)
    assert (wb, hb) == (wn, hn) == (wc, hc), f"tamanhos diferentes: {(wb, hb)} {(wn, hn)} {(wc, hc)}"

    a_base, m_base = estimate_cloud_alpha_map(px_base, px_clear, wb, hb, args.sky_max_y)
    a_new, m_new = estimate_cloud_alpha_map(px_new, px_clear, wn, hn, args.sky_max_y)
    met_base = analyze_alpha_map(a_base, m_base, wb, hb, args.sky_max_y)
    met_new = analyze_alpha_map(a_new, m_new, wn, hn, args.sky_max_y)

    result = {
        "label": args.label,
        "resolution": [wb, hb],
        "sky_max_y_frac": args.sky_max_y,
        "base": met_base,
        "new": met_new,
    }
    json_path = os.path.join(args.out, f"descritores_{args.label}.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)

    hist_path = os.path.join(args.out, f"histograma_{args.label}.png")
    draw_histogram_png(met_base, met_new, hist_path, f"Histograma de Nuvens — {args.label}")

    panel_items = [("Antes (d41048d60)", args.base), ("Depois (multi-regime)", args.new)]
    if args.ref:
        panel_items.append(("Referência", args.ref))
    panel_path = os.path.join(args.out, f"painel_{args.label}.png")
    save_side_by_side_panel(panel_items, panel_path)
    print(json.dumps({
        "label": args.label,
        "coverage_base": met_base["coverage_total_frac"],
        "coverage_new": met_new["coverage_total_frac"],
        "semi_base": met_base["semi_transparent_frac_of_cloud"],
        "semi_new": met_new["semi_transparent_frac_of_cloud"],
        "thin_share_base": met_base["thin_share_of_cloud"],
        "thin_share_new": met_new["thin_share_of_cloud"],
        "dense_share_base": met_base["dense_share_of_cloud"],
        "dense_share_new": met_new["dense_share_of_cloud"],
        "edge_w_p50_base": met_base["edge_width_px_p50"],
        "edge_w_p50_new": met_new["edge_width_px_p50"],
        "json": json_path,
        "histogram": hist_path,
        "panel": panel_path,
    }, indent=2))


if __name__ == "__main__":
    main()
