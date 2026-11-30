import test from 'node:test';
import assert from 'node:assert/strict';
import {offerTimeRemaining,counterValidation} from '../src/lib/offer-presentation.ts';

test('offer timers follow the actual server expiry without inventing a fresh 24 hours',()=>{
  const now=Date.parse('2026-11-14T00:00:00Z');
  assert.equal(offerTimeRemaining('2026-11-14T02:03:04Z',now),'02:03:04');
  assert.equal(offerTimeRemaining('2026-11-21T00:00:00Z',now),'168:00:00');
  assert.match(offerTimeRemaining('2026-11-13T00:00:00Z',now),/Refresh/);
  assert.equal(offerTimeRemaining('bad',now),'Expiry unavailable');
});
test('counter bounds differ by actor and obey server-provided round limits',()=>{
  const offer={offeredPrice:800,counterPrice:950,listedPrice:1000,roundNo:2,maxRounds:3};
  assert.equal(counterValidation('850',offer,'buyer'),null);
  assert.match(counterValidation('950',offer,'buyer'),/less than/);
  assert.match(counterValidation('800',offer,'buyer'),/exceed/);
  assert.equal(counterValidation('1000',offer,'vendor'),null);
  assert.match(counterValidation('1001',offer,'vendor'),/listed/);
  assert.match(counterValidation('850',{...offer,roundNo:3},'buyer'),/limit/);
  assert.match(counterValidation('850',{...offer,maxRounds:0},'buyer'),/limit/);
  for(const raw of ['-1','0','12.345','1e3','NaN'])assert.match(counterValidation(raw,offer,'buyer'),/positive/);
});
