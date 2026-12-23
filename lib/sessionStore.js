// Lightweight file-backed express-session store. Sessions live under
// DATA_DIR/sessions so a Render Persistent Disk keeps logins, 2FA, and
// Google OAuth state across restarts without Redis or another service.

import fs from "fs";
import path from "path";
import session from "express-session";

function safeSid(sid) {
  return String(sid || "").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
}

export class FileSessionStore extends session.Store {
  constructor(dir) {
    super();
    this.dir = dir;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  filePath(sid) {
    return path.join(this.dir, `${safeSid(sid)}.json`);
  }

  read(sid) {
    const file = this.filePath(sid);
    if (!fs.existsSync(file)) return null;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      const expires = data?.cookie?.expires ? new Date(data.cookie.expires).getTime() : null;
      if (expires && expires < Date.now()) {
        try { fs.unlinkSync(file); } catch {}
        return null;
      }
      return data;
    } catch {
      return null;
    }
  }

  write(sid, sess) {
    fs.mkdirSync(this.dir, { recursive: true });
    const file = this.filePath(sid);
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(sess));
    fs.renameSync(tmp, file);
  }

  get(sid, cb) {
    try {
      cb(null, this.read(sid));
    } catch (err) {
      cb(err);
    }
  }

  set(sid, sess, cb) {
    try {
      this.write(sid, sess);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  destroy(sid, cb) {
    try {
      const file = this.filePath(sid);
      if (fs.existsSync(file)) fs.unlinkSync(file);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  touch(sid, sess, cb) {
    try {
      const current = this.read(sid) || sess;
      if (sess?.cookie) current.cookie = sess.cookie;
      this.write(sid, current);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }
}
