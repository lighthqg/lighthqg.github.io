import {GRADES,statistics,isComplete,validateSession} from './stats.mjs';

const $=id=>document.getElementById(id);
const label={PERFECT:'Perfect',BAD:'Bad',FAILED:'Failed'};
let study,session,answers=null,resultStats=null,saveOk=true,fetching=false;
const now=()=>new Date().toISOString();
const key=id=>`naviprism-human-review:${study.studyId}:${id}`;
function notice(message,error=false) { $('notice').textContent=message; $('notice').hidden=!message; $('notice').classList.toggle('error',error); }
function show(section) { for(const id of ['welcome','workspace','results']) $(id).hidden=id!==section; $('loading').hidden=true; }
function node(tag,text,className) {const el=document.createElement(tag);if(text!=null)el.textContent=text;if(className)el.className=className;return el;}
function persist() {
  try {localStorage.setItem(key(session.reviewer),JSON.stringify(session));saveOk=true;$('save-state').textContent='已保存到本机';return true;}
  catch {saveOk=false;$('save-state').textContent='保存失败';notice('本机保存失败。请先导出草稿；释放浏览器存储空间后再继续。',true);return false;}
}
function count(){return study.cases.filter(c=>GRADES.includes(session.ratings[c.caseId]?.grade)).length;}
function blankRating(){return {grade:null,note:'',uncertain:false,updatedAt:now()};}
function updateRating() {
  if(session.submittedAt) return;
  const id=study.cases[session.cursor].caseId;
  session.ratings[id]={grade:document.querySelector('input[name=grade]:checked')?.value||null,
    uncertain:$('uncertain').checked,note:$('note').value,updatedAt:now()};
  persist();updateProgress();
}
function updateProgress(){
  const n=count();$('progress').value=n;$('progress-text').textContent=`已评分 ${n} / ${study.sampleSize}`;
  $('finish').disabled=!isComplete(study,session.ratings)||Boolean(session.submittedAt);
  $('finish').textContent=n===study.sampleSize?'提交 50 条评分，查看结果':`还差 ${study.sampleSize-n} 条评分`;
  $('previous').disabled=session.cursor===0;$('next').disabled=session.cursor===study.cases.length-1;
  for(const [i,button] of [...$('case-grid').children].entries()) {
    const r=session.ratings[study.cases[i].caseId],done=GRADES.includes(r?.grade);
    button.textContent=`${String(i+1).padStart(2,'0')}${done?(r.uncertain?' ?':' ✓'):''}`;
    button.classList.toggle('done',done);button.setAttribute('aria-current',String(i===session.cursor));
    button.setAttribute('aria-label',`案例 ${i+1}，${done?'已评分':'未评分'}${r?.uncertain?'，不确定':''}`);
  }
}
function renderCase(index,focus=false){
  if(session.submittedAt) return;
  session.cursor=Math.max(0,Math.min(study.cases.length-1,index));persist();
  const c=study.cases[session.cursor],r=session.ratings[c.caseId]||blankRating();
  $('reviewer-label').textContent=`评审 ${session.reviewer} · 自动结果未揭晓`;
  $('case-title').textContent=`案例 ${String(session.cursor+1).padStart(2,'0')} / ${study.sampleSize}`;
  $('scope').textContent='Whole';$('instruction').textContent=c.instruction;
  $('video').pause();$('media-error').hidden=true;$('video').src=c.video;$('video').load();
  $('video').playbackRate=Number($('speed').value);
  $('map-error').hidden=true;$('map').src=c.map;$('map-link').href=c.map;
  $('requirements').replaceChildren(...c.requirements.map(j=>node('li',`${j.id}: ${j.text}`)));
  document.querySelectorAll('input[name=grade]').forEach(input=>input.checked=input.value===r.grade);
  $('note').value=r.note;$('uncertain').checked=r.uncertain;
  updateProgress();if(focus){$('case-title').focus({preventScroll:true});window.scrollTo({top:0,behavior:'smooth'});}
}
function start(reviewer){
  const saved=localStorage.getItem(key(reviewer));
  session=saved?validateSession(JSON.parse(saved),study):{
    studyId:study.studyId,sampleSha256:study.sampleSha256,reviewer,startedAt:now(),submittedAt:null,ratings:{},cursor:0};
  answers=null;resultStats=null;
  if(!persist())return;
  notice('');
  if(session.submittedAt) {show('results');renderResultShell();loadAnswers();}
  else {show('workspace');renderCase(session.cursor);}
}
function freeze(){
  if(session.submittedAt||!isComplete(study,session.ratings))return;
  session.submittedAt=now();
  if(!persist()){session.submittedAt=null;return;}
  $('submit-dialog').close();$('video').pause();show('results');renderResultShell();loadAnswers();window.scrollTo(0,0);
}
function renderResultShell(){
  const uncertain=Object.values(session.ratings).filter(r=>r.uncertain).length;
  $('result-subtitle').textContent=`评审 ${session.reviewer} · 已提交 ${count()} 条 Whole 评级 · ${uncertain} 条标记为不确定。`;
  $('metrics').replaceChildren();$('comparison').hidden=true;$('csv-export').disabled=true;
  $('retry-results').hidden=true;$('study-id').textContent=`研究版本：${study.studyId}`;
}
async function loadAnswers(){
  // Do not request the key until all human ratings are durably saved and locked.
  if(!session?.submittedAt||!isComplete(study,session.ratings)||fetching)return;
  fetching=true;notice('评分已锁定，正在加载自动结果…');
  try {
    const response=await fetch('../replays/data.js',{cache:'no-store'});
    if(!response.ok)throw new Error('自动结果暂时无法加载');
    const script=await response.text();
    const json=script.match(/^\s*window\.NAVI(?:PRISM|PROBE)_REPLAYS\s*=\s*([\s\S]*);\s*$/);
    if(!json)throw new Error('公开网站的数据格式发生变化');
    const models=JSON.parse(json[1]);
    const selected=study.cases.map(c=>{
      const parts=c.video.match(/\/media\/([^/]+)\/([^/]+)\.mp4$/);
      const model=parts&&models.find(m=>m.id===parts[1]);
      const r=model?.runs.find(r=>r.id===parts[2]);
      if(!r||r.scope!=='WHOLE'||!GRADES.includes(r.grade))throw new Error('公开网站缺少对应案例');
      return {caseId:c.caseId,model:model.name,modelId:model.id,runId:r.id,episode:r.episode,
        scope:r.scope,grade:r.grade,explanation:r.gradeExplanation,judgements:r.judgements};
    });
    const fingerprint=selected.map(a=>`${a.caseId}|${a.modelId}|${a.runId}|${a.grade}`).join('\n');
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(fingerprint));
    const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    if(hash!==study.referenceGradesSha256)throw new Error('网站自动评级已变更，需研究负责人核对冻结版本');
    const map=new Map(selected.map(c=>[c.caseId,c]));
    answers=map;
    resultStats=statistics(study.cases.map(c=>session.ratings[c.caseId].grade),study.cases.map(c=>answers.get(c.caseId).grade));
    renderResults();notice('');
  }catch(error){notice(`${error.message}。你的 50 条评分已经保存并锁定，可先下载 JSON，稍后重试。`,true);$('retry-results').hidden=false;}
  finally{fetching=false;}
}
function metric(title,value,caption){const el=node('div',null,'metric');el.append(node('span',title),node('strong',value),node('small',caption));return el;}
const number=x=>x===null?'不可计算':x.toFixed(3);
function renderResults(){
  const s=resultStats,uncertain=Object.values(session.ratings).filter(r=>r.uncertain).length;
  $('metrics').replaceChildren(
    metric('评级一致率',`${(s.agreement*100).toFixed(1)}%`,`${s.matches} / ${s.n} 条评级相同`),
    metric('Spearman 相关系数 ρ',number(s.spearman),'按 Failed < Bad < Perfect 排序'),
    metric('Cohen’s κ',number(s.kappa),'扣除随机一致部分，不加权'),
    metric('不确定评分',String(uncertain),'保留在统计中，未自动排除'));
  const table=node('table'),thead=node('thead'),head=node('tr');
  head.append(node('th','人工 / 自动'),...GRADES.map(g=>node('th',label[g])));thead.append(head);
  const body=node('tbody');s.confusionMatrix.forEach((row,i)=>{const tr=node('tr');tr.append(node('th',label[GRADES[i]]));row.forEach((v,j)=>tr.append(node('td',String(v),i===j?'diagonal':'')));body.append(tr);});
  table.append(thead,body);$('matrix').replaceChildren(table);$('comparison').hidden=false;$('csv-export').disabled=false;$('retry-results').hidden=true;renderComparisons();
}
function renderComparisons(){
  const rows=[];
  for(const c of study.cases){
    const r=session.ratings[c.caseId],a=answers.get(c.caseId),match=r.grade===a.grade;
    if($('only-differences').checked&&match)continue;
    const item=node('details',null,'comparison-row'),summary=node('summary');
    summary.append(node('strong',c.caseId),node('span',`人工 ${label[r.grade]}`,'grade-pill'),node('span',`自动 ${label[a.grade]}`,'grade-pill'),node('span',match?'一致':'不一致',match?'match':'mismatch'));
    if(r.uncertain)summary.append(node('span','不确定','badge'));
    const content=node('div',null,'detail-body');content.append(node('p',`${a.model} · Episode ${a.episode} · ${a.runId}`,'muted'),node('p',c.instruction));
    if(r.note)content.append(node('p',`你的备注：${r.note}`));
    if(a.explanation)content.append(node('p',`自动评级说明：${a.explanation}`));
    const checks=node('ul');for(const j of a.judgements)checks.append(node('li',`${j.id} · ${j.outcome} · ${j.requirement}${j.reason?' — '+j.reason:''}`));content.append(checks);
    const link=node('a','在原网站查看完整证据');link.href=`../?model=${encodeURIComponent(a.modelId)}&run=${encodeURIComponent(a.runId)}#model-replays`;link.target='_blank';link.rel='noopener';content.append(link);
    item.append(summary,content);rows.push(item);
  }
  $('result-list').replaceChildren(...(rows.length?rows:[node('p','没有不一致的评级。','muted')]));
}
function payload(){
  return {...structuredClone(session),exportedAt:now(),protocol:{
    ratingUnit:study.ratingUnit,seed:study.seed,sourceUrl:study.sourceUrl,sourceSha256:study.sourceSha256,
    sampleSha256:study.sampleSha256,referenceGradesSha256:study.referenceGradesSha256,
    populationSize:study.populationSize,gallerySize:study.gallerySize,
    sampling:study.sampling,gradeOrder:GRADES,uncertainPolicy:'included; report separately',
    blindedTo:'automatic grades and judgement outcomes; model identity can appear in video',
    storage:'browser localStorage; no server collection'},
    automaticResults:answers?study.cases.map(c=>answers.get(c.caseId)):null,
    statistics:resultStats,answersRevealed:Boolean(answers)};
}
function download(contents,suffix,type){
  const safe=session.reviewer.replace(/[^\p{L}\p{N}_-]/gu,'_').slice(0,40)||'reviewer';
  const blob=new Blob([contents],{type}),url=URL.createObjectURL(blob),a=node('a');
  a.href=url;a.download=`${study.studyId}_${safe}_${session.submittedAt?'submitted':'draft'}.${suffix}`;
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function exportJSON(){download(JSON.stringify(payload(),null,2),'json','application/json');}
function cell(value){let s=value==null?'':String(value);if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
function exportCSV(){
  if(!answers||!session.submittedAt)return;
  const rows=[['study_id','reviewer','case_id','model','run_id','scope','instruction','human_grade','automatic_grade','agreement','uncertain','note','rated_at','submitted_at']];
  for(const c of study.cases){const r=session.ratings[c.caseId],a=answers.get(c.caseId);rows.push([study.studyId,session.reviewer,c.caseId,a.model,a.runId,c.scope,c.instruction,r.grade,a.grade,r.grade===a.grade,r.uncertain,r.note,r.updatedAt,session.submittedAt]);}
  download('\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n'),'csv','text/csv;charset=utf-8');
}
async function initialize(){
  try{
    const response=await fetch('./questions.json',{cache:'no-store'});if(!response.ok)throw new Error('案例加载失败，请刷新重试。');
    study=await response.json();
    if(study.sampleSize!==50||study.cases?.length!==50||new Set(study.cases.map(c=>c.caseId)).size!==50||study.cases.some(c=>c.scope!=='WHOLE'))throw new Error('抽样数据不完整或不是 Whole。');
    for(const [i] of study.cases.entries()){const b=node('button',String(i+1));b.type='button';b.addEventListener('click',()=>renderCase(i,true));$('case-grid').append(b);}
    $('start-form').addEventListener('submit',e=>{e.preventDefault();const id=$('reviewer').value.trim();if(!id){$('reviewer').focus();return;}try{start(id);}catch(error){notice(`无法恢复评分：${error.message}。请保留原文件，不要覆盖旧评分。`,true);}});
    $('import-file').addEventListener('change',async e=>{
      const file=e.target.files[0];if(!file)return;
      try{if(file.size>2_000_000)throw new Error('文件过大');const imported=validateSession(JSON.parse(await file.text()),study);
        const existing=localStorage.getItem(key(imported.reviewer));
        if(existing&&validateSession(JSON.parse(existing),study).submittedAt)throw new Error('该代号已有锁定记录，不能覆盖。请用同一代号继续查看结果。');
        if(existing&&!confirm('当前浏览器已有该代号的草稿，是否以导入文件替换？'))return;
        localStorage.setItem(key(imported.reviewer),JSON.stringify(imported));$('reviewer').value=imported.reviewer;start(imported.reviewer);
      }catch(error){notice(`无法导入：${error.message}`,true);}finally{e.target.value='';}
    });
    document.querySelectorAll('input[name=grade]').forEach(el=>el.addEventListener('change',updateRating));
    $('uncertain').addEventListener('change',updateRating);$('note').addEventListener('input',updateRating);
    $('previous').addEventListener('click',()=>renderCase(session.cursor-1,true));$('next').addEventListener('click',()=>renderCase(session.cursor+1,true));
    $('finish').addEventListener('click',()=>{if(!isComplete(study,session.ratings))return;const n=Object.values(session.ratings).filter(r=>r.uncertain).length;$('confirm-summary').textContent=`50 / 50 已评分，其中 ${n} 条标记不确定。`;$('submit-dialog').showModal();});
    $('cancel-submit').addEventListener('click',()=>$('submit-dialog').close());$('confirm-submit').addEventListener('click',freeze);
    $('speed').addEventListener('change',()=>{$('video').playbackRate=Number($('speed').value);});
    $('video').addEventListener('loadedmetadata',()=>{$('video').playbackRate=Number($('speed').value);$('media-error').hidden=true;});
    $('video').addEventListener('error',()=>{$('media-error').hidden=false;});$('map').addEventListener('error',()=>{$('map-error').hidden=false;});
    $('retry-video').addEventListener('click',()=>{$('media-error').hidden=true;$('video').load();});
    $('draft-export').addEventListener('click',exportJSON);$('json-export').addEventListener('click',exportJSON);$('csv-export').addEventListener('click',exportCSV);
    $('retry-results').addEventListener('click',loadAnswers);$('only-differences').addEventListener('change',renderComparisons);
    window.addEventListener('storage',e=>{if(session&&e.key===key(session.reviewer)&&e.newValue){notice('另一标签页更新了同一评审的记录。请刷新后继续，避免覆盖。',true);document.querySelectorAll('#workspace input,#workspace textarea,#workspace button').forEach(el=>el.disabled=true);}});
    show('welcome');
  }catch(error){$('loading').textContent=error.message;notice(error.message,true);}
}
initialize();
