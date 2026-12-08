import { createClient } from 'npm:@supabase/supabase-js@2';
const topics: Record<string,[string,string]> = {'local-news':['भदोही','Bhadohi'],'uttar-pradesh':['उत्तर प्रदेश','Uttar Pradesh'],national:['भारत','India'],politics:['भारत राजनीति','India politics'],education:['भारत शिक्षा','India education'],jobs:['भारत भर्ती','India recruitment'],business:['भारत व्यापार','India business'],agriculture:['भारत कृषि','India agriculture'],health:['भारत स्वास्थ्य','India health'],sports:['भारत खेल','India sports']};
const json=(body:unknown,status=200)=>Response.json(body,{status});
function decode(s:string){return s.replace(/<!\[CDATA\[|\]\]>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&amp;/g,'&').trim();}
function tag(s:string,t:string){return decode(s.match(new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)</${t}>`,'i'))?.[1]||'');}
Deno.serve(async req=>{
 const secret=Deno.env.get('NEWS_JOB_SECRET'); if(!secret||req.headers.get('x-job-secret')!==secret)return json({error:'Unauthorized'},401);
 if(req.method!=='POST')return json({error:'POST required'},405);
 const input=await req.json().catch(()=>({})); const language=input.language==='en'?'en':'hi'; const topic=typeof input.topic==='string'?input.topic:'local-news'; if(!Object.hasOwn(topics,topic))return json({error:'Invalid topic'},400);
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
 try{
 const query=topics[topic][language==='hi'?0:1];
 const params=new URLSearchParams({q:query+' when:2d',hl:language,gl:'IN',ceid:'IN:'+language});
 const response=await fetch('https://news.google.com/rss/search?'+params,{signal:AbortSignal.timeout(15000)}); if(!response.ok)throw Error('RSS '+response.status);
 const xml=await response.text(); const rows=[];
 for(const match of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)){
 const item=match[1],url=tag(item,'link'),headline=tag(item,'title'),date=Date.parse(tag(item,'pubDate')); if(!/^https:\/\//i.test(url)||!headline||!Number.isFinite(date))continue;
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(language+'|'+url)))).map(b=>b.toString(16).padStart(2,'0')).join('');
 const image=item.match(/<media:(?:content|thumbnail)\b[^>]*\burl=["']([^"']+)["']/i)?.[1];
 rows.push({slug:'feed-'+hash,headline,canonical_url:url,original_source_url:url,language,feed_topic:topic,feed_source:tag(item,'source'),original_published_at:new Date(date).toISOString(),published_at:new Date(date).toISOString(),publication_status:Deno.env.get('NEWS_AUTO_PUBLISH')==='true'?'published':'draft',verification_status:'pending',content_hash:hash,image_url:image&&/^https:\/\//i.test(image)?decode(image):null}); if(rows.length>=50)break;
 }
 const unique=[...new Map(rows.map(r=>[r.slug,r])).values()]; const {data,error}=await db.from('news_articles').upsert(unique,{onConflict:'slug',ignoreDuplicates:true}).select('id'); if(error)throw error;
 await db.from('news_ingestion_logs').insert({status:'success',fetched_count:rows.length,inserted_count:data?.length||0});return json({fetched:rows.length,inserted:data?.length||0,topic,language});
 }catch(e){await db.from('news_ingestion_logs').insert({status:'error',error_message:String(e)});return json({error:String(e)},502);}
});
