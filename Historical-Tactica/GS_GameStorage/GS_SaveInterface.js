// ======================================================
// GS.SaveInterface
// ======================================================
// PURPOSE: Existing game functions grouped by responsibility.
// Shared classic-script state remains authoritative.
// ======================================================

  function updateSaveMenu() {
    resumeMatch.hidden = !(matchMap || suspendedLocalMatch || hasStoredBattle());
    manualMenu.hidden = false;
    manualLoad.disabled = !saveReady;
    manualSave.disabled = !saveReady;
  }

  function appendText(parent,tag,content,cls) {
    const el=document.createElement(tag);el.textContent=content;if(cls)el.className=cls;parent.append(el);return el;
  }

  function gameButton(parent,label,action,primary=false) {
    const b=document.createElement('button');b.type='button';b.textContent=label;if(primary)b.className='primary';b.addEventListener('click',action);parent.append(b);return b;
  }

  function gameDialog(title,render) {
    if(activeFinish || saveUI.open) return Promise.reject(Error('A save dialogue is already open.'));
    return new Promise((resolve,reject)=>{
      const finish=value=>{
        if(activeFinish!==finish)return;
        activeFinish=null;
        if(saveUI.open)saveUI.close();
        resolve(value);
      };
      activeFinish=finish;
      try{
        document.querySelector('#save-dialog-title').textContent=title;
        saveBody.replaceChildren();saveFooter.replaceChildren();
        const focus=render(saveBody,saveFooter,finish);
        saveUI.showModal();(focus||saveFooter.querySelector('button'))?.focus();
      }catch(e){activeFinish=null;if(saveUI.open)saveUI.close();reject(e);}
    });
  }

  function askGame(title,message,action='Continue') {
    return gameDialog(title,(body,footer,finish)=>{
      appendText(body,'p',message);
      const cancel=gameButton(footer,'Cancel',()=>finish(false));
      gameButton(footer,action,()=>finish(true),true);
      return cancel;
    });
  }

  function notice(title,message) {
    notices.push({title,message});flushNotices();
  }

  function flushNotices() {
    if(uiBusy||activeFinish||displaySettingsDialog.open||(!pauseMenuDialog.open&&gameplayDialogs.some(d=>d.open))||!notices.length)return;
    const next=notices.shift();uiBusy=true;
    gameDialog(next.title,(body,footer,finish)=>{
      appendText(body,'p',next.message);
      return gameButton(footer,'OK',()=>finish(true),true);
    }).catch(console.warn).finally(()=>{uiBusy=false;flushNotices();});
  }

  function warnSave(error) {
    console.warn('Historical Tactica save:',error);
    if(error?.code==='SAVE_CONFLICT')storageConflict=true;
    if(!saveWarningShown){
      saveWarningShown=true;
      notice('Save system warning','Progress could not be saved or recovered. Existing saved games have been retained where possible. '+(error?.message||''));
    }
  }

  async function runSaveUI(fn) {
    if(uiBusy||!saveReady)return;
    uiBusy=true;
    try{await fn();}catch(error){console.warn(error);notices.push({title:'Save system warning',message:error?.message||'Unable to complete this action.'});}
    finally{uiBusy=false;flushNotices();}
  }

  function saveDescription(entry) {
    try{
      const m=TacticaSaves.metadata(TacticaSaves.validate(entry.save));
      return m.battlefield+' · Turn '+m.turn+' · '+m.season+' · '+m.factions+' factions · '+m.mode+' · '+new Date(m.savedAt).toLocaleString()+' · Build '+m.build;
    }catch{return 'Damaged or incompatible save — export or delete only.';}
  }

  function nameField(body,value) {
    const label=document.createElement('label');label.textContent='Save name';
    const field=document.createElement('input');field.type='text';field.maxLength=120;field.value=value;label.append(field);body.append(label);return field;
  }

  function listPicker(body,entries,onSelect) {
    const list=document.createElement('div');list.className='save-list';body.append(list);
    if(!entries.length)appendText(list,'p','No saved games yet.');
    const buttons=[];
    entries.forEach((entry,index)=>{
      const button=gameButton(list,'',()=>{
        buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
        onSelect(entry);
      });
      button.className='save-entry';button.setAttribute('aria-pressed',String(index===0));
      appendText(button,'strong',entry.name||entry.save?.data?.name||'Unnamed saved game');
      appendText(button,'small',saveDescription(entry));buttons.push(button);
    });
    return buttons[0];
  }

  function getName(field,error) {
    const name=field.value.trim();
    if(!name){error.textContent='Enter a save name.';field.focus();return null;}
    return name;
  }

  function renameDialog(entry) {
    return gameDialog('Rename saved game',(body,footer,finish)=>{
      const field=nameField(body,entry.name||'Saved game'),error=appendText(body,'p','','save-error');
      gameButton(footer,'Cancel',()=>finish(null));
      const submit=()=>{const name=getName(field,error);if(name)finish(name);};
      gameButton(footer,'Rename',submit,true);
      field.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();submit();}});
      return field;
    });
  }

  async function showManualSave() {
    if(!saveDB)throw Error('Browser save storage is unavailable.');
    if(!matchMap)throw Error('There is no active battle.');
    const entries=await TacticaSaves.list(saveDB);
    const result=await gameDialog('Save Game',(body,footer,finish)=>{
      const field=nameField(body,battlefieldTitle.textContent+' - Turn '+turn);
      const error=appendText(body,'p','','save-error');
      let selected=entries[0]||null;
      appendText(body,'p','Create an independent checkpoint, or select an existing save to overwrite.');
      listPicker(body,entries,e=>{selected=e;field.value=e.name||e.save?.data?.name||'Saved game';});
      gameButton(footer,'Cancel',()=>finish(null));
      const overwrite=gameButton(footer,'Overwrite Selected',()=>{const name=getName(field,error);if(name&&selected)finish({name,entry:selected});});
      overwrite.disabled=!selected;
      const create=()=>{const name=getName(field,error);if(name)finish({name});};
      gameButton(footer,'Create New Save',create,true);
      field.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();create();}});
      return field;
    });
    if(!result)return;
    if(result.entry&&!await askGame('Overwrite saved game?','Replace "'+result.entry.name+'"? This cannot be undone.','Overwrite'))return;
    const save=makeSnapshot();
    const entry={id:result.entry?.id||'manual:'+TacticaSaves.uid(),kind:'manual',token:TacticaSaves.uid(),name:result.name,save};
    await TacticaSaves.putManual(saveDB,entry,result.entry?.token??null);
    notices.push({title:'Game saved',message:'"'+entry.name+'" has been saved.'});
  }

  async function loadLibraryEntry(entry) {
    TacticaSaves.validate(entry.save);
    if((matchMap||autoEntry)&&!await askGame('Load saved game?','Load "'+entry.name+'"? Your current active battle will be replaced and retained as a recovery checkpoint.','Load Game'))return false;
    if(matchMap&&!await persistBattle({force:true}))throw Error('Could not protect current progress. Reload and try again.');
    await writeQueue;
    if(storageConflict)throw Error('Another tab changed the active save. Reload before loading a game.');
    const before=autoEntry, previous=matchMap?makeSnapshot():null,wasBoard=!board.hidden;
    let recovery=null;
    if(before){
      try{
        TacticaSaves.validate(before.save);
        recovery={id:'recovery:previous-active',kind:'recovery',name:'Recovery - '+before.save.data.name,token:TacticaSaves.uid(),save:before.save};
      }catch{}
    }
    restoreSafely(entry.save);
    if(!await persistBattle({force:true,recovery})){
      // Storage did not commit, so return to the previous in-memory match.
      try{if(previous){restoreMatch(previous);if(!wasBoard){suspendMatchForMenu();suspendGameplayDialogsForMenu();board.hidden=true;menu.hidden=false;main.classList.remove('show-board');rememberScreen('menu');}}else safeMenu();}
      catch{safeMenu();}
      throw Error('The saved game was not activated because storage could not be updated.');
    }
    rememberScreen('battle');return true;
  }

  function exportEntry(entry) {
    // Export only the save envelope and its display name, not storage or connection settings.
    const payload=JSON.stringify({name:entry.name,save:entry.save},null,2);
    const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=(entry.name||'historical-tactica').replace(/[^\w.-]+/g,'_').slice(0,100)+'.json';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  async function importEntry(file) {
    if(!file||file.size>32*1024*1024)throw Error('Choose a JSON save file smaller than 32 MB.');
    let parsed;try{parsed=JSON.parse(await file.text());}catch{throw Error('This file does not contain valid JSON.');}
    const save=TacticaSaves.validate(parsed.save||parsed);
    const name=String(parsed.name||save.data.name||'Imported game').trim().slice(0,120)||'Imported game';
    await TacticaSaves.putManual(saveDB,{id:'manual:'+TacticaSaves.uid(),kind:'manual',token:TacticaSaves.uid(),name,save});
    notices.push({title:'Game imported',message:'"'+name+'" is now in your Saved Games Library.'});
  }

  async function showSaveLibrary() {
    if(!saveDB)throw Error('Browser save storage is unavailable.');
    for(;;){
      const entries=await TacticaSaves.list(saveDB);
      const result=await gameDialog('Load Game',(body,footer,finish)=>{
        let selected=entries[0]||null;
        appendText(body,'p',entries.length+' saved game'+(entries.length===1?'':'s')+'. Saved on this browser.');
        let load,rename,remove,download;
        const first=listPicker(body,entries,entry=>{
          selected=entry;let valid=true;try{TacticaSaves.validate(entry.save);}catch{valid=false;}
          load.disabled=!valid;rename.disabled=!valid;remove.disabled=false;download.disabled=false;
        });
        const action=type=>()=>{if(selected)finish({type,entry:selected});};
        const file=document.createElement('input');file.type='file';file.accept='.json,application/json';file.hidden=true;body.append(file);
        file.addEventListener('change',()=>{if(file.files[0])finish({type:'import',file:file.files[0]});});
        gameButton(footer,'Close',()=>finish(null));
        gameButton(footer,'Import',()=>file.click());
        download=gameButton(footer,'Export',action('export'));
        rename=gameButton(footer,'Rename',action('rename'));
        remove=gameButton(footer,'Delete',action('delete'));
        load=gameButton(footer,'Load Game',action('load'),true);
        let valid=Boolean(selected);try{if(selected)TacticaSaves.validate(selected.save);}catch{valid=false;}
        load.disabled=rename.disabled=!valid;download.disabled=remove.disabled=!selected;
        return first;
      });
      if(!result)return;
      const {type,entry}=result;
      const fromPauseMenu=pauseMenuDialog.open;
      try{
        if(type==='load'){if(await loadLibraryEntry(entry))return;}
        else if(type==='rename'){
          const name=await renameDialog(entry);
          if(name)await TacticaSaves.putManual(saveDB,{...entry,name,token:TacticaSaves.uid()},entry.token);
        }else if(type==='delete'){
          if(await askGame('Delete saved game?','Permanently delete "'+entry.name+'"? Your active battle will not be affected.','Delete'))await TacticaSaves.removeManual(saveDB,entry.id,entry.token);
        }else if(type==='export')exportEntry(entry);
        else if(type==='import')await importEntry(result.file);
      }catch(error){
        if(fromPauseMenu&&!pauseMenuDialog.open&&!board.hidden&&matchMap&&!onlineMatch)openPauseMenu(true);
        await gameDialog('Unable to complete action',(body,footer,finish)=>{appendText(body,'p',error.message);return gameButton(footer,'OK',()=>finish(true),true);});
      }
    }
  }

  function cancelSaveDialog(event) {event.preventDefault();activeFinish?.(null);}

  function guardSaveInterfaceInput(event) {
    if(!saveReady&&event.target.closest('main')){event.preventDefault();event.stopImmediatePropagation();}
    else if(uiBusy&&!saveUI.open&&event.target.closest('main')){event.preventDefault();event.stopImmediatePropagation();}
  }
