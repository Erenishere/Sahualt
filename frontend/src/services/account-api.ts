import {backendDelete,backendGet,backendPut} from './backend-client';
import type {CustomerAddress,FollowedStore,NotificationPage,NotificationPreference,NotificationPreferences} from '@/types/marketplace';

export function archiveAddress(address: CustomerAddress): Promise<void> {
  const query=address.updatedAt?`?expectedUpdatedAt=${encodeURIComponent(address.updatedAt)}`:'';
  return backendDelete(`/api/v1/account/addresses/${address.addressId}${query}`);
}
export function followedStores(): Promise<FollowedStore[]> {return backendGet('/api/v1/account/followed-stores');}
export async function followStore(vendorId:string,follow:boolean): Promise<void> {
  const path=`/api/v1/account/followed-stores/${vendorId}`;
  if(follow)await backendPut(path,{});else await backendDelete(path);
}
export function notificationInbox(unreadOnly=false,cursor?:string): Promise<NotificationPage> {
  const query=new URLSearchParams({limit:'20',unreadOnly:String(unreadOnly)});if(cursor)query.set('cursor',cursor);
  return backendGet(`/api/v1/account/notifications?${query}`);
}
export function notificationPreferences(): Promise<NotificationPreferences> {return backendGet('/api/v1/account/notifications/preferences');}
export async function saveNotificationPreferences(preferences:NotificationPreference[]): Promise<void> {await backendPut('/api/v1/account/notifications/preferences',{preferences});}
export async function markNotificationRead(id:string,read:boolean): Promise<void> {await backendPut(`/api/v1/account/notifications/${id}/read`,{read});}
