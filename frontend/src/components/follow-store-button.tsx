"use client";

import {useEffect,useRef,useState} from 'react';
import {useSession} from '@/context/session-context';
import {followedStores,followStore} from '@/services/account-api';
import {loginUrlFor} from '@/lib/route-policy';

export function FollowStoreButton({vendorId,onChanged}:{vendorId:string;onChanged?:()=>void}) {
  const {session,loading:sessionLoading}=useSession();const [following,setFollowing]=useState(false);const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [retry,setRetry]=useState(0);
  const writing=useRef(false);const active=useRef(true);const generation=useRef(0);const customer=session?.roles.includes('customer');
  useEffect(()=>{active.current=true;return ()=>{active.current=false;};},[]);
  useEffect(()=>{
    const version=++generation.current;if(sessionLoading)return;setFollowing(false);setError('');if(!customer){setLoading(false);return;}let current=true;setLoading(true);
    followedStores().then(rows=>{if(current)setFollowing(rows.some(row=>row.vendorId===vendorId));}).catch(reason=>{if(current)setError(reason instanceof Error?reason.message:'Store follow status could not be loaded.');}).finally(()=>{if(current)setLoading(false);});
    const stop=()=>{current=false;if(generation.current===version)generation.current++;};return stop;
  },[sessionLoading,customer,session?.userId,vendorId,retry]);
  if(session && !customer)return null;
  async function toggle(){
    if(!session){location.assign(loginUrlFor(location.pathname));return;}
    if(writing.current)return;const version=generation.current;writing.current=true;setBusy(true);setError('');
    try{await followStore(vendorId,!following);if(active.current && generation.current===version){setFollowing(value=>!value);onChanged?.();}}
    catch(reason){if(active.current && generation.current===version)setError(reason instanceof Error?reason.message:'The store bookmark could not be updated.');}
    finally{writing.current=false;if(active.current)setBusy(false);}
  }
  return <div className="store-follow"><button type="button" aria-pressed={following} disabled={sessionLoading || loading || busy || !!error} onClick={()=>void toggle()}>{loading?'Loading follow status…':following?'Unfollow store':'Follow store'}</button><small>Bookmark only</small>{error && <p role="alert" className="error-state">{error}<button type="button" onClick={()=>setRetry(value=>value+1)}>Retry follow status</button></p>}</div>;
}
