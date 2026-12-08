import {test} from 'node:test';
import assert from 'node:assert/strict';
import {moderationDecision,reportDecision,interactionReward} from '../src/policy.js';
test('moderation boundaries and fail closed',()=>{for(const [confidence,status] of [[0,'active'],[39.99,'active'],[40,'pending'],[80,'pending'],[80.01,'blocked']])assert.equal(moderationDecision([{Confidence:confidence}]).status,status);assert.equal(moderationDecision(undefined).status,'pending');assert.equal(moderationDecision([{Confidence:NaN}]).status,'pending');assert.equal(moderationDecision([]).status,'active');});
test('highest label drives moderation',()=>assert.equal(moderationDecision([{Confidence:20},{Confidence:90}]).status,'blocked'));
test('independent report thresholds',()=>{assert.equal(reportDecision(2,0),'active');assert.equal(reportDecision(2,1),'hidden');assert.equal(reportDecision(0,4),'hidden');assert.equal(reportDecision(0,5),'deleted');});
test('reputation',()=>{assert.equal(interactionReward('reacted'),1);assert.equal(interactionReward('forwarded'),2);assert.equal(interactionReward('reported'),0);});
