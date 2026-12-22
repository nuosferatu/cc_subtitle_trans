(()=>{
  const paths={
    sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
    moon:'M21 13a9 9 0 1 1-10-10 8 8 0 0 0 10 10Z',
    arrow:'M3 12h18m-7-7 7 7-7 7',
    history:'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2',
    external:'M14 4h6v6m0-6L10 14M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5',
    eraser:'M3 13.5 13.5 3a2 2 0 0 1 2.8 0l4.7 4.7a2 2 0 0 1 0 2.8L10.5 21H8l-5-5a1.8 1.8 0 0 1 0-2.5ZM7.5 9l7.5 7.5M10 21h11',
    delete:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
    reset:'M4 4v6h6M4 10a8.5 8.5 0 1 1 1.8 8'
  };
  function draw(element,name) {
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    for (const [key,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.75','stroke-linejoin':'round','stroke-linecap':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
    path.setAttribute('d',paths[name]);
    svg.append(path);
    element.replaceChildren(svg);
  }
  for (const el of document.querySelectorAll('[data-icon]')) draw(el,el.dataset.icon);
  const theme=document.getElementById('theme');
  function apply(mode) {
    const light=mode==='light';
    document.documentElement.dataset.theme=light?'light':'dark';
    theme.title=light?'切换到暗色':'切换到亮色';
    theme.setAttribute('aria-label',theme.title);
    draw(theme,light?'moon':'sun');
  }
  apply('dark');
  chrome.storage.local.get({uiTheme:'dark'}).then(s=>apply(s.uiTheme));
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area==='local' && changes.uiTheme) apply(changes.uiTheme.newValue);
  });
  theme.onclick=()=>chrome.storage.local.set({uiTheme:document.documentElement.dataset.theme==='light'?'dark':'light'});
})();
