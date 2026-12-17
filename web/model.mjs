export const STORAGE_KEY = 'coolcode:podcastroute:workspace:v1';
export const MAX_QUEUE = 500;
export const MAX_IMPORT_BYTES = 2_000_000;
export function text(value, limit=3000) { return String(value ?? '').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,limit); }
export function safeURL(value) { try { const u=new URL(value); return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password ? u.href : ''; } catch {return '';} }
export function httpsURL(value) { const u=safeURL(value); return u.startsWith('https:')?u:''; }
export function id(value) { return /^\d{1,20}$/.test(String(value)) ? String(value) : ''; }
export function duration(value) { const n=Number(value);return Number.isFinite(n)&&n>0&&n<7*86400?Math.round(n):null; }
export function durationLabel(value) { const n=Number(value); if(!Number.isFinite(n)||n<=0)return 'Duration not provided'; const h=Math.floor(n/3600), m=Math.floor(n%3600/60);return h?`${h}h ${m}m`:`${Math.max(1,m)} min`; }
export function dateLabel(value) { const d=new Date(Number(value)*1000);return Number(value)>0&&Number.isFinite(d.getTime())?d.toLocaleDateString('en-CA',{year:'numeric',month:'short',day:'numeric'}):'Date not provided'; }
export function normalizeFeed(raw) { const key=id(raw.id); if(!key)return null;return {id:key,title:text(raw.title,250)||'Untitled podcast',author:text(raw.author,250),description:text(raw.description),url:safeURL(raw.url),link:safeURL(raw.link),image:httpsURL(raw.artwork||raw.image),language:text(raw.language,40),lastPublishTime:Number(raw.newestItemPublishTime)||0,categories:Object.values(raw.categories||{}).map(v=>text(v,60)).slice(0,15),explicit:Boolean(raw.explicit)}; }
export function normalizeEpisode(raw, feed={}) { const key=id(raw.id); if(!key)return null;const links=[];for(const link of [...(Array.isArray(raw.links)?raw.links:[]),...(Array.isArray(raw.transcripts)?raw.transcripts:[]),...(raw.chaptersUrl?[{url:raw.chaptersUrl,type:'Chapters'}]:[])]){const url=safeURL(link?.url);if(url)links.push({url,type:text(link.type,80)||'Transcript'});}return {id:key,feedId:id(raw.feedId||feed.id),title:text(raw.title,300)||'Untitled episode',feedTitle:text(raw.feedTitle||feed.title,250),description:text(raw.description,6000),audio:httpsURL(raw.enclosureUrl),link:safeURL(raw.link||feed.link),image:httpsURL(raw.image||feed.image),duration:duration(raw.duration),published:Number(raw.datePublished)||0,links:links.slice(0,10)}; }
export function filteredFeeds(feeds, language='') {const q=language.trim().toLowerCase();return feeds.filter(f=>!q||f.language.toLowerCase()===q||f.language.toLowerCase().startsWith(q+'-'));}
export function filteredEpisodes(episodes,{query='',min=0,max=0,unknown=true}={}) {const lo=Number(min),hi=Number(max);if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo<0||hi<0||lo>10080||hi>10080||(hi&&lo>hi))throw Error('Use valid minute limits; the minimum cannot exceed the maximum.'); const q=query.trim().toLocaleLowerCase();return episodes.filter(e=>(!q||`${e.title} ${e.description}`.toLocaleLowerCase().includes(q))&&(e.duration?e.duration>=lo*60&&(!hi||e.duration<=hi*60):unknown));}
export function addQueue(queue, episode) {if(queue.some(e=>e.id===episode.id))return queue;if(queue.length>=MAX_QUEUE)throw Error('Your queue holds at most 500 episodes. Export or remove some before adding more.');return [...queue,episode];}
export function moveQueue(queue,index,offset){const next=[...queue],dest=index+offset;if(index<0||index>=next.length||dest<0||dest>=next.length)return next;[next[index],next[dest]]=[next[dest],next[index]];return next;}
export function serializedWorkspace(value){const json=JSON.stringify(value);if(new TextEncoder().encode(json).length>MAX_IMPORT_BYTES)throw Error('This workspace is at its 2 MB limit. Export a backup, then remove notes or queue items before adding more.');return json;}
export function emptyWorkspace(){return {version:1,queue:[],subscriptions:[],progress:{},notes:{}};}
export function validateWorkspace(raw){if(!raw||raw.version!==1||!Array.isArray(raw.queue)||!Array.isArray(raw.subscriptions)||raw.queue.length>MAX_QUEUE||raw.subscriptions.length>500)throw Error('This is not a supported Podcast Route workspace.');const out=emptyWorkspace(),seen=new Set();for(const value of raw.queue){const e=normalizeEpisode({...value,enclosureUrl:value.audio,datePublished:value.published,feedTitle:value.feedTitle});if(!e||seen.has(e.id))throw Error('Workspace episodes need unique valid IDs.');seen.add(e.id);e.feedId=id(value.feedId);out.queue.push(e);}seen.clear();for(const value of raw.subscriptions){const f=normalizeFeed({...value,newestItemPublishTime:value.lastPublishTime});if(!f||seen.has(f.id))throw Error('Workspace subscriptions need unique valid IDs.');seen.add(f.id);out.subscriptions.push(f);}for(const [key,value] of Object.entries(raw.progress||{})){if(id(key)&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=7*86400)out.progress[key]=Number(value);}for(const [key,value] of Object.entries(raw.notes||{})){if(id(key)&&typeof value==='string')out.notes[key]=value.slice(0,10000);}serializedWorkspace(out);return out;}
export function xmlEscape(v){return String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
export function exportOPML(feeds){return `<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0"><head><title>Podcast Route subscriptions</title></head><body>${feeds.filter(f=>f.url).map(f=>`<outline type="rss" text="${xmlEscape(f.title)}" title="${xmlEscape(f.title)}" xmlUrl="${xmlEscape(f.url)}" htmlUrl="${xmlEscape(f.link)}"/>`).join('')}</body></opml>`;}

// Only an explicit, successful empty list means the directory found no matches.
export function directoryRows(data, feed=null) {
  const rows=feed ? data?.items : data?.feeds;
  if (!Array.isArray(rows) || String(data.status).toLowerCase()==='false' || (!rows.length && Number(data.count)>0)) {
    throw Error('Podcast Index did not return a usable list. Please try again.');
  }
  const items=[];
  for (const raw of rows) {
    if (!raw || typeof raw!=='object' || (feed && raw.feedId!=null && String(raw.feedId)!==String(feed.id))) continue;
    const item=feed ? normalizeEpisode(raw,feed) : normalizeFeed(raw);
    if (item) items.push(item);
  }
  if (rows.length && !items.length) throw Error('The returned records could not be read. Please try again.');
  return {items, skipped:rows.length-items.length};
}

export function broaderTerms(query) {
  const words=String(query).trim().split(/\s+/u);
  if (words.length<2) return [];
  const seen=new Set();
  return words.filter(word=>{
    const key=word.toLowerCase();
    if (seen.has(key) || !/^[\p{L}\p{N}][\p{L}\p{M}\p{N}’'-]{2,29}$/u.test(word)) return false;
    seen.add(key);
    return true;
  }).slice(0,4);
}
