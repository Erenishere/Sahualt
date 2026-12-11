"use client";

import { Icon } from "./icon";
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {useSession} from '@/context/session-context';
import type {AccountProfile,CustomerAddress,FollowedStore} from '@/types/marketplace';
import {getProfile,saveCustomerAddress,updateProfile} from '@/services/marketplace-api';
import {archiveAddress,followedStores,followStore} from '@/services/account-api';
import {addressErrors,blankAddress,profileErrors,type AddressDraft} from '@/lib/account-validation';
import {loginUrlFor} from '@/lib/route-policy';
import {recoveryOptions} from '@/services/auth-recovery-api';
import {useFormNotifications} from '@/context/notification-context';

const message=(error:unknown)=>error instanceof Error?error.message:'Your account could not be updated. Try again.';
const fields=[['label','Address label',50],['recipientName','Recipient name',200],['phone','Delivery phone',32],['addressLine1','Address line 1',300],['addressLine2','Address line 2 (optional)',300],['city','City',100],['province','Province (optional)',100],['postalCode','Postal code (optional)',20]] as const;

function RemoveAddressDialog({address,busy,close,confirm}:{address:CustomerAddress;busy:boolean;close:()=>void;confirm:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const element=dialog.current;element?.showModal();return ()=>element?.close();},[]);
  return <dialog ref={dialog} className="order-cancel-dialog" aria-labelledby="remove-address-title" onCancel={event=>{event.preventDefault();if(!busy)close();}}><h2 id="remove-address-title">Remove this address?</h2><p>{address.label}: {address.addressLine1}, {address.city}</p><p>Existing order delivery details stay unchanged.</p><div className="order-actions"><button type="button" disabled={busy} onClick={close}>Keep address</button><button type="button" disabled={busy} onClick={confirm}>Confirm removal</button></div></dialog>;
}

export function CustomerAccount({header,navigate}:{header:ReactNode;navigate:(path:string)=>void}) {
  const {showErrors,dismissErrors}=useFormNotifications();
  const {session,loading:sessionLoading,logout}=useSession();
  const [profile,setProfile]=useState<AccountProfile|null>(null);const [loading,setLoading]=useState(true);const [loadError,setLoadError]=useState('');
  const [name,setName]=useState('');const [phone,setPhone]=useState('');const [profileValidation,setProfileValidation]=useState<Record<string,string>>({});
  const [draft,setDraft]=useState<AddressDraft>(blankAddress());const [editing,setEditing]=useState<CustomerAddress|null>(null);const [addressValidation,setAddressValidation]=useState<Record<string,string>>({});
  const [follows,setFollows]=useState<FollowedStore[]>([]);const [followError,setFollowError]=useState('');const [followLoading,setFollowLoading]=useState(true);
  const [revision,setRevision]=useState(0);const [followRevision,setFollowRevision]=useState(0);const [busy,setBusy]=useState(false);const [actionError,setActionError]=useState('');const [notice,setNotice]=useState('');
  const [remove,setRemove]=useState<CustomerAddress|null>(null);const [needsReload,setNeedsReload]=useState(false);
  const [recoveryAvailable,setRecoveryAvailable]=useState<boolean|null>(null);
  useEffect(()=>{let active=true;recoveryOptions().then(value=>{if(active)setRecoveryAvailable(value.passwordRecoveryAvailable);}).catch(()=>{if(active)setRecoveryAvailable(false);});return()=>{active=false;};},[]);
  const active=useRef(true);const writing=useRef(false);const request=useRef(0);
  useEffect(()=>{active.current=true;const stop=()=>{active.current=false;request.current++;};return stop;},[]);
  useEffect(()=>{
    if(sessionLoading || !session)return;const version=++request.current;setLoading(true);setLoadError('');setProfile(null);
    getProfile().then(value=>{if(version!==request.current)return;setProfile(value);setName(value.displayName);setPhone(value.phone || '');setDraft({...blankAddress(value.displayName,value.phone || ''),isDefault:!value.addresses.length});setEditing(null);setNeedsReload(false);})
      .catch(error=>{if(version===request.current)setLoadError(message(error));}).finally(()=>{if(version===request.current)setLoading(false);});
    const stop=()=>{request.current++;};return stop;
  },[session,sessionLoading,revision]);
  useEffect(()=>{
    if(sessionLoading || !session)return;let current=true;setFollowLoading(true);setFollowError('');
    followedStores().then(value=>{if(current)setFollows(value);}).catch(error=>{if(current)setFollowError(message(error));}).finally(()=>{if(current)setFollowLoading(false);});
    return ()=>{current=false;};
  },[session,sessionLoading,followRevision]);
  async function run(work:()=>Promise<void>) {
    if(writing.current)return;writing.current=true;setBusy(true);setActionError('');setNotice('');dismissErrors();
    try{await work();}catch(error){if(active.current){setActionError(message(error));showErrors(message(error));}}
    finally{writing.current=false;if(active.current){setBusy(false);setRemove(null);}}
  }
  async function refreshAddresses() {
    try{const value=await getProfile();if(active.current){setProfile(value);setNeedsReload(false);return value;}}
    catch{if(active.current){setNeedsReload(true);const error='The change was saved, but current addresses could not be reloaded. Reload account before editing again.';setActionError(error);showErrors(error);}}
    return null;
  }
  function saveProfile(event:FormEvent) {
    event.preventDefault();const invalid=profileErrors(name,phone);setProfileValidation(invalid);if(Object.keys(invalid).length){showErrors(invalid,event.currentTarget);return;}
    void run(async()=>{await updateProfile(name.trim(),phone.trim() || null);if(active.current){setProfile(value=>value?{...value,displayName:name.trim(),phone:phone.trim() || null}:value);setName(name.trim());setPhone(phone.trim());setNotice('Profile saved.');}});
  }
  function edit(address:CustomerAddress){setEditing(address);setDraft(address);setAddressValidation({});setActionError('');setNotice('');}
  function reset(){setEditing(null);setAddressValidation({});setDraft({...blankAddress(profile?.displayName,profile?.phone || ''),isDefault:!profile?.addresses.length});}
  function saveAddress(event:FormEvent){
    event.preventDefault();const invalid=addressErrors(draft);setAddressValidation(invalid);if(Object.keys(invalid).length){showErrors(invalid,event.currentTarget);return;}
    void run(async()=>{
      await saveCustomerAddress({...draft,addressId:editing?.addressId ?? null,expectedUpdatedAt:editing?.updatedAt});
      if(active.current)setNotice(editing?'Address updated.':'Address saved.');
      const refreshed=await refreshAddresses();if(refreshed && active.current){setEditing(null);setDraft({...blankAddress(refreshed.displayName,refreshed.phone || ''),isDefault:!refreshed.addresses.length});}
    });
  }
  const locked=busy || needsReload;
  if(sessionLoading)return <>{header}<main className="page"><p role="status">Loading your account…</p></main></>;
  if(!session)return <>{header}<main className="page"><section className="panel"><h1>Sign in to view your account</h1><button type="button" onClick={()=>navigate(loginUrlFor('/account'))}>Sign in</button></section></main></>;
  return <>{header}<main className="page customer-account"><div className="title-row"><div><p className="eyebrow">ACCOUNT & PREFERENCES</p><h1>My account</h1><p>Manage your own contact details and delivery addresses.</p></div><button type="button" disabled={busy} onClick={()=>void run(async()=>{await logout();navigate('/login');})}>Sign out</button></div>
    <nav className="account-links" aria-label="Account navigation">{([['My Orders','/orders','orders'],['My Offers','/account/offers','offers'],['Saved Products','/account/saved','bag'],['Notifications','/account/notifications','mail']] as const).map(([label,path,icon])=><button type="button" key={path} onClick={()=>navigate(path)}><Icon name={icon} size={17} />{label}</button>)}{session.vendors.length>0 && <button type="button" onClick={()=>navigate('/vendor')}>Vendor workspace</button>}</nav>
    {notice && <p role="status" className="account-success">{notice}</p>}{actionError && <span className="sr-only">{actionError}</span>}
    {loading?<p role="status">Loading profile…</p>:loadError || !profile?<section className="panel error-state" role="alert"><h2>Account unavailable</h2><p>{loadError || 'Your customer profile was not found.'}</p><button type="button" onClick={()=>setRevision(value=>value+1)}>Try again</button></section>:<>
      {needsReload && <button type="button" onClick={()=>setRevision(value=>value+1)}>Reload account</button>}
      <div className="account-columns"><section className="panel"><h2>Personal details</h2><p>Your email, phone and delivery addresses are private. Stores receive delivery contact details after accepting your order.</p><form noValidate onSubmit={saveProfile}>
        <label className="field"><span>Display name</span><input value={name} disabled={locked} maxLength={200} onChange={event=>setName(event.target.value)} aria-invalid={!!profileValidation.name} aria-describedby={profileValidation.name?'profile-name-error':undefined} /></label>{profileValidation.name && <p id="profile-name-error" className="sr-only">{profileValidation.name}</p>}
        <label className="field"><span>Email</span><input value={profile.email} readOnly /></label><p>{profile.emailVerifiedAt===undefined?'Verification status unavailable':profile.emailVerifiedAt?'Email verified':'Email not verified'}</p>
        <label className="field"><span>Phone (optional)</span><input value={phone} disabled={locked} maxLength={32} onChange={event=>setPhone(event.target.value)} aria-invalid={!!profileValidation.phone} aria-describedby={profileValidation.phone?'profile-phone-error':undefined} /></label>{profileValidation.phone && <p id="profile-phone-error" className="sr-only">{profileValidation.phone}</p>}
        <button type="submit" className="primary" disabled={locked}>Save profile</button>
      </form><h3>Password recovery</h3>{recoveryAvailable?<><p>Request a private link to reset your password.</p><button type="button" onClick={()=>navigate("/forgot-password")}>Reset password by email</button></>:recoveryAvailable===null?<p role="status">Checking recovery availability?</p>:<><p>Email recovery is unavailable until email delivery is configured.</p><button type="button" disabled>Recovery email unavailable</button></>}</section>
      <section className="panel"><h2>Delivery addresses</h2><p>{profile.addresses.length} saved addresses</p>{!profile.addresses.length && <p>No delivery addresses saved yet.</p>}
        <div className="address-list">{profile.addresses.map(address=><article key={address.addressId}><h3>{address.label}{address.isDefault?' · Default':''}</h3><p>{address.recipientName} · {address.phone}<br/>{address.addressLine1}{address.addressLine2?`, ${address.addressLine2}`:''}<br/>{[address.city,address.province,address.postalCode].filter(Boolean).join(', ')}</p><div className="order-actions"><button type="button" disabled={locked} onClick={()=>edit(address)}>Edit {address.label}</button>{!address.isDefault && <button type="button" disabled={locked} onClick={()=>void run(async()=>{await saveCustomerAddress({...address,isDefault:true,expectedUpdatedAt:address.updatedAt});if(active.current)setNotice('Default address updated.');await refreshAddresses();})}>Make {address.label} default</button>}<button type="button" disabled={locked} onClick={()=>setRemove(address)}>Remove {address.label}</button></div></article>)}</div>
        <form noValidate onSubmit={saveAddress}><h3>{editing?'Edit delivery address':'Add delivery address'}</h3>{fields.map(([key,label,max])=><div key={key}><label className="field"><span>{label}</span><input aria-label={label} value={draft[key] || ''} maxLength={max} disabled={locked} onChange={event=>setDraft(value=>({...value,[key]:event.target.value}))} aria-invalid={!!addressValidation[key]} aria-describedby={addressValidation[key]?`address-${key}-error`:undefined} /></label>{addressValidation[key] && <p id={`address-${key}-error`} className="sr-only">{addressValidation[key]}</p>}</div>)}
          <label className="account-check"><input type="checkbox" checked={draft.isDefault} disabled={locked} onChange={event=>setDraft(value=>({...value,isDefault:event.target.checked}))}/> Use as default delivery address</label>
          <div className="order-actions"><button type="submit" className="primary" disabled={locked}>{editing?'Update address':'Save address'}</button>{editing && <button type="button" disabled={busy} onClick={reset}>Cancel edit</button>}</div>
        </form>
      </section></div>
      <section className="panel"><h2>Followed stores</h2><p>Private bookmarks only. Following does not subscribe you to messages or promotions.</p>{followLoading?<p role="status">Loading followed stores…</p>:followError?<div role="alert" className="error-state"><p>{followError}</p><button type="button" onClick={()=>setFollowRevision(value=>value+1)}>Retry followed stores</button></div>:!follows.length?<p>No followed stores yet. Follow a store from its storefront.</p>:<div className="followed-stores">{follows.map(store=><article key={store.vendorId}><h3>{store.displayName}</h3>{!store.available && <p>Store currently unavailable</p>}<div className="order-actions"><button type="button" disabled={!store.available} onClick={()=>navigate(`/shop/${encodeURIComponent(store.slug)}`)}>Visit store</button><button type="button" disabled={busy} onClick={()=>void run(async()=>{await followStore(store.vendorId,false);if(active.current){setFollows(value=>value.filter(row=>row.vendorId!==store.vendorId));setNotice('Store unfollowed.');}})}>Unfollow {store.displayName}</button></div></article>)}</div>}</section>
    </>}
    {remove && <RemoveAddressDialog address={remove} busy={busy} close={()=>setRemove(null)} confirm={()=>void run(async()=>{await archiveAddress(remove);if(active.current)setNotice('Address removed.');await refreshAddresses();})}/>}
  </main></>;
}
