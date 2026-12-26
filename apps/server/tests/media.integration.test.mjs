import test from 'node:test';
import assert from 'node:assert/strict';

const base=process.env.TEST_API_BASE??'http://localhost:8080',mailpit=process.env.TEST_MAILPIT_BASE??'http://localhost:8025',domain=process.env.TEST_COLLEGE_DOMAIN;
if(!domain)throw Error('TEST_COLLEGE_DOMAIN is required');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
test('validated local upload, authorized download and cleanup after deletion',{timeout:30000},async()=>{
  const email=`test.media${Date.now()}_it_2025@${domain}`;
  assert.equal((await call('/auth/register','POST',{email,password:'Media-Test-2026!',name:'Media Student',visibleName:`Media${Date.now().toString().slice(-5)}`})).status,202);
  const mail=await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);const code=/\b\d{6}\b/.exec(await mail.text())?.[0];assert.ok(code);
  const verified=await call('/auth/verification/confirm','POST',{email,code});assert.equal(verified.status,200);const token=verified.data.token;
  const pdf=Buffer.from('%PDF-1.4\n%%EOF');
  const upload=await fetch(`${base}/api/media`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/octet-stream','X-File-Name':'../private.pdf'},body:pdf});assert.equal(upload.status,201);const asset=await upload.json();assert.equal(asset.filename,'.._private.pdf');
  assert.equal((await fetch(`${base}/api/media/${asset.id}`)).status,401);
  const read=await fetch(`${base}/api/media/${asset.id}`,{headers:{Authorization:`Bearer ${token}`}});assert.equal(read.status,200);assert.deepEqual(Buffer.from(await read.arrayBuffer()),pdf);
  const rejected=await fetch(`${base}/api/media`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/octet-stream'},body:Buffer.from('<script>bad</script>')});assert.equal(rejected.status,400);
  assert.equal((await call(`/media/${asset.id}`,'DELETE',undefined,token)).status,200);
  assert.equal((await fetch(`${base}/api/media/${asset.id}`,{headers:{Authorization:`Bearer ${token}`}})).status,404);
});
