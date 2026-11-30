// Multi-tenant file-based storage. Each business (restaurant) that signs up
// gets its own record: login info, billing status, Google connection, and reviews.
// Still no database to install - everything saves to data/db.json on disk.

import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DATA_DIR lets the data folder live on a persistent disk (e.g. /var/data on Render). Defaults to ./data.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const DB_PATH = path.join(DATA_DIR, "db.json");

function readDb() {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    const initial = { businesses: {} };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(DB_PATH, "utf-8"));
}

function writeDb(data) {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

// --- Automated backups ---
//
// Copies the current database to a timestamped file in data/backups/ and
// deletes anything older than 14 days, so a bad deploy or accidental data
// loss has a recent recovery point without needing an external service.
const BACKUP_DIR = path.join(DATA_DIR, "backups");
const BACKUP_RETENTION_DAYS = 14;

export function backupDatabase() {
  if (!fs.existsSync(DB_PATH)) return;
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });

  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  const backupPath = path.join(BACKUP_DIR, `db-${today}.json`);
  fs.copyFileSync(DB_PATH, backupPath);

  const cutoff = Date.now() - BACKUP_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  for (const file of fs.readdirSync(BACKUP_DIR)) {
    const filePath = path.join(BACKUP_DIR, file);
    const stat = fs.statSync(filePath);
    if (stat.mtimeMs < cutoff) {
      fs.unlinkSync(filePath);
    }
  }
  console.log(`[backup] Database backed up to ${backupPath}`);
}

export function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const stat = fs.statSync(path.join(BACKUP_DIR, f));
      return { name: f, sizeBytes: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

// --- Waitlist mode (site-wide switch) and the waitlist itself ---
//
// While waitlist mode is ON, the public signup page collects an email instead
// of creating an account, and nobody can start a paid trial. The owner flips
// the switch from the admin overview page.
//
// If the switch has never been flipped (a brand-new or wiped database), it
// defaults to ON so nobody is charged by accident. Set the environment
// variable WAITLIST_MODE=off to change that default.
export function isWaitlistMode() {
  const db = readDb();
  if (db.settings && typeof db.settings.waitlistMode === "boolean") return db.settings.waitlistMode;
  return String(process.env.WAITLIST_MODE || "").trim().toLowerCase() !== "off";
}

export function setWaitlistMode(on) {
  const db = readDb();
  db.settings = { ...(db.settings || {}), waitlistMode: !!on, waitlistModeChangedAt: new Date().toISOString() };
  writeDb(db);
  return !!on;
}

export function addToWaitlist({ email, businessName, phone }) {
  const db = readDb();
  if (!Array.isArray(db.waitlist)) db.waitlist = [];
  const normalized = String(email).trim().toLowerCase();
  const existing = db.waitlist.find((w) => w.email === normalized);
  if (existing) return { entry: existing, duplicate: true };
  const entry = {
    id: crypto.randomUUID(),
    email: normalized,
    businessName: businessName || "",
    phone: phone || null,
    joinedAt: new Date().toISOString()
  };
  db.waitlist.push(entry);
  writeDb(db);
  return { entry, duplicate: false };
}

export function listWaitlist() {
  const db = readDb();
  return (db.waitlist || []).slice().sort((a, b) => new Date(a.joinedAt) - new Date(b.joinedAt));
}

export function removeFromWaitlist(id) {
  const db = readDb();
  const before = (db.waitlist || []).length;
  db.waitlist = (db.waitlist || []).filter((w) => w.id !== id);
  writeDb(db);
  return db.waitlist.length < before;
}

// --- AI usage tracking (site-wide, not per-business) ---
//
// Since customer AI usage is intentionally uncapped, this gives visibility
// instead of a limit - so a real spike gets noticed early, not discovered
// on a bill.
export function recordAiUsage(functionName) {
  const db = readDb();
  if (!db.aiUsage) {
    db.aiUsage = { totalCalls: 0, byFunction: {}, since: new Date().toISOString() };
  }
  db.aiUsage.totalCalls += 1;
  db.aiUsage.byFunction[functionName] = (db.aiUsage.byFunction[functionName] || 0) + 1;
  writeDb(db);
}

export function getAiUsage() {
  const db = readDb();
  return db.aiUsage || { totalCalls: 0, byFunction: {}, since: new Date().toISOString() };
}
//
// readDb()/writeDb() themselves are already safe against true simultaneous
// writes, since they're synchronous and Node only runs one piece of JS at a
// time. The real gap is different: a function that reads a business, then
// `await`s something slow (Claude, Google, Stripe), then writes its changes
// - if a second operation for that SAME business runs during that gap, its
// write can get silently overwritten when the first one finishes.
//
// withBusinessLock() closes that gap: any code wrapped in it waits for any
// other locked operation on the same business to finish first, so a
// scheduled sync and a manual "sync now" click (for example) queue up
// instead of racing.
const businessLocks = new Map();

export async function withBusinessLock(businessId, fn) {
  const previous = businessLocks.get(businessId) || Promise.resolve();
  let releaseLock;
  const thisLock = new Promise((resolve) => { releaseLock = resolve; });
  const chained = previous.then(() => thisLock);
  businessLocks.set(businessId, chained);

  await previous;
  try {
    return await fn();
  } finally {
    releaseLock();
    if (businessLocks.get(businessId) === chained) {
      businessLocks.delete(businessId);
    }
  }
}

export function createBusiness({ email, passwordHash, businessName, phone, billingPlan }) {
  const db = readDb();
  const existing = Object.values(db.businesses).find(
    (b) => b.email.toLowerCase() === email.toLowerCase()
  );
  if (existing) throw new Error("An account with this email already exists.");
  if (isEmailTakenByTeamMember(db, email)) {
    throw new Error("An account with this email already exists.");
  }

  const id = crypto.randomUUID();
  db.businesses[id] = {
    id,
    email,
    passwordHash,
    businessName,
    phone: phone || null,
    replyTone: "warm and casual",
    createdAt: new Date().toISOString(),
    isAdmin: false,
    subscriptionStatus: "pending", // pending -> active -> canceled
    billingPlan: billingPlan === "annual" ? "annual" : "monthly",
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    googleTokens: null,
    accountId: null,
    locationId: null,
    reviews: {},
    ratingHistory: [], // [{ label, avgRating, reviewCount, date }]
    themeHistory: [], // [{ label, themes: [{theme, sentiment, mentions}], date }]
    resetTokenHash: null,
    resetTokenExpiry: null,
    cancelCodeHash: null,
    cancelCodeExpiry: null,
    lastSyncedAt: null,
    teamMembers: [], // [{ id, email, passwordHash, invitedAt }]
    latestDigest: null, // { strengths, improvements }
    notifyUrgentReviews: true,
    digestFrequency: "monthly", // "weekly" or "monthly"
    twoFactorSecret: null,
    twoFactorPendingSecret: null,
    twoFactorEnabled: false,
    adminNotes: ""
  };
  writeDb(db);
  return db.businesses[id];
}

function isEmailTakenByTeamMember(db, email) {
  return Object.values(db.businesses).some((b) =>
    (b.teamMembers || []).some((t) => t.email.toLowerCase() === email.toLowerCase())
  );
}

export function getBusinessByEmail(email) {
  const db = readDb();
  return Object.values(db.businesses).find(
    (b) => b.email.toLowerCase() === email.toLowerCase()
  ) || null;
}

export function getBusinessById(id) {
  const db = readDb();
  return db.businesses[id] || null;
}

export function getBusinessByStripeCustomerId(stripeCustomerId) {
  const db = readDb();
  return Object.values(db.businesses).find((b) => b.stripeCustomerId === stripeCustomerId) || null;
}

export function getBusinessByResetTokenHash(tokenHash) {
  const db = readDb();
  return Object.values(db.businesses).find((b) => b.resetTokenHash === tokenHash) || null;
}

export function setResetToken(businessId, tokenHash, expiryIso) {
  const db = readDb();
  if (!db.businesses[businessId]) return;
  db.businesses[businessId].resetTokenHash = tokenHash;
  db.businesses[businessId].resetTokenExpiry = expiryIso;
  writeDb(db);
}

export function clearResetToken(businessId) {
  const db = readDb();
  if (!db.businesses[businessId]) return;
  db.businesses[businessId].resetTokenHash = null;
  db.businesses[businessId].resetTokenExpiry = null;
  writeDb(db);
}

// --- Cancellation confirmation code ---

export function setCancelCode(businessId, codeHash, expiryIso) {
  const db = readDb();
  if (!db.businesses[businessId]) return;
  db.businesses[businessId].cancelCodeHash = codeHash;
  db.businesses[businessId].cancelCodeExpiry = expiryIso;
  writeDb(db);
}

export function clearCancelCode(businessId) {
  const db = readDb();
  if (!db.businesses[businessId]) return;
  db.businesses[businessId].cancelCodeHash = null;
  db.businesses[businessId].cancelCodeExpiry = null;
  writeDb(db);
}

export function updateBusiness(id, patch) {
  const db = readDb();
  if (!db.businesses[id]) return null;
  db.businesses[id] = { ...db.businesses[id], ...patch };
  writeDb(db);
  return db.businesses[id];
}

export function getAllBusinesses() {
  const db = readDb();
  return Object.values(db.businesses);
}

// --- Team members: shared logins with limited (non-billing) access ---

export function addTeamMember(businessId, { email, passwordHash }) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) throw new Error("Business not found.");

  const emailTaken =
    Object.values(db.businesses).some((b) => b.email.toLowerCase() === email.toLowerCase()) ||
    Object.values(db.businesses).some((b) => (b.teamMembers || []).some((t) => t.email.toLowerCase() === email.toLowerCase()));
  if (emailTaken) throw new Error("An account with this email already exists.");

  if (!Array.isArray(biz.teamMembers)) biz.teamMembers = [];
  const member = {
    id: crypto.randomUUID(),
    email,
    passwordHash,
    invitedAt: new Date().toISOString()
  };
  biz.teamMembers.push(member);
  writeDb(db);
  return member;
}

export function removeTeamMember(businessId, teamMemberId) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return;
  biz.teamMembers = (biz.teamMembers || []).filter((t) => t.id !== teamMemberId);
  writeDb(db);
}

export function getTeamMembers(businessId) {
  const db = readDb();
  const biz = db.businesses[businessId];
  return biz ? (biz.teamMembers || []) : [];
}

// Used at login: finds which business a team member's email belongs to.
export function findTeamMemberByEmail(email) {
  const db = readDb();
  for (const business of Object.values(db.businesses)) {
    const member = (business.teamMembers || []).find((t) => t.email.toLowerCase() === email.toLowerCase());
    if (member) return { business, member };
  }
  return null;
}

export function updateTeamMemberPassword(businessId, teamMemberId, passwordHash) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return;
  const member = (biz.teamMembers || []).find((t) => t.id === teamMemberId);
  if (member) {
    member.passwordHash = passwordHash;
    writeDb(db);
  }
}

export function deleteBusiness(businessId) {
  const db = readDb();
  if (!db.businesses[businessId]) return false;
  delete db.businesses[businessId];
  writeDb(db);
  return true;
}

export function ensureAdminAccount(email, passwordHash) {
  if (!email || !passwordHash) return;
  const db = readDb();
  const existing = Object.values(db.businesses).find((b) => b.isAdmin);
  if (existing) {
    existing.email = email;
    existing.passwordHash = passwordHash;
    existing.subscriptionStatus = "active";
    writeDb(db);
    return existing;
  }
  const id = crypto.randomUUID();
  db.businesses[id] = {
    id,
    email,
    passwordHash,
    businessName: "Admin Test Account",
    phone: null,
    replyTone: "warm and casual",
    createdAt: new Date().toISOString(),
    isAdmin: true,
    subscriptionStatus: "active",
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    googleTokens: null,
    accountId: null,
    locationId: null,
    reviews: {},
    ratingHistory: [],
    themeHistory: [],
    resetTokenHash: null,
    resetTokenExpiry: null,
    cancelCodeHash: null,
    cancelCodeExpiry: null,
    lastSyncedAt: null,
    teamMembers: [],
    latestDigest: null,
    notifyUrgentReviews: true,
    digestFrequency: "monthly",
    twoFactorSecret: null,
    twoFactorPendingSecret: null,
    twoFactorEnabled: false,
    adminNotes: ""
  };
  writeDb(db);
  return db.businesses[id];
}


// --- Rating history, for the trend chart ---

export function appendRatingSnapshot(businessId, entry) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return;
  if (!Array.isArray(biz.ratingHistory)) biz.ratingHistory = [];
  const existingIndex = biz.ratingHistory.findIndex((h) => h.label === entry.label);
  if (existingIndex >= 0) {
    biz.ratingHistory[existingIndex] = entry;
  } else {
    biz.ratingHistory.push(entry);
  }
  writeDb(db);
}

export function clearRatingHistory(businessId) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return;
  biz.ratingHistory = [];
  writeDb(db);
}

// --- Theme/sentiment history, for the sentiment trend panel ---

export function appendThemeSnapshot(businessId, entry) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return;
  if (!Array.isArray(biz.themeHistory)) biz.themeHistory = [];
  const existingIndex = biz.themeHistory.findIndex((h) => h.label === entry.label);
  if (existingIndex >= 0) {
    biz.themeHistory[existingIndex] = entry;
  } else {
    biz.themeHistory.push(entry);
  }
  writeDb(db);
}

export function clearThemeHistory(businessId) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return;
  biz.themeHistory = [];
  writeDb(db);
}

// --- Review helpers, all scoped to a specific business ---

export function upsertReview(businessId, review) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return null;
  const existing = biz.reviews[review.reviewId] || {};
  biz.reviews[review.reviewId] = { ...existing, ...review };
  writeDb(db);
  return biz.reviews[review.reviewId];
}

export function getAllReviews(businessId) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return [];
  return Object.values(biz.reviews).sort(
    (a, b) => new Date(b.createTime) - new Date(a.createTime)
  );
}

export function getReviewsSince(businessId, dateObj) {
  return getAllReviews(businessId).filter((r) => new Date(r.createTime) >= dateObj);
}

export function clearDemoReviews(businessId) {
  const db = readDb();
  const biz = db.businesses[businessId];
  if (!biz) return;
  for (const id of Object.keys(biz.reviews)) {
    if (biz.reviews[id].isDemo) delete biz.reviews[id];
  }
  writeDb(db);
}

// --- Support chat log (site-wide) ---
// One record per chat conversation, so the admin page can show what people
// actually ask. Capped so it can't grow without bound.
const MAX_CHAT_CONVERSATIONS = 300;
const MAX_MESSAGES_PER_CHAT = 40;

export function logSupportExchange({ convId, businessId, businessName, userMessage, reply, handoff }) {
  if (!/^[a-z0-9-]{8,64}$/i.test(String(convId || ""))) return;
  const db = readDb();
  if (!db.supportChats) db.supportChats = {};
  const now = new Date().toISOString();
  const chat =
    db.supportChats[convId] ||
    (db.supportChats[convId] = {
      id: convId,
      startedAt: now,
      updatedAt: now,
      businessId: businessId || null,
      businessName: businessName || null,
      handoff: false,
      messages: []
    });
  if (businessId && !chat.businessId) {
    chat.businessId = businessId;
    chat.businessName = businessName || null;
  }
  chat.updatedAt = now;
  if (handoff) chat.handoff = true;
  chat.messages.push({ role: "user", content: String(userMessage || "").slice(0, 1500), at: now });
  chat.messages.push({ role: "assistant", content: String(reply || "").slice(0, 1500), at: now });
  if (chat.messages.length > MAX_MESSAGES_PER_CHAT) chat.messages = chat.messages.slice(-MAX_MESSAGES_PER_CHAT);

  const ids = Object.keys(db.supportChats);
  if (ids.length > MAX_CHAT_CONVERSATIONS) {
    ids
      .sort((a, b) => new Date(db.supportChats[a].updatedAt) - new Date(db.supportChats[b].updatedAt))
      .slice(0, ids.length - MAX_CHAT_CONVERSATIONS)
      .forEach((id) => delete db.supportChats[id]);
  }
  writeDb(db);
}

export function listSupportChats(limit = 100) {
  const db = readDb();
  return Object.values(db.supportChats || {})
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .slice(0, limit);
}

export function clearSupportChats() {
  const db = readDb();
  db.supportChats = {};
  writeDb(db);
}
