import test from "node:test";
import assert from "node:assert/strict";
import { footballMotionForPhase } from "../src/components/league/footballMotion.js";

test("handoffs remain steady even when they use free ball coordinates",()=>{
  for(const play of ["Run","Pass","Field Goal"])for(const phase of ["handoff-transfer-line-struggle","handoff-secured-line-resolution","exchange"])
    assert.equal(footballMotionForPhase(play,phase,12),"idle",`${play}: ${phase}`);
  assert.equal(footballMotionForPhase("Run","normal"),"idle");
});
test("snaps retain their twirl for every play type",()=>{
  for(const play of ["Run","Pass","Field Goal","Extra Point"])for(const phase of ["snap","snap-travel"])
    assert.equal(footballMotionForPhase(play,phase),"tumble");
});
test("throws spiral, incomplete bounces and kicks tumble, and older pass flights still animate",()=>{
  assert.equal(footballMotionForPhase("Pass","flight",32),"spiral");
  assert.equal(footballMotionForPhase("Pass","flight"),"spiral");
  assert.equal(footballMotionForPhase("Pass","incomplete-bounce",12),"tumble");
  assert.equal(footballMotionForPhase("Pass","incomplete-settle",5),"tumble");
  assert.equal(footballMotionForPhase("Run","fumble-bounce",4),"tumble");
  for(const play of ["Punt","Field Goal","Extra Point"])assert.equal(footballMotionForPhase(play,"flight"),"tumble");
});
