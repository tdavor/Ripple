/** Private beta only: validate an untrusted client-reported score; no server inference. */
export function localDecision(value){
 if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>1)return {decision:'pending',score:null};
 return {decision:value>=0.8?'blocked':value>=0.4?'pending':'active',score:Math.round(value*10000)/100};
}
