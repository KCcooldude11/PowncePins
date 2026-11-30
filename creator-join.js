import { supabase } from './supabaseClient.js';

// creator-join.html?invite=<token>
// Checks the invite, has the creator create (or sign in to) an account, then
// links that account to their creator profile and opens the portal.

const $ = (selector) => document.querySelector(selector);

// Supabase reports failed sign-ins (e.g. Google) in the URL; show them instead of silently returning.
function takeAuthError() {
  const params = new URLSearchParams(location.hash.slice(1));
  new URLSearchParams(location.search).forEach((value, key) => params.set(key, value));
  const description = params.get('error_description') || params.get('error');
  if (!description) return '';
  const clean = new URLSearchParams(location.search);
  ['error', 'error_code', 'error_description'].forEach((key) => clean.delete(key));
  history.replaceState(null, '', `${location.pathname}${clean.toString() ? `?${clean}` : ''}`);
  return `Sign-in failed: ${description.replace(/\+/g, ' ')}`;
}
const authError = takeAuthError();
const invite = new URLSearchParams(location.search).get('invite') || '';
const RETURN_URL = `${location.origin}${location.pathname}?invite=${encodeURIComponent(invite)}`;

let inviteInfo = null;

function show(view) {
  ['#jLoading', '#jInvalid', '#jSignedOut', '#jSignedIn'].forEach((id) => { $(id).hidden = id !== view; });
}

function setMessage(el, text, kind = 'error') {
  el.textContent = text;
  el.className = `cp-message ${text ? kind : ''}`;
}

function invalid(text) {
  $('#jInvalidText').textContent = text;
  show('#jInvalid');
}

async function render() {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (session) {
    $('#jAccountEmail').textContent = session.user.email;
    $('#jLinkTitle').textContent = `Almost done, ${inviteInfo.name}`;
    show('#jSignedIn');
  } else {
    $('#jTitle').textContent = `Welcome, ${inviteInfo.name}!`;
    show('#jSignedOut');
  }
}

async function start() {
  if (!/^[a-f0-9]{48}$/.test(invite)) {
    invalid('This link is missing its invite code. Copy the full link from your email and try again.');
    return;
  }
  const res = await fetch(`/api/creator/invite?invite=${encodeURIComponent(invite)}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    invalid(body.error || 'This invite link isn’t valid.');
    return;
  }
  inviteInfo = body;
  $('#jEmail').value = body.email || '';
  $('#jSignInEmail').value = body.email || '';
  await render();
  if (authError) setMessage($('#jMessage'), authError);
}

async function linkAccount() {
  const message = $('#jLinkMessage');
  const button = $('#jLink');
  button.disabled = true;
  setMessage(message, '');
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/creator/invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
    body: JSON.stringify({ invite })
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok) {
    setMessage(message, 'You’re all set! Opening your portal…', 'success');
    setTimeout(() => location.replace('creator-portal.html'), 700);
    return;
  }
  button.disabled = false;
  setMessage(message, body.error || 'Something went wrong. Please try again.');
}

$('#jSignUpForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#jMessage');
  const email = $('#jEmail').value.trim();
  const password = $('#jPassword').value;
  if (!email || password.length < 8) {
    setMessage(message, 'Enter your email and a password of at least 8 characters.');
    return;
  }
  const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: RETURN_URL } });
  if (error) {
    setMessage(message, /already registered/i.test(error.message)
      ? 'That email already has an account. Choose “Sign in” below instead.'
      : `Couldn’t create your account: ${error.message}`);
    return;
  }
  if (data.session) {
    await render();
    return;
  }
  // Supabase may hide that the email already exists; in that case no identities come back.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    setMessage(message, 'That email already has an account. Choose “Sign in” below instead.');
    return;
  }
  setMessage(message, 'Check your email for a confirmation link. It brings you back here to finish.', 'success');
});

$('#jSignInForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = $('#jMessage');
  const { error } = await supabase.auth.signInWithPassword({
    email: $('#jSignInEmail').value.trim(),
    password: $('#jSignInPassword').value
  });
  if (error) {
    setMessage(message, /invalid login/i.test(error.message)
      ? 'Email or password is incorrect. If you joined with Google, use Continue with Google.'
      : error.message);
    return;
  }
  await render();
});

$('#jToggle').addEventListener('click', () => {
  const signingIn = $('#jSignInForm').hidden;
  $('#jSignInForm').hidden = !signingIn;
  $('#jSignUpForm').hidden = signingIn;
  $('#jToggle').textContent = signingIn ? 'New here? Create an account' : 'Already have a Pownce Pins account? Sign in';
  setMessage($('#jMessage'), '');
});

$('#jGoogle').addEventListener('click', () => {
  supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: RETURN_URL } });
});

$('#jLink').addEventListener('click', linkAccount);
$('#jOther').addEventListener('click', async () => {
  await supabase.auth.signOut();
  await render();
});

supabase.auth.onAuthStateChange((eventName) => {
  if (inviteInfo && (eventName === 'SIGNED_IN' || eventName === 'SIGNED_OUT')) render();
});

start().catch(() => invalid('Something went wrong loading your invite. Please refresh the page.'));
