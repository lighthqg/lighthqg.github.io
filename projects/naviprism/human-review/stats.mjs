export const GRADES = Object.freeze(['FAILED', 'BAD', 'PERFECT']);

export function ranks(values) {
  const sorted = values.map((value, i) => ({value, i})).sort((a,b) => a.value-b.value);
  const out = Array(values.length);
  for (let start=0; start<sorted.length;) {
    let end=start+1;
    while (end<sorted.length && sorted[end].value===sorted[start].value) end++;
    const rank=(start+1+end)/2;
    for (let j=start; j<end; j++) out[sorted[j].i]=rank;
    start=end;
  }
  return out;
}

export function pearson(a,b) {
  if (a.length!==b.length || a.length<2) return null;
  const ma=a.reduce((s,x)=>s+x,0)/a.length, mb=b.reduce((s,x)=>s+x,0)/b.length;
  let ab=0, aa=0, bb=0;
  for (let i=0;i<a.length;i++) { const x=a[i]-ma,y=b[i]-mb; ab+=x*y; aa+=x*x; bb+=y*y; }
  return aa===0 || bb===0 ? null : Math.max(-1, Math.min(1, ab/Math.sqrt(aa*bb)));
}

export function statistics(human, automatic) {
  if (!human.length || human.length!==automatic.length || [...human,...automatic].some(g=>!GRADES.includes(g)))
    throw new Error('Expected equally sized, nonempty arrays of valid grades.');
  const matrix=GRADES.map(()=>[0,0,0]);
  human.forEach((g,i)=>matrix[GRADES.indexOf(g)][GRADES.indexOf(automatic[i])]++);
  const n=human.length, matches=matrix.reduce((s,row,i)=>s+row[i],0), observed=matches/n;
  const h=matrix.map(row=>row.reduce((s,v)=>s+v,0));
  const a=GRADES.map((_,j)=>matrix.reduce((s,row)=>s+row[j],0));
  const expected=h.reduce((s,v,i)=>s+v*a[i],0)/(n*n);
  return {n,matches,agreement:observed,kappa:expected===1?null:(observed-expected)/(1-expected),
    spearman:pearson(ranks(human.map(g=>GRADES.indexOf(g))),ranks(automatic.map(g=>GRADES.indexOf(g)))),
    confusionMatrix:matrix,gradeOrder:[...GRADES],humanCounts:h,automaticCounts:a};
}

export function isComplete(study, ratings) {
  return study.cases.every(c=>GRADES.includes(ratings?.[c.caseId]?.grade));
}

export function validateSession(value, study) {
  if (!value || value.studyId!==study.studyId || value.sampleSha256!==study.sampleSha256 ||
      typeof value.reviewer!=='string' || !value.reviewer.trim() || value.reviewer.length>60 ||
      typeof value.startedAt!=='string' || !Number.isFinite(Date.parse(value.startedAt)) ||
      !value.ratings || typeof value.ratings!=='object' || Array.isArray(value.ratings))
    throw new Error('评分文件与本次研究不匹配或格式无效。');
  const ids=new Set(study.cases.map(c=>c.caseId));
  for (const [key,r] of Object.entries(value.ratings)) {
    if (!ids.has(key) || !r || (r.grade!==null && !GRADES.includes(r.grade)) ||
        typeof r.note!=='string' || r.note.length>2000 || typeof r.uncertain!=='boolean' ||
        typeof r.updatedAt!=='string' || !Number.isFinite(Date.parse(r.updatedAt)))
      throw new Error('评分记录含有无效条目。');
  }
  if (value.submittedAt && (!Number.isFinite(Date.parse(value.submittedAt)) || !isComplete(study,value.ratings)))
    throw new Error('已提交记录必须包含全部有效评分。');
  return {studyId:study.studyId,sampleSha256:study.sampleSha256,reviewer:value.reviewer.trim(),
    startedAt:value.startedAt,submittedAt:value.submittedAt||null,
    ratings:structuredClone(value.ratings),cursor:Math.max(0,Math.min(study.cases.length-1,Number.isInteger(value.cursor)?value.cursor:0))};
}
