import type {CustomerAddress} from '../types/marketplace';
import {validateDelivery} from './checkout-state.ts';

export type AddressDraft=Omit<CustomerAddress,'addressId'|'updatedAt'>;
export function profileErrors(name:string,phone:string): Record<string,string> {
  const errors:Record<string,string>={};
  if(!name.trim() || name.trim().length>200)errors.name='Use a name of 1 to 200 characters.';
  else if(/[\u0000-\u001f\u007f-\u009f]/.test(name))errors.name='Use a single line without control characters.';
  if(phone.trim() && (phone.trim().length<7 || phone.trim().length>32 || /[\u0000-\u001f\u007f-\u009f]/.test(phone)))errors.phone='Use a phone number of 7 to 32 characters, or leave it blank.';
  return errors;
}
export function addressErrors(draft:AddressDraft): Record<string,string> {
  const delivery=validateDelivery({name:draft.recipientName,phone:draft.phone,addressLine1:draft.addressLine1,addressLine2:draft.addressLine2,city:draft.city,province:draft.province,postalCode:draft.postalCode});
  const errors:Record<string,string>={...delivery};
  if(errors.name){errors.recipientName=errors.name;delete errors.name;}
  if(!draft.label.trim() || draft.label.trim().length>50 || /[\u0000-\u001f\u007f-\u009f]/.test(draft.label))errors.label='Use a single-line label of 1 to 50 characters.';
  return errors;
}
export function blankAddress(name='',phone=''):AddressDraft {return {label:'Home',recipientName:name,phone,addressLine1:'',addressLine2:'',city:'',province:'',postalCode:'',isDefault:false};}
