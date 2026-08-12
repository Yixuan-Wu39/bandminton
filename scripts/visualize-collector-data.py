import html
import json
import math
import sys
from pathlib import Path


G = 9.80665


def read_records(path):
    records = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            records.append(json.loads(line))
    return records


def build_segments(records):
    segments = {}
    order = []
    for record in records:
        sid = record.get("id") or record.get("recordId")
        if not sid:
            continue
        if sid not in segments:
            segments[sid] = {"id": sid, "start": None, "chunks": [], "end": None}
            order.append(sid)
        if record.get("type") == "segment_start":
            segments[sid]["start"] = record
        elif record.get("type") == "segment_chunk":
            segments[sid]["chunks"].append(record)
        elif record.get("type") == "segment_end":
            segments[sid]["end"] = record
        elif record.get("samples"):
            segments[sid]["chunks"].append(record)
    return [segments[sid] for sid in order]


def segment_samples(segment):
    chunks = sorted(segment["chunks"], key=lambda r: r.get("chunkIndex", 0))
    points = []
    scale = 1000.0
    gyro_scale = 1000.0
    for chunk in chunks:
        scale = float(chunk.get("scale") or scale or 1000)
        gyro_scale = float(chunk.get("gyroScale") or gyro_scale or scale or 1000)
        for sample in chunk.get("samples") or []:
            if len(sample) < 4:
                continue
            point = {
                "t": float(sample[0]),
                "x": float(sample[1]) / scale,
                "y": float(sample[2]) / scale,
                "z": float(sample[3]) / scale,
                "has_gyro": len(sample) >= 7,
                "gx": float(sample[4]) / gyro_scale if len(sample) >= 7 else 0.0,
                "gy": float(sample[5]) / gyro_scale if len(sample) >= 7 else 0.0,
                "gz": float(sample[6]) / gyro_scale if len(sample) >= 7 else 0.0,
            }
            points.append(point)
    return points


def pick_latest_segment(segments):
    def score(segment):
        end = segment.get("end") or {}
        if end.get("ts"):
            return end.get("ts")
        chunks = segment.get("chunks") or []
        return max([chunk.get("ts", 0) for chunk in chunks] or [0])

    return max(segments, key=score)


def stats_for(samples, segment):
    dts = [samples[i]["t"] - samples[i - 1]["t"] for i in range(1, len(samples))]
    gs = [math.sqrt(s["x"] ** 2 + s["y"] ** 2 + s["z"] ** 2) / G for s in samples]
    peak_i = max(range(len(samples)), key=lambda i: gs[i])
    duration_ms = samples[-1]["t"] - samples[0]["t"] if len(samples) > 1 else 0
    end = segment.get("end") or {}
    start = segment.get("start") or {}
    event = end.get("event") or {}
    sensors = end.get("sensors") or start.get("sensors") or {}
    axes = end.get("axes") or start.get("axes") or ""
    gyro_mags = [math.sqrt(s["gx"] ** 2 + s["gy"] ** 2 + s["gz"] ** 2) for s in samples if s.get("has_gyro")]
    gyro_nonzero = sum(1 for value in gyro_mags if abs(value) > 1e-9)
    gyro_peak_i = max(range(len(samples)), key=lambda i: math.sqrt(samples[i]["gx"] ** 2 + samples[i]["gy"] ** 2 + samples[i]["gz"] ** 2))
    expected_samples = int(end.get("sampleCount") or len(samples))
    expected_chunks = int(end.get("chunkCount") or len(segment["chunks"]))
    chunk_indices = [int(chunk.get("chunkIndex", 0)) for chunk in segment["chunks"]]
    return {
        "id": segment["id"],
        "label": end.get("labelName") or start.get("labelName") or "",
        "batch": end.get("batchId") or start.get("batchId") or "",
        "samples": len(samples),
        "expected_samples": expected_samples,
        "missing_samples": max(0, expected_samples - len(samples)),
        "chunks": len(segment["chunks"]),
        "expected_chunks": expected_chunks,
        "missing_chunks": max(0, expected_chunks - len(segment["chunks"])),
        "first_chunk": min(chunk_indices) if chunk_indices else 0,
        "last_chunk": max(chunk_indices) if chunk_indices else 0,
        "has_start_record": bool(start),
        "duration_sec": duration_ms / 1000.0,
        "event_duration_sec": (event.get("durationMs") or duration_ms) / 1000.0,
        "first_sample_offset_sec": samples[0]["t"] / 1000.0 if samples else 0,
        "avg_hz": len(samples) / (duration_ms / 1000.0) if duration_ms else 0,
        "dt_avg": sum(dts) / len(dts) if dts else 0,
        "dt_min": min(dts) if dts else 0,
        "dt_max": max(dts) if dts else 0,
        "accel_peak_g": gs[peak_i],
        "accel_peak_t": samples[peak_i]["t"],
        "accel_peak_rel_t": samples[peak_i]["t"] - samples[0]["t"],
        "accel_avg_g": sum(gs) / len(gs) if gs else 0,
        "axes": axes,
        "gyro_column": any(s.get("has_gyro") for s in samples),
        "gyro_declared": bool(sensors.get("gyroscope")),
        "gyro_nonzero": gyro_nonzero,
        "gyro_peak": gyro_mags[gyro_peak_i] if gyro_mags else 0,
        "gyro_peak_t": samples[gyro_peak_i]["t"] if samples else 0,
        "gyro_peak_rel_t": samples[gyro_peak_i]["t"] - samples[0]["t"] if samples else 0,
        "event_peak_g": event.get("peakG", 0),
        "impact_offset_ms": event.get("impactOffsetMs", 0),
        "score": event.get("score", ""),
    }


def linear_motion(samples):
    if not samples:
        return []
    gravity = [samples[0]["x"], samples[0]["y"], samples[0]["z"]]
    velocity = [0.0, 0.0, 0.0]
    position = [0.0, 0.0, 0.0]
    out = []
    last_t = samples[0]["t"]
    tau = 700.0
    for sample in samples:
        dt_ms = max(1.0, sample["t"] - last_t)
        last_t = sample["t"]
        alpha = dt_ms / (tau + dt_ms)
        raw = [sample["x"], sample["y"], sample["z"]]
        for i in range(3):
            gravity[i] = gravity[i] + alpha * (raw[i] - gravity[i])
        lin = [raw[i] - gravity[i] for i in range(3)]
        dt = dt_ms / 1000.0
        damping = math.exp(-dt / 0.9)
        for i in range(3):
            velocity[i] = (velocity[i] + lin[i] * dt) * damping
            position[i] += velocity[i] * dt
        out.append({"t": sample["t"], "x": position[0], "y": position[1], "z": position[2]})
    for axis in ("x", "y", "z"):
        mid = (max(p[axis] for p in out) + min(p[axis] for p in out)) / 2.0
        for p in out:
            p[axis] -= mid
    return out


def ensure_dir(path):
    Path(path).mkdir(parents=True, exist_ok=True)


def svg_header(width, height):
    return [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        '<rect width="100%" height="100%" fill="#f7faf9"/>',
        '<style>text{font-family:Microsoft YaHei,Segoe UI,Arial,sans-serif}.small{font-size:18px;fill:#52606d}.title{font-size:28px;font-weight:700;fill:#101828}.axis{stroke:#cbd5e1;stroke-width:1}.grid{stroke:#e2e8f0;stroke-width:1}.legend{font-size:17px;font-weight:600}</style>',
    ]


def write_svg(path, lines):
    Path(path).write_text("\n".join(lines + ["</svg>\n"]), encoding="utf-8")


def poly_path(points):
    if not points:
        return ""
    return "M " + " L ".join(f"{x:.1f},{y:.1f}" for x, y in points)


def draw_timeline(samples, stats, out_path):
    width, height = 1500, 760
    margin = {"l": 82, "r": 38, "t": 106, "b": 82}
    plot_w = width - margin["l"] - margin["r"]
    plot_h = height - margin["t"] - margin["b"]
    t0, t1 = samples[0]["t"], samples[-1]["t"]
    series = {
        "X轴": ([s["x"] / G for s in samples], "#2563eb"),
        "Y轴": ([s["y"] / G for s in samples], "#16a34a"),
        "Z轴": ([s["z"] / G for s in samples], "#f97316"),
        "合加速度": ([math.sqrt(s["x"] ** 2 + s["y"] ** 2 + s["z"] ** 2) / G for s in samples], "#dc2626"),
    }
    all_values = [v for values, _ in series.values() for v in values]
    ymin = math.floor(min(all_values) * 2) / 2 - 0.2
    ymax = math.ceil(max(all_values) * 2) / 2 + 0.2

    def sx(t):
        return margin["l"] + (t - t0) / max(1, t1 - t0) * plot_w

    def sy(v):
        return margin["t"] + (ymax - v) / max(0.1, ymax - ymin) * plot_h

    lines = svg_header(width, height)
    lines.append(f'<text class="title" x="48" y="48">加速度时间线 - {html.escape(stats["label"])} / {stats["samples"]}点 / {stats["duration_sec"]:.1f}秒</text>')
    lines.append(f'<text class="small" x="48" y="78">纵轴单位为 g；红线是合加速度，峰值约 {stats["accel_peak_g"]:.2f}g，平均采样率约 {stats["avg_hz"]:.1f}Hz。</text>')
    for i in range(8):
        y = margin["t"] + i / 7 * plot_h
        value = ymax - i / 7 * (ymax - ymin)
        lines.append(f'<line class="grid" x1="{margin["l"]}" y1="{y:.1f}" x2="{width-margin["r"]}" y2="{y:.1f}"/>')
        lines.append(f'<text class="small" x="22" y="{y+6:.1f}">{value:.1f}</text>')
    for sec in range(0, int(math.ceil((t1 - t0) / 1000)) + 1, 2):
        x = sx(t0 + sec * 1000)
        lines.append(f'<line class="grid" x1="{x:.1f}" y1="{margin["t"]}" x2="{x:.1f}" y2="{height-margin["b"]}"/>')
        lines.append(f'<text class="small" x="{x-12:.1f}" y="{height-42}">{sec}s</text>')
    lines.append(f'<line class="axis" x1="{margin["l"]}" y1="{margin["t"]}" x2="{margin["l"]}" y2="{height-margin["b"]}"/>')
    lines.append(f'<line class="axis" x1="{margin["l"]}" y1="{height-margin["b"]}" x2="{width-margin["r"]}" y2="{height-margin["b"]}"/>')
    legend_x = 930
    for idx, (name, (_, color)) in enumerate(series.items()):
        x = legend_x + idx * 128
        lines.append(f'<rect x="{x}" y="34" width="24" height="10" rx="5" fill="{color}"/>')
        lines.append(f'<text class="legend" x="{x+32}" y="47" fill="{color}">{name}</text>')
    for name, (values, color) in series.items():
        pts = [(sx(samples[i]["t"]), sy(values[i])) for i in range(len(samples))]
        lines.append(f'<path d="{poly_path(pts)}" fill="none" stroke="{color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" opacity="0.92"/>')
    peak_x = sx(stats["accel_peak_t"])
    lines.append(f'<line x1="{peak_x:.1f}" y1="{margin["t"]}" x2="{peak_x:.1f}" y2="{height-margin["b"]}" stroke="#dc2626" stroke-width="2" stroke-dasharray="8 6"/>')
    lines.append(f'<text class="small" x="{peak_x+8:.1f}" y="{margin["t"]+24}">峰值</text>')
    if stats.get("impact_offset_ms") and t0 <= stats["impact_offset_ms"] <= t1:
        impact_x = sx(stats["impact_offset_ms"])
        lines.append(f'<line x1="{impact_x:.1f}" y1="{margin["t"]}" x2="{impact_x:.1f}" y2="{height-margin["b"]}" stroke="#7c3aed" stroke-width="2" stroke-dasharray="4 6"/>')
        lines.append(f'<text class="small" x="{impact_x+8:.1f}" y="{margin["t"]+52}">算法击球点</text>')
    write_svg(out_path, lines)


def draw_gyro_timeline(samples, stats, out_path):
    width, height = 1500, 700
    margin = {"l": 82, "r": 38, "t": 106, "b": 82}
    plot_w = width - margin["l"] - margin["r"]
    plot_h = height - margin["t"] - margin["b"]
    t0, t1 = samples[0]["t"], samples[-1]["t"]
    series = {
        "GX": ([s["gx"] for s in samples], "#2563eb"),
        "GY": ([s["gy"] for s in samples], "#16a34a"),
        "GZ": ([s["gz"] for s in samples], "#f97316"),
        "角速度合量": ([math.sqrt(s["gx"] ** 2 + s["gy"] ** 2 + s["gz"] ** 2) for s in samples], "#dc2626"),
    }
    all_values = [v for values, _ in series.values() for v in values]
    if max(all_values) == min(all_values):
        ymin = min(all_values) - 1
        ymax = max(all_values) + 1
    else:
        ymin = min(all_values) - (max(all_values) - min(all_values)) * 0.12
        ymax = max(all_values) + (max(all_values) - min(all_values)) * 0.12

    def sx(t):
        return margin["l"] + (t - t0) / max(1, t1 - t0) * plot_w

    def sy(v):
        return margin["t"] + (ymax - v) / max(0.1, ymax - ymin) * plot_h

    state = "有字段但全为0" if stats["gyro_column"] and not stats["gyro_nonzero"] else "有有效读数"
    if not stats["gyro_column"]:
        state = "没有陀螺仪字段"
    lines = svg_header(width, height)
    lines.append(f'<text class="title" x="48" y="48">陀螺仪时间线 - {html.escape(state)}</text>')
    lines.append(f'<text class="small" x="48" y="78">纵轴为原始角速度通道值；当前峰值 {stats["gyro_peak"]:.3f}，非零点 {stats["gyro_nonzero"]}/{stats["samples"]}。</text>')
    for i in range(7):
        y = margin["t"] + i / 6 * plot_h
        value = ymax - i / 6 * (ymax - ymin)
        lines.append(f'<line class="grid" x1="{margin["l"]}" y1="{y:.1f}" x2="{width-margin["r"]}" y2="{y:.1f}"/>')
        lines.append(f'<text class="small" x="18" y="{y+6:.1f}">{value:.1f}</text>')
    for sec in range(0, int(math.ceil((t1 - t0) / 1000)) + 1, 4):
        x = sx(t0 + sec * 1000)
        lines.append(f'<line class="grid" x1="{x:.1f}" y1="{margin["t"]}" x2="{x:.1f}" y2="{height-margin["b"]}"/>')
        lines.append(f'<text class="small" x="{x-12:.1f}" y="{height-42}">{sec}s</text>')
    legend_x = 930
    for idx, (name, (_, color)) in enumerate(series.items()):
        x = legend_x + idx * 116
        lines.append(f'<rect x="{x}" y="34" width="24" height="10" rx="5" fill="{color}"/>')
        lines.append(f'<text class="legend" x="{x+32}" y="47" fill="{color}">{name}</text>')
    for values, color in series.values():
        pts = [(sx(samples[i]["t"]), sy(values[i])) for i in range(len(samples))]
        lines.append(f'<path d="{poly_path(pts)}" fill="none" stroke="{color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" opacity="0.92"/>')
    write_svg(out_path, lines)


def project3(point, angle=0.76, elev=0.55):
    x, y, z = point
    ca, sa = math.cos(angle), math.sin(angle)
    xe = x * ca - y * sa
    ye = x * sa + y * ca
    return xe, ye * math.sin(elev) - z * math.cos(elev)


def colored_segments_svg(points, width, height, title, subtitle, out_path, unit_note):
    margin = 90
    projected = [project3(p) for p in points]
    minx, maxx = min(p[0] for p in projected), max(p[0] for p in projected)
    miny, maxy = min(p[1] for p in projected), max(p[1] for p in projected)
    scale = min((width - 2 * margin) / max(0.001, maxx - minx), (height - 2 * margin) / max(0.001, maxy - miny))

    def map_pt(p):
        x, y = p
        return margin + (x - minx) * scale, height - margin - (y - miny) * scale

    lines = svg_header(width, height)
    lines.append(f'<text class="title" x="48" y="50">{html.escape(title)}</text>')
    lines.append(f'<text class="small" x="48" y="80">{html.escape(subtitle)}</text>')
    lines.append(f'<rect x="{margin-18}" y="{margin-18}" width="{width-2*margin+36}" height="{height-2*margin+36}" rx="16" fill="#ffffff" stroke="#e2e8f0"/>')
    for i in range(1, len(projected)):
        x1, y1 = map_pt(projected[i - 1])
        x2, y2 = map_pt(projected[i])
        hue = 205 - 170 * (i / max(1, len(projected) - 1))
        lines.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="hsl({hue:.1f},78%,48%)" stroke-width="2.0" stroke-linecap="round" opacity="0.88"/>')
    sx, sy = map_pt(projected[0])
    ex, ey = map_pt(projected[-1])
    lines.append(f'<circle cx="{sx:.1f}" cy="{sy:.1f}" r="7" fill="#10b981"/><text class="small" x="{sx+10:.1f}" y="{sy-8:.1f}">开始</text>')
    lines.append(f'<circle cx="{ex:.1f}" cy="{ey:.1f}" r="7" fill="#ef4444"/><text class="small" x="{ex+10:.1f}" y="{ey-8:.1f}">结束</text>')
    lines.append(f'<text class="small" x="48" y="{height-34}">{html.escape(unit_note)}</text>')
    write_svg(out_path, lines)


def draw_dashboard(stats, out_path):
    width, height = 1260, 480
    lines = svg_header(width, height)
    lines.append(f'<text class="title" x="48" y="58">Bandminton 采样概览</text>')
    lines.append(f'<text class="small" x="48" y="90">当前展示最新一段。数据用于检查通道和传感器质量，不代表动作分类已经训练完成。</text>')
    gyro_text = "有效" if stats["gyro_nonzero"] else ("全0" if stats["gyro_column"] else "无列")
    cards = [
        ("标签", stats["label"]),
        ("样本点", str(stats["samples"])),
        ("时长", f'{stats["duration_sec"]:.1f} 秒'),
        ("采样率", f'{stats["avg_hz"]:.1f} Hz'),
        ("峰值", f'{stats["accel_peak_g"]:.2f} g'),
        ("陀螺仪", gyro_text),
    ]
    for i, (label, value) in enumerate(cards):
        x = 48 + (i % 3) * 390
        y = 132 + (i // 3) * 138
        lines.append(f'<rect x="{x}" y="{y}" width="340" height="104" rx="18" fill="#ffffff" stroke="#dbe4ee"/>')
        lines.append(f'<text class="small" x="{x+24}" y="{y+36}">{html.escape(label)}</text>')
        lines.append(f'<text x="{x+24}" y="{y+78}" font-size="34" font-weight="800" fill="#0f766e">{html.escape(value)}</text>')
    lines.append(f'<text class="small" x="48" y="418">dt均值 {stats["dt_avg"]:.1f}ms，范围 {stats["dt_min"]:.0f}-{stats["dt_max"]:.0f}ms；加速度峰值出现在已收到片段的 {stats["accel_peak_rel_t"]/1000:.2f}s。</text>')
    lines.append(f'<text class="small" x="48" y="448">收到 {stats["chunks"]}/{stats["expected_chunks"]} 块，{stats["samples"]}/{stats["expected_samples"]} 点；首个样本原始偏移 {stats["first_sample_offset_sec"]:.2f}s。</text>')
    write_svg(out_path, lines)


def write_html(path, samples, pseudo, stats):
    phase = [[round(s["x"] / G, 4), round(s["y"] / G, 4), round(s["z"] / G, 4), round(s["t"] / 1000, 3)] for s in samples]
    pseudo_data = [[round(p["x"], 5), round(p["y"], 5), round(p["z"], 5), round(p["t"] / 1000, 3)] for p in pseudo]
    gyro_data = [[round(s["gx"], 5), round(s["gy"], 5), round(s["gz"], 5), round(s["t"] / 1000, 3)] for s in samples]
    payload = json.dumps({"phase": phase, "path": pseudo_data, "gyro": gyro_data, "stats": stats}, ensure_ascii=False)
    doc = f"""<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<title>Bandminton 数据可视化</title>
<style>
body{{margin:0;background:#f7faf9;color:#101828;font-family:"Microsoft YaHei",Segoe UI,Arial,sans-serif}}
main{{max-width:1180px;margin:0 auto;padding:28px}}
.cards{{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:18px 0}}
.card{{background:white;border:1px solid #dbe4ee;border-radius:14px;padding:14px}}
.k{{font-size:13px;color:#64748b}}.v{{font-size:28px;font-weight:800;color:#0f766e;margin-top:6px}}
.panel{{background:white;border:1px solid #dbe4ee;border-radius:16px;padding:16px;margin:16px 0}}
canvas{{width:100%;height:520px;background:#fff;border-radius:12px;display:block}}
.hint{{color:#64748b;line-height:1.65}}
button{{border:0;border-radius:10px;background:#0f766e;color:white;padding:10px 16px;margin-right:8px;font-size:15px}}
</style>
<main>
<h1>Bandminton 数据可视化</h1>
<p class="hint">拖动画布可以旋转。加速度轨迹是真实传感器读数；伪空间轨迹是去重力后积分得到的形状示意，不是实际位移。</p>
<div class="cards">
  <div class="card"><div class="k">标签</div><div class="v">{html.escape(str(stats["label"]))}</div></div>
  <div class="card"><div class="k">样本点</div><div class="v">{stats["samples"]}</div></div>
  <div class="card"><div class="k">采样率</div><div class="v">{stats["avg_hz"]:.1f}Hz</div></div>
  <div class="card"><div class="k">峰值</div><div class="v">{stats["accel_peak_g"]:.2f}g</div></div>
</div>
<div class="panel">
<h2>3D 加速度轨迹</h2>
<canvas id="phase" width="1100" height="520"></canvas>
</div>
<div class="panel">
<h2>伪空间轨迹</h2>
<canvas id="path" width="1100" height="520"></canvas>
</div>
<div class="panel">
<h2>陀螺仪相空间</h2>
<canvas id="gyro" width="1100" height="520"></canvas>
</div>
</main>
<script>
const data = {payload};
function draw(canvas, pts, label) {{
  const ctx = canvas.getContext('2d');
  let ax = -0.55, ay = 0.72, dragging = false, lx = 0, ly = 0;
  function proj(p) {{
    let [x,y,z] = p;
    const cy=Math.cos(ay), sy=Math.sin(ay), cx=Math.cos(ax), sx=Math.sin(ax);
    let x1=x*cy-z*sy, z1=x*sy+z*cy, y1=y*cx-z1*sx, z2=y*sx+z1*cx;
    return [x1, y1, z2];
  }}
  function render() {{
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
    const pp = pts.map(proj);
    const xs=pp.map(p=>p[0]), ys=pp.map(p=>p[1]);
    const minx=Math.min(...xs), maxx=Math.max(...xs), miny=Math.min(...ys), maxy=Math.max(...ys);
    const scale=Math.min((canvas.width-120)/(maxx-minx||1),(canvas.height-100)/(maxy-miny||1));
    function map(p) {{ return [60+(p[0]-minx)*scale, canvas.height-56-(p[1]-miny)*scale]; }}
    ctx.lineWidth=2;
    for(let i=1;i<pp.length;i++) {{
      const a=map(pp[i-1]), b=map(pp[i]);
      const hue=205-170*i/(pp.length-1);
      ctx.strokeStyle=`hsl(${{hue}},78%,48%)`;
      ctx.beginPath(); ctx.moveTo(a[0],a[1]); ctx.lineTo(b[0],b[1]); ctx.stroke();
    }}
    let s=map(pp[0]), e=map(pp[pp.length-1]);
    ctx.fillStyle='#10b981'; ctx.beginPath(); ctx.arc(s[0],s[1],6,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#ef4444'; ctx.beginPath(); ctx.arc(e[0],e[1],6,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#334155'; ctx.font='16px Microsoft YaHei, sans-serif';
    ctx.fillText(label + '  拖动可旋转', 18, 28);
    ctx.fillText('绿色=开始，红色=结束，颜色由蓝到橙表示时间推进', 18, canvas.height-18);
  }}
  canvas.addEventListener('pointerdown', e=>{{dragging=true; lx=e.clientX; ly=e.clientY; canvas.setPointerCapture(e.pointerId);}});
  canvas.addEventListener('pointermove', e=>{{if(!dragging)return; ay+=(e.clientX-lx)*0.01; ax+=(e.clientY-ly)*0.01; lx=e.clientX; ly=e.clientY; render();}});
  canvas.addEventListener('pointerup', e=>{{dragging=false;}});
  render();
}}
draw(document.getElementById('phase'), data.phase, '加速度相空间');
draw(document.getElementById('path'), data.path, '伪空间轨迹');
draw(document.getElementById('gyro'), data.gyro, '陀螺仪相空间');
</script>
</html>
"""
    Path(path).write_text(doc, encoding="utf-8")


def main():
    if len(sys.argv) < 2:
        print("Usage: visualize-collector-data.py <bandminton_collect.ndjson> [out_dir]", file=sys.stderr)
        return 2
    source = Path(sys.argv[1])
    out_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("outputs/visuals")
    ensure_dir(out_dir)
    records = read_records(source)
    segments = build_segments(records)
    if not segments:
        raise SystemExit("No segments found")
    segment = pick_latest_segment(segments)
    samples = segment_samples(segment)
    if len(samples) < 2:
        raise SystemExit("Not enough samples")
    stats = stats_for(samples, segment)
    pseudo = linear_motion(samples)
    draw_dashboard(stats, out_dir / "bandminton-overview.svg")
    draw_timeline(samples, stats, out_dir / "bandminton-accel-timeline.svg")
    draw_gyro_timeline(samples, stats, out_dir / "bandminton-gyro-timeline.svg")
    phase_points = [(s["x"] / G, s["y"] / G, s["z"] / G) for s in samples]
    colored_segments_svg(
        phase_points,
        1200,
        900,
        "3D 加速度轨迹（相空间）",
        "坐标是 X/Y/Z 三轴加速度，不是空间位置；适合看动作形状和突变。",
        out_dir / "bandminton-accel-3d.svg",
        "单位：g。绿色为开始，红色为结束，颜色由蓝到橙表示时间推进。",
    )
    path_points = [(p["x"], p["y"], p["z"]) for p in pseudo]
    colored_segments_svg(
        path_points,
        1200,
        900,
        "伪空间轨迹（去重力积分示意）",
        "仅用于直观看连续挥动形状；因为缺少姿态解算和零速校正，它不是实际手腕位移。",
        out_dir / "bandminton-pseudo-path.svg",
        "形状已自动居中和缩放，不能按米解释。",
    )
    write_html(out_dir / "bandminton-interactive.html", samples, pseudo, stats)
    (out_dir / "bandminton-summary.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote visualizations to {out_dir}")
    print(json.dumps(stats, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
