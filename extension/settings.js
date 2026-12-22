const pref=id=>document.getElementById(id);
const settingsForm=pref('preferences');
const feedback=settingsForm.querySelector('output');

// Only these six preferences may be reset. The key is stored separately.
const aiDefaults={contextCount:15,contextEnabled:true,includeTranslations:true,preloadCount:20,preload:true,fullSpeed:false};
function updateAIReset() {
  pref('resetAI').hidden=settingsForm.hidden || settingsForm.inert ||
    Object.entries(aiDefaults).every(([id,value])=>
      (typeof value==='boolean'?pref(id).checked:Number(pref(id).value))===value);
}
async function savePreference(patch) {
  updateAIReset();
  try {
    if ('key' in patch) {
      await saveKey(patch.key);
      patch={keyVersion:Date.now()};
    }
    await chrome.storage.local.set(patch);
    feedback.textContent='';
  } catch { feedback.textContent='保存失败，请重新修改该项'; }
}
function revealKey(visible) {
  pref('key').type=visible?'text':'password';
  const button=pref('revealKey');
  button.title=visible?'隐藏 API Key':'显示 API Key';
  button.setAttribute('aria-label',button.title);
  pref('revealKey').setAttribute('aria-pressed',String(visible));
}
pref('revealKey').onclick=()=>revealKey(pref('key').type==='password');
pref('key').oninput=()=>savePreference({key:pref('key').value.trim()});
const countSwitches={contextCount:'contextEnabled',preloadCount:'preload'};
function showCount(id) {
  const input=pref(id);
  const n=Number(input.value);
  input.style.setProperty('--fill',((n-1)/49*100)+'%');
  const context=id==='contextCount';
  const full=!context && pref('fullSpeed').checked;
  const label=full?'全部':(context?'前后各 ':'后面 ')+n+' 条';
  pref(context?'contextValue':'countValue').textContent=label;
  input.setAttribute('aria-valuetext',label);
  input.disabled=full || !pref(countSwitches[id]).checked;
  if (context) pref('includeTranslations').disabled=input.disabled;
}
for (const [id,toggle] of Object.entries(countSwitches)) {
  pref(id).oninput=()=>{
    showCount(id);
    return savePreference({[id]:Number(pref(id).value)});
  };
  pref(toggle).onchange=()=>{
    const patch={[toggle]:pref(toggle).checked,[id]:Number(pref(id).value)};
    if (toggle==='preload' && !patch.preload) pref('fullSpeed').checked=patch.fullSpeed=false;
    showCount(id);
    return savePreference(patch);
  };
}
pref('fullSpeed').onchange=()=>{
  const fullSpeed=pref('fullSpeed').checked;
  if (fullSpeed) pref('preload').checked=true;
  showCount('preloadCount');
  return savePreference({fullSpeed,preload:pref('preload').checked,preloadCount:Number(pref('preloadCount').value)});
};
pref('includeTranslations').onchange=()=>savePreference({includeTranslations:pref('includeTranslations').checked});
// Mode is independent of the context/preload reset, just like the API key.
const modes={standard:pref('modeStandard'),skills:pref('modeSkills'),minimal:pref('modeMinimal')};
for (const [mode,radio] of Object.entries(modes)) {
  radio.onchange=()=>radio.checked && savePreference({translationMode:mode});
}
async function loadPreferences() {
  if (!settingsForm.inert) return;
  try {
    const [s,key]=await Promise.all([
      chrome.storage.local.get({...aiDefaults,translationMode:'standard'}),readKey()
    ]);
    pref('key').value=key||'';
    const chosen=Object.hasOwn(modes,s.translationMode)?s.translationMode:'standard';
    for (const [mode,radio] of Object.entries(modes)) radio.checked=mode===chosen;
    settingsForm.inert=false;
    displayAISettings(s);
  } catch { feedback.textContent='读取设置失败，请重新打开设置'; }
}

function displayAISettings(s) {
  // Earlier versions stored zero to turn a feature off.
  pref('contextEnabled').checked=s.contextEnabled && s.contextCount>0;
  pref('includeTranslations').checked=s.includeTranslations;
  pref('preload').checked=s.preload && s.preloadCount>0;
  pref('fullSpeed').checked=pref('preload').checked && s.fullSpeed;
  pref('contextCount').value=s.contextCount||aiDefaults.contextCount;
  pref('preloadCount').value=s.preloadCount||aiDefaults.preloadCount;
  showCount('contextCount');
  showCount('preloadCount');
  updateAIReset();
}
pref('resetAI').onclick=()=>{
  displayAISettings(aiDefaults);
  return savePreference({...aiDefaults});
};
