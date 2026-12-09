/* ENZO customer sign-in. Firebase Authentication (email and password, Google), served from this site.
   Every request to /api/account/* carries a fresh Firebase ID token; the server checks it and decides
   what the customer may see. Nothing in the browser is trusted for prices, roles or statuses. */
import { initializeApp } from './vendor/firebase-app.js';
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithPopup, GoogleAuthProvider,
  sendEmailVerification, sendPasswordResetEmail, signOut, updateProfile, browserLocalPersistence, setPersistence, reload
} from './vendor/firebase-auth.js';

const cfg = JSON.parse(document.getElementById('fb-config').textContent);
const app = initializeApp({ apiKey: cfg.apiKey, authDomain: cfg.authDomain, projectId: cfg.projectId, appId: cfg.appId });
export const auth = getAuth(app);
// local testing only: a build made with FIREBASE_EMULATOR=1, opened on this computer, talks to the Firebase Auth emulator
if (cfg.emulator && /^(127\.0\.0\.1|localhost)$/.test(location.hostname)) connectAuthEmulator(auth, cfg.emulator, { disableWarnings: true });
setPersistence(auth, browserLocalPersistence).catch(() => {});   // stay signed in on this device
const back = path => ({ url: location.origin + path, handleCodeInApp: false });

// resolves once Firebase has restored any saved sign-in
export const ready = new Promise(ok => { const off = onAuthStateChanged(auth, u => { off(); ok(u); }); });
export const user = () => auth.currentUser;
export const onUser = fn => onAuthStateChanged(auth, fn);

export async function token(force = false) { const u = auth.currentUser; return u ? u.getIdToken(force) : null; }

// friendly words for Firebase's error codes
const WORDS = {
  'auth/invalid-credential': 'Email or password is wrong.', 'auth/wrong-password': 'Email or password is wrong.', 'auth/user-not-found': 'Email or password is wrong.',
  'auth/invalid-email': 'Enter a valid email address.', 'auth/email-already-in-use': 'An account with this email already exists. Sign in instead.',
  'auth/weak-password': 'Use at least 8 characters for your password.', 'auth/password-does-not-meet-requirements': 'Use at least 8 characters for your password.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.', 'auth/network-request-failed': 'No connection. Check your internet and try again.',
  'auth/popup-closed-by-user': 'The Google window was closed before you finished.', 'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site, or use email and password.',
  'auth/cancelled-popup-request': 'The Google window was closed before you finished.', 'auth/account-exists-with-different-credential': 'This email already has an ENZO account with a password. Sign in with your password.',
  'auth/user-disabled': 'This account has been switched off. Contact ENZO on WhatsApp.', 'auth/missing-password': 'Enter your password.'
};
export const words = e => WORDS[e && e.code] || (e && e.message && !/firebase/i.test(e.message) ? e.message : 'Something went wrong. Try again.');

export async function register(email, password, name, after = '/account/verify/') {
  const c = await createUserWithEmailAndPassword(auth, email, password);
  if (name) await updateProfile(c.user, { displayName: name }).catch(() => {});
  await sendEmailVerification(c.user, back(after)).catch(() => {});
  return c.user;
}
export const login = (email, password) => signInWithEmailAndPassword(auth, email, password).then(c => c.user);
export const google = () => { const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return signInWithPopup(auth, p).then(c => c.user); };
export const resetPassword = email => sendPasswordResetEmail(auth, email, back('/account/login/'));
export const resendVerification = (after = '/account/verify/') => auth.currentUser ? sendEmailVerification(auth.currentUser, back(after)) : Promise.resolve();
export const refreshUser = () => auth.currentUser ? reload(auth.currentUser).then(() => auth.currentUser.getIdToken(true)).then(() => auth.currentUser) : Promise.resolve(null);
export const logout = () => signOut(auth);

/* the ENZO account API */
export async function api(path, { method = 'GET', body } = {}) {
  const t = await token();
  const h = {}; if (t) h.authorization = 'Bearer ' + t; if (body !== undefined) h['content-type'] = 'application/json';
  const r = await fetch('/api/account' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || 'Something went wrong. Try again.'); e.status = r.status; e.suspended = !!d.suspended; e.revoked = !!d.revoked; throw e; }
  return d;
}

// the bag page uses this to link an order to a signed-in account (shop.js is not a module)
window.enzoAuth = { token: () => ready.then(() => token()).catch(() => null) };
