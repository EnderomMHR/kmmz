(async function ({tools,repo,baseTree,chunkIndex}) {
 const sourceFiles=["tools/generate-rozklady.py","data/rozklady/linie/43.json",
                    "data/stops/klucze.geojson","data/stops/olkusz.geojson"];
 const f=await Promise.all(sourceFiles.map(path=>tools.mcp__GitHub__fetch_file({repository_full_name:repo,path,ref:"main"})));
 const py=f[0].result.content,line=JSON.parse(f[1].result.content);
 const features=[...JSON.parse(f[2].result.content).features,...JSON.parse(f[3].result.content).features];
 const meta=new Map(features.map(g=>[String(g.properties.stop_id).padStart(4,"0"),g.properties]));
 const all=[...new Set(line.directions.flatMap(x=>x.timetables.map(t=>t.stop_id)))].sort();
 if(all.length!==47)throw Error("Wrong number of unique line 43 stop IDs "+all.length);
 const ids=all.slice(chunkIndex*6,chunkIndex*6+6);
 if(!ids.length)throw Error("No stops for chunk index "+chunkIndex);
 const records=await Promise.allSettled(ids.map(id=>tools.mcp__GitHub__fetch_file({
   repository_full_name:repo,path:"data/odjazdy/"+id+".json",ref:"main"})));
 const old=new Map(),initiallyMissing=[];
 for(let i=0;i<ids.length;i++){
   const x=records[i],id=ids[i];
   if(x.status==="fulfilled")old.set(id,JSON.parse(x.value.result.content));
   else if(/NOT_FOUND|404/i.test(String(x.reason))){old.set(id,null);initiallyMissing.push(id);}
   else throw Error("Failed fetching "+id+" "+String(x.reason));
 }
 const m=py.match(/CSS_PRZYSTANEK = r"""([\s\S]*?)"""/);
 const zm=py.match(/ZONE_COLORS = \{([\s\S]*?)\n\}/);
 if(!m||!zm)throw Error("Python generator CSS or zone colors unavailable");
 const css=m[1],colors=Object.fromEntries([...zm[1].matchAll(/"([^"]+)": "([^"]+)"/g)].map(x=>[x[1],x[2]]));
 const start=py.indexOf("def render_stop_page_html("),offset=py.indexOf('return f"""',start);
 if(start<0||offset<0)throw Error("Python stop template unavailable");
 const tpl=py.slice(offset+11,py.indexOf('"""',offset+11));
 const avail=Array.from({length:43},(_,i)=>String(i+1)).join(",");
 const esc=v=>String(v??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#x27;");
 const cmp=(a,b)=>a<b?-1:a>b?1:0;
 const resultData=new Map();
 for(const id of ids){
  const existing=old.get(id),g=meta.get(id);
  if(!g)throw Error("No source metadata for "+id);
  if(existing&&existing.departures.some(v=>v.line==="43"))throw Error("Line 43 already generated at "+id);
  resultData.set(id,existing?JSON.parse(JSON.stringify(existing)):{
   stop_id:id,stop_name:g.name,platform:String(g.platform),departures:[],served_lines:[],legends:{}
  });
 }
 let count=0,servedAdded=0;
 for(const direction of line.directions){
  for(const tb of direction.timetables){
   if(!resultData.has(tb.stop_id))continue;
   const dest=resultData.get(tb.stop_id);
   if(Object.values(tb.departures).some(v=>v.length)){
     dest.served_lines.push({line:"43",main_direction:direction.name,page:"rozklady/43/"+tb.file});
     servedAdded++;
   }
   dest.legends["43"]=direction.legend||{};
   for(const [day,values] of Object.entries(tb.departures)){
    for(const time of values){
      if(!/^\d\d:\d\d$/.test(time))throw Error("Unexpected symbol in no-variant line 43 "+time);
      dest.departures.push({
        line:"43",main_direction:direction.name,display_direction:direction.name,
        direction_slug:direction.slug,page:"rozklady/43/"+tb.file,day_type:day,time,symbols:[]
      });
      count++;
    }
   }
  }
 }
 const elements=[];
 function renderStop(stop,g){
  const stopId=stop.stop_id,stopName=g.name||stop.stop_name,platform=g.platform||stop.platform,zone=g.zone||"Nieznana";
  const served=stop.served_lines.slice().sort((a,b)=>+a.line-+b.line||cmp(a.main_direction,b.main_direction)).map(item=>
    '\n<a class="line-card" href="../'+esc(item.page)+'">\n'+
    '<div class="line-row">\n<div class="line-number">'+esc(item.line)+'</div>\n'+
    '<div class="line-direction">\n'+esc(item.main_direction)+'\n</div>\n</div>\n</a>\n'
  ).join("\n")||'<div class="no-service">Brak przypisanych linii.</div>';
  const dayLabels=["workday","saturday","sunday","holiday"],cards={};
  for(const day of dayLabels){
    const arr=stop.departures.filter(item=>item.day_type===day).sort((a,b)=>cmp(a.time,b.time)||(+a.line-+b.line)||cmp(a.display_direction,b.display_direction));
    cards[day]=arr.map(item=>
      '\n<div class="departure-card">\n<a class="dep-line" href="../'+esc(item.page)+'">'+esc(item.line)+'</a>\n'+
      '<div class="dep-time">'+esc(item.time)+'</div>\n'+
      '<div class="dep-direction">'+esc(item.display_direction)+'</div>\n</div>\n'
    ).join("\n")||'<div class="no-service">Brak odjazdów.</div>';
  }
  const map={
    "escape(stop_id)":esc(stopId),"escape(stop_name)":esc(stopName),"escape(platform)":esc(platform),
    "escape(zone_color)":esc(colors[zone]||"#dddddd"),
    "escape(zone_label)":esc(zone!=="Nieznana"?"STREFA "+zone.toUpperCase():"STREFA NIEZNANA"),
    "escape(AVAILABLE_COURSE_LINES)":esc(avail),
    CSS_PRZYSTANEK:css,served_lines_html:served,
    workday_html:cards.workday,saturday_html:cards.saturday,sunday_html:cards.sunday,holiday_html:cards.holiday
  };
  return tpl.replace(/\{\{/g,"\uE111").replace(/\}\}/g,"\uE112")
   .replace(/\{([^{}]+)\}/g,(all,k)=>{if(!(k in map))throw Error("Unmapped generator token "+k);return map[k];})
   .replaceAll("\uE111","{").replaceAll("\uE112","}");
 }
 for(const id of ids){
   const dest=resultData.get(id);const g=meta.get(id);
   dest.departures.sort((a,b)=>cmp(a.day_type,b.day_type)||cmp(a.time,b.time)||cmp(String(a.line),String(b.line))||cmp(a.display_direction,b.display_direction));
   const html=renderStop(dest,g);
   if(!html.includes('data-course-available-lines="'+avail+'"'))throw Error("Missing support for line43 panel "+id);
   if(dest.departures.some(x=>x.line==="43")&&!html.includes('href="../rozklady/43/'))throw Error("No departures from line43 "+id);
   elements.push({path:"data/odjazdy/"+id+".json",mode:"100644",type:"blob",content:JSON.stringify(dest,null,2)});
   elements.push({path:"przystanki/"+id+".html",mode:"100644",type:"blob",content:html});
 }
 const tree=await tools.mcp__GitHub__create_tree({repository_full_name:repo,base_tree_sha:baseTree,tree_elements:elements});
 return {treeSha:tree.result.sha,chunkIndex,ids,stopCount:ids.length,files:elements.length,newDepartures:count,servedAdded,missingPrior:initiallyMissing,bytes:elements.reduce((n,x)=>n+x.content.length,0)};
})