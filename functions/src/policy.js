export const REACTIONS = ['❤️','🔥','😮','😂'];
export const EMOJIS = ['❤️','🔥','😮','😂','🌍','✨','🌅','🌿','☕','🐾','🌊','❄️','🎈','✈️','😊'];
export const REASONS = ['Sexual Content','Violence','Spam','Harassment','Other'];
// All returned objectionable labels are considered, including the requested categories.
// A confidence score measures classifier confidence, not a calibrated probability of harm.
export function moderationDecision(labels) {
  if (!Array.isArray(labels) || labels.some(l => !Number.isFinite(l.Confidence) || l.Confidence < 0 || l.Confidence > 100)) return {status:'pending',confidence:null};
  const confidence = Math.max(0,...labels.map(l=>l.Confidence));
  return {status:confidence>80?'blocked':confidence>=40?'pending':'active',confidence};
}
export function reportDecision(open,confirmed) {
 return confirmed>=5?'deleted':open+confirmed>=3?'hidden':'active';
}
export function interactionReward(action) {return action==='reacted'?1:action==='forwarded'?2:0;}
