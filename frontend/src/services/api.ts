export async function api<T=any>(path:string,method='GET',body?:unknown):Promise<T>{
 const response=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json','X-PortfolioIQ':'1'},body:body===undefined?undefined:JSON.stringify(body)})
 if(!response.ok){const error=await response.json().catch(()=>({}));throw Error(error.message||error.error||'Request failed')}
 return response.json()
}
