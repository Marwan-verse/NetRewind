import { useEffect, useRef, useMemo } from 'react';
import * as core from 'echarts/core';
import { GridComponent, TooltipComponent, MarkLineComponent } from 'echarts/components';
import { LineChart, BarChart } from 'echarts/charts';
import { CanvasRenderer } from 'echarts/renderers';
import { amount, clock, stamp, fill, type Snapshot } from './data';
core.use([GridComponent, TooltipComponent, MarkLineComponent, LineChart, BarChart, CanvasRenderer]);
const colors = ['#5ce3be', '#ffa36f'];
type Props = { data: Snapshot; slot: number | null; onSelect?: (t: number) => void; report?: boolean };
export default function Graph({ data, slot, onSelect, report }: Props) {
  const node = useRef<HTMLDivElement>(null);
  const chart = useRef<core.EChartsType | null>(null);
  const points = useMemo(() => fill(data), [data]);
  const click = useRef(onSelect);
  click.current = onSelect;
  const values = useRef(points);
  values.current = points;
  useEffect(() => {
    const c = core.init(node.current!, null, { renderer: 'canvas' });
    chart.current = c;
    const resize = new ResizeObserver(() => c.resize());
    resize.observe(node.current!);
    const pick = (e: { offsetX: number; offsetY: number }) => {
      if (!click.current || !c.containPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY])) return;
      const index = Math.round(c.convertFromPixel({ xAxisIndex: 0 }, e.offsetX) as number);
      const p = values.current[index];
      if (p) click.current(p.time);
    };
    c.getZr().on('click', pick);
    return () => {
      resize.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);
  useEffect(() => {
    const c = chart.current!;
    const selected = points.findIndex((p) => p.time === slot);
    const tiny = data.step === 2;
    const series = (['down', 'up'] as const).map((field, i) => {
      const color = colors[i];
      return {
        name: i === 0 ? 'Download' : 'Upload',
        type: report ? 'bar' : 'line',
        data: points.map((p) => (p.seconds ? (report ? p[field] : p[field] / p.seconds) : null)),
        itemStyle: { color },
        symbol: 'circle',
        showSymbol: false,
        symbolSize: 6,
        smooth: 0.22,
        lineStyle: { width: 2.2, color },
        animation: false,
        stack: report ? 'usage' : undefined,
        areaStyle: report
          ? undefined
          : {
              color: new core.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: color + '5e' },
                { offset: 1, color: color + '05' },
              ]),
            },
        markLine:
          selected < 0 || i > 0
            ? undefined
            : {
                silent: true,
                symbol: 'none',
                label: { show: false },
                lineStyle: { color: '#f9fafc', width: 1.6, type: 'dashed' },
                data: [{ xAxis: selected }],
              },
      };
    });
    const format = (n: number) => amount(n, 1) + (report ? '' : '/s');
    c.setOption(
      {
        animation: false,
        textStyle: { fontFamily: 'Inter,Segoe UI,sans-serif' },
        grid: { top: 16, bottom: 29, left: 78, right: 17, containLabel: false },
        xAxis: {
          data: points.map((p) => p.time.toString()),
          type: 'category',
          boundaryGap: !!report,
          axisTick: { show: false },
          axisLine: { show: false },
          axisLabel: {
            color: '#a1aabe',
            fontSize: 11,
            margin: 12,
            hideOverlap: true,
            formatter: (t: string) => (data.step === 3600 ? stamp(+t) : clock(+t, tiny)),
          },
        },
        yAxis: {
          type: 'value',
          min: 0,
          max: points.every((p) => !p.down && !p.up) ? 1000 : undefined,
          splitNumber: 4,
          axisLabel: { color: '#a1aabe', fontSize: 11, formatter: format },
          splitLine: { lineStyle: { color: '#2a303d', type: 'dashed' } },
        },
        tooltip: {
          trigger: 'axis',
          renderMode: 'richText',
          confine: true,
          backgroundColor: '#10141d',
          borderColor: '#434f61',
          borderWidth: 1,
          padding: [10, 14],
          textStyle: { fontSize: 12, color: '#eef3fc', lineHeight: 22 },
          axisPointer: { type: 'line', lineStyle: { color: '#a4b3ce', type: 'dashed' } },
          formatter: (items: { dataIndex: number }[]) => {
            const p = points[items[0]?.dataIndex];
            if (!p) return '';
            return (
              (tiny ? clock(p.time, true) : stamp(p.time)) +
              '\n' +
              (p.seconds
                ? '↓ Download   ' +
                  format(report ? p.down : p.down / p.seconds) +
                  '\n↑ Upload        ' +
                  format(report ? p.up : p.up / p.seconds)
                : 'No recording')
            );
          },
        },
        series,
      },
      { notMerge: true },
    );
  }, [points, slot, data.step, report]);
  return (
    <div
      className={'graph' + (report ? ' report-chart' : '')}
      ref={node}
      role="img"
      aria-label={
        report
          ? 'Total download and upload per time interval'
          : 'Download and upload speed by time. Use the timeline slider to inspect an interval.'
      }
    />
  );
}
