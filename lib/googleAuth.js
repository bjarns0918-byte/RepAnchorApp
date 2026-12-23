// Handles the one-time "Connect Google" login flow, and refreshing the
// access token afterward so the server can keep reading reviews on its own.

import { fetchWithTimeout } from "./http.js";

const SCOPE = "https://www.googleapis.com/auth/business.manage";

export class GoogleAuthError extends Error {
  constructor(message, { code, status, body } = {}) {
    super(message);
    this.name = "GoogleAuthError";
    this.code = code || null;
    this.status = status || null;
    this.body = body || null;
  }
}

export function isGoogleReconnectError(err) {
  if (!err) return false;
  if (err.code === "missing_refresh_token" || err.code === "invalid_grant") return true;
  if (err.status === 401) return true;
  const text = `${err.message || ""} ${err.body || ""}`;
  return /invalid_grant|missing refresh token|Google reconnect required|unauthorized_client|token has been (expired|revoked)/i.test(text);
}

export function getGoogleAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline", // required to get a refresh_token
    prompt: "consent"
  });
  if (state) params.set("state", state);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeCodeForTokens(code) {
  const res = await fetchWithTimeout("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: process.env.GOOGLE_REDIRECT_URI,
      grant_type: "authorization_code"
    })
  });
  if (!res.ok) {
    throw new GoogleAuthError("Failed to exchange code for tokens: " + (await res.text()), { status: res.status });
  }
  const data = await res.json();
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expiry_date: Date.now() + data.expires_in * 1000
  };
}

export async function refreshAccessToken(refreshToken) {
  if (!refreshToken) {
    throw new GoogleAuthError("Google reconnect required: missing refresh token.", {
      code: "missing_refresh_token"
    });
  }
  const res = await fetchWithTimeout("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      grant_type: "refresh_token"
    })
  });
  const text = await res.text();
  if (!res.ok) {
    let code = null;
    try {
      const parsed = JSON.parse(text);
      code = parsed.error || null;
    } catch {}
    throw new GoogleAuthError("Failed to refresh access token: " + text, {
      code: code || (res.status === 401 ? "invalid_grant" : null),
      status: res.status,
      body: text
    });
  }
  const data = JSON.parse(text);
  return {
    access_token: data.access_token,
    expiry_date: Date.now() + data.expires_in * 1000
  };
}

// Returns a valid access token, refreshing it first if it has expired.
export async function getValidAccessToken(tokens, onRefresh) {
  if (!tokens) {
    throw new GoogleAuthError("Google reconnect required: missing refresh token.", {
      code: "missing_refresh_token"
    });
  }
  if (tokens.expiry_date > Date.now() + 60000 && tokens.access_token) {
    return tokens.access_token;
  }
  if (!tokens.refresh_token) {
    throw new GoogleAuthError("Google reconnect required: missing refresh token.", {
      code: "missing_refresh_token"
    });
  }
  const refreshed = await refreshAccessToken(tokens.refresh_token);
  const updated = { ...tokens, ...refreshed, refresh_token: tokens.refresh_token };
  if (onRefresh) onRefresh(updated);
  return updated.access_token;
}
