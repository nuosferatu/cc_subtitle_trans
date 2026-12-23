const pref=id=>document.getElementById(id);
const settingsForm=pref('preferences');
const feedback=settingsForm.querySelector('output');

const aiDefaults=ccSemantic.preferences(ccSemantic.defaults);
function updateAIReset() {
  pref('resetAI').hidden=settingsForm.hidden || settingsForm.inert ||
    Object.entries(aiDefaults).every(([name,value])=>choices[name][value].checked);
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
const choices={
  contextMode:{none:pref('contextNone'),local:pref('contextLocal'),global:pref('contextGlobal')},
  preloadMode:{off:pref('preloadOff'),local:pref('preloadLocal'),full:pref('preloadFull')}};
function displayAISettings(s) {
  for (const [name,options] of Object.entries(choices)) {
    if (!(name in s)) continue;
    const chosen=Object.hasOwn(options,s[name])?s[name]:Object.keys(options)[0];
    for (const [value,radio] of Object.entries(options)) radio.checked=value===chosen;
  }
  updateAIReset();
}
for (const [name,options] of Object.entries(choices)) {
  for (const [value,radio] of Object.entries(options))
    radio.onchange=()=>radio.checked && savePreference({[name]:value});
}
async function loadPreferences() {
  if (!settingsForm.inert) return;
  try {
    const [s,key]=await Promise.all([chrome.storage.local.get(ccSemantic.defaults),readKey()]);
    pref('key').value=key||'';
    settingsForm.inert=false;
    displayAISettings({...s,...ccSemantic.preferences(s)});
  } catch { feedback.textContent='读取设置失败，请重新打开设置'; }
}
pref('resetAI').onclick=()=>{
  displayAISettings(aiDefaults);
  return savePreference({...aiDefaults});
};
