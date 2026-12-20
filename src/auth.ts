const domain=import.meta.env.VITE_COGNITO_DOMAIN;
const clientId=import.meta.env.VITE_COGNITO_CLIENT_ID;
const local=import.meta.env.MODE==='sam';
const tokenKey='fog-mode-auth';
const pkceKey='fog-mode-pkce';

type Session={access_token:string;refresh_token?:string;expiresAt:number};
const redirect=()=>`${location.origin}/`;
const base64url=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');

function session():Session|null {
  try { const value=JSON.parse(sessionStorage.getItem(tokenKey)??'null'); return value?.access_token?value:null; } catch { return null; }
}

export function isSignedIn() { return local || Boolean(session()); }
export const authAvailable=local || Boolean(domain&&clientId);

export async function signIn() {
  if(!domain||!clientId) throw new Error('Sign-in is not configured for this build.');
  const verifier=base64url(crypto.getRandomValues(new Uint8Array(32)));
  const state=base64url(crypto.getRandomValues(new Uint8Array(24)));
  const challenge=base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
  const returnTo = location.search.startsWith('?watch=1') ? '/'+location.search : '/';
  sessionStorage.setItem(pkceKey,JSON.stringify({state,verifier,returnTo}));
  location.assign(`${domain}/oauth2/authorize?${new URLSearchParams({client_id:clientId,response_type:'code',scope:'openid email',redirect_uri:redirect(),code_challenge_method:'S256',code_challenge:challenge,state})}`);
}

export async function finishSignIn() {
  const params=new URLSearchParams(location.search);
  const code=params.get('code');
  if(!code) return isSignedIn();
  const stored=JSON.parse(sessionStorage.getItem(pkceKey)??'null');
  if(!stored||params.get('state')!==stored.state) throw new Error('Sign-in verification failed. Please sign in again.');
  const response=await fetch(`${domain}/oauth2/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',client_id:clientId,code,redirect_uri:redirect(),code_verifier:stored.verifier})});
  const data=await response.json();
  if(!response.ok||!data.access_token) throw new Error('Sign-in was unsuccessful.');
  sessionStorage.setItem(tokenKey,JSON.stringify({...data,expiresAt:Date.now()+data.expires_in*1000}));
  sessionStorage.removeItem(pkceKey);
  history.replaceState(null,'',stored.returnTo?.startsWith('/?watch=1') ? stored.returnTo : '/');
  return true;
}

export async function accessToken() {
  if(local) return null;
  const current=session();
  if(!current) throw new Error('Sign in to use Travel Guardian.');
  if(Date.now()<current.expiresAt-60_000) return current.access_token;
  if(!current.refresh_token) throw new Error('Your sign-in expired. Sign in again.');
  const response=await fetch(`${domain}/oauth2/token`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',client_id:clientId,refresh_token:current.refresh_token})});
  const data=await response.json();
  if(!response.ok||!data.access_token){sessionStorage.removeItem(tokenKey);throw new Error('Your sign-in expired. Sign in again.');}
  const updated={...current,...data,expiresAt:Date.now()+data.expires_in*1000};
  sessionStorage.setItem(tokenKey,JSON.stringify(updated));
  return updated.access_token;
}

export function signOut() {
  sessionStorage.removeItem(tokenKey);
  if(domain&&clientId) location.assign(`${domain}/logout?${new URLSearchParams({client_id:clientId,logout_uri:redirect()})}`);
}
