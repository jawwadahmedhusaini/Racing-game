type VersionedSave = Record<string, unknown> & {version:number};
export type Migration = (source: Readonly<VersionedSave>) => VersionedSave;

type SaveInspection =
  | {status:'missing';raw:null}
  | {status:'corrupt';raw:string}
  | {status:'future'|'unsupported';raw:string;sourceVersion:number}
  | {status:'ready';raw:string;sourceVersion:number;data:VersionedSave};

function versioned(value:unknown):value is VersionedSave {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const version=(value as {version?:unknown}).version;
  return typeof version==='number'&&Number.isSafeInteger(version)&&version>0;
}

// Keep the source string for recovery. A caller persists only after validating
// the migrated fields against its target schema.
export function inspectVersionedSave(raw:string|null,target:number,steps:Readonly<Record<number,Migration>>={}):SaveInspection {
  if(raw===null)return {status:'missing',raw};
  let parsed:unknown;
  try{parsed=JSON.parse(raw);}catch{return {status:'corrupt',raw};}
  if(!versioned(parsed))return {status:'corrupt',raw};
  const sourceVersion=parsed.version;
  if(sourceVersion>target)return {status:'future',raw,sourceVersion};

  let data=parsed;
  try{
    while(data.version<target){
      const nextVersion=data.version+1;
      const next=steps[data.version]?.(data);
      if(!versioned(next)||next.version!==nextVersion)return {status:'unsupported',raw,sourceVersion};
      data=next;
    }
    return {status:'ready',raw,sourceVersion,data};
  }catch{return {status:'unsupported',raw,sourceVersion};}
}
