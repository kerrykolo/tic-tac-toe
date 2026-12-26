// Release discovery is independent of gameplay. Never replace assets in a running session.
const releaseUpdates={target:null,pending:null,lastCheck:0,restarting:false,prompting:false,deferUntil:0,checkSucceeded:false};
function validUpdateManifest(value){
  return !!value&&typeof value.id==='string'&&/^[a-f0-9]{64}$/.test(value.id)&&value.entry==='Game.'+value.id+'.html';
}
function updateSessionEntry(){return globalThis.releaseEntry||null;}
function updateBlocked(){return !!onlineMatch||!onlineRoom.hidden;}
async function checkReleaseUpdate({force=false}={}){
  if(!/^Game\.[a-f0-9]{64}\.html$/.test(updateSessionEntry()||''))return null;
  if(releaseUpdates.pending)return releaseUpdates.pending;
  if(!force&&Date.now()-releaseUpdates.lastCheck<15000)return releaseUpdates.target;
  releaseUpdates.lastCheck=Date.now();
  releaseUpdates.checkSucceeded=false;
  const task=(async()=>{
    try{
      const response=await fetch(new URL('release.json?check='+Date.now()+'-'+crypto.randomUUID(),document.baseURI),{cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok)return releaseUpdates.target;
      const value=await response.json();
      if(!validUpdateManifest(value))return releaseUpdates.target;
      releaseUpdates.checkSucceeded=true;
      releaseUpdates.target=value.entry===updateSessionEntry()?null:value;
      if(!force)showReleaseUpdate();
      return releaseUpdates.target;
    }catch{return releaseUpdates.target;}
  })();
  releaseUpdates.pending=task;
  try{return await task;}finally{releaseUpdates.pending=null;}
}
async function restartForRelease(navigate=url=>location.replace(url)){
  if(releaseUpdates.restarting||updateBlocked()||uiBusy||restoringMatch||!saveReady)return false;
  releaseUpdates.restarting=true;
  let pausedHere=false,success=false;
  try{
    // A modal input barrier plus the existing execution pause prevents state changes during saving.
    if(matchMap&&!board.hidden&&!isGamePaused()){
      pausedHere=pauseGame();
      if(!pausedHere)return false;
    }
    const target=await checkReleaseUpdate({force:true});
    if(!releaseUpdates.checkSucceeded||!target||updateBlocked())return false;
    const url=new URL(target.entry,document.baseURI);
    url.search=location.search;url.hash=location.hash;
    const response=await fetch(url,{method:'HEAD',cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok||updateBlocked())return false;
    await writeQueue;
    if(matchMap&&!(await persistBattle({force:true})))return false;
    if(suspendedLocalMatch&&!matchMap)return false;
    if(updateBlocked())return false;
    sessionStorage.setItem('tactica.pending-update',JSON.stringify({from:updateSessionEntry(),to:target.entry}));
    navigate(url.href);success=true;return true;
  }catch{return false;}
  finally{
    if(!success){try{sessionStorage.removeItem('tactica.pending-update');}catch(_){}releaseUpdates.restarting=false;if(pausedHere)resumeGame();}
  }
}
// Reuse the existing centred native game dialog, without adding menu controls.
function showReleaseUpdate(){
  if(!releaseUpdates.target||releaseUpdates.prompting||releaseUpdates.restarting||
     Date.now()<releaseUpdates.deferUntil||document.hidden||updateBlocked()||
     !saveReady||restoringMatch||activeFinish||uiBusy||document.querySelector('dialog[open]:not(#season-dialog):not(#pause-menu-dialog)')||
     battle?.pendingRoll||['rolling','revealing'].includes(battle?.phase))return false;
  let pausedHere=false;
  if(matchMap&&!board.hidden&&!isGamePaused()){
    pausedHere=pauseGame();
    if(!pausedHere)return false;
  }
  releaseUpdates.prompting=true;
  const defer=()=>{releaseUpdates.deferUntil=Date.now()+15*60*1000;};
  gameDialog('Update Available',(body,footer,finish)=>{
    appendText(body,'p',matchMap?'A new version is available. Your current battle will be saved before restarting.':'A new version is available. Update to load the latest release.');
    const later=gameButton(footer,'Ask Me Later',()=>finish(false));
    gameButton(footer,'Update Now',()=>finish(true),true);
    return later;
  }).then(async approved=>{
    if(!approved){defer();if(pausedHere)resumeGame();return;}
    const guard=event=>{event.preventDefault();event.stopImmediatePropagation();};
    for(const type of ['click','keydown','pointerdown','submit','cancel'])window.addEventListener(type,guard,true);
    let ok=false;
    try{ok=await restartForRelease();}
    finally{
      if(!ok){
        for(const type of ['click','keydown','pointerdown','submit','cancel'])window.removeEventListener(type,guard,true);
        defer();if(pausedHere)resumeGame();
      }
    }
    if(!ok)notice('Update postponed','The update could not safely restart the game. Your current session remains open.');
  }).catch(error=>{defer();if(pausedHere)resumeGame();console.warn(error);})
    .finally(()=>{releaseUpdates.prompting=false;});
  return true;
}
async function manualReleaseCheck(){
  const button=document.getElementById('check-for-updates'),status=document.getElementById('update-check-status');
  if(button.disabled)return;
  button.disabled=true;status.textContent='Checking…';
  try{
    const target=await checkReleaseUpdate({force:true});
    if(!releaseUpdates.checkSucceeded){status.textContent='Unable to check for updates. Try again.';return;}
    if(!target){status.textContent='You are using the latest version.';return;}
    releaseUpdates.deferUntil=0;
    status.textContent='Update available.';
    showReleaseUpdate();
  }finally{button.disabled=false;}
}
async function showPostUpdateNotes(){
  let pending;
  try{
    const raw=sessionStorage.getItem('tactica.pending-update');
    if(!raw)return;
    sessionStorage.removeItem('tactica.pending-update');
    pending=JSON.parse(raw);
  }catch{return;}
  if(!/^Game\.[a-f0-9]{64}\.html$/.test(pending?.from)||pending.from===pending.to||pending.to!==updateSessionEntry()||updateBlocked())return;
  returnToMainMenu();
  const history=globalThis.releasePatchHistory||[];
  const start=history.findIndex(item=>item.entry===pending.from);
  const end=history.findIndex(item=>item.entry===pending.to);
  const changes=end>=0&&start>=0&&start<end?history.slice(start+1,end+1).flatMap(item=>item.changes||[]):[];
  await gameDialog('Patch Notes',(body,footer,finish)=>{
    appendText(body,'p','Build '+buildNumber);
    if(changes.length){
      const seen=new Set();
      for(const change of changes){if(seen.has(change.number))continue;seen.add(change.number);appendText(body,'p','#'+change.number+' — '+change.title);}
    }else appendText(body,'p','Detailed patch notes are unavailable for this update.');
    return gameButton(footer,'Continue',()=>finish(true),true);
  });
}
function showPatchHistory(){
  const releases=globalThis.recentReleases||[];
  return gameDialog('Patch Notes',(body,footer,finish)=>{
    if(!releases.length)appendText(body,'p','No release history is available for this build.');
    const format=new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'});
    for(const release of releases.slice(0,10)){
      const section=document.createElement('section');
      section.className='patch-release';
      body.append(section);
      appendText(section,'strong',format.format(new Date(release.createdAt)));
      for(const change of release.changes)appendText(section,'p','#'+change.number+' — '+change.title);
      if(!release.changes.length)appendText(section,'p','No notes recorded for this update.');
    }
    return gameButton(footer,'Close',()=>finish(true),true);
  });
}
function initialiseReleaseUpdates(){
  document.getElementById('patch-notes').addEventListener('click',showPatchHistory);
  const button=document.getElementById('check-for-updates');
  button.addEventListener('click',manualReleaseCheck);
  if(!/^Game\.[a-f0-9]{64}\.html$/.test(updateSessionEntry()||''))return;
  const check=async()=>{if(!document.hidden){await checkReleaseUpdate();showReleaseUpdate();}};
  void showPostUpdateNotes().catch(console.warn).finally(check);
  setInterval(check,60000);
  // Retry presentation at a safe point without increasing network traffic.
  setInterval(()=>{if(releaseUpdates.target)showReleaseUpdate();},1000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
  window.addEventListener('online',async()=>{await checkReleaseUpdate({force:true});showReleaseUpdate();});
}
globalThis.checkReleaseUpdate=checkReleaseUpdate;
