export type Portfolio={id:number,name:string,currency:string,benchmark:string,owner_id:number|null,updated_at:string}
export type Position={id:number,symbol:string,name:string,kind:string,sector:string,geography:string,currency:string,source:string,quantity:number,cost:number|null,tradeDate:string|null,asOf:string|null,price:number|null,value:number|null,pnl:number|null,weight:number|null,change:number|null}
export type Point={day:string,portfolio:number,benchmark:number,drawdown:number,daily:number}
export type Metrics={periodReturn:number|null,benchmarkReturn:number|null,excess:number|null,volatility:number|null,drawdown:number|null,beta:number|null,correlation:number|null,observations:number}
export type View={holdings:Position[],total:number|null,pricedSubtotal:number,pnl:number|null,dailyChange:number|null,topFive:number|null,asOf:string|null,source:string,freshness:string,series:Point[],metrics:Metrics}
export const pct=(v:number|null|undefined,signed=false)=>v==null?'—':(signed&&v>0?'+':'')+(v*100).toFixed(2)+'%'
export const money=(v:number|null|undefined,c='USD')=>v==null?'—':new Intl.NumberFormat('en-US',{style:'currency',currency:c,maximumFractionDigits:2}).format(v)

export function periodStart(last:string,range:string) {
  if (!last || range==='ALL') return ''
  const date=new Date(last+'T00:00Z')
  const day=date.getUTCDate()
  date.setUTCMonth(date.getUTCMonth()-Number(range.slice(0,-1))+1,0)
  date.setUTCDate(Math.min(day,date.getUTCDate()))
  return date.toISOString().slice(0,10)
}
