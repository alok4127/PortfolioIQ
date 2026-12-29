import { useEffect, useId, useState, useRef, type CSSProperties } from 'react'
import { RotateCcw, Maximize2, Minimize2 } from 'lucide-react'
import { Companion, plotMargin } from './Companion'
import {
  Area,
  ComposedChart,
  CartesianGrid,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
  ReferenceDot,
} from 'recharts'

import { periodReturns, returnAxis, pct, points, periodLabel, type View } from '../types/model'
import { ScrollTable } from './Analytics'

export function Performance({
  v,
  bench,
  range,
  setRange,
  mode = 'performance',
  paired = false,
  pin = '',
  clearPin,
}: {
  v: View
  bench: string
  range: string
  setRange: (x: string) => void
  mode?: string
  paired?: boolean
  pin?: string
  clearPin?: () => void
}) {
  const dd = mode === 'drawdown',
    daily = mode === 'daily',
    comparison = !dd && !daily
  const label = dd ? 'Drawdown' : daily ? 'Daily change' : 'Portfolio'
  const series = (daily ? v.series.slice(1) : v.series).map((d) => {
    const { portfolio, benchmark, excess } = periodReturns(d)
    return {
      day: d.day,
      value: dd ? d.drawdown : daily ? d.daily : portfolio,
      benchmark,
      excess,
      drawdown: d.drawdown,
    }
  })
  const [expanded, setExpanded] = useState(false)
  const [compare, setCompare] = useState(true)
  const benchmarkVisible = comparison && compare
  const axis = returnAxis(series, benchmarkVisible)
  const sync = useId()
  const plot = useRef<HTMLElement>(null)
  const axisWidth = Math.max(48, ...axis.ticks.map((n) => axis.format(n).length * 7 + 10))
  const marked = series.find((d) => d.day === pin)
  const runs = series.length > 1 && paired
  const [frame,seek] = useState<number>()
  const [rowFocus,focusRow] = useState(0)
  const [playing,play] = useState(false)
  const last=series.length-1
  const gapScale=series.reduce((max,d)=>Math.max(max,Math.abs(d.excess)),0) || 1
  const cursor=frame===undefined ? undefined : series[Math.min(frame,last)]
  useEffect(()=>{play(false);seek(undefined)},[range,mode,pin,last,bench,v.series[0]?.day,v.series.at(-1)?.day])
  useEffect(()=>{
    if (!playing || last<1) return
    const from=frame??0
    const start=performance.now()
    const step=Math.min(480,5000/last)
    const timer=setInterval(()=>{
      if(document.documentElement.dataset.motion==='off'||matchMedia('(prefers-reduced-motion: reduce)').matches){
        play(false)
        return
      }
      const next=from+Math.floor((performance.now()-start)/step)
      seek(Math.min(next,last))
      if(next>=last)play(false)
    },50)
    return ()=>clearInterval(timer)
  },[playing,last])
  function replay(){
    if(playing){play(false);return}
    if(frame===undefined||frame>=last)seek(0)
    play(true)
  }
  const dates = v.series.length ? v.series[0].day + ' – ' + v.series.at(-1)?.day : 'No aligned dates'
  return (
    <section tabIndex={-1} ref={plot} className="panel performance" data-enlarged={expanded}
      onKeyDown={event=>{ if (event.key === 'Escape') setExpanded(false) }}>
      <div className="panelHead">
        <div>
          <h2>{dd ? 'Drawdown history' : daily ? 'Daily price changes' : 'Benchmark comparison'}</h2>
          <p>
            {dd ? 'Below preceding peak' : daily ? 'Between aligned closes' : 'Price change since the start of this period'}{' '}
            <span>{dates}</span>
          </p>
        </div>
        <div className="chartActions">
          {series.length > 1 && <button type="button" className="expandPlot"
            title={expanded ? 'Restore chart size' : 'Enlarge chart'}
            aria-label={expanded ? 'Restore chart size' : 'Enlarge chart'}
            aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
            {expanded ? <Minimize2 size={16}/> : <Maximize2 size={16}/>}
          </button>}
          {series.length > 1 && (
            <button type="button" className="replay" onClick={replay} title="Follow returns by date">
              <RotateCcw size={14} aria-hidden />
              {playing?'Pause':cursor&&frame!==last?'Resume':'Replay'}
            </button>
          )}
          <div
            className="seg"
            role="group"
            aria-label="Comparison period"
            style={{ '--index': ['1M', '3M', '6M', 'ALL'].indexOf(range) } as CSSProperties}
          >
            {['1M', '3M', '6M', 'ALL'].map((x) => (
              <button
                key={x}
                disabled={!v.series.length && range === 'ALL'}
                aria-pressed={x === range}
                className={x === range ? 'selected' : ''}
                onClick={() => setRange(x)}
              >
                {x === 'ALL' ? 'All' : x}
              </button>
            ))}
          </div>
        </div>
      </div>
      {expanded && series.length>0 && <div className="return-spotlight">
        <span>{cursor?.day ?? dates}</span>
        <b>{pct((cursor??series[last]).value,true)}</b>
        <span>{label}{benchmarkVisible?', '+points((cursor??series[last]).excess)+' vs '+bench:''}</span>
      </div>}
      <div className="legend" aria-live="polite">
        <span>
          <i />
          {label}{' '}
          <strong>
            {pct(dd ? v.metrics.drawdown : daily ? v.dailyChange : v.metrics.periodReturn, true)}
          </strong>
          {dd ? ' max' : ''}
        </span>
        {comparison && (
          <>
            <button
              aria-pressed={compare}
              title={compare ? 'Hide benchmark line' : 'Show benchmark line'}
              onClick={() => setCompare(!compare)}
            >
              <i className="dashed" />
              {bench} <strong>{pct(v.metrics.benchmarkReturn, true)}</strong>
            </button>
            <span>
              Excess <strong>{points(v.metrics.excess)}</strong>
            </span>
          </>
        )}
      </div>
      {series.length>1 && <div className="dateLens">
        <label>
          <span>{cursor?.day??'Explore by date'}</span>
          <input type="range" aria-label="Explore by date" min={0} max={last} value={frame??last}
            aria-valuetext={cursor?cursor.day+' '+pct(cursor.value,true):'Entire period'}
            onChange={e=>{play(false);seek(Number(e.target.value))}}/>
        </label>
        {cursor ? <div><strong>{label} {pct(cursor.value,true)}</strong>
          {benchmarkVisible&&<span>{bench} {pct(cursor.benchmark,true)}, Gap {points(cursor.excess)}</span>}
          <button type="button" onClick={()=>{play(false);seek(undefined)}}>Reset</button></div>
          : comparison&&<small>{bench} is the reference for measuring your portfolio’s return.</small>}
      </div>}
      {marked && (
        <div className="marked" key={pin} role="status">
          <b>{pin}</b>{' '}
          <span>
            {label} {pct(marked.value, true)}
          </span>
          {comparison && (
            <span>
              {bench} {pct(marked.benchmark, true)}
            </span>
          )}
          <button onClick={clearPin}>Clear date</button>
        </div>
      )}
      <div className="chart" key={range + mode}>
        {series.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              aria-label={label + ' chart. Use arrow keys to inspect dates.'}
              title={label + ', ' + periodLabel(range) + ', use left and right arrows to inspect dates'}
              accessibilityLayer
              data={series}
              syncId={runs ? sync : undefined}
              margin={plotMargin}
            >
              <defs>
                <linearGradient id="performanceWash" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--blue)" stopOpacity=".29" />
                  <stop offset="100%" stopColor="var(--blue)" stopOpacity=".045" />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--line)" vertical={false} strokeDasharray="3 4" />
              <XAxis
                dataKey="day"
                tickFormatter={(d) =>
                  new Date(d + 'T12:00Z').toLocaleDateString('en-US', {
                    month: 'short',
                    year: dates.slice(0, 4) !== v.series.at(-1)?.day.slice(0, 4) ? '2-digit' : undefined,
                    day: 'numeric',
                    timeZone: 'UTC',
                  })
                }
                minTickGap={30}
                interval="preserveStartEnd"
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
              />
              <YAxis
                width={axisWidth}
                domain={[axis.ticks[0], axis.ticks.at(-1)!]}
                ticks={axis.ticks}
                tickFormatter={axis.format}
                tickLine={false}
                axisLine={false}
                tick={{ fill: 'var(--muted)', fontSize: 11 }}
              />
              <ReferenceLine y={0} stroke="var(--muted)" strokeOpacity={0.55} />
              <Tooltip
                isAnimationActive={false}
                cursor={{ stroke: 'var(--muted)', strokeDasharray: '3 3' }}
                content={({ active, payload }) => {
                  const d = payload?.[0]?.payload as (typeof series)[number] | undefined
                  return active && d ? (
                    <div className="inspection" role="status">
                      <b>{d.day}</b>
                      <div>
                        {label} <strong>{pct(d.value, true)}</strong>
                      </div>
                      {benchmarkVisible && (
                        <>
                          <div>
                            {bench} <strong>{pct(d.benchmark, true)}</strong>
                          </div>
                          <div>
                            Excess <strong>{points(d.value - d.benchmark)}</strong>
                          </div>
                        </>
                      )}
                    </div>
                  ) : null
                }}
              />
              <Area
                isAnimationActive={false}
                type="linear"
                dataKey="value"
                name={label}
                stroke="var(--blue)"
                fill="url(#performanceWash)"
                strokeWidth={2.3}
                fillOpacity={0.62}
              />
              {benchmarkVisible && (
                <Line
                  isAnimationActive={false}
                  dot={false}
                  dataKey="benchmark"
                  name={bench}
                  stroke="var(--teal)"
                  strokeDasharray="5 4"
                  strokeWidth={1.9}
                />
              )}
              {cursor && <>
                <ReferenceLine x={cursor.day} stroke="var(--blue)" strokeWidth={1.5}/>
                <ReferenceDot x={cursor.day} y={cursor.value} r={11} fill="var(--blue)" fillOpacity={.2} stroke="none" />
                <ReferenceDot x={cursor.day} y={cursor.value} r={5} fill="var(--blue)" stroke="var(--surface)" strokeWidth={2}/>
                {benchmarkVisible&&<ReferenceDot x={cursor.day} y={cursor.benchmark} r={4} fill="var(--teal)" stroke="var(--surface)" />}
              </>}
              {marked && <ReferenceLine x={pin} stroke="var(--muted)" strokeDasharray="3 3" />}
              {marked && (
                <ReferenceDot
                  x={pin}
                  y={marked.value}
                  r={5}
                  fill="var(--rail-accent)"
                  stroke="var(--text)"
                  strokeWidth={2}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        ) : (
          <div className="empty">
            At least two {daily ? 'daily changes' : 'aligned dates'} are needed. Check acquisition dates,
            closes and FX coverage.
          </div>
        )}
      </div>
      {runs && <Companion key={range} pin={cursor?.day??pin} series={series} sync={sync} axisWidth={axisWidth} />}
      {!!series.length && (
        <details className="chartData">
          <summary>
            View chart data ({series.length} {daily ? 'changes' : 'dates'})
          </summary>
          <ScrollTable label="Chart observations">
            <table>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">{label}</th>
                  {comparison && (
                    <>
                      <th scope="col">{bench}</th>
                      <th scope="col">Excess</th>
                      {paired && <th scope="col">Drawdown</th>}
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {series.map((d,index) => (
                  <tr key={d.day} data-exploring={cursor?.day===d.day}>
                    <th scope="row">
                      <span className="static-date">{d.day}</span>
                      {series.length>1 && <button className="inspect-date" type="button"
                        tabIndex={Math.min(rowFocus,last)===index ? 0 : -1}
                        onFocus={()=>focusRow(index)}
                        aria-description="Use up and down to move between dates. Enter shows the date in the chart."
                        onKeyDown={e=>{
                          const target=({ArrowUp:index-1,ArrowDown:index+1,Home:0,End:last} as Record<string,number>)[e.key]
                          if(typeof target!=='number')return
                          e.preventDefault()
                          e.currentTarget.closest('tbody')?.querySelectorAll<HTMLButtonElement>('.inspect-date')[Math.min(last,Math.max(0,target))]?.focus()
                        }} aria-label={'Explore returns for '+d.day}
                        onClick={e=>{
                          play(false)
                          seek(index)
                          const slider=e.currentTarget.closest('.performance')?.querySelector<HTMLInputElement>('.dateLens input')
                          slider?.focus({preventScroll:true})
                          slider?.scrollIntoView({block:'center',behavior:'instant'})
                        }}>{d.day}</button>}
                    </th>
                    <td>{pct(d.value, true)}</td>
                    {comparison && (
                      <>
                        <td>{pct(d.benchmark, true)}</td>
                        <td><span className="gap-track" aria-hidden="true"><i style={{
                          left: (50+Math.min(0,d.excess/gapScale)*50)+'%', width: Math.abs(d.excess/gapScale)*50+'%'
                        }}/></span>{points(d.excess)}</td>
                        {paired && <td>{pct(d.drawdown)}</td>}
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        </details>
      )}
    </section>
  )
}
