for (const button of document.querySelectorAll('.taskButton')) {
  button.innerHTML=`<svg viewBox="0 0 32 32" aria-hidden="true">
<circle class="rim" cx="16" cy="16" r="14"/>
<circle class="arc" cx="16" cy="16" r="14" pathLength="100" transform="rotate(-90 16 16)"/>
<path class="bolt" d="M18 6.8 9 17h6l-1.2 8.2L23 14.6h-6z"/>
<rect class="stop" x="11" y="11" width="10" height="10" rx="2"/>
<path class="check" d="m9.5 16 4.5 4.5 8.5-9"/>
</svg>`;
}

function renderTaskButton(button,{state,pct,known,label,scope,videoTitle}) {
  button.dataset.state=state;
  button.dataset.progress=String(pct>0);
  button.dataset.unknown=String(!known);
  button.title=label+' · '+scope+(!known?' · 字幕总数未知':'');
  button.setAttribute('aria-label',button.title+(videoTitle?' · '+videoTitle:''));
  button.querySelector('.arc').style.strokeDashoffset=String(100-pct);
}
