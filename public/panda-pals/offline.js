(() => {
  'use strict';
  const hostSpacing=document.createElement('style');
  hostSpacing.textContent='.shell{padding-bottom:calc(88px + env(safe-area-inset-bottom))}';
  document.head.append(hostSpacing);
  const label=document.getElementById('offlineStatus');
  const button=document.getElementById('offlineSave');
  const help=document.getElementById('offlineHelp');
  const mobile=/iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  const iphone=/iPhone|iPad|iPod/i.test(navigator.userAgent);
  const wechat=/MicroMessenger/i.test(navigator.userAgent);
  let registration, busy=false, timer;
  function show(message,action,disabled=false) {
    label.textContent=message;
    button.textContent=action;
    button.disabled=disabled;
  }
  function failed() {
    busy=false;clearTimeout(timer);
    show('离线保存未完成，请联网后重试','重新保存');
    if(wechat)help.open=true;
  }
  function startTimer() {
    clearTimeout(timer);
    timer=setTimeout(()=>{if(busy)failed()},90000);
  }
  function ask(worker) {
    return new Promise((resolve,reject)=>{
      const channel=new MessageChannel();
      const timeout=setTimeout(()=>{channel.port1.close();reject(Error('Status unavailable'))},6000);
      channel.port1.onmessage=event=>{clearTimeout(timeout);channel.port1.close();resolve(event.data)};
      worker.postMessage({type:'OFFLINE_STATUS'},[channel.port2]);
    });
  }
  async function check() {
    const worker=navigator.serviceWorker.controller || registration?.active;
    if(!worker)return false;
    try {
      const state=await ask(worker);
      if(state.ready && navigator.serviceWorker.controller) {
        busy=false;clearTimeout(timer);
        show('五个馆已保存，可离线使用','保存方法');
        return true;
      }else if(!busy) failed();
    }catch{if(!busy)failed()}
    return false;
  }
  async function save() {
    if(busy)return;
    busy=true;show('正在保存五个馆，请保持页面打开','正在保存',true);
    startTimer();
    try {
      registration=await navigator.serviceWorker.getRegistration();
      if(registration?.active && await check()) {
        if(navigator.onLine)registration.update().catch(()=>{});
        return;
      }
      registration=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
      registration.addEventListener('updatefound',()=>{
        const worker=registration.installing;
        worker?.addEventListener('statechange',()=>{
          if(worker.state==='redundant' && busy)failed();
          if(worker.state==='activated')check();
        });
      });
      if(registration.active && !registration.installing && !(await check())) {
        registration.active.postMessage({type:'OFFLINE_REPAIR'});
      }
    } catch { failed(); }
  }
  document.getElementById('offlineSteps').textContent=iphone
    ? '在 Safari 打开此网址，等上方显示「五个馆已保存」，再从分享菜单选择「添加到主屏幕」。从桌面图标打开一次，确认保存完成，之后可断网进入。'
    : mobile
      ? '在系统浏览器打开此网址，等上方显示「五个馆已保存」。可从浏览器菜单添加到主屏幕，之后在同一浏览器或桌面图标进入。'
      : '等上方显示「五个馆已保存」，之后可在同一浏览器打开此网址离线漫游，也可从浏览器菜单安装为应用。';
  if(wechat) {
    document.getElementById('wechatTip').hidden=false;
    help.open=true;
  }
  if(!('serviceWorker' in navigator) || !window.isSecureContext) {
    show(wechat?'请从微信右上角选择在浏览器打开，再保存离线版':'请在 Safari、Chrome 或 Edge 打开后保存离线版','保存方法');
    button.onclick=()=>{help.open=!help.open};
    return;
  }
  navigator.serviceWorker.addEventListener('message',event=>{
    if(event.data?.app!=='panda-offline')return;
    if(event.data.state==='saving') {
      busy=true;startTimer();
      const percent=Math.round(event.data.saved*100/event.data.total);
      show('正在保存五个馆 '+percent+'%','正在保存',true);
    }
    if(event.data.state==='error')failed();
    if(event.data.state==='ready')check();
  });
  navigator.serviceWorker.addEventListener('controllerchange',check);
  window.addEventListener('pageshow',()=>{if(registration)check()});
  button.addEventListener('click',async()=>{
    if(button.textContent==='保存方法'){help.open=!help.open;return}
    if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});
    await save();
  });
  // Save automatically on the first online visit. The status only reports success after verification.
  window.addEventListener('load',save,{once:true});
})();
