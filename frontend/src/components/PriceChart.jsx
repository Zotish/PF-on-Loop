import React, { useEffect, useMemo, useRef, useState } from "react";
import { createChart } from "lightweight-charts";

const INTERVALS = [
  { label: "1m", ms: 60 * 1000 },
  { label: "5m", ms: 5 * 60 * 1000 },
  { label: "15m", ms: 15 * 60 * 1000 },
  { label: "1h", ms: 60 * 60 * 1000 },
  { label: "4h", ms: 4 * 60 * 60 * 1000 },
  { label: "D", ms: 24 * 60 * 60 * 1000 }
];

function buildCandles(history, intervalMs, maxCandles = 200) {
  if (!history.length) return [];
  const buckets = new Map();

  history.forEach((point) => {
    const time = new Date(point.time).getTime();
    const bucketTime = Math.floor(time / intervalMs) * intervalMs;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: Math.floor(bucketTime / 1000),
        open: point.price,
        close: point.price,
        high: point.price,
        low: point.price,
        volume: Math.abs(point.amount || 0)
      });
    } else {
      existing.close = point.price;
      existing.high = Math.max(existing.high, point.price);
      existing.low = Math.min(existing.low, point.price);
      existing.volume += Math.abs(point.amount || 0);
    }
  });

  return Array.from(buckets.values())
    .sort((a, b) => a.time - b.time)
    .slice(-maxCandles);
}

export default function PriceChart({ history }) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const candleSeriesRef = useRef(null);
  const volumeSeriesRef = useRef(null);
  const candleMapRef = useRef(new Map());

  const [intervalMs, setIntervalMs] = useState(INTERVALS[1].ms);
  const [tooltip, setTooltip] = useState(null);

  const candles = useMemo(() => buildCandles(history, intervalMs), [history, intervalMs]);

  useEffect(() => {
    if (!containerRef.current) return;

    const chart = createChart(containerRef.current, {
      height: 260,
      layout: {
        background: { color: "transparent" },
        textColor: "#c1b8df",
        fontFamily: "Space Grotesk, sans-serif"
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,0.06)" },
        horzLines: { color: "rgba(255,255,255,0.06)" }
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,0.12)"
      },
      timeScale: {
        borderColor: "rgba(255,255,255,0.12)",
        timeVisible: true,
        secondsVisible: false
      },
      crosshair: {
        vertLine: { color: "rgba(255,255,255,0.2)", width: 1, style: 0 },
        horzLine: { color: "rgba(255,255,255,0.2)", width: 1, style: 0 }
      }
    });

    const candleSeries = chart.addCandlestickSeries({
      upColor: "#2fe6c0",
      downColor: "#ff7a45",
      borderVisible: false,
      wickUpColor: "#2fe6c0",
      wickDownColor: "#ff7a45"
    });

    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "",
      scaleMargins: { top: 0.8, bottom: 0 }
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    const resizeObserver = new ResizeObserver((entries) => {
      const { width } = entries[0].contentRect;
      chart.applyOptions({ width: Math.floor(width) });
    });

    resizeObserver.observe(containerRef.current);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) {
        setTooltip(null);
        return;
      }
      const candle = param.seriesData.get(candleSeries);
      if (!candle) {
        setTooltip(null);
        return;
      }
      const timeKey = typeof param.time === "number" ? param.time : param.time?.timestamp;
      const mapped = timeKey ? candleMapRef.current.get(timeKey) : null;
      setTooltip({
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
        time: param.time,
        volume: mapped ? mapped.volume : 0
      });
    });

    return () => {
      resizeObserver.disconnect();
      chart.remove();
    };
  }, []);

  useEffect(() => {
    if (!candleSeriesRef.current || !volumeSeriesRef.current) return;

    const volumeData = candles.map((c) => ({
      time: c.time,
      value: c.volume,
      color: c.close >= c.open ? "rgba(47, 230, 192, 0.4)" : "rgba(255, 122, 69, 0.45)"
    }));

    candleMapRef.current = new Map(candles.map((c) => [c.time, c]));
    candleSeriesRef.current.setData(candles);
    volumeSeriesRef.current.setData(volumeData);
  }, [candles]);

  const last = candles[candles.length - 1];

  return (
    <div className="tv-chart">
      <div className="tv-chart-header">
        <div>
          <span className="chart-title">Price</span>
          <span className="chart-value">{last ? last.close.toFixed(6) : "0.000000"} tBNB</span>
        </div>
        <div className="chart-intervals">
          {INTERVALS.map((item) => (
            <button
              key={item.label}
              type="button"
              className={`chart-chip ${intervalMs === item.ms ? "active" : ""}`}
              onClick={() => setIntervalMs(item.ms)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="tv-chart-surface" ref={containerRef} />
      {tooltip && (
        <div className="chart-tooltip">
          <div>O: {tooltip.open.toFixed(6)}</div>
          <div>H: {tooltip.high.toFixed(6)}</div>
          <div>L: {tooltip.low.toFixed(6)}</div>
          <div>C: {tooltip.close.toFixed(6)}</div>
          <div>Vol: {tooltip.volume.toFixed(2)}</div>
        </div>
      )}
    </div>
  );
}
