"use client";

import {useEffect,useRef,useState,type ReactNode} from 'react';
import {useSession} from '@/context/session-context';
import {notificationInbox,notificationPreferences,saveNotificationPreferences,markNotificationRead} from '@/services/account-api';
import type {AccountNotification,NotificationPreferences} from '@/types/marketplace';
import {canAccessRoute,loginUrlFor,safeReturnPath} from '@/lib/route-policy';

const labels:Record<string,string>={offer_created:'Offer submitted',offer_countered:'Counter-offers',offer_accepted:'Offer accepted',offer_rejected:'Offer declined',offer_expired:'Offer expired',order_confirmed:'Order confirmed',order_shipped:'Order shipped',order_delivered:'Order delivered',order_cancelled:'Order cancelled',low_stock:'Low stock'};
const message=(error:unknown)=>error instanceof Error?error.message:'Notifications could not be loaded. Try again.';

export function CustomerNotifications({header,navigate}:{header:ReactNode;navigate:(path:string)=>void}) {
  const {session,loading:sessionLoading}=useSession();
  const [items,setItems]=useState<AccountNotification[]>([]);const [unreadCount,setUnreadCount]=useState(0);const [unreadOnly,setUnreadOnly]=useState(false);
  const [next,setNext]=useState<string|null>(null);const [loading,setLoading]=useState(true);const [loadingMore,setLoadingMore]=useState(false);const [error,setError]=useState('');
  const [preferences,setPreferences]=useState<NotificationPreferences|null>(null);const [prefsLoading,setPrefsLoading]=useState(true);const [prefsError,setPrefsError]=useState('');
  const [revision,setRevision]=useState(0);const [prefsRevision,setPrefsRevision]=useState(0);const [busy,setBusy]=useState(false);const [notice,setNotice]=useState('');
  const generation=useRef(0);const writing=useRef(false);const active=useRef(true);
  useEffect(()=>{active.current=true;const stop=()=>{active.current=false;generation.current++;};return stop;},[]);
  useEffect(()=>{
    if(sessionLoading || !session)return;const version=++generation.current;setLoading(true);setLoadingMore(false);setError('');
    notificationInbox(unreadOnly).then(value=>{if(version===generation.current){setItems(value.items);setNext(value.nextCursor);setUnreadCount(value.unreadCount);}})
      .catch(reason=>{if(version===generation.current)setError(message(reason));}).finally(()=>{if(version===generation.current)setLoading(false);});
    const stop=()=>{generation.current++;};return stop;
  },[session,sessionLoading,unreadOnly,revision]);
  useEffect(()=>{
    if(sessionLoading || !session)return;let current=true;setPrefsLoading(true);setPrefsError('');
    notificationPreferences().then(value=>{if(current)setPreferences(value);}).catch(reason=>{if(current)setPrefsError(message(reason));}).finally(()=>{if(current)setPrefsLoading(false);});
    return ()=>{current=false;};
  },[session,sessionLoading,prefsRevision]);
  async function loadMore(){
    if(!next || loadingMore)return;const version=generation.current;setLoadingMore(true);setError('');
    try{const value=await notificationInbox(unreadOnly,next);if(version===generation.current){setItems(current=>[...current,...value.items.filter(row=>!current.some(old=>old.notificationId===row.notificationId))]);setNext(value.nextCursor);setUnreadCount(value.unreadCount);}}
    catch(reason){if(version===generation.current)setError(message(reason));}finally{if(version===generation.current)setLoadingMore(false);}
  }
  async function read(item:AccountNotification){
    if(writing.current)return;writing.current=true;setBusy(true);setError('');setNotice('');
    try{await markNotificationRead(item.notificationId,!item.readAt);if(active.current)setRevision(value=>value+1);}
    catch(reason){if(active.current)setError(message(reason));}finally{writing.current=false;if(active.current)setBusy(false);}
  }
  async function save(){
    if(writing.current || !preferences)return;writing.current=true;setBusy(true);setPrefsError('');setNotice('');
    try{await saveNotificationPreferences(preferences.preferences);if(active.current)setNotice('Notification preferences saved. They apply to future delivery.');}
    catch(reason){if(active.current)setPrefsError(message(reason));}finally{writing.current=false;if(active.current)setBusy(false);}
  }
  if(sessionLoading)return <>{header}<main className="page"><p role="status">Loading your account…</p></main></>;
  if(!session)return <>{header}<main className="page"><section className="panel"><h1>Sign in to view notifications</h1><button type="button" onClick={()=>navigate(loginUrlFor('/account/notifications'))}>Sign in</button></section></main></>;
  return <>{header}<main className="page customer-notifications"><div className="title-row"><div><p className="eyebrow">YOUR UPDATES</p><h1>Notifications</h1><p>Offers, orders and store inventory updates for your account.</p></div><button type="button" disabled={busy || loading} onClick={()=>setRevision(value=>value+1)}>Refresh inbox</button></div>
    <div className="tabs" aria-label="Notification filters"><button type="button" aria-pressed={!unreadOnly} className={!unreadOnly?'on':''} disabled={busy} onClick={()=>setUnreadOnly(false)}>All updates</button><button type="button" aria-pressed={unreadOnly} className={unreadOnly?'on':''} disabled={busy} onClick={()=>setUnreadOnly(true)}>Unread</button></div>
    {loading?<p role="status">Loading notifications…</p>:<p>{unreadCount} unread notifications</p>}
    {error && <div role="alert" className="error-state"><p>{error}</p><button type="button" disabled={loading} onClick={()=>setRevision(value=>value+1)}>Try again</button></div>}
    {!loading && !error && !items.length && <section className="panel empty-state"><h2>{unreadOnly?'No unread notifications':'No notifications yet'}</h2><p>Your recorded updates will appear here.</p></section>}
    {!loading && <div className="notification-list">{items.map(item=>{
      const target=safeReturnPath(item.targetPath);const accessible=target && canAccessRoute(session,target);
      return <article key={item.notificationId} className={`panel notification-card ${item.readAt?'':'notification-unread'}`}><div className="title-row"><h2>{item.title}</h2><span className="status">{item.readAt?'Read':'Unread'}</span></div><p>{item.body}</p><time dateTime={item.occurredAt}>{new Date(item.occurredAt).toLocaleString('en-PK')}</time><div className="order-actions"><button type="button" disabled={busy} onClick={()=>void read(item)}>{item.readAt?'Mark unread':'Mark read'}</button><button type="button" disabled={!accessible} onClick={()=>target && navigate(target)}>View details</button></div>{!accessible && <p>This workspace is not available for your current role.</p>}</article>;
    })}</div>}
    {next && !loading && <button type="button" disabled={loadingMore || busy} onClick={()=>void loadMore()}>{loadingMore?'Loading more…':'Load more notifications'}</button>}
    <section className="panel notification-preferences"><h2>Notification preferences</h2><p>Choose which updates appear in your in-app inbox. Email delivery is not enabled.</p>
      {prefsLoading?<p role="status">Loading notification preferences…</p>:prefsError?<div role="alert" className="error-state"><p>{prefsError}</p><button type="button" onClick={()=>setPrefsRevision(value=>value+1)}>Reload preferences</button></div>:preferences && <form onSubmit={event=>{event.preventDefault();void save();}}><div className="preference-grid">{preferences.preferences.map(preference=><label className="account-check" key={`${preference.eventType}:${preference.channel}`}><input type="checkbox" checked={preference.enabled} disabled={busy} onChange={event=>setPreferences(value=>value?{...value,preferences:value.preferences.map(row=>row.eventType===preference.eventType && row.channel===preference.channel?{...row,enabled:event.target.checked}:row)}:value)}/><span>{labels[preference.eventType] || preference.eventType} · In-app</span></label>)}</div><button type="submit" className="primary" disabled={busy}>Save notification preferences</button></form>}
      {notice && <p role="status" className="account-success">{notice}</p>}
    </section>
  </main></>;
}
