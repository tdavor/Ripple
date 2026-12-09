/** Device scores are unverified. No server inference. */
export const defaultPolicy={review:40,block:80};
export function validPolicy(p){return !!p&&Number.isInteger(p.review)&&Number.isInteger(p.block)&&p.review>=10&&p.review<=70&&p.block>=50&&p.block<=95&&p.block-p.review>=10;}
export function policyFor(s){return validPolicy(s.aiPolicy)?{review:s.aiPolicy.review,block:s.aiPolicy.block}:{...defaultPolicy};}
export function localDecision(value,p=defaultPolicy){
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1)return {decision:'pending',score:null};
 return {decision:value>=p.block/100?'blocked':value>=p.review/100?'pending':'active',score:Math.round(value*10000)/100};
}
