import {WorkspaceStore,SAVE_MODE_KEY} from './storage.mjs';
import {STORAGE_KEY,MAX_IMPORT_BYTES,text,safeURL,httpsURL,normalizeFeed,directoryRows,broaderTerms,filteredFeeds,filteredEpisodes,durationLabel,dateLabel,addQueue,moveQueue,emptyWorkspace,validateWorkspace,exportOPML,serializedWorkspace} from './model.mjs';
const $=id=>document.getElementById(id), el=(tag,content,cls)=>{const n=document.createElement(tag);if(content!==undefined)n.textContent=content;if(cls)n.className=cls;return n;};
const deviceStore=new WorkspaceStore({getItem:key=>localStorage.getItem(key),setItem:(key,value)=>localStorage.setItem(key,value),removeItem:key=>localStorage.removeItem(key)});
let config,workspace=emptyWorkspace(),feeds=[],episodes=[],selectedFeed=null,currentEpisode=null,searchSequence=0,episodeSequence=0,lastSave=0,resumePosition=0,pendingResume=false,trackProgress=true,workspaceSnapshot=JSON.stringify(workspace);
function status(message,error=false){$('status').textContent=message;$('status').classList.toggle('error',error);}
function storageStatus(){
  const states={
    saved:['Saved on this device','Your follows, queue, notes and progress will return in this browser. No cookies or account needed.'],
    ready:['Automatic saving is on','Follows, queue, notes and progress will be saved in this browser on this device.'],
    tab:['This tab only — saving is off','Changes will be lost when this tab closes or reloads. Export a backup to keep them.'],
    unavailable:['Not saved — browser storage is unavailable','Keep this tab open and export a backup. Private browsing or browser settings may prevent saving; an earlier saved copy may still exist.'],
    invalid:['Not saved — the device copy could not be read','It has not been overwritten. Open a valid backup, or explicitly replace it with this tab’s copy.'],
    conflict:['Not saved — another tab changed this workspace','Your current work is still here. Export it before loading the saved copy, or explicitly replace the saved copy with this tab’s work.']
  };
  const [title,detail]=states[deviceStore.state];
  $('save-state').textContent=title;$('save-detail').textContent=detail;
  const issue=['unavailable','invalid','conflict'].includes(deviceStore.state);
  $('save-state').classList.toggle('error',issue);
  $('storage-actions').hidden=!issue;
  $('reload-saved').hidden=deviceStore.state==='unavailable';
  $('replace-saved').hidden=!deviceStore.enabled;
  $('remember').checked=deviceStore.enabled;
}
function renderWorkspace(){renderQueue();renderSubscriptions();renderFeeds();renderEpisodes();updateCounters();}
function save(){
  let serialized;
  try{serialized=serializedWorkspace(workspace);}catch(error){
    workspace=JSON.parse(workspaceSnapshot);renderWorkspace();
    if(currentEpisode)$('notes').value=workspace.notes[currentEpisode.id]||'';
    status(error.message,true);return false;
  }
  workspaceSnapshot=serialized;
  deviceStore.save(workspace);
  storageStatus();
  return true;
}
function stopPlayer(){currentEpisode=null;$('audio').pause();$('audio').removeAttribute('src');$('player-panel').hidden=true;}
function openWorkspace(next,{keepPlayer=false}={}){if(!keepPlayer)stopPlayer();workspace=next;workspaceSnapshot=serializedWorkspace(workspace);if(keepPlayer&&currentEpisode)$('notes').value=workspace.notes[currentEpisode.id]||'';renderWorkspace();}
function button(label,fn,cls=''){const b=el('button',label,cls);b.type='button';b.addEventListener('click',fn);return b;}
function link(label,url){const a=el('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;}
function empty(container,title,detail){const d=el('div',undefined,'empty');d.append(el('h3',title),el('p',detail));container.replaceChildren(d);}
async function api(path,params={}){if(!config)throw Error('The app configuration has not loaded. Reload this page.');const url=new URL(`/api/podcastroute/${path}`,config.api_base);Object.entries(params).forEach(([k,v])=>url.searchParams.set(k,v));const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);try{const response=await fetch(url,{signal:controller.signal,credentials:'omit'});const payload=await response.json();if(!response.ok)throw Error(payload.error?.message||`Directory request failed (${response.status}).`);if(!payload.data||typeof payload.data!=='object')throw Error('The directory returned an unexpected response.');return payload;}catch(error){if(error.name==='AbortError')throw Error('The directory took too long. Please try again.');throw error;}finally{clearTimeout(timer);}}
function showTab(name){document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.tab===name)));document.querySelectorAll('.view').forEach(v=>v.hidden=v.id!==name);}
function updateCounters(){$('queue-count').textContent=workspace.queue.length;$('sub-count').textContent=workspace.subscriptions.length;const known=workspace.queue.reduce((s,e)=>s+(e.duration||0),0),unknown=workspace.queue.filter(e=>!e.duration).length;$('queue-duration').textContent=workspace.queue.length?`${durationLabel(known)} known listening time${unknown?` · ${unknown} duration unknown`:''}`:'';}
function follow(feed){if(workspace.subscriptions.some(f=>f.id===feed.id)){workspace.subscriptions=workspace.subscriptions.filter(f=>f.id!==feed.id);status(`Stopped following ${feed.title}.`);}else{if(workspace.subscriptions.length>=500)return status('Export or remove subscriptions before adding more than 500.',true);workspace.subscriptions.push(feed);status(`Following ${feed.title} in this workspace.`);}save();renderFeeds();renderSubscriptions();updateCounters();}
function feedCard(feed){const card=el('article',undefined,'card'),top=el('div',undefined,'card-top');if(feed.image){const img=el('img');img.src=feed.image;img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';img.className='cover';img.addEventListener('error',()=>img.remove(),{once:true});top.append(img);}else top.append(el('span','◎','cover cover-placeholder'));const title=el('div');title.append(el('h3',feed.title),el('p',feed.author||'Publisher not supplied','muted'));top.append(title);card.append(top,el('p',feed.description||'No description supplied.','description'));const tags=el('div');[feed.language||'Language unknown',...feed.categories.slice(0,2),...(feed.explicit?['Explicit']:[])].forEach(t=>tags.append(el('span',t,'tag')));card.append(tags,el('p',`Latest indexed episode: ${dateLabel(feed.lastPublishTime)}`,'muted'));const actions=el('div',undefined,'actions');actions.append(button('Explore episodes',()=>openShow(feed),'primary'),button(workspace.subscriptions.some(f=>f.id===feed.id)?'Unfollow':'Follow',()=>follow(feed)));if(feed.link)actions.append(link('Publisher ↗',feed.link));card.append(actions);return card;}
function renderFeeds(){const shown=filteredFeeds(feeds,$('language').value),root=$('results');if(!feeds.length)return;root.replaceChildren(...shown.map(feedCard));if(!shown.length)empty(root,'No language matches','Try a different language code or clear the language filter.');$('results-title').textContent=`${shown.length} of ${feeds.length} loaded shows`;}
function renderSubscriptions(){const root=$('subscriptions-list');if(!workspace.subscriptions.length)return empty(root,'Keep the good ones close','Follow a podcast from its search card, or import an OPML subscription file.');root.replaceChildren(...workspace.subscriptions.map(feedCard));}
function resetShow(){
  ++episodeSequence;
  selectedFeed=null;
  episodes=null;
  $('episodes-panel').hidden=true;
  $('episodes').replaceChildren();
  $('episode-coverage').textContent='';
  delete $('episode-coverage').dataset.checked;
  delete $('episode-coverage').dataset.skipped;
}
function beginLookup(){
  resetShow();
  feeds=[];
  $('coverage').textContent='';
  $('results-title').textContent='Looking up podcasts…';
  $('results').replaceChildren();
  $('search-form').querySelector('button').disabled=true;
  return ++searchSequence;
}
function lookupFailed(error){
  $('results-title').textContent='Search unavailable';
  empty($('results'),'Could not load podcasts',error.message);
  status(error.message,true);
}
function noMatches(query){
  const root=$('results');
  empty(root,'No directory matches','Try the show title, presenter, a broader subject or its RSS feed URL.');
  const terms=broaderTerms(query);
  if(terms.length){
    root.firstElementChild.append(el('p','Search one word, then filter a show’s episodes by the other words.'));
    const choices=el('div',undefined,'chips');
    for(const term of terms)choices.append(button(`Search ${term}`,()=>{$('query').value=term;search(term);}));
    root.firstElementChild.append(choices);
  }
  $('results-title').textContent='No matches';
  status('No matches returned by Podcast Index.');
}
function skippedNotice(count){
  return Number(count)>0?` Unusable records skipped: ${count}.`:'';
}
function checkedAt(timestamp){
  return Number.isFinite(Date.parse(timestamp))?`Checked ${new Date(timestamp).toLocaleString()}.`:'Check time unavailable.';
}
async function search(query){
  if([...query].length<2||[...query].length>120)return status('Use a search phrase between 2 and 120 characters.',true);
  const sequence=beginLookup();
  status(`Searching Podcast Index for “${query}”…`);
  try{
    const response=await api('search',{q:query});
    if(sequence!==searchSequence)return;
    const {items,skipped}=directoryRows(response.data);
    feeds=items;
    if(feeds.length){
      renderFeeds();
      status(`Loaded ${feeds.length} directory matches. Select a show to see its episodes.`);
    }else noMatches(query);
    $('coverage').textContent=`${checkedAt(response.fetched_at)} These are the returned matches, not every podcast on this subject.${skippedNotice(skipped)}`;
  }catch(error){if(sequence===searchSequence)lookupFailed(error);}
  finally{if(sequence===searchSequence)$('search-form').querySelector('button').disabled=false;}
}
async function resolveFeed(url){const valid=safeURL(url);if(!valid)throw Error('Enter a public HTTP or HTTPS podcast feed URL.');const response=await api('feed',{url:valid});const raw=response.data.feed||response.data.feeds?.[0];const feed=normalizeFeed(raw||{});if(!feed)throw Error('Podcast Index did not return a matching feed.');return feed;}
async function openShow(feed){
  resetShow();
  const sequence=episodeSequence;
  selectedFeed=feed;
  showTab('explore');
  $('episodes-panel').hidden=false;
  $('show-title').textContent=feed.title;
  $('show-description').textContent=feed.description;
  empty($('episodes'),'Loading episodes','Requesting the latest indexed episodes from Podcast Index.');
  status(`Loading ${feed.title}…`);
  $('episodes-panel').scrollIntoView({behavior:'smooth',block:'start'});
  try{
    const response=await api('episodes',{id:feed.id});
    if(sequence!==episodeSequence)return;
    const {items,skipped}=directoryRows(response.data,feed);
    episodes=items;
    $('episode-coverage').dataset.skipped=skipped;
    $('episode-coverage').dataset.checked=response.fetched_at;
    status(`Loaded ${episodes.length} episodes from ${feed.title}.`);
    renderEpisodes();
  }catch(error){
    if(sequence!==episodeSequence)return;
    empty($('episodes'),'Episodes could not be loaded',error.message);
    status(error.message,true);
  }
}
function enqueue(episode){try{workspace.queue=addQueue(workspace.queue,episode);if(!save())return;renderQueue();updateCounters();renderEpisodes();status(`“${episode.title}” is in your queue.`);}catch(error){status(error.message,true);}}
function episodeRow(episode,queueIndex=null){const row=el('article',undefined,'episode'),body=el('div');body.append(el('h3',episode.title),el('p',`${episode.feedTitle} · ${dateLabel(episode.published)} · ${durationLabel(episode.duration)}`));if(episode.description){const details=el('details');details.append(el('summary','Episode description'),el('p',episode.description));body.append(details);}const progress=workspace.progress[episode.id];if(progress>0)body.append(el('p',`Saved position: ${Math.floor(progress/60)}:${String(Math.floor(progress%60)).padStart(2,'0')}`));const actions=el('div',undefined,'actions');if(episode.audio)actions.append(button('Listen',()=>playEpisode(episode),'primary'));else actions.append(el('span','HTTPS audio unavailable','muted'));if(queueIndex===null){const added=workspace.queue.some(e=>e.id===episode.id);const b=button(added?'Queued':'Add to queue',()=>enqueue(episode));b.disabled=added;actions.append(b);}else{actions.append(button('↑',()=>reorder(queueIndex,-1)),button('↓',()=>reorder(queueIndex,1)),button('Remove',()=>{workspace.queue=workspace.queue.filter(e=>e.id!==episode.id);save();renderQueue();renderEpisodes();updateCounters();}));actions.children[episode.audio?1:1]?.setAttribute('aria-label',`Move ${episode.title} earlier`);actions.children[episode.audio?2:2]?.setAttribute('aria-label',`Move ${episode.title} later`);}if(episode.link)actions.append(link('Episode page ↗',episode.link));row.append(body,actions);return row;}
function reorder(index,offset){workspace.queue=moveQueue(workspace.queue,index,offset);save();renderQueue();}
function renderEpisodes(){
  // A failed or pending request must keep its message even when filters change.
  if(!selectedFeed||!episodes)return;
  const root=$('episodes'),coverage=$('episode-coverage');
  try{
    const shown=filteredEpisodes(episodes,{
      query:$('episode-query').value,min:$('min-minutes').value||0,
      max:$('max-minutes').value||0,unknown:$('include-unknown').checked
    });
    root.replaceChildren(...shown.map(e=>episodeRow(e)));
    if(!episodes.length)empty(root,'No indexed episodes returned','Check the publisher’s episode archive.');
    else if(!shown.length)empty(root,'No episodes match these filters','Clear the duration or keyword filters.');
    coverage.textContent=`${shown.length} of ${episodes.length} loaded episodes. Up to ${config?.episode_limit||100} recent indexed episodes; older episodes may be available from the publisher. ${checkedAt(coverage.dataset.checked)}${skippedNotice(coverage.dataset.skipped)}`;
  }catch(error){
    coverage.textContent='';
    empty(root,'Check your filters',error.message);
    status(error.message,true);
  }
}
function renderQueue(){const root=$('queue-list');if(!workspace.queue.length)return empty(root,'Your next listen starts here','Add episodes from a show. Reorder them, keep notes, and return to your saved position.');root.replaceChildren(...workspace.queue.map((e,i)=>episodeRow(e,i)));}
function playEpisode(episode){currentEpisode=episode;pendingResume=true;trackProgress=true;$('player-panel').hidden=false;$('playing-title').textContent=episode.title;$('playing-show').textContent=episode.feedTitle;$('notes').value=workspace.notes[episode.id]||'';$('audio').src=episode.audio;$('publisher-link').hidden=!episode.link;if(episode.link)$('publisher-link').href=episode.link;$('episode-links').replaceChildren(...episode.links.map(l=>link(`${l.type} ↗`,l.url)));const saved=workspace.progress[episode.id]||0;resumePosition=saved;$('resume').disabled=!saved;$('playback-status').textContent=saved?`Saved position ${Math.floor(saved/60)}:${String(Math.floor(saved%60)).padStart(2,'0')}. The player will resume there when the publisher permits seeking.`:'Playback is supplied directly by the publisher. Availability and seeking depend on that host.';$('player-panel').scrollIntoView({behavior:'smooth',block:'start'});$('audio').play().catch(()=>{$('playback-status').textContent='Press the player’s play button to start. If audio is unavailable, open the publisher’s episode page.';});}
function download(name,body,type){const url=URL.createObjectURL(new Blob([body],{type}));const a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function readFile(file){if(!file)throw Error('Choose a file.');if(file.size>MAX_IMPORT_BYTES)throw Error('Choose a file smaller than 2 MB.');return file.text();}
$('search-form').addEventListener('submit',e=>{e.preventDefault();const q=$('query').value.trim();if(q)search(q);});
$('feed-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const sequence=beginLookup();
  status('Looking up the RSS feed…');
  try{
    const feed=await resolveFeed($('feed-url').value);
    if(sequence!==searchSequence)return;
    feeds=[feed];
    renderFeeds();
    $('coverage').textContent='Podcast Index lookup by RSS feed URL.';
    openShow(feed);
  }catch(error){if(sequence===searchSequence)lookupFailed(error);}
  finally{if(sequence===searchSequence)$('search-form').querySelector('button').disabled=false;}
});
document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>showTab(b.dataset.tab)));$('language').addEventListener('input',renderFeeds);['episode-query','min-minutes','max-minutes','include-unknown'].forEach(id=>$(id).addEventListener('input',renderEpisodes));$('close-show').addEventListener('click',resetShow);
$('audio').addEventListener('loadedmetadata',()=>{if(!currentEpisode)return;try{if(resumePosition>0)$('audio').currentTime=Math.min(resumePosition,Number.isFinite($('audio').duration)?$('audio').duration:resumePosition);}catch{$('playback-status').textContent='This publisher may not support seeking. Try the Resume control once playback starts.';}pendingResume=false;});$('audio').addEventListener('play',()=>{trackProgress=true;});$('audio').addEventListener('timeupdate',()=>{if(currentEpisode&&!pendingResume&&trackProgress&&Number.isFinite($('audio').currentTime)){workspace.progress[currentEpisode.id]=$('audio').currentTime;if(Date.now()-lastSave>5000){save();lastSave=Date.now();}}});$('audio').addEventListener('pause',()=>{if(currentEpisode)save();});$('audio').addEventListener('error',()=>{$('playback-status').textContent='The publisher’s audio could not be played here. Try its episode page; your saved position and notes are retained.';});$('resume').addEventListener('click',()=>{if(!currentEpisode)return;const target=resumePosition;if($('audio').readyState<1){$('playback-status').textContent='Start the player, then resume after its duration loads.';return;}$('audio').currentTime=Math.min(target,Number.isFinite($('audio').duration)?$('audio').duration:target);$('audio').play().catch(()=>{});});$('mark-played').addEventListener('click',()=>{if(!currentEpisode)return;const seconds=Number.isFinite($('audio').duration)?$('audio').duration:currentEpisode.duration;if(!seconds)return status('The episode duration is not known yet.',true);$('audio').pause();trackProgress=false;workspace.progress[currentEpisode.id]=seconds;resumePosition=seconds;if(!save())return;renderQueue();status('Saved the end position for this episode.');});$('notes').addEventListener('input',()=>{if(currentEpisode){workspace.notes[currentEpisode.id]=$('notes').value;save();}});
$('remember').addEventListener('change',()=>{
  const enabled=$('remember').checked;
  const changed=deviceStore.setEnabled(enabled);
  if(enabled&&changed)save();else storageStatus();
  if(changed)status(enabled?'Automatic saving is on.':'Device saving is off and its remembered copy was removed. Your current tab still has the workspace.');
});
function exportWorkspace(){download('podcast-route-workspace.json',serializedWorkspace(workspace),'application/json');}
$('export-json').addEventListener('click',exportWorkspace);
$('export-recovery').addEventListener('click',exportWorkspace);
$('reload-saved').addEventListener('click',()=>{
  if(!confirm('Load the saved device copy and replace this tab’s current work? Export this tab first if you need both.'))return;
  const next=deviceStore.read();
  if(!['invalid','unavailable'].includes(deviceStore.state)){openWorkspace(next);status('Loaded the saved device copy.');}
  storageStatus();
});
$('replace-saved').addEventListener('click',()=>{
  if(!confirm('Replace the saved device copy with this tab’s work? Other tabs will receive this change.'))return;
  deviceStore.save(workspace,{replace:true});storageStatus();
});
$('import-json').addEventListener('change',async e=>{
  try{const next=validateWorkspace(JSON.parse(await readFile(e.target.files[0])));openWorkspace(next);save();status('Opened the workspace. Current queue and subscriptions were replaced.');}
  catch(error){status(error.message,true);}finally{e.target.value='';}
});
$('clear-workspace').addEventListener('click',()=>{
  if(!confirm('Clear this workspace, including saved follows, queue, notes and listening positions?'))return;
  openWorkspace(emptyWorkspace());const cleared=deviceStore.clear();storageStatus();
  status(cleared?'Workspace cleared from this tab and this device.':"This tab was cleared, but the browser did not let us remove the saved device copy.",!cleared);
});
$('export-opml').addEventListener('click',()=>download('podcast-route-subscriptions.opml',exportOPML(workspace.subscriptions),'text/xml'));
window.addEventListener('storage',event=>{
  if(event.key===SAVE_MODE_KEY){deviceStore.enabled=event.newValue!=='tab';if(!deviceStore.enabled)deviceStore.state='tab';storageStatus();return;}
  if(event.key!==STORAGE_KEY&&event.key!==null)return;
  const next=deviceStore.observe(event.key===null?null:event.newValue,workspace);
  if(next){openWorkspace(next,{keepPlayer:event.newValue!==null});status('Workspace updated from another tab on this device.');}
  storageStatus();
});
window.addEventListener('pagehide',()=>{if(serializedWorkspace(workspace)!==deviceStore.snapshot)save();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&serializedWorkspace(workspace)!==deviceStore.snapshot)save();});
$('import-opml').addEventListener('change',async e=>{try{const raw=await readFile(e.target.files[0]);if(/<!DOCTYPE|<!ENTITY/i.test(raw))throw Error('OPML containing document types or entities is not supported.');const doc=new DOMParser().parseFromString(raw,'application/xml');if(doc.querySelector('parsererror')||doc.documentElement.localName!=='opml')throw Error('Choose a valid OPML subscription file.');const urls=[...new Set([...doc.querySelectorAll('outline[xmlUrl]')].map(n=>safeURL(n.getAttribute('xmlUrl'))).filter(Boolean))];if(!urls.length||urls.length>50)throw Error('Import between 1 and 50 public feed URLs at a time.');let added=0,failed=0;for(let i=0;i<urls.length;i++){status(`Resolving feed ${i+1} of ${urls.length}…`);try{const feed=await resolveFeed(urls[i]);if(!workspace.subscriptions.some(f=>f.id===feed.id)&&workspace.subscriptions.length<500){workspace.subscriptions.push(feed);added++;}}catch{failed++;}}if(!save())return;renderSubscriptions();updateCounters();showTab('subscriptions');status(`Imported ${added} subscriptions.${failed?` ${failed} feeds could not be resolved; existing subscriptions were kept.`:''}`,failed>0);}catch(error){status(error.message,true);}finally{e.target.value='';}});
workspace=deviceStore.read();workspaceSnapshot=serializedWorkspace(workspace);storageStatus();renderWorkspace();
try{const response=await fetch('./config.json');if(!response.ok)throw Error('Configuration is unavailable.');config=await response.json();if(!httpsURL(config.api_base)||!Array.isArray(config.topics))throw Error('The public API configuration is invalid.');$('topics').replaceChildren(...config.topics.map(topic=>button(text(topic,100),()=>{$('query').value=topic;search(topic);})));}catch(error){status(error.message,true);}
