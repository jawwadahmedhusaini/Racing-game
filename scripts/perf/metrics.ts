export function summarize(samples:readonly number[]){
  const sorted=samples.filter(value=>Number.isFinite(value)&&value>=0).sort((a,b)=>a-b);
  if(!sorted.length)return null;
  const count=sorted.length;
  const round=(value:number)=>Number(value.toFixed(3));
  const rank=(ratio:number)=>round(sorted[Math.ceil(count*ratio)-1]);
  return {
    count,mean:round(sorted.reduce((sum,value)=>sum+value,0)/count),
    p50:rank(.50),p95:rank(.95),p99:rank(.99),max:round(sorted[count-1]),
  };
}

type TransferEntry = Pick<PerformanceResourceTiming,'name'|'transferSize'|'encodedBodySize'|'decodedBodySize'>;

export function transferStats(entries:readonly TransferEntry[]){
  return {
    count:entries.length,
    transferBytes:entries.reduce((sum,entry)=>sum+entry.transferSize,0),
    encodedBodyBytes:entries.reduce((sum,entry)=>sum+entry.encodedBodySize,0),
    decodedBodyBytes:entries.reduce((sum,entry)=>sum+entry.decodedBodySize,0),
    cachedEntries:entries.filter(entry=>entry.transferSize===0&&entry.encodedBodySize>0).length,
  };
}
