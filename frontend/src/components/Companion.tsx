import { useId, useState } from 'react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { points, pct } from '../types/model'

export type Observation = { day: string; value: number; benchmark: number; excess: number; drawdown: number }

// Both plots receive the same ordered observation dates, margins and axis width.
export const plotMargin = { top: 9, right: 16, bottom: 0, left: 0 }
export function Companion({
  series,
  sync,
  axisWidth,
  pin,
}: {
  pin: string
  series: Observation[]
  sync: string
  axisWidth: number
}) {
  const id = useId().replace(/:/g, '')
  const [mode, setMode] = useState<'excess' | 'drawdown'>('excess')
  const relative = mode === 'excess'
  const extent = series.reduce((q, d) => Math.max(q, Math.abs(d[mode])), 0) || 0.01
  const [low, high] = series.reduce(([lo, hi], d) => [Math.min(lo, d.excess), Math.max(hi, d.excess)], [0, 0])
  const zero = high === low ? 0 : high / (high - low)
  const format = relative ? points : pct
  return (
    <div className="companion">
      <div className="lens" role="group" aria-label="Lower plot">
        <button aria-pressed={relative} onClick={() => setMode('excess')}>
          Excess return
        </button>
        <button aria-pressed={!relative} onClick={() => setMode('drawdown')}>
          Drawdown
        </button>
        <small>{relative ? 'Portfolio minus benchmark (pp)' : 'Decline from the preceding peak (%)'}</small>
      </div>
      <div className="stripPlot" key={mode}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            syncId={sync}
            data={series}
            margin={plotMargin}
            accessibilityLayer
            aria-label={(relative ? 'Excess return' : 'Drawdown') + '. Use arrow keys to inspect dates.'}
          >
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox">
                <stop offset="0%" stopColor={high > 0 ? 'var(--pos)' : 'var(--blue)'} />
                <stop offset={zero} stopColor="var(--pos)" />
                <stop offset={zero} stopColor="var(--blue)" />
                <stop offset="100%" stopColor={low < 0 ? 'var(--blue)' : 'var(--pos)'} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="2 5" />
            <XAxis dataKey="day" hide />
            <YAxis
              width={axisWidth}
              tickLine={false}
              axisLine={false}
              tick={{ fill: 'var(--muted)', fontSize: 10 }}
              domain={[-extent, relative ? extent : 0]}
              ticks={relative ? [-extent, 0, extent] : [-extent, 0]}
              tickFormatter={(v) => Number((v * 100).toFixed(2)) + (relative ? '' : '%')}
            />
            <ReferenceLine y={0} stroke="var(--muted)" strokeOpacity={0.7} />
            <Tooltip
              isAnimationActive={false}
              cursor={{ stroke: 'var(--muted)', strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as Observation | undefined
                return active && d ? (
                  <div className="inspection" role="status">
                    <b>{d.day}</b>
                    <div>
                      {relative ? 'Excess' : 'Drawdown'} <strong>{format(d[mode])}</strong>
                    </div>
                  </div>
                ) : null
              }}
            />
            <Area
              isAnimationActive={false}
              baseValue={0}
              type="linear"
              dataKey={mode}
              stroke="var(--blue)"
              strokeWidth={1.2}
              fill={relative ? 'url(#' + id + ')' : 'var(--blue)'}
              fillOpacity={0.48}
            />
            {pin && <ReferenceLine x={pin} stroke="var(--muted)" strokeDasharray="3 3" />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
