const crypto = require('node:crypto');
const { ObjectId } = require('mongodb');
const names = { admin: 'mge_admin_session', parent: 'mge_parent_session' };
const collection = { admin: 'admins', parent: 'parents' };
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
function cookie(req, role) {
  const match = String(req.headers?.cookie || '').split(';').map(v=>v.trim()).find(v=>v.startsWith(names[role]+'='));
  const value = match?.slice(names[role].length+1) || '';
  return /^[a-f0-9]{64}$/.test(value) ? value : '';
}
function setCookie(req,res,role,value,seconds) {
  const local = process.env.NODE_ENV !== 'production' && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers?.host || '');
  res.setHeader('Set-Cookie', `${names[role]}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${local?'':'; Secure'}`);
}
function noCache(res) { res.setHeader('Cache-Control','private, no-store'); }
function safeOrigin(req,res) {
  if(req.method !== 'POST') return true;
  const origin = req.headers?.origin;
  if (req.headers?.['sec-fetch-site'] === 'cross-site' || (origin && (()=>{try{return new URL(origin).host !== req.headers.host;}catch{return true;}})())) {
    res.status(403).json({success:false,message:'Cross-origin request blocked.'}); return false;
  }
  return true;
}
async function startSession(db,req,res,role,account) {
  const token=crypto.randomBytes(32).toString('hex');
  const seconds=role==='admin'? 3600*4 : 3600*24;
  await db.collection('sessions').insertOne({tokenHash:digest(token),role,accountId:account._id.toString(),credentialVersion:digest(account.passwordHash),expiresAt:new Date(Date.now()+seconds*1000)});
  setCookie(req,res,role,token,seconds);
}
async function endSession(db,req,res,role) {
  const token=cookie(req,role); if(token) await db.collection('sessions').deleteOne({tokenHash:digest(token),role});
  setCookie(req,res,role,'',0); return res.status(200).json({success:true});
}
async function accountFor(db,req,role) {
  const token=cookie(req,role); if(!token) return null;
  const session=await db.collection('sessions').findOne({tokenHash:digest(token),role,expiresAt:{$gt:new Date()}});
  if(!session || !ObjectId.isValid(session.accountId)) return null;
  const account=await db.collection(collection[role]).findOne({_id:new ObjectId(session.accountId)});
  if(!account || account.archivedAt || (account.status || 'Active') !== 'Active' || !account.passwordHash || digest(account.passwordHash)!==session.credentialVersion) return null;
  return account;
}
async function requireAccount(db,req,res,role) {
  const account=await accountFor(db,req,role);
  if(!account) res.status(401).json({success:false,message:'Your session has expired or your account is inactive. Please login again.'});
  return account;
}
function monthKey(value) {
  const text=String(value||'').trim(); const iso=text.match(/^(\d{4})[-/](0?[1-9]|1[0-2])$/);
  if(iso) return `${iso[1]}-${iso[2].padStart(2,'0')}`;
  const names=['january','february','march','april','may','june','july','august','september','october','november','december'];
  const m=text.toLowerCase().match(/^([a-z]+)\s+(\d{4})$/); if(!m)return '';
  const i=names.findIndex(n=>n===m[1]||n.slice(0,3)===m[1]||(n==='september'&&m[1]==='sept'));
  return i<0?'':`${m[2]}-${String(i+1).padStart(2,'0')}`;
}
function malaysiaMonth(now=new Date()) { const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit'}).formatToParts(now);return `${parts.find(p=>p.type==='year').value}-${parts.find(p=>p.type==='month').value}`; }
module.exports={noCache,safeOrigin,startSession,endSession,accountFor,requireAccount,monthKey,malaysiaMonth};
