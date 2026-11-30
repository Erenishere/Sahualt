import test from 'node:test';
import assert from 'node:assert/strict';
import {profileErrors,addressErrors,blankAddress} from '../src/lib/account-validation.ts';
import {canAccessRoute,postLoginPath} from '../src/lib/route-policy.ts';

test('account profile validation preserves optional phone and enforces backend boundaries',()=>{
  assert.deepEqual(profileErrors(' Fixture buyer ',' '),{});
  assert.match(profileErrors('','03001234567').name,/name/);
  assert.match(profileErrors('A\nB','123').name,/single line/);
  assert.match(profileErrors('Fixture','123').phone,/7 to 32/);
  assert.match(profileErrors('a'.repeat(201),'').name,/200/);
});
test('delivery-address validation covers label, recipient, postal code and control characters',()=>{
  const address={...blankAddress('Fixture buyer','03001234567'),addressLine1:'Fixture address',city:'Lahore'};
  assert.deepEqual(addressErrors(address),{});
  assert.match(addressErrors({...address,label:''}).label,/label/);
  assert.match(addressErrors({...address,recipientName:''}).recipientName,/required/);
  assert.match(addressErrors({...address,postalCode:'a'.repeat(21)}).postalCode,/20/);
  assert.match(addressErrors({...address,addressLine1:'A\u0000B'}).addressLine1,/single line/);
});
test('notifications belong to every authenticated role while account details stay customer-only',()=>{
  const vendor={userId:'fixture',roles:[],vendors:[{vendorId:'store',role:'owner'}]};
  assert.equal(canAccessRoute(vendor,'/account/notifications'),true);
  assert.equal(canAccessRoute(vendor,'/account'),false);
  assert.equal(postLoginPath(vendor,'/account/notifications'),'/account/notifications');
});
