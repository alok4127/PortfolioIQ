import {Area,ComposedChart,CartesianGrid,Line,ResponsiveContainer,Tooltip,XAxis,YAxis,PieChart,Pie,Cell} from 'recharts'
import type {View} from '../types/model'

const tooltipStyle = {
  background: 'var(--surface)',
  borderColor: 'var(--line)',
  color: 'var(--text)',
  borderRadius: 8,
  boxShadow: '0 4px 16px rgb(38 24 30 / 12%)',
  fontVariantNumeric: 'tabular-nums',
  fontSize: 13,
}

export function Performance({v,bench,range,setRange,mode='performance'}:{v:View,bench:string,range:string,setRange:(x:string)=>void,mode?:string}){
 const dd=mode==='drawdown', daily=mode==='daily'
 const series=(daily?v.series.slice(1):v.series).map(d=>({...d,portfolio:d.portfolio-100,benchmark:d.benchmark-100,drawdown:d.drawdown*100,daily:d.daily*100}))
 return <section className="panel"><div className="panelHead"><div><h2>{dd?'Drawdown history':daily?'Daily price changes':'Benchmark comparison'}</h2><p>{dd?'Decline from the preceding peak':daily?'Daily change on aligned observations':'Current holdings · cumulative price return'} · %</p></div><div className="seg">{['1M','3M','6M','ALL'].map(x=><button key={x} aria-pressed={x===range} className={x===range?'selected':''} onClick={()=>setRange(x)}>{x==='ALL'?'All':x}</button>)}</div></div>
 <div className="chart" key={range+mode}>{series.length>1?<ResponsiveContainer width="100%" height="100%"><ComposedChart accessibilityLayer data={series} margin={{top:12,right:10,bottom:2,left:0}}><CartesianGrid stroke="var(--line)" vertical={false} strokeDasharray="3 4"/><XAxis dataKey="day" tickFormatter={d=>new Date(d+'T12:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})} minTickGap={38} tickLine={false} axisLine={false} tick={{fill:'var(--muted)',fontSize:11}}/><YAxis width={50} tickFormatter={n=>Number(n.toFixed(2)).toString()+'%'} tickLine={false} axisLine={false} tick={{fill:'var(--muted)',fontSize:11}}/><Tooltip isAnimationActive={false} cursor={{stroke:'var(--muted)',strokeDasharray:'3 3'}} labelFormatter={day=>new Date(day+'T12:00Z').toLocaleDateString(undefined,{dateStyle:'medium',timeZone:'UTC'})} formatter={(x:number)=>(x>0?'+':'')+x.toFixed(2)+'%'} contentStyle={tooltipStyle}/><Area isAnimationActive={false} type="linear" dataKey={dd?'drawdown':daily?'daily':'portfolio'} name={dd?'Drawdown':daily?'Daily change':'Portfolio'} stroke="var(--blue)" fill="var(--tint)" strokeWidth={2.2} fillOpacity={0.62}/>{!dd&&!daily&&<Line isAnimationActive={false} dot={false} dataKey="benchmark" name={bench} stroke="var(--teal)" strokeDasharray="5 4" strokeWidth={1.8}/>}</ComposedChart></ResponsiveContainer>:<div className="empty">Two aligned observations are required for this chart.</div>}</div>
 <div className="legend"><span><i/> {dd?'Drawdown':daily?'Daily change':'Portfolio'}</span>{!dd&&!daily&&<span><i className="dashed"/> {bench}</span>}<small>{series.length} {daily?'daily observations':'aligned dates'}</small></div>
 {series.length>1&&<details className="chartData">
   <summary>View chart data</summary>
   <div className="tableScroll" tabIndex={0} role="region" aria-label="Chart observations">
     <table><thead><tr><th scope="col">Date</th><th scope="col">{dd?'Drawdown':daily?'Daily change':'Portfolio'}</th>{!dd&&!daily&&<th scope="col">{bench}</th>}</tr></thead>
       <tbody>{series.map(point=><tr key={point.day}><td>{point.day}</td><td>{(dd?point.drawdown:daily?point.daily:point.portfolio).toFixed(2)}%</td>{!dd&&!daily&&<td>{point.benchmark.toFixed(2)}%</td>}</tr>)}</tbody>
     </table>
   </div>
 </details>}</section>
}
export function Allocation({v,field='kind',drill}:{v:View,field?:'kind'|'symbol'|'sector'|'geography'|'currency',drill?:(s:string)=>void}){
 const amounts=new Map<string,number>();v.holdings.forEach(h=>amounts.set(h[field],(amounts.get(h[field])||0)+(h.weight||0)*100))
 const entries=[...amounts].sort((a,b)=>b[1]-a[1]).map(([name,value])=>({name,value}))
 return <section className="panel"><div className="panelHead"><div><h2>{field==='symbol'?'Allocation':'Allocation breakdown'}</h2><p>Share of total market value</p></div></div>{v.total==null?<div className="empty">Complete pricing is required.</div>:<><div className="donut"><ResponsiveContainer><PieChart><Pie isAnimationActive={false} data={entries} dataKey="value" innerRadius="72%" outerRadius="94%" paddingAngle={2} stroke="none" startAngle={90} endAngle={-270}>{entries.map((e,i)=><Cell key={e.name} fill={`var(--allocation-${i % 6 + 1})`}/>)}</Pie><Tooltip formatter={(n:number)=>n.toFixed(2)+'%'} contentStyle={tooltipStyle} itemStyle={{color:'var(--text)'}}/></PieChart></ResponsiveContainer><div><strong>{v.holdings.length}</strong><small>positions</small></div></div><div className="weights">{entries.map((e,i)=><button key={e.name} disabled={!drill} onClick={()=>drill?.(e.name)}><span><b style={{background:`var(--allocation-${i % 6 + 1})`}}/>{e.name}</span><strong>{e.value.toFixed(1)}%</strong></button>)}</div></>}</section>
}
