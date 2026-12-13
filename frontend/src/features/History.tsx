import {useInfiniteQuery} from '@tanstack/react-query'
import {api} from '../services/api'

type Entry = {id:number,event:string,created_at:string,detail?:string}

export function History({path,scope}:{path:string,scope:string}) {
  const history = useInfiniteQuery({
    queryKey:['history',scope,path],
    queryFn:({pageParam})=>api<Entry[]>(path+(pageParam?'?before='+pageParam:'')),
    initialPageParam:0,
    getNextPageParam: page=>page.length === 100 ? page.at(-1)?.id : undefined
  })
  const entries=history.data?.pages.flat()??[]
  return <>
    {history.isPending && <p role="status">Loading activity…</p>}
    {history.isError && <button onClick={()=>history.isFetchNextPageError?history.fetchNextPage():history.refetch()}>Retry activity</button>}
    {history.isSuccess&&!entries.length&&<p>No recorded activity.</p>}
    <ul className="securityEvents">{entries.map(entry=>
      <li key={entry.id}><span>{entry.event}{entry.detail?' · '+entry.detail:''}</span><small>{new Date(entry.created_at).toLocaleString()}</small></li>)}</ul>
    {history.hasNextPage&&<button disabled={history.isFetchingNextPage} onClick={()=>history.fetchNextPage()}>Show older activity</button>}
  </>
}
