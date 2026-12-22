// Shared by the isolated player and service worker. Times are milliseconds.
var ccSemantic = globalThis.ccSemantic || (() => {
  function joins(rows,i) {
    const a=rows[i],b=rows[i+1];
    if (!a || !b || !Number.isFinite(a.end) || !Number.isFinite(b.end) ||
        b.start<a.start || b.start-a.end>=850) return false;
    const left=a.text.trim(),right=b.text.trim();
    if (/^[♪♫（(【\[]/u.test(left) || /^(?:[♪♫（(【\[]|[-–—]|>>|\w+:\s)/u.test(right)) return false;
    if (/[。！？!?…]["'”’」』）)]*$/u.test(left)) return false;
    if (/\.[“”"'’)]*$/.test(left) && !/\b(?:Mr|Mrs|Ms|Dr|Prof|e\.g|i\.e)\.$/i.test(left)) return false;
    return !/^[A-Z]/.test(right) || /^I\b/.test(right) || /(?:[,;:]|\b(?:the|a|an|to|of|in|that|when|if|and|but|for|with|by|is|was|because))$/i.test(left);
  }
  function groups(rows,ids) {
    const result=[];
    let group,chars=0;
    for (const i of ids) {
      if (!group || group.at(-1)!==i-1 || !joins(rows,i-1) || group.length>=6 ||
          rows[i].end-rows[group[0]].start>20000 || chars+rows[i].text.length>480) {
        result.push(group=[]);
        chars=0;
      }
      group.push(i);
      chars+=rows[i].text.length;
    }
    return result;
  }
  // Finish a sentence at a soft batch boundary. Never cross a cached or failed cue.
  function align(rows,ids,blocked,max) {
    if (!ids.length) return [];
    const batch=ids.slice(0,max);
    let start=batch[0],end=batch.at(-1);
    for (let n=1;n<6 && joins(rows,start-1) && !blocked(start-1);n++) start--;
    for (let n=1;n<6 && joins(rows,end) && !blocked(end+1);n++) end++;
    const first=Array.from({length:batch[0]-start+1},(_,j)=>start+j);
    const before=groups(rows,first).at(-1).slice(0,-1);
    const expanded=[...before,...batch,...Array.from({length:end-batch.at(-1)},(_,j)=>batch.at(-1)+1+j)];
    const result=[];
    let chars=0;
    for (const group of groups(rows,expanded)) {
      const size=group.reduce((n,i)=>n+rows[i].text.length,0);
      if (result.length && (result.length+group.length>max || chars+size>6000)) break;
      result.push(...group);
      chars+=size;
      if (group.includes(batch.at(-1))) break;
    }
    return result;
  }
  return {groups,align};
})();
