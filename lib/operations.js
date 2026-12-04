const {ObjectId}=require('mongodb');
const fields={drivers:['name','phone','licenceExpiry','status'],fleet:['registration','capacity','roadTaxExpiry','insuranceExpiry','serviceDate','status'],routes:['name','school','area','session','pickupTime','driverId','vanId','studentIds','status'],requests:['parentName','subject','details','status']};
const coll='transport_operations';
async function list(db,res){const records=await db.collection(coll).find({archivedAt:{$exists:false}}).sort({createdAt:-1}).toArray();const students=await db.collection('students').find({status:{$in:['Accepted','Active']},archivedAt:{$exists:false}},{projection:{name:1,school:1}}).sort({name:1}).toArray();return res.status(200).json({success:true,records:records.map(({_id,...r})=>({...r,id:String(_id)})),students:students.map(s=>({id:String(s._id),name:s.name,school:s.school}))});}
async function save(db,data,res,admin){
 const type=String(data.type||''); if(!Object.hasOwn(fields,type))return res.status(400).json({success:false,message:'Invalid record type.'});
 const record={type};for(const field of fields[type])record[field]=String(data[field]||'').trim().slice(0,field==='details'||field==='studentIds'?5000:200);
 const primary={drivers:'name',fleet:'registration',routes:'name',requests:'subject'}[type];if(!record[primary])return res.status(400).json({success:false,message:'Enter the required record name.'});
 if(type==='fleet' && (!/^\d+$/.test(record.capacity)||Number(record.capacity)<1||Number(record.capacity)>100))return res.status(400).json({success:false,message:'Enter a valid vehicle capacity.'});
 if(type==='routes'){
   for(const [key,t] of [['driverId','drivers'],['vanId','fleet']])if(record[key]&&(!ObjectId.isValid(record[key])||!await db.collection(coll).findOne({_id:new ObjectId(record[key]),type:t,archivedAt:{$exists:false}})))return res.status(400).json({success:false,message:'Invalid driver or vehicle.'});
   const ids=[...new Set(record.studentIds.split(',').filter(Boolean))]; if(ids.some(id=>!ObjectId.isValid(id)))return res.status(400).json({success:false,message:'Invalid student assignment.'});
   const count=await db.collection('students').countDocuments({_id:{$in:ids.map(id=>new ObjectId(id))},status:{$in:['Active','Accepted']},archivedAt:{$exists:false}}); if(count!==ids.length)return res.status(400).json({success:false,message:'One or more students are unavailable.'});
   if(record.vanId){const van=await db.collection(coll).findOne({_id:new ObjectId(record.vanId)});if(ids.length>Number(van.capacity))return res.status(400).json({success:false,message:'Student count exceeds van capacity.'});} record.studentIds=ids.join(',');
 }
 record.updatedAt=new Date();record.updatedBy=admin.username;
 if(data.id){if(!ObjectId.isValid(data.id))return res.status(400).json({success:false,message:'Invalid record ID.'});const result=await db.collection(coll).updateOne({_id:new ObjectId(data.id),type,archivedAt:{$exists:false}},{$set:record});if(!result.matchedCount)return res.status(404).json({success:false,message:'Record not found.'});}
 else await db.collection(coll).insertOne({...record,createdAt:new Date()});return res.status(200).json({success:true,message:'Record saved.'});
}
async function archive(db,data,res){if(!ObjectId.isValid(data.id))return res.status(400).json({success:false,message:'Invalid record ID.'});const record=await db.collection(coll).findOne({_id:new ObjectId(data.id),archivedAt:{$exists:false}});if(!record)return res.status(404).json({success:false,message:'Record not found.'});if(['fleet','drivers'].includes(record.type)&&await db.collection(coll).findOne({type:'routes',archivedAt:{$exists:false},[record.type==='fleet'?'vanId':'driverId']:data.id}))return res.status(409).json({success:false,message:'Remove this assignment from routes before archiving.'});await db.collection(coll).updateOne({_id:record._id},{$set:{archivedAt:new Date()}});return res.status(200).json({success:true,message:'Record archived.'});}
module.exports={list,save,archive};
