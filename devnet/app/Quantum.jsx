"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, RotateCcw, Cpu, Pickaxe, ShieldCheck } from "lucide-react";
import { reward, format } from "../core/network.mjs";
import { SearchBox } from "./LedgerView";

// Each of the 64 bytes influences one of the ridges. This is a fingerprint,
// never a plot of price, volume or chain throughput.
export function fingerprint(hash) {
  if (!/^[\da-f]{128}$/i.test(hash ?? "")) return null;
  return Array.from({ length: 64 }, (_, i) =>
    parseInt(hash.slice(i * 2, i * 2 + 2), 16)
  );
}

// Rotate the same surface around its vertical axis, then project its
// height and ground depth onto an oblique camera. No timer drives the view.
export function camera(degrees) {
  const rad = Math.max(-36, Math.min(36, degrees)) * Math.PI / 180;
  const c = Math.cos(rad), s = Math.sin(rad);
  // Pull the camera back on large turns to clear the controls.
  const framing = 1 - .38 * Math.abs(s);
  return (x, y, depth) => {
    const horizontal = (x - 380) * c + depth * s;
    const distance = depth * c - (x - 380) * s;
    const zoom = 1850 / (1850 - distance);
    return [380 + horizontal * zoom, 190 + (y + distance * .225 - 190) * zoom * framing];
  };
}

function drawField(canvas, bytes, degrees) {
  const project = camera(degrees);
  const ctx = canvas.getContext("2d");
  if (!ctx || !canvas.clientWidth) return;
  const scale = Math.min(2, Math.max(1.5, window.devicePixelRatio || 1));
  const width = Math.round(canvas.clientWidth * scale);
  const height = Math.round(canvas.clientHeight * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  ctx.setTransform(canvas.width / 760, 0, 0, canvas.height / 390, 0, 0);
  ctx.clearRect(0, 0, 760, 390);
  const { sin, cos, exp, PI } = Math;
  const gaussian = (x) => exp(-x * x);
  const line = (x, y, u, v, color, size = 1) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  };

  // Etched registration grid and a fixed, deterministic stipple.
  for (let x = 20; x < 760; x += 16) {
    for (let y = 16; y < 390; y += 16) {
      ctx.fillStyle = "#b1ad9b47";
      ctx.fillRect(x, y, 1, 1);
    }
  }
  for (let x = 84; x < 750; x += 128) {
    for (let y = 48; y < 380; y += 96) {
      line(x - 3, y, x + 3, y, "#89898289");
      line(x, y - 3, x, y + 3, "#89898289");
    }
  }

  let previous;
  for (let row = 0; row < 64; row++) {
    const z = row / 63;
    const byte = bytes?.[row] ?? 0;
    const a = byte / 255;
    const points = [];
    const depth = (z - .5) * 425;
    const lit = gaussian((z - .32) * 6);
    const trace = row === 21 || row === 45;
    const shade = ctx.createLinearGradient(0, 0, 760, 0);
    shade.addColorStop(0, "#ff6d2200");
    shade.addColorStop(.24, "#ff5110");
    shade.addColorStop(.46, "#ff813f");
    shade.addColorStop(.61, lit > .25 ? "#fff0ce" : "#ff7027");
    shade.addColorStop(.85, "#ff5514");
    shade.addColorStop(1, "#f94913");
    const center = .68 - .36 * z + .055 * cos(z * PI * 2);
    ctx.beginPath();
    for (let j = 0; j <= 256; j++) {
      const t = j / 256, x = t * 760;
      const envelope = gaussian((t - center) / (.095 + z * .093));
      const crest = (124 + 67 * sin(PI * (z + .09))) * envelope;
      const flank = 87 * gaussian((t - .88 + .08 * sin(6 * z)) / .115) * (.6 + .4 * cos(6 * z));
      const low = 65 * gaussian((t - .22 - .083 * cos(z * 5)) / .124) * (.4 + .6 * sin(5 * z));
      const ripple = 16 * sin(14 * t - z * 7) + 10 * cos(24 * t + 5 * z) + (2 + 4 * a) * sin(49 * t - 8 * z);
      const y = 258 - .94 * (crest + flank + low) + ripple - a * 7 * envelope;
      const point = project(x, y, depth);
      points.push(point);
      if (previous && j % 3 === 0) {
        ctx.moveTo(...previous[j]);
        ctx.lineTo(...point);
      }
    }
    ctx.strokeStyle = "#ff672874";
    ctx.lineWidth = .68;
    ctx.stroke();
    ctx.beginPath();
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.lineWidth = trace ? 1.7 : 1.06;
    ctx.strokeStyle = trace ? "#ffe2b7" : shade;
    ctx.globalAlpha = trace ? 1 : .66 + lit * .21 + a * .12;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineTo(points.at(-1)[0], 420);
    ctx.lineTo(points[0][0], 420);
    ctx.closePath();
    // Attenuate distant ridges while keeping the page background transparent.
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "rgba(0,0,0,.048)";
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";
    for (let j = 0; j < 256; j++) {
      const highlight = (j === byte && bytes) || ((j * 73 + row * 17 + byte) % 97 < 3);
      if (!highlight && j % 3) continue;
      const d = highlight ? 2 : 1;
      ctx.fillStyle = highlight ? "#ffeed7" : "#ffbd8393";
      ctx.fillRect(points[j][0] - d / 2, points[j][1] - d / 2, d, d);
    }
    previous = points;
  }
}

function BlockField({ tip, t }) {
  const canvas = useRef(null);
  const hash = tip?.hash;
  const [angle, rotate] = useState(0);
  const drag = useRef(null);
  const paint = useRef(null);
  const label = t("Rotate block fingerprint", "旋转区块指纹");
  const reset = t("Reset view", "重置视角");
  function start(e) {
    if (!e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, x: e.clientX, angle };
  }
  function move(e) {
    const origin = drag.current;
    if (!origin || origin.id !== e.pointerId) return;
    const delta = (e.clientX - origin.x) * 120 / e.currentTarget.clientWidth;
    rotate(Math.min(36, Math.max(-36, Math.round(origin.angle + delta))));
  }
  useEffect(() => {
    const target = canvas.current;
    const bytes = fingerprint(hash);
    let lastSize, lastAngle;
    paint.current = (degrees) => {
      const size = [target.clientWidth, target.clientHeight, window.devicePixelRatio].join("/");
      if (size === lastSize && degrees === lastAngle) return;
      lastSize = size;
      lastAngle = degrees;
      drawField(target, bytes, degrees);
    };
    const resize = new ResizeObserver(() => paint.current?.(lastAngle ?? 0));
    resize.observe(target);
    return () => {
      resize.disconnect();
      paint.current = null;
    };
  }, [hash]);
  useEffect(() => {
    paint.current?.(angle);
  }, [hash, angle]);
  return (
    <div className="q-field">
      <canvas key={hash} ref={canvas} aria-hidden="true" title={label}
        onPointerDown={start} onPointerMove={move}
        onLostPointerCapture={() => { drag.current = null; }}
        width="760" height="390" />
      <div className="q-orbit">
        <label>
          <span>3D</span>
          <input type="range" min="-36" max="36" step="1" value={angle}
            aria-label={label} aria-valuetext={angle + "°"}
            onChange={(e) => rotate(e.currentTarget.valueAsNumber)} />
        </label>
        <button type="button" onClick={() => rotate(0)} aria-label={reset} title={reset}>
          {angle === 0 ? <RotateCcw size={14} /> : angle + "°"}
        </button>
      </div>
      {fingerprint(hash) && (
        <a className="q-hash" href={tip.height ? "#explorer/" + tip.height : "#protocol"}
          title={t("Latest block hash", "最新区块哈希") + " · " + hash}>
          <span>{tip.height ? "#" + tip.height : t("Genesis", "创世区块")}</span>
          <code>{hash.slice(0, 7)}…{hash.slice(-6)}</code>
          <ArrowUpRight size={14} />
        </a>
      )}
    </div>
  );
}

export function QuantumHero({ t, normalizeNumber, tip }) {
  return (
    <section className="quantum-hero" aria-labelledby="quantum-title">
      <div className="q-copy">
        <div className="q-label">
          <i aria-hidden="true" />{t("Private testnet explorer", "私有测试网浏览器")}
        </div>
        <h1 id="quantum-title">{t("Quantum Bitcoin", "量子比特币")}</h1>
        <div className="q-lookup lx"><SearchBox t={t} normalizeNumber={normalizeNumber} hero /></div>
        <div className="q-spec">
          <a href="#home" title={t("Post-quantum signatures", "后量子签名")}><ShieldCheck />ML-DSA-87</a>
          <a href="#protocol" title={t("Hash algorithm", "哈希算法")}><Cpu />SHA3-512</a>
          <a href="#mining"><Pickaxe />{t("Proof of Work", "工作量证明")}</a>
        </div>
      </div>
      <BlockField tip={tip} t={t} />
    </section>
  );
}

export function NetworkFigures({ t, feed }) {
  const tip = feed?.tip;
  const items = [
    [t("Block height", "区块高度"), tip?.height, "", "explorer/blocks"],
    [t("Transactions", "转账总数"), feed?.overview?.transfers, "", "explorer/transactions"],
    [t("Block reward", "区块奖励"), tip ? format(reward(tip.height + 1)) : null, "QBX", "mining"],
    [t("Difficulty", "难度"), tip?.next, t("bits", "位"), "network"]
  ];
  return (
    <section className="q-stats" aria-label={t("Network overview", "网络概览")}>
      {items.map(([title, value, unit, url]) => {
        const display = value?.toLocaleString("en-US") ?? "—";
        return (
          <a key={url} className="q-stat" href={"#" + url}>
            <span>{title} <ArrowUpRight size={14} /></span>
            <strong className={display.length > 7 ? "q-compact" : ""}>
              {display}{value != null && unit && <small>{unit}</small>}
            </strong>
          </a>
        );
      })}
    </section>
  );
}
