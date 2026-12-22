const field = id => document.getElementById(id);
const output = field('error');
const form = document.querySelector('form');
form.onsubmit = event => event.preventDefault();
const saveError = '保存失败，请重新修改该项';
async function persist(patch) {
  try {
    await chrome.storage.local.set(patch);
    if (output.textContent === saveError) output.textContent = '';
  } catch {
    output.textContent = saveError;
  }
}

const defaults = {enabled:false,sourceLanguage:'English',language:'简体中文',
  widthMode:'auto',widthPercent:80,positionEdge:'bottom',offsetPx:20,avoidControls:true,
  translationColor:'#fab319',sourceColor:'#dedede',order:'translationFirst',
  translationFont:'',sourceFont:'',translationSize:'auto',sourceSize:'auto',backgroundAlpha:0.5};
const controls = ['sourceLanguage','language','translationColor','sourceColor','order','translationSize','sourceSize',
  'backgroundAlpha','widthMode','widthPercent','positionEdge','offsetPx'];
const fonts = [
  ['','系统默认'],['PingFang SC','苹方'],['Songti SC','宋体'],['Heiti SC','黑体'],
  ['Kaiti SC','楷体'],['PingFang TC','蘋方（繁）'],['Hiragino Sans','ヒラギノ角ゴ'],
  ...['Arial','Arial Narrow','Helvetica Neue','Georgia','Times New Roman','Verdana','Menlo'].map(f=>[f,f]),
  ['@custom','自定义…']
];
const rows = ['translation','source'];
const samples = {
  '简体中文':'起风了。', '繁體中文':'起風了。', English:"It's windy.",
  '日本語':'風が吹いてきた。', '한국어':'바람이 불어요.'
};
const compactSamples = {
  '简体中文':'走吧', '繁體中文':'走吧', English:'Go!', '日本語':'行こう', '한국어':'가자'
};
function chosenFamily(row) {
  const value = field(row+'Font').value;
  return value === '@custom' ? field(row+'Custom').value.trim() : value;
}
const layoutKeys=['widthMode','widthPercent','positionEdge','offsetPx','avoidControls'];
const styleKeys=['order','sourceSize','translationSize','sourceColor','translationColor','backgroundAlpha','sourceFont','translationFont'];
function updateResets() {
  function isDefault(id) {
    const input=field(id);
    const value=id==='avoidControls'?input.checked:input.value;
    return String(value)===String(defaults[id]);
  }
  field('resetStyle').hidden=field('stylePanel').hidden || styleKeys.every(isDefault);
  field('resetLayout').hidden=field('layout').hidden || layoutKeys.every(isDefault);
}
let playerWidth=0, pixelRatio=1;
async function connectPlayer() {
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true,url:'https://www.youtube.com/*'});
  if (tab?.id==null) return;
  const port=chrome.tabs.connect(tab.id,{name:'cc-metrics',frameId:0});
  port.onDisconnect.addListener(()=>{
    void chrome.runtime.lastError;
    playerWidth=0;
    pixelRatio=1;
    preview();
  });
  port.onMessage.addListener(({width,ratio})=>{
    playerWidth=width;
    pixelRatio=ratio/devicePixelRatio;
    preview();
  });
}
function preview() {
  updateResets();
  const auto=ccSizes(playerWidth);
  const box = field('preview');
  box.style.zoom=String(pixelRatio);
  box.style.fontSize=auto.translation+'px';
  const language = field('language').value;
  field('translationSample').textContent = samples[language];
  field('sourceSample').textContent = samples[field('sourceLanguage').value];
  box.style.flexDirection = field('order').value === 'sourceFirst' ? 'column-reverse' : 'column';
  box.style.backgroundColor = 'rgba(0, 0, 0, '+field('backgroundAlpha').value+')';
  for (const row of rows) {
    const sample = field(row+'Sample');
    const family = chosenFamily(row);
    const size = field(row+'Size').value;
    sample.style.fontFamily = family ? JSON.stringify(family)+', system-ui, sans-serif' : '';
    field(row+'Size').children[0].textContent=playerWidth
      ? '自动（'+auto[row]+'px）' : '自动';
    sample.style.fontSize = (size==='auto'?auto[row]:Number(size))+'px';
    sample.style.color = field(row+'Color').value;
    field(row+'Hex').textContent=field(row+'Color').value;
  }
  const manual=field('widthMode').value==='manual';
  box.style.width=manual?field('widthPercent').value+'%':'max-content';
  box.style.maxWidth=manual?'100%':'90%';
  if (box.offsetHeight*pixelRatio>168) {
    field('translationSample').textContent=compactSamples[language];
    field('sourceSample').textContent=compactSamples[field('sourceLanguage').value];
  }
}
const segments=['widthMode','positionEdge','order'];
function highlight(id) {
  const control=field(id);
  for (const button of control.children) button.setAttribute('aria-pressed',String(button.value===control.value));
}
for (const id of segments) {
  const control=field(id);
  for (const button of control.children) button.onclick=()=>{
    control.value=button.value;
    highlight(id);
    control.onchange();
  };
}
function paintRange(id) {
  const input=field(id);
  const fraction=(Number(input.value)-Number(input.min))/(Number(input.max)-Number(input.min));
  input.style.setProperty('--fill',(100*fraction)+'%');
}
function showLayout() {
  updateResets();
  paintRange('widthPercent');
  paintRange('offsetPx');
  field('avoidRow').hidden=field('positionEdge').value==='top';
  field('widthRow').hidden=field('widthMode').value!=='manual';
  field('widthValue').textContent=field('widthPercent').value+'%';
  field('offsetValue').textContent=field('offsetPx').value+' px';
}
for (const id of layoutKeys) {
  const control=field(id);
  const numeric=id==='widthPercent'||id==='offsetPx';
  control[numeric?'oninput':'onchange']=()=>{
    showLayout();
    if (id.startsWith('width')) preview();
    return persist({[id]:numeric?Number(control.value):id==='avoidControls'?control.checked:control.value});
  };
}
field('history').onclick=async()=>{
  try {
    await chrome.tabs.create({url:chrome.runtime.getURL('history.html')});
    window.close();
  } catch { output.textContent='无法打开翻译记录，请重试'; }
};
const pages={styleTab:'stylePanel',layoutTab:'layout',moreTab:'preferences'};
function tab(id) {
  for (const [button,panel] of Object.entries(pages)) {
    field(panel).hidden=button!==id;
    field(button).setAttribute('aria-pressed',String(button===id));
  }
  if (id!=='moreTab') revealKey(false);
  updateAIReset();
  updateResets();
  if (id==='moreTab') loadPreferences();
}
for (const id of Object.keys(pages)) field(id).onclick=()=>tab(id);
field('resetLayout').onclick=()=>{
  const patch={};
  for (const id of layoutKeys) {
    patch[id]=defaults[id];
    field(id)[id==='avoidControls'?'checked':'value']=defaults[id];
  }
  highlight('widthMode');
  highlight('positionEdge');
  showLayout();
  preview();
  return persist(patch);
};
field('resetStyle').onclick=()=>{
  const patch={};
  for (const id of styleKeys) {
    field(id).value=patch[id]=defaults[id];
  }
  for (const row of rows) {
    field(row+'Custom').value='';
    field(row+'Custom').hidden=true;
  }
  highlight('order');
  showAlpha();
  preview();
  return persist(patch);
};
function setupFont(row,value) {
  const select = field(row+'Font'), custom = field(row+'Custom');
  for (const [family,label] of fonts) {
    const option = document.createElement('option');
    option.value = family;
    option.textContent = label;
    select.append(option);
  }
  select.value = fonts.some(([font])=>font===value) ? value : '@custom';
  if (select.value === '@custom') custom.value = value;
  function showCustom() {
    custom.hidden = select.value !== '@custom';
  }
  showCustom();
  select.onchange = () => {
    showCustom();
    preview();
    if (custom.hidden || custom.value.trim()) return persist({[row+'Font']:chosenFamily(row)});
  };
  custom.oninput = () => {
    preview();
    return persist({[row+'Font']:chosenFamily(row)});
  };
}
function syncTranslationSwitch() {
  const toggle=field('enabled');
  toggle.disabled=field('sourceLanguage').value===field('language').value;
  if (toggle.disabled) toggle.checked=false;
  toggle.title=toggle.disabled?'原文与译文语言相同':'';
  return toggle.disabled;
}
function showAlpha() {
  paintRange('backgroundAlpha');
  field('alphaValue').textContent = Math.round(Number(field('backgroundAlpha').value)*100)+'%';
}
for (const id of ['sourceLanguage','language','order','sourceSize','translationSize','sourceColor','translationColor','backgroundAlpha']) {
  const input = field(id);
  const event = id.endsWith('Color') || id==='backgroundAlpha' ? 'oninput' : 'onchange';
  input[event] = () => {
    if (id==='backgroundAlpha') showAlpha();
    const patch={[id]:id==='backgroundAlpha' ? Number(input.value) : input.value};
    if ((id==='sourceLanguage' || id==='language') && syncTranslationSwitch()) patch.enabled=false;
    preview();
    return persist(patch);
  };
}
for (const id of ['translationSize','sourceSize']) {
  for (let size=12; size<=48; size++) {
    const option = document.createElement('option');
    option.value = String(size);
    option.textContent = size+' px';
    field(id).append(option);
  }
}
field('enabled').onchange=()=>persist({enabled:field('enabled').checked});
chrome.storage.local.get(defaults).then(showSettings)
  .catch(()=>{output.textContent='无法读取设置，请重新打开插件';});
function showSettings(s) {
  s.sourceLanguage=selectedSource(s.sourceLanguage);
  s.language=canonicalLanguage(s.language);
  s.widthPercent=Math.max(40,Math.min(90,s.widthPercent));
  field('enabled').checked = s.enabled;
  field('avoidControls').checked=s.avoidControls;
  for (const id of controls) field(id).value=s[id];
  if (syncTranslationSwitch() && s.enabled) void persist({enabled:false});
  for (const row of rows) setupFont(row,s[row+'Font']);
  for (const id of segments) highlight(id);
  tab('styleTab');
  showLayout();
  showAlpha();
  preview();
  form.inert=false;
  connectPlayer().catch(()=>{});
}
