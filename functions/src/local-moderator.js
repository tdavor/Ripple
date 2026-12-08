// Local test only: grant or revoke moderator claim on an emulator account.
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
const [uid,op='grant']=process.argv.slice(2);
if(!uid||!['grant','revoke'].includes(op))throw Error('Usage: node src/local-moderator.js UID grant|revoke');
process.env.FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099';
initializeApp({projectId:'demo-ripple'});
const auth=getAuth(),u=await auth.getUser(uid);
await auth.setCustomUserClaims(uid,{...u.customClaims,moderator:op==='grant'});
console.log('Local moderator claim updated. Restart app to refresh token.');
