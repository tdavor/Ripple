// Run locally with Application Default Credentials and explicit project/UID.
import {initializeApp, applicationDefault} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
const [projectId,uid,operation]=process.argv.slice(2);
if(!projectId||!uid||!['grant','revoke'].includes(operation))throw Error('Usage: node src/grant-moderator.js PROJECT_ID FIREBASE_AUTH_UID grant|revoke');
initializeApp({credential:applicationDefault(),projectId});const auth=getAuth(), user=await auth.getUser(uid);await auth.setCustomUserClaims(uid,{...user.customClaims,moderator:operation==='grant'});console.log('Moderator claim updated. Restart app to refresh token.');
