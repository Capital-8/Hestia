const R=new URL('../../../../../',import.meta.url).pathname;
import * as M from '../../../../../packages/model/src/index.ts';
import * as N from '../../../../../packages/engine/src/index.ts';
import * as S from '../../../../../apps/web/src/ui/familia/familiaStore.ts';
import * as C from '../../../../../apps/web/src/ui/familia/familiaCorpo.ts';
import * as K from '../../../../../apps/web/src/ui/familia/criadorMoveis.ts';
import * as MS from '../../../../../apps/web/src/ui/familia/malhaEditorEstado.ts';
export {M,N,S,C,K,MS};
export const mm=(v:number)=>Math.round(v*1e4)/10;
export const F=()=>S.useFamilia.getState().familia();
export const ex=(r:string,fn:(f:any)=>string|null)=>{const m=S.useFamilia.getState().executar(r,fn as any); if(m) console.log('  RECUSA',r,':',m); return m;};
export const corpo=(id:string)=>F().corpos!.find((c:any)=>c.id===id)! as any;
export function caixasCorpos(valores:any={}){ const r:any=(N as any).resolverFamilia(F(),{valores}); if(r.erros.length)console.log('  ERROS',JSON.stringify(r.erros).slice(0,500)); return r;}
