import { createClient } from 'npm:@supabase/supabase-js@2';
import { JWT } from 'npm:google-auth-library@9';
Deno.serve(async req=>{
 const secret=Deno.env.get('NEWS_JOB_SECRET');if(!secret||req.headers.get('x-job-secret')!==secret)return new Response('Unauthorized',{status:401});
 if(req.method!=='POST')return new Response('POST required',{status:405});
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 try{
 const credentials=JSON.parse(Deno.env.get('FCM_SERVICE_ACCOUNT_JSON')||'{}');const auth=new JWT({email:credentials.client_email,key:credentials.private_key,scopes:['https://www.googleapis.com/auth/firebase.messaging']});const token=await auth.getAccessToken();
 const {data,error}=await db.from('notification_queue').select('id,article_id,payload,created_at').eq('type','feed_update').eq('status','scheduled').lte('scheduled_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(100);if(error)throw error;
 let sent=0;for(const language of ['hi','en']){
 const candidates=(data||[]).filter(r=>r.payload.language===language);const row=candidates[0];if(!row)continue;
 const {data:recent,error:recentError}=await db.from('notification_queue').select('id').eq('type','feed_update').eq('status','sent').contains('payload',{language}).gte('scheduled_at',new Date(Date.now()-3600000).toISOString()).limit(1);if(recentError)throw recentError;if(recent?.length)continue;
 const {data:claimed,error:claimError}=await db.from('notification_queue').update({status:'sending'}).eq('id',row.id).eq('status','scheduled').select('id');if(claimError)throw claimError;if(!claimed?.length)continue;
 try{const result=await fetch(`https://fcm.googleapis.com/v1/projects/${credentials.project_id}/messages:send`,{method:'POST',headers:{Authorization:`Bearer ${token.token}`,'Content-Type':'application/json'},body:JSON.stringify({message:{topic:'news_'+language,notification:{title:'NewsGPT',body:String(row.payload.title).slice(0,180)},data:{articleId:String(row.article_id)}}}),signal:AbortSignal.timeout(15000)});if(!result.ok)throw Error('FCM '+result.status);await db.from('notification_queue').update({status:'sent',scheduled_at:new Date().toISOString()}).eq('id',row.id);sent++;if(candidates.length>1)await db.from('notification_queue').update({status:'skipped'}).in('id',candidates.slice(1).map(r=>r.id)).eq('status','scheduled');}catch(e){await db.from('notification_queue').update({status:'failed'}).eq('id',row.id);console.error(String(e));}
 }return Response.json({sent});
 }catch(e){return Response.json({error:String(e)},{status:500});}
});
