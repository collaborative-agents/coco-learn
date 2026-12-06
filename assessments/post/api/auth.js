import { database, createSession, getSession, participantForSession, hashPassword, verifyPassword, validPassword, parseBody, noCache } from '../lib/server.js';

export default async function handler(req, res) {
  noCache(res);
  try {
    if (req.method === 'GET') {
      const session = getSession(req);
      if (!session || session.role === 'admin') return res.status(200).json({ok:true,session:session || null});
      const user = await participantForSession(await database(),session,true);
      return res.status(200).json({ok:true,session:user ? {username:session.username,role:'participant',mustChangePassword:!!user.mustChangePassword} : null});
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false });
    const body = parseBody(req) || {};
    if (body.action === 'logout') {
      res.setHeader('Set-Cookie', 'assessment_admin=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');
      return res.status(200).json({ ok: true });
    }
    if (body.action === 'change_password') {
      const session = getSession(req); const db = await database();
      const user = await participantForSession(db,session,true);
      if (!user) return res.status(401).json({ok:false,error:'Please sign in again.'});
      if (!verifyPassword(body.currentPassword,user.passwordHash)) return res.status(401).json({ok:false,error:'Current password is incorrect.'});
      const next = body.newPassword;
      if (typeof next !== 'string' || next.length < 8 || next.length > 128 || next === 'upskilling' || verifyPassword(next,user.passwordHash)) return res.status(400).json({ok:false,error:'Choose a different password of at least 8 characters.'});
      const version = (user.sessionVersion || 0) + 1;
      const updated = await db.collection('assessment_users').updateOne({_id:user._id,passwordHash:user.passwordHash},{$set:{passwordHash:hashPassword(next),mustChangePassword:false,sessionVersion:version,passwordChangedAt:new Date()}});
      if (!updated.modifiedCount) return res.status(409).json({ok:false,error:'Password changed elsewhere. Sign in again.'});
      res.setHeader('Set-Cookie',`assessment_admin=${createSession(user.username,'participant',version)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`);
      return res.status(200).json({ok:true,role:'participant',username:user.username,mustChangePassword:false});
    }
    const username = String(body.username || '').trim().toLowerCase();
    const password = body.password;
    if (!/^[a-z0-9_-]{3,64}$/.test(username) || typeof password !== 'string' || password.length < 8 || password.length > 128 || body.action !== 'signin') return res.status(400).json({ ok:false, error:'Invalid username or password.' });
    const db = await database();
    const users = db.collection('assessment_users');
    await users.createIndex({ username:1 }, { unique:true });
    await db.collection('assessment_rate_limits').createIndex({ expiresAt:1 }, { expireAfterSeconds:0 });
    // Conservative, shared throttle: does not trust client-provided IP headers.
    const bucket = Math.floor(Date.now() / 60000);
    const count = await db.collection('assessment_rate_limits').findOneAndUpdate({ _id:'auth:' + bucket }, { $inc:{ count:1 }, $setOnInsert:{ expiresAt:new Date((bucket + 5)*60000) } }, { upsert:true, returnDocument:'after' });
    if (count.count > 50) return res.status(429).json({ ok:false, error:'Too many attempts; try again shortly.' });
    const period = Math.floor(Date.now() / 900000);
    const userCount = await db.collection('assessment_rate_limits').findOneAndUpdate({ _id:'user:' + username + ':' + period }, { $inc:{ count:1 }, $setOnInsert:{ expiresAt:new Date((period + 2)*900000) } }, { upsert:true, returnDocument:'after' });
    if (userCount.count > 5) return res.status(429).json({ok:false,error:'Too many attempts. Please try again later.'});
    if (username === 'admin') {
      const adminCount = await db.collection('assessment_rate_limits').findOneAndUpdate({ _id:'admin:' + period }, { $inc:{ count:1 }, $setOnInsert:{ expiresAt:new Date((period + 2)*900000) } }, { upsert:true, returnDocument:'after' });
      if (adminCount.count > 5) return res.status(429).json({ ok:false,error:'Too many admin attempts. Please try again later.' });
    }
    const user = username === 'admin' ? null : await users.findOne({username});
    if (username === 'admin' ? !validPassword(password) : !verifyPassword(password,user?.passwordHash)) return res.status(401).json({ok:false,error:'Invalid username or password.'});
    const role = username === 'admin' ? 'admin' : 'participant';
    res.setHeader('Set-Cookie', `assessment_admin=${createSession(username,role,user?.sessionVersion || 0)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=28800`);
    return res.status(200).json({ok:true,role,username,mustChangePassword:!!user?.mustChangePassword});
  } catch { return res.status(503).json({ok:false,error:'Sign-in is temporarily unavailable.'}); }
}
