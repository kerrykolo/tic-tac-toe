/* Historical Tactica – self-contained illustrated opening cinematic. */
(() => {
  'use strict';
  const KEY = 'tactica.skip-intro.v1';
  const FADE = 1500;
  const GROUP_FADE = 800;
  const main = document.querySelector('main');
  const menu = main.querySelector('.menu');
  const skip = document.querySelector('#skip-intro');
  const replay = document.querySelector('#replay-intro');
  const stage = document.querySelector('#opening-cinematic');
  const title = stage.querySelector('.intro-heading');
  const body = stage.querySelector('.intro-copy');
  const caption = stage.querySelector('.intro-caption');
  const layers = [...stage.querySelectorAll('.intro-art')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const musicButton = stage.querySelector('#intro-enable-music');
  const skipButton = stage.querySelector('#intro-skip-now');
  const beginButton = stage.querySelector('#intro-begin');
  let launch = null;
  const MUSIC_LEVEL = 0.65;
  let music = null;
  function updateMusicButton(state) {
    if(music !== state) return;
    musicButton.hidden = !!launch || state.ending || state.failed || (!state.audio.paused && (!state.context || state.context.state === 'running'));
  }
  function tryMusic() {
    const state = music;
    if(!state || state.ending || state.failed) return Promise.resolve(false);
    // Call both APIs directly in the gesture handler, before any await.
    let resume = Promise.resolve(), play = Promise.resolve();
    try {
      if(state.context && state.context.state !== 'running') resume = Promise.resolve(state.context.resume());
      play = Promise.resolve(state.audio.play());
    } catch(error) { play = Promise.reject(error); }
    return Promise.allSettled([resume,play]).then(() => {
      updateMusicButton(state);
      return music === state && !state.failed && !state.audio.paused && (!state.context || state.context.state === 'running');
    });
  }
  function startMusic() {
    const audio = new Audio(globalThis.resolveAssetPath?.('Media/Music/Intro.mp3') ?? 'Media/Music/Intro.mp3');
    audio.preload = 'auto';
    audio.loop = true;
    const state = music = {audio,context:null,gain:null,ending:false,failed:false,fade:null,timer:null};
    // A Web Audio gain node allows fading on mobile browsers that ignore
    // HTMLMediaElement.volume. Fall back to the element volume where necessary.
    const Context = window.AudioContext || window.webkitAudioContext;
    if(Context) {
      let context;
      try {
        context = new Context();
        const gain = context.createGain();
        gain.gain.value = MUSIC_LEVEL;
        const source = context.createMediaElementSource(audio);
        source.connect(gain);
        gain.connect(context.destination);
        state.context = context;
        state.gain = gain;
        context.onstatechange = () => updateMusicButton(state);
      } catch {
        if(context) void context.close().catch(()=>{});
      }
    }
    if(!state.gain) try { audio.volume = MUSIC_LEVEL; } catch {}
    audio.addEventListener('playing',()=>updateMusicButton(state));
    audio.addEventListener('error',()=>{state.failed=true;updateMusicButton(state);});
    musicButton.hidden = true;
  }
  function musicLevel(state) {
    if(!state.fade) return MUSIC_LEVEL;
    const elapsed = performance.now() - state.fade.start;
    return state.fade.from * Math.max(0,1-elapsed/state.fade.duration);
  }
  function fadeMusic(ms) {
    const state = music;
    if(!state) return false;
    state.ending = true;
    musicButton.hidden = true;
    const audible = !state.audio.paused && (!state.context || state.context.state === 'running');
    const from = musicLevel(state);
    if(state.timer !== null) { clearInterval(state.timer); state.timer = null; }
    state.fade = {start:performance.now(),from,duration:Math.max(1,ms)};
    if(state.gain) {
      const t = state.context.currentTime;
      state.gain.gain.cancelScheduledValues(t);
      state.gain.gain.setValueAtTime(from,t);
      state.gain.gain.linearRampToValueAtTime(0,t+ms/1000);
    } else {
      state.timer = setInterval(()=>{
        try { state.audio.volume = musicLevel(state); } catch {}
        if(musicLevel(state) <= 0) {clearInterval(state.timer);state.timer=null;}
      },40);
    }
    return audible && from > 0.001;
  }
  function stopMusic() {
    const state = music;
    music = null;
    musicButton.hidden = true;
    if(!state) return;
    if(state.timer !== null) clearInterval(state.timer);
    state.audio.pause();
    state.audio.removeAttribute('src');
    state.audio.load();
    if(state.context) {state.context.onstatechange=null;void state.context.close().catch(()=>{});}
  }
  musicButton.addEventListener('click',event=>{event.stopPropagation();tryMusic();});
  let preference = false;
  try { preference = localStorage.getItem(KEY) === 'true'; } catch {}
  skip.checked = preference;
  skip.addEventListener('change', () => {
    preference = skip.checked;
    try { localStorage.setItem(KEY, String(preference)); } catch {}
  });

  // Each cue has its own reading hold, separate from its fade duration.
  // clear starts a new text group; dark dims the artwork during a dramatic beat.
  const cue = (text, hold, options = {}) => ({text, hold, ...options});
  const chapters = [
    {art:"title",heading:"",blackout:true,cues:[
      cue("TAKTIKA STUDIO PRESENTS",5000,{"target":"heading"}),
      cue("HISTORICAL TACTICA",8000,{"emphasis":true,"titleFade":true,"afterStudio":true})
    ]},
    {art:"command",heading:"The Nature of War",blackout:true,cues:[
      cue("Throughout history, great commanders have sought to stack the odds in their favour through superior tactics, careful preparation and decisive leadership...",3000),
      cue("Yet even the most meticulously planned campaign can unravel through circumstances beyond their control.",3000),
      cue("Historical Tactica embraces this uncertainty through the six-sided die (D6), embodying the ever-changing fortunes of war.",3000),
      cue("Man proposes...",3000,{"closing":true,"dramatic":true,"emphasis":true}),
      cue("God disposes.",3000,{"dramatic":true,"emphasis":true,"gold":true})
    ]},
    {art:"spring",heading:"Spring – Fortune Favours the Bold",cues:[
      cue("Your campaign unfolds across three seasons, each bringing its own opportunities, perils and trials of leadership.",3000),
      cue("Will Spring bring a bountiful harvest to sustain your armies, or barren fields upon which your ambitions wither?",3000),
      cue("Will your reserves be plentiful enough to fuel your ambitions, or must you scrape the bottom of the barrel to keep your campaign alive?",3000),
      cue("A generous season may pave the way for glorious conquest...",3000,{"closing":true}),
      cue("...whilst an ill-fated one may humble even the most ambitious commander.",3000,{"dramatic":true,"emphasis":true})
    ]},
    {art:"summer",heading:"Summer – The Theatre of War",blackout:true,cues:[
      cue("The time for deliberation has passed.",3000,{"emphasis":true}),
      cue("Will you seize the opportunities of the season to manoeuvre your armies and claim new lands, or commit your strength to a decisive battle?",3000),
      cue("Will your sword strike true upon the battlefield, or will the tides of fate turn against you?",3000),
      cue("And remember...",3000,{"closing":true,"dramatic":true}),
      cue("That even the mightiest army...",3000,{"dramatic":true}),
      cue("Standing upon the most advantageous ground...",3000,{"dramatic":true}),
      cue("May fall...",3000,{"dramatic":true}),
      cue("",600),
      cue("...should Lady Fortune turn her gaze elsewhere.",3000,{"dramatic":true,"emphasis":true,"gold":true})
    ]},
    {art:"winter",heading:"Winter – The Price of Tomorrow",blackout:true,cues:[
      cue("As the dust of battle settles, the time has come to reap what you have sown.",3000),
      cue("Will your banners fly above prosperous towns and conquered lands, or will your rival reap the spoils of war?",3000),
      cue("Will you lay aside your sword and replenish your provisions, or sacrifice the comforts of tomorrow in pursuit of glory today?",3000),
      cue("For the wise commander prepares for the coming storm...",3000,{"closing":true}),
      cue("...lest the misfortunes of tomorrow undo the triumphs of today.",3000,{"dramatic":true,"emphasis":true,"gold":true})
    ]},
    {art:"victory",heading:"Victory – The Triumph of Command",blackout:true,cues:[
      cue("Will you build your dominion one town at a time?",3000),
      cue("Will you break the might of your adversary upon the field of battle?",3000,{"clear":true}),
      cue("Or will you carry the flames of war into the very heart of their homeland?",3000,{"clear":true}),
      cue("For there are many roads to triumph...",3000,{"clear":true}),
      cue("...but only one commander shall wear the laurels of victory.",3000,{"dramatic":true,"emphasis":true,"gold":true}),
      cue("A great commander must know...",3000,{"closing":true,"dramatic":true}),
      cue("When to exercise restraint.",3000,{"dramatic":true,"emphasis":true}),
      cue("When to press an advantage.",3000,{"dramatic":true,"emphasis":true}),
      cue("",600),
      cue("And when to stake everything upon the fortunes of war.",3000,{"dramatic":true,"emphasis":true,"gold":true})
    ]},
    {art:"quote",heading:"",cues:[
      cue("",4000),
      cue("Alea iacta est.",3000,{"dramatic":true,"emphasis":true,"gold":true}),
      cue("The die is cast.",3000,{"dramatic":true}),
      cue("Julius Caesar, 49 BC",3000,{"target":"caption","dramatic":true})
    ]}
  ];
  // Closing quotes are independent playback scenes, including their own
  // reveal/advance state. Keep chapter art only on the narrative scenes.
  const scenes = chapters.flatMap(chapter => {
    const split = chapter.cues.findIndex(item=>item.closing);
    if(split < 0) return [chapter];
    const closingCues = chapter.cues.slice(split).map(({closing,clear,dark,...item})=>item);
    return [
      {...chapter,blackout:true,cues:chapter.cues.slice(0,split)},
      {art:'closing',heading:'',blackout:true,closing:true,cues:closingCues}
    ];
  });
  // Original, local vector illustrations; no external image requests or licences.
  const palettes = {
    title:['#151319','#9c5145','#edb67a','#302d36','#14151b'],
    command:['#222b38','#a27b66','#e9be8d','#49434b','#21262d'],
    dice:['#20191a','#704b32','#e1ad71','#342622','#181518'],
    spring:['#374d55','#a2a879','#f1d6a0','#56674b','#273c30'],
    summer:['#402c36','#bb6a43','#efbb79','#66423c','#29262a'],
    winter:['#253649','#8295a6','#c9d9e1','#596b7b','#25323e'],
    victory:['#332933','#bd8851','#f8d69a','#68503f','#252328'],
    quote:['#15171d','#524039','#bd955f','#383037','#14151a']
  };
  const soldier = (x,y,s=1,dir=1) => '<g transform="translate('+x+' '+y+') scale('+s*dir+' '+s+')" fill="#171a20" stroke="#171a20" stroke-linecap="round"><circle cy="-73" r="13"/><path d="M-13 -71 Q-17 -92 3 -88 L21 -77 L16 -68Z"/><path d="M-17 -57 L17 -57 26 -16 -24 -16Z"/><path d="M-12 -17 L-19 17 M12 -17 L19 17" stroke-width="10"/><ellipse cx="-21" cy="-31" rx="20" ry="26" fill="#775441" stroke-width="4"/><path d="M17 -45 L39 -45 M39 -111 V19" stroke-width="4"/></g>';
  const army = (x,y,n,dir=1) => Array.from({length:n},(_,i)=>soldier(x+i*48*dir,y+(i%3)*8,.72+(i%3)*.08,dir)).join('');
  const standard = (x,y,s=1) => '<g transform="translate('+x+' '+y+') scale('+s+')" stroke="#211f22" stroke-width="6"><path d="M0 0V-225" fill="none"/><path d="M-8 -213H75L63 -151H-8Z" fill="#9e4b37"/><circle cy="-226" r="10" fill="#bd925d"/></g>';
  const tent = (x,y,s=1) => '<g transform="translate('+x+' '+y+') scale('+s+')" stroke="#29333e" stroke-width="4"><path d="M-105 0L0 -100 105 0Z" fill="#9d9c91"/><path d="M0 -100V0H105Z" fill="#686f76"/><path d="M-22 0L0 -45 22 0Z" fill="#252d34"/></g>';
  function art(name) {
    const [sky,haze,sun,hill,ground] = palettes[name];
    let detail = '';
    if(name==='command') detail = standard(1100,770,1.6)+soldier(1150,790,2.4,-1)+army(830,680,9,-1);
    if(name==='spring') detail = Array.from({length:15},(_,i)=>'<path d="M'+(i*120-200)+' 900 Q800 700 '+(510+i*40)+' 600" fill="none" stroke="#a3a66a" stroke-opacity=".38" stroke-width="5"/>').join('')+army(1050,680,5,-1)+standard(1060,680,.65);
    if(name==='summer') detail = army(80,760,13)+army(1510,760,13,-1)+standard(180,770,1.1)+standard(1420,770,1.1);
    if(name==='winter') detail = tent(280,780,1.5)+tent(520,730,.9)+tent(1280,780,1.4)+'<path d="M820 775q-40 -45 0 -93q-8 42 20 60q30 21 0 40Z" fill="#df985b"/>'+Array.from({length:55},(_,i)=>'<circle cx="'+((i*137)%1600)+'" cy="'+((i*83)%900)+'" r="'+(1+i%3)+'" fill="#eef5f8" opacity=".35"/>').join('');
    if(name==='victory') detail = army(480,765,13)+standard(410,780,1.4)+standard(820,780,1.65)+standard(1210,780,1.3);
    if(name==='title') detail = standard(1240,800,1.6)+army(930,770,8);
    if(name==='dice') detail = '<g transform="translate(1150 680) rotate(-15)" stroke="#3b2d24" stroke-width="6"><rect x="-105" y="-105" width="210" height="210" rx="24" fill="#c7a77e"/><g fill="#45352a" stroke="none"><circle cx="-56" cy="-56" r="13"/><circle cx="56" cy="-56" r="13"/><circle r="13"/><circle cx="-56" cy="56" r="13"/><circle cx="56" cy="56" r="13"/></g></g><g transform="translate(1390 755) rotate(12)"><rect x="-72" y="-72" width="144" height="144" rx="18" fill="#b99a71"/><g fill="#49382d"><circle cx="-35" cy="-35" r="10"/><circle cx="35" cy="35" r="10"/></g></g>';
    if(name==='quote') detail = '<path d="M1350 900V260H1440V900M1325 260H1465V235H1325Z M180 900V260H270V900M155 260H295V235H155Z" fill="#756754" opacity=".35"/>';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="'+sky+'"/><stop offset="1" stop-color="'+haze+'"/></linearGradient><radialGradient id="v"><stop offset=".4" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".65"/></radialGradient></defs><rect width="1600" height="900" fill="url(#sky)"/><circle cx="1160" cy="315" r="190" fill="'+sun+'" opacity=".72"/><path d="M0 590L210 430 390 505 605 370 790 495 1010 385 1240 525 1420 435 1600 510V900H0Z" fill="'+hill+'"/><path d="M0 690Q240 570 520 665T1050 610T1600 630V900H0Z" fill="'+ground+'"/>'+detail+'<rect width="1600" height="900" fill="url(#v)"/></svg>';
  }
  // Separate image documents keep SVG gradient IDs isolated between layers.
  const images = scenes.map(scene => scene.closing ? 'none' : 'url("data:image/svg+xml,'+encodeURIComponent(art(scene.art))+'")');
  let active = null;
  let current = null;
  let skipRequested = false;
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
  // All reading waits can be interrupted without leaving stale timeouts.
  function readingWait(state, ms, transition = false) {
    if(skipRequested || (!transition && state.mode !== 'playing' && state.mode !== 'revealed')) return Promise.resolve();
    return new Promise(resolve => {
      const finish = () => {
        clearTimeout(timer);
        if(state.wake === finish) state.wake = null;
        resolve();
      };
      const timer = setTimeout(finish,ms);
      state.wake = finish;
    });
  }
  function resetCopy(scene) {
    title.removeAttribute('aria-label');
    caption.removeAttribute('aria-label');
    title.textContent = '';
    stage.classList.remove('intro-title-centred','intro-title-anchored');
    body.replaceChildren();
    body.style.removeProperty('--closing-lines');
    caption.textContent = '';
    title.classList.remove('intro-cue','intro-emphasis','intro-studio-out','intro-sentence-out');
    title.style.removeProperty('--sentence-fade');
    caption.classList.remove('intro-cue','intro-emphasis','intro-gold','intro-sentence-out');
    caption.style.removeProperty('--sentence-fade');
  }
  function showCue(item, immediate = false) {
    if(!item.text) return 0;
    let el;
    if(item.target === 'heading') el = title;
    else if(item.target === 'caption') el = caption;
    else {
      el = document.createElement('p');
      body.append(el);
    }
    if(item.emphasis) el.classList.add('intro-emphasis');
    if(item.gold || (stage.classList.contains('intro-closing') && item === current?.scene.cues.filter(c=>c.text).at(-1))) el.classList.add('intro-gold');
    if(item.titleFade && !immediate && !reduced.matches) el.classList.add('intro-title-fade');
    el.replaceChildren();
    el.removeAttribute('aria-label');
    if(immediate || reduced.matches) { el.textContent = item.text; return 0; }
    const delay = item.dramatic ? 75 : 50;
    const fade = item.dramatic ? 800 : 500;
    let index = 0;
    const visual = document.createElement('span');
    visual.setAttribute('aria-hidden','true');
    el.setAttribute('aria-label',item.text);
    for(const part of item.text.split(/(\s+)/u)) {
      if(!part) continue;
      if(/^\s+$/u.test(part)) {visual.append(document.createTextNode(part));index+=Array.from(part).length;continue;}
      const word = document.createElement('span');
      word.className = 'intro-word';
      for(const char of Array.from(part)) {
        const letter = document.createElement('span');
        letter.className = 'intro-letter';
        letter.textContent = char;
        letter.style.animationDelay = (index++ * delay)+'ms';
        letter.style.animationDuration = fade+'ms';
        word.append(letter);
      }
      visual.append(word);
    }
    el.append(visual);
    return Math.max(item.titleFade?2500:0,Math.max(0,index-1)*delay+fade);
  }
  function setClosingLayout(scene) {
    stage.classList.toggle('intro-closing',!!scene.closing);
    stage.classList.toggle('intro-black',!!scene.closing);
    if(scene.closing) body.style.setProperty('--closing-lines',String(scene.cues.filter(c=>c.text).length));
  }
  function revealCue(state) {
    if(!state.item || state.phase !== 'reveal') return;
    // Finish only the current cue, never append other sentences.
    const el = state.item.target === 'heading' ? title : state.item.target === 'caption' ? caption : body.lastElementChild;
    if(!el) return;
    el.classList.remove('intro-title-fade');
    el.textContent = state.item.text;
    el.removeAttribute('aria-label');
    state.phase = 'hold';
    if(state.wake) state.wake();
  }
  function advance() {
    const state = current;
    if(skipRequested || !state || state.mode !== 'playing') return;
    if(state.phase === 'reveal') revealCue(state);
    else if(state.phase === 'hold' || state.phase === 'pause') {
      if(state.wake) state.wake();
    }
    // Do not interrupt fades: the next cue must never overlap.
  }
  async function playSentence(state,item,fadeDuration=FADE) {
    if(state.mode !== 'playing' || skipRequested) return;
    state.item = item;
    if(!item.text) {
      state.phase = 'pause';
      await readingWait(state,item.hold);
      return;
    }
    state.phase = 'reveal';
    const reveal = showCue(item);
    await readingWait(state,reveal);
    if(state.mode !== 'playing' || skipRequested) return;
    state.phase = 'hold';
    if(state.scene.art==='quote' && item.target==='caption') fadeMusic(item.hold);
    await readingWait(state,item.hold);
    if(state.mode !== 'playing' || skipRequested) return;
    state.phase = 'fade';
    const el = item.target === 'heading' ? title : item.target === 'caption' ? caption : body.lastElementChild;
    if(el) {
      el.classList.remove('intro-title-fade');
      el.style.setProperty('--sentence-fade',fadeDuration+'ms');
      el.classList.add('intro-sentence-out');
      await readingWait(state,reduced.matches?0:fadeDuration);
      el.replaceChildren();
      el.removeAttribute('aria-label');
      el.classList.remove('intro-sentence-out');
      el.style.removeProperty('--sentence-fade');
      if(el !== title && el !== caption) el.remove();
    }
    state.item = null;
  }
  skipButton.addEventListener('click',event=>{
    event.stopPropagation();
    if(!current || skipRequested || skipButton.disabled) return;
    skipRequested = true;
    skipButton.disabled = true;
    current.mode = 'advance';
    if(current.wake) current.wake();
  });
  function waitForLaunch() {
    const state = current = {mode:'launch',wake:null};
    stage.classList.add('intro-launch');
    beginButton.textContent = 'CLICK OR TAP TO BEGIN';
    return new Promise(resolve => {
      let timer = null, attempt = 0, settled = false;
      const finish = () => {
        if(settled) return;
        settled = true;
        clearTimeout(timer);
        state.wake = null;
        launch = null;
        stage.classList.remove('intro-launch');
        if(music) updateMusicButton(music);
        // The launch button is hidden now; keep keyboard control on the stage.
        stage.focus({preventScroll:true});
        resolve();
      };
      state.wake = finish;
      function begin(gesture) {
        if(settled || skipRequested) return;
        const token = ++attempt;
        clearTimeout(timer);
        if(gesture) beginButton.textContent = 'STARTING...';
        const complete = ok => {
          if(settled || token !== attempt || skipRequested) return;
          clearTimeout(timer);
          if(ok || gesture || !music || music.failed) {finish();return;}
          // A blocked or suspended autoplay attempt must not run silently
          // behind the title card. Start at the beginning on the next gesture.
          ++attempt;
          music.audio.pause();
          try { music.audio.currentTime = 0; } catch {}
          beginButton.textContent = 'CLICK OR TAP TO BEGIN';
        };
        // If the audio file cannot load, the intro must still be playable.
        timer = setTimeout(()=>complete(false),gesture?5000:1000);
        tryMusic().then(complete).catch(()=>complete(false));
      }
      launch = {begin};
      // Bypass the launch card if the browser already grants audible autoplay.
      begin(false);
    });
  }
  beginButton.addEventListener('click',event=>{
    event.stopPropagation();
    if(launch && !skipRequested) launch.begin(true);
  });
  stage.addEventListener('click',()=>{
    if(skipRequested) return;
    if(launch) {launch.begin(true);return;}
    tryMusic();advance();
  });
  stage.addEventListener('keydown',event => {
    if(event.target === musicButton || event.target === skipButton || event.target === beginButton || skipRequested) return;
    if(event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if(event.repeat) return;
      if(launch) {launch.begin(true);return;}
      tryMusic();
      advance();
    }
  });
  async function run() {
    const previousFocus = document.activeElement;
    const previousInert = main.inert;
    main.inert = true;
    skipRequested = false;
    skipButton.disabled = false;
    stage.hidden = false;
    stage.focus({preventScroll:true});
    document.documentElement.classList.add('intro-active');
    try {
      try { startMusic(); } catch(error) { stopMusic(); console.warn('Intro music unavailable:',error); }
      await waitForLaunch();
      let artIndex = 0;
      for(let i=0;i<scenes.length && !skipRequested;i++) {
        const scene = scenes[i];
        const state = current = {scene,mode:'transition',wake:null};
        const next = layers[i%2], old = layers[(i+1)%2];
        next.style.backgroundImage = images[i];
        next.classList.remove('intro-visible');
        if(!scene.closing) next.classList.toggle('intro-zoom-out',artIndex++%2===1);
        void next.offsetWidth;
        if(!scene.closing) next.classList.add('intro-visible');
        old.classList.remove('intro-visible');
        stage.dataset.scene = scene.art;
        stage.classList.remove('intro-all','intro-dim','intro-black','intro-between','intro-scene-out','intro-closing');
        resetCopy(scene);
        setClosingLayout(scene);
        stage.scrollTop = 0;
        if(i>0) await readingWait(state,reduced.matches?0:FADE,true);
        if(skipRequested) break;
        state.mode = 'playing';
        if(scene.heading) {
          stage.classList.add('intro-title-centred');
          await playSentence(state,{text:scene.heading,target:'heading',hold:5000},2000);
          stage.classList.remove('intro-title-centred');
          if(state.mode === 'playing' && !skipRequested) {
            state.phase = 'pause';
            await readingWait(state,1000);
          }
        }
        for(const item of scene.cues) {
          if(state.mode !== 'playing' || skipRequested) break;
          if(item.afterStudio) {
            state.phase = 'pause';
            await readingWait(state,1000);
          }
          if(item.dark) stage.classList.add('intro-dim');
          await playSentence(state,item,scene.art==='title'?2000:FADE);
        }
        if(skipRequested) break;
        state.mode = 'transition';
        if(i<scenes.length-1) {
          stage.classList.add('intro-scene-out');
          if(scene.blackout) stage.classList.add('intro-black');
          await readingWait(state,reduced.matches?0:scene.art==='title'?2000:FADE,true);
        }
      }
      skipButton.disabled = true;
      stage.classList.add('intro-ending');
      const musicFading = music?.ending ? false : fadeMusic(FADE);
      await wait(musicFading ? FADE : reduced.matches?0:FADE);
    } finally {
      // Restore input before optional audio or display cleanup can fail.
      main.inert = previousInert;
      stage.hidden = true;
      document.documentElement.classList.remove('intro-active');
      stopMusic();
      current = null;
      skipButton.disabled = false;
      stage.classList.remove('intro-ending','intro-between','intro-all','intro-dim','intro-black','intro-launch','intro-scene-out','intro-title-centred','intro-title-anchored','intro-closing');
      resetCopy({heading:''});
      launch = null;
      layers.forEach(layer=>layer.classList.remove('intro-visible'));
      if(previousFocus instanceof HTMLElement && previousFocus!==document.body && !previousFocus.closest('[hidden]')) previousFocus.focus({preventScroll:true});
      else if(!menu.hidden) document.querySelector('#open-law')?.focus({preventScroll:true});
    }
  }
  function play() {
    if(active) return active;
    active = run().catch(error=>console.error('Opening cinematic:',error)).finally(()=>{active=null;});
    return active;
  }
  replay.addEventListener('click',()=>{if(!menu.hidden) void play();});
  // The engine requests autoplay only while still on the opening screen.
  window.TacticaIntro = {play, start: () => preference ? Promise.resolve() : play()};
})();
