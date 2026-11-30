import test from 'node:test';
import assert from 'node:assert/strict';
import {authErrors} from '../src/lib/auth-validation.ts';
import {safeReturnPath} from '../src/lib/route-policy.ts';
test('login accepts legacy passwords while new passwords enforce the server policy',()=>{
 assert.deepEqual(authErrors('login','buyer@example.com','old','','',false),{});
 assert(authErrors('reset','','short','short','',false).password);
 assert(authErrors('signup','buyer@example.com','abcdefghijkl','abcdefghijkx','Buyer',true).confirmation);
 assert.deepEqual(authErrors('signup','buyer@example.com','abcdefghijkl','abcdefghijkl','Buyer',true),{});
});
test('auth validates fields and rejects recovery return loops or unsafe destinations',()=>{
 assert(authErrors('forgot','invalid','','','',false).email);
 assert(authErrors('signup','buyer@example.com','abcdefghijkl','abcdefghijkl','',false).name);
 assert(authErrors('signup','buyer@example.com','abcdefghijkl','abcdefghijkl','Buyer',false).consent);
 for(const path of ['/forgot-password','/reset-password#token=private','//external.invalid'])assert.equal(safeReturnPath(path),null);
});
