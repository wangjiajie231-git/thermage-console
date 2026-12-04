(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const all = selector => Array.from(document.querySelectorAll(selector));
  const runButton = byId('run');
  const watch = window.WristLink;
  const devicePush = window.DevicePush;
  const browserProbe = window.ProbeWeb;
  const phaseNames = {off:'系统待机', boot:'系统自检中', ready:'系统已就绪', running:'治疗进行中', paused:'系统已暂停', done:'本次治疗完成', lock:'锁屏治疗进行中'};
  const goal = 60;
  let sessionGoal = goal;
  const cadence = 1800;
  let phase = 'off', mode = 'auto', depth = 'D3', intensity = 4.5, cooling = 3, vibration = 2;
  let shots = 0, elapsed = 0, resumedAt = 0, nextShot = 0, lastManual = -Infinity;
  let bootTimer, toastTimer, lockPlan = null, busyLock = false, relayError = false;
  let audioOn = false, audio;
  try { audioOn = localStorage.getItem('phase.sound') === '1'; } catch {}
  const pad = (value, width=2) => String(value).padStart(width,'0');
  const icon = (button, name) => button.querySelector('use').setAttribute('href','#i-'+name);
  const span = button => button.querySelector('span');
  const isSession = () => phase === 'running' || phase === 'paused';
  const siteLink = () => location.origin + location.pathname;
  const localVersion = location.protocol!=='https:' || ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const receiverUrl = topic => 'https://ntfy.sh/'+topic;
  const localSetup = '在配表手机打开接收网页，订阅配对码，在设置中开启后台通知。iPhone 需 iOS 16.4+：在 Safari 添加到主屏幕，从图标打开并允许通知。测试时锁定手机。';
  const validTopic = value => /^forma-[a-f0-9]{32}$/.test(value);
  const iosHint = 'iPhone 需 iOS 16.4 或更新版本。在 Safari 点「分享 → 添加到主屏幕」，再从图标打开并允许通知。Apple Watch 测试时请锁定 iPhone，佩戴并解锁手表。';
  function receiverFeedback(text,error=false){
    const box=byId('receiveFeedback');box.hidden=!text;box.textContent=text;box.classList.toggle('error',error);
  }
  function pushControls(){
    const s=devicePush?.status();
    const ios=/iPad|iPhone|iPod/i.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);
    const hint=ios ? iosHint : '在配表手机上允许网页通知，并打开手表的通知镜像与触感。点击测试后约 20 秒送达。';
    byId('pushHint').textContent=hint;byId('receiveHint').textContent=hint;
    if(!s?.supported && !ios){
      byId('pushHint').textContent=location.protocol==='file:'?'网页通知需从 HTTPS 网址打开。':'此浏览器不支持网页推送。可在系统浏览器打开，或用另一台支持震动的设备接收。';
    }
    byId('pushEnable').textContent=s?.enabled?'关闭本页接收':'开启本网页通知';
    byId('pushEnable').hidden=localVersion;
    byId('webProbeLink').hidden=!localVersion;
    if(localVersion){
      byId('webProbeLink').href=receiverUrl(watch.topic());
      byId('pushHint').textContent=localSetup;
      byId('receivePush').textContent='打开此配对码的接收网页';
      byId('receiveHint').textContent=localSetup;
    }
    byId('directProbe').hidden=!browserProbe?.supported();byId('directHint').hidden=!browserProbe?.supported();
  }
  function receiverTopic(){
    const input=byId('receiveTopic');
    const text=input.value.trim();if(!validTopic(text))throw new Error('请粘贴操作台显示的完整配对码。');
    return text;
  }
  async function configurePush(receiver){
    const button=byId(receiver?'receivePush':'pushEnable'), report=receiver?receiverFeedback:feedback;
    button.disabled=true;
    try{
      if(!devicePush)throw new Error('请从公开 HTTPS 网址打开，再启用网页通知。');
      if(!receiver && devicePush.status().enabled){
        await devicePush.disable();report('本页已停止接收通知。');return;
      }
      const channel=receiver?receiverTopic():watch.topic();
      const promise=devicePush.enable(channel);
      report('正在设置网页通知…');await promise;
      if(!receiver){watch.setEnabled(true);if(phase==='running'&&mode==='auto')watch.start();}
      report('网页通知已开启。请从操作台发一次测试，锁屏后留意手表。');
    }catch(e){report(e.message||'网页通知未能开启。',true);}
    finally{button.disabled=false;pushControls();watchUI();}
  }
  function clock(ms) {
    const s = Math.floor(Math.max(0, ms) / 1000);
    return pad(Math.floor(s / 60)) + ':' + pad(s % 60);
  }
  function currentElapsed() { return elapsed + (phase === 'running' ? performance.now() - resumedAt : 0); }
  function toast(message) {
    const node = byId('toast'); node.textContent = message; node.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { node.hidden = true; }, 2700);
  }
  function feedback(message, error=false) {
    const node = byId('watchFeedback');
    node.hidden = !message; node.textContent = message; node.classList.toggle('error', error);
  }
  function tone(freq, duration=.09) {
    if (!audioOn) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audio ||= new Ctx();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const oscillator = audio.createOscillator(), gain = audio.createGain(), t = audio.currentTime;
      oscillator.type = 'sine'; oscillator.frequency.setValueAtTime(freq,t);
      oscillator.frequency.exponentialRampToValueAtTime(freq*.86,t+duration);
      gain.gain.setValueAtTime(.0001,t); gain.gain.exponentialRampToValueAtTime(.047,t+.008);
      gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
      oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(t); oscillator.stop(t+duration+.01);
    } catch {}
  }
  function syncSound() {
    const button = byId('sound'); icon(button,audioOn?'sound':'mute');
    const label = audioOn ? '关闭操作音' : '开启操作音';
    button.title = label; button.setAttribute('aria-label',label); button.setAttribute('aria-pressed',String(audioOn));
  }
  function openDialog(dialog) { if (!dialog.open) dialog.showModal(); }
  function renderNumbers() {
    const count = String(shots), time = clock(currentElapsed());
    if (byId('shotCount').textContent !== count) byId('shotCount').textContent = count;
    if (byId('timer').textContent !== time) byId('timer').textContent = time;
    const width = Math.min(shots / sessionGoal, 1) * 100 + '%';
    if (byId('progressFill').style.width !== width) byId('progressFill').style.width = width;
  }
  function watchUI() {
    const enabled = watch.isEnabled(), locked = phase === 'lock';
    const watchText = relayError ? '提醒发送异常' : locked ? '锁屏节拍中' : enabled ? '提醒已启用' : '设置震动提醒';
    byId('watchOpen').title = '探头设置 · ' + watchText;
    byId('watchLight').dataset.state = relayError ? 'error' : enabled ? 'on' : 'off';
    byId('watchEnabled').checked = enabled; byId('watchEnabled').disabled = locked || busyLock;
    byId('watchOptions').hidden = !enabled && !locked;
    const lockButton = byId('lockRun');
    lockButton.textContent = busyLock ? '正在联系提醒服务…' : locked ? '结束锁屏治疗' : '开始 70 秒锁屏治疗';
    lockButton.disabled = busyLock || isSession() || phase === 'boot';
    byId('testWatch').disabled = busyLock || locked;
  }
  function render() {
    const locked = phase === 'lock' || busyLock;
    byId('sysText').textContent = phaseNames[phase]; document.body.dataset.phase = phase;
    byId('level').textContent = intensity.toFixed(1);
    document.querySelector('.energy-fill').style.width = ((intensity / 8)*100)+'%';
    byId('up').disabled = intensity>=8 || locked || phase==='boot';
    byId('down').disabled = intensity<=1 || locked || phase==='boot';
    byId('modeToggle').disabled = isSession() || locked || phase==='boot';
    byId('modeName').textContent = mode==='auto'?'自动模式':'单发模式';
    byId('modeCode').textContent = mode==='auto'?'AUTO':'MAN';
    byId('modeToggle').setAttribute('aria-label','切换模式，当前'+byId('modeName').textContent);
    all('[data-depth]').forEach(el => { el.disabled = locked; el.setAttribute('aria-pressed',String(depth===el.dataset.depth)); });
    byId('skinCanvas').setAttribute('aria-label','探头与皮肤剖面，作用层级 '+depth);
    all('[data-dial]').forEach(el => {
      const val=el.dataset.dial==='cool'?cooling:vibration;
      el.querySelector('.dial-value').textContent=String(val);
      el.querySelector('.dial-up').disabled=locked || val>=5;
      el.querySelector('.dial-down').disabled=locked || val<=0;
      el.style.setProperty('--dial-position',String(val/5));
    });
    let label, symbol;
    switch (phase) {
      case 'off': label='开机'; symbol='power'; break;
      case 'boot': label='开机自检中…'; symbol='power'; break;
      case 'ready': label=mode==='auto'?'开始治疗':'开始单发治疗'; symbol=mode==='auto'?'play':'hit'; break;
      case 'running': label=mode==='auto'?'暂停治疗':'触发脉冲'; symbol=mode==='auto'?'pause':'hit'; break;
      case 'paused': label='继续治疗'; symbol='play'; break;
      case 'lock': label=busyLock?'正在联系提醒服务…':'结束锁屏治疗'; symbol='power'; break;
      default: label='开始新治疗'; symbol='play';
    }
    span(runButton).textContent=label; icon(runButton,symbol);
    runButton.disabled=phase==='boot'||busyLock;
    runButton.classList.toggle('busy',phase==='boot'||(phase==='running'&&mode==='auto'));
    byId('aux').hidden=!isSession();
    byId('manualPause').hidden=!(mode==='manual'&&phase==='running');
    byId('powerKey').disabled=locked || phase==='boot';
    const powerLabel=phase==='off'?'主机开机':'主机关机';
    byId('powerKey').setAttribute('aria-label',powerLabel);byId('powerKey').title=powerLabel;
    byId('powerKey').setAttribute('aria-pressed',String(phase!=='off'));
    watchUI(); renderNumbers();
  }
  function setPhase(value) {
    phase=value;
    window.SkinView?.setActive(value==='running'||value==='lock');
    render();
  }
  function resetCounters(target=goal) { sessionGoal=target; shots=0; elapsed=0; resumedAt=0; nextShot=0; lastManual=-Infinity; }
  function pulse() {
    shots++; window.SkinView?.pulse(); tone(400+intensity*48);
    if (navigator.vibrate && vibration>0) navigator.vibrate(16+vibration*12);
    renderNumbers();
  }
  function finish() {
    if(phase==='running') elapsed=currentElapsed();
    watch.stop(); if(navigator.vibrate) navigator.vibrate(0);
    setPhase('done');
  }
  function begin() {
    resetCounters(); resumedAt=performance.now(); nextShot=resumedAt+cadence; lastManual=resumedAt;
    setPhase('running'); pulse();
    if(mode==='auto') watch.start(); else watch.manualPulse();
  }
  function pause() {
    if(phase!=='running') return;
    elapsed=currentElapsed(); watch.stop(); if(navigator.vibrate) navigator.vibrate(0);
    setPhase('paused');
  }
  function resume() {
    resumedAt=performance.now(); nextShot=resumedAt+cadence; setPhase('running');
    if(mode==='auto') watch.start();
  }
  function boot() {
    resetCounters(); setPhase('boot'); tone(585,.13);
    bootTimer=setTimeout(() => { setPhase('ready'); tone(835,.13); },950);
  }
  function renderLock(now=Date.now()) {
    if(!lockPlan) return;
    const oldShots=shots;
    elapsed=Math.max(0,Math.min(70000,now-lockPlan.startedAt));
    shots=lockPlan.status==='active'? Math.min(3,Math.floor(elapsed/20000)) : 0;
    if(shots>oldShots && !document.hidden) window.SkinView?.pulse();
    renderNumbers();
    if(now>=lockPlan.endsAt && !busyLock) { watch.lockStatus(); lockPlan=null; setPhase('done'); }
  }
  function adoptLock(plan) {
    resetCounters(3); lockPlan=plan; setPhase('lock'); renderLock();
  }
  async function startLock() {
    if(busyLock||isSession()||phase==='boot') return;
    busyLock=true; feedback('正在安排三次探头提醒…'); render(); let started=false;
    try {
      const plan=await watch.lockSession(); adoptLock(plan); started=true;
      byId('watchDialog').close(); toast('已安排三次提醒，现在可以锁屏'); relayError=false;
    } catch(err) {
      const plan=watch.lockStatus(); if(plan) adoptLock(plan);
      feedback(err.message,true);
    } finally { busyLock=false; render(); if(started) tone(585,.13); }
  }
  async function endLock() {
    if(busyLock||phase!=='lock') return;
    busyLock=true; render();
    try {
      await watch.cancelLockSession(); renderLock(); lockPlan=null; setPhase('done');
      feedback('锁屏治疗已结束。'); toast('锁屏治疗已结束');
    } catch(err) {
      feedback(err.message,true); openDialog(byId('watchDialog'));
    } finally { busyLock=false; render(); }
  }
  runButton.addEventListener('click',() => {
    if(phase==='off') boot();
    else if(phase==='ready'||phase==='done') begin();
    else if(phase==='paused') resume();
    else if(phase==='lock') endLock();
    else if(phase==='running'&&mode==='auto') pause();
    else if(phase==='running'&&performance.now()-lastManual>260) {
      lastManual=performance.now(); pulse(); watch.manualPulse(); if(shots>=goal) finish();
    }
  });
  byId('powerKey').onclick=() => {
    if(phase==='off') {boot();return;}
    clearTimeout(bootTimer); watch.stop(); resetCounters(); setPhase('off');
    if(navigator.vibrate)navigator.vibrate(0);
  };
  byId('aux').onclick=finish; byId('manualPause').onclick=pause;
  function changeEnergy(step) {
    intensity=Math.max(1,Math.min(8,intensity+step));
    window.SkinView?.setEnergy(intensity);tone(330+intensity*20);render();
  }
  byId('down').onclick=()=>changeEnergy(-.5);byId('up').onclick=()=>changeEnergy(.5);
  byId('modeToggle').onclick=()=>{mode=mode==='manual'?'auto':'manual';render();};
  all('[data-depth]').forEach(el=>el.onclick=()=>{depth=el.dataset.depth;window.SkinView?.setDepth(depth);tone(490,.05);render();});
  all('[data-dial]').forEach(el => {
    function adjust(step) {
      const cap=n=>Math.max(0,Math.min(5,n+step));
      if(el.dataset.dial==='cool'){cooling=cap(cooling);window.SkinView?.setCooling(cooling);}
      else{vibration=cap(vibration);window.SkinView?.setVibration(vibration);}
      tone(460,.05);render();
    }
    el.querySelector('.dial-up').onclick=()=>adjust(1);
    el.querySelector('.dial-down').onclick=()=>adjust(-1);
  });
  byId('sound').onclick=()=>{audioOn=!audioOn;try{localStorage.setItem('phase.sound',audioOn?'1':'0');}catch{} syncSound();tone(590);};
  all('[data-close]').forEach(el=>el.onclick=()=>el.closest('dialog').close());
  all('dialog').forEach(el=>el.addEventListener('click',event=>{if(event.target===el) el.close();}));
  byId('watchOpen').onclick=()=>{
    byId('topic').value=watch.topic(); pushControls();watchUI(); openDialog(byId('watchDialog'));
  };
  byId('pushEnable').onclick=()=>configurePush(false);
  byId('receivePush').onclick=()=>{
    if(!localVersion){configurePush(true);return;}
    try{window.open(receiverUrl(receiverTopic()),'_blank','noopener,noreferrer');}
    catch(e){receiverFeedback(e.message,true);}
  };
  byId('openReceive').onclick=()=>{
    byId('watchDialog').close();
    try{byId('receiveTopic').value=localStorage.getItem('t2.receiver.topic')||'';}catch{}
    pushControls();openDialog(byId('receiveDialog'));
  };
  byId('directProbe').onclick=()=>{
    if(!browserProbe)return;
    if(browserProbe.isListening()){browserProbe.stopListening();return;}
    try{
      const topic=receiverTopic();browserProbe.startListening(topic,event=>{
        receiverFeedback(event.message,['error','unavailable'].includes(event.type));
        byId('directProbe').textContent=browserProbe.isListening()?'停止接收':'用此设备直接震动';
      });
    }catch(e){receiverFeedback(e.message,true);}
  };
  byId('receiveDialog').addEventListener('close',()=>{browserProbe?.stopListening();});
  byId('watchEnabled').onchange=e=>{
    watch.setEnabled(e.target.checked);
    if(phase==='running'&&mode==='auto'&&watch.isEnabled()) watch.start();
    relayError=false;watchUI();
  };
  byId('testWatch').onclick=async()=>{
    const button=byId('testWatch');button.disabled=true;feedback('正在发送测试请求…');
    try { await watch.test(); } catch(err) {feedback(err.message,true);} finally {watchUI();}
  };
  watch.subscribe(e=>{
    if(e.type==='error') { relayError=true;feedback(e.message,true);if(!byId('watchDialog').open) toast(e.message); }
    else {relayError=false;feedback(e.message);}
    watchUI();
  });
  byId('lockRun').onclick=()=>phase==='lock'?endLock():startLock();
  function copied(button) {icon(button,'check');button.title='已复制';setTimeout(()=>{icon(button,'copy');button.title='';},1500);}
  async function copyInput(id,button) {
    const input=byId(id);
    try { await navigator.clipboard.writeText(input.value);copied(button); }
    catch { input.focus();input.select();if(document.execCommand?.('copy')) copied(button);else input.setSelectionRange(0,input.value.length); }
  }
  byId('copyTopic').onclick=e=>copyInput('topic',e.currentTarget);
  byId('copyReceive').onclick=e=>copyInput('receiveTopic',e.currentTarget);
  byId('copyShare').onclick=e=>copyInput('shareUrl',e.currentTarget);
  byId('showQr').onclick=()=>{
    const box=byId('qrBox'), button=byId('showQr');
    if(box.hidden) {
      try { window.PairQR.draw(byId('qr'),localVersion?receiverUrl(watch.topic()):siteLink()+'#pair='+watch.topic()); } catch {feedback('此浏览器暂时无法生成二维码，请复制配对码。',true);return;}
    }
    box.hidden=!box.hidden;button.setAttribute('aria-expanded',String(!box.hidden));
  };
  byId('share').onclick=async()=>{
    if(localVersion){
      byId('shareHelp').textContent='将《热玛吉操作台.html》作为文件发送给朋友。手机需要使用能运行网页脚本的浏览器打开。';
      byId('shareUrl').closest('.topic-row').hidden=true;
      byId('fileDownload').hidden=location.protocol==='file:';
      openDialog(byId('shareDialog'));return;
    }
    const url=siteLink();
    if(navigator.share) {try {await navigator.share({title:'热玛吉操作台 · T2',url});return;}catch(err){if(err.name==='AbortError')return;}}
    byId('shareUrl').value=url;openDialog(byId('shareDialog'));
  };
  function discoverPair() {
    const match=/^#pair=(forma-[a-f0-9]{32})$/.exec(location.hash);
    if(match) {
      byId('receiveTopic').value=match[1];
      try{localStorage.setItem('t2.receiver.topic',match[1]);}catch{}
      pushControls();openDialog(byId('receiveDialog'));
      try {history.replaceState(null,'',location.pathname+location.search);} catch {}
    }
  }
  window.addEventListener('hashchange',discoverPair);
  function frame() {
    const now=performance.now();
    if(document.hidden)return;
    if(phase==='running'){
      if(mode==='auto'&&now>=nextShot){nextShot=now+cadence;pulse();if(shots>=goal)finish();}
      renderNumbers();
    } else if(phase==='lock')renderLock();
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden && phase==='running'){pause();feedback('本次治疗已暂停，返回后可以继续。');}
    if(!document.hidden&&phase==='lock')renderLock();
  });
  window.addEventListener('pagehide',()=>{if(phase==='running')pause();});
  syncSound();
  const restored=watch.lockStatus();
  if(restored) {adoptLock(restored);if(restored.status!=='active') feedback('上次排程尚未确认，请结束锁屏治疗后再试。',true);}
  else render();
  discoverPair();setInterval(frame,65);
})();
