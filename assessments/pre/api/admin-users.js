import { database, isAdmin, hashPassword, noCache, parseBody } from '../lib/server.js';

export default async function handler(req,res) {
  noCache(res);
  if (req.method !== 'POST') return res.status(405).json({ok:false});
  try {
    if (!isAdmin(req)) return res.status(401).json({ok:false,error:'Admin sign-in required.'});
    const username = String(parseBody(req)?.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{3,64}$/.test(username) || username === 'admin') return res.status(400).json({ok:false,error:'Enter a valid participant ID.'});
    const users=(await database()).collection('assessment_users');
    await users.createIndex({username:1},{unique:true});
    try { await users.insertOne({username,passwordHash:hashPassword('upskilling'),mustChangePassword:true,sessionVersion:0,createdAt:new Date()}); }
    catch(err) { if(err.code===11000)return res.status(409).json({ok:false,error:'This participant already exists.'}); throw err; }
    return res.status(201).json({ok:true,username});
  }catch{return res.status(503).json({ok:false,error:'Could not create participant.'});}
}
