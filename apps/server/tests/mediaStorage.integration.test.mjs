import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GoogleCloudMediaStorage, LocalMediaStorage, detectMime } from '../dist/services/mediaStorage.js';

test('local and GCS providers use safe private keys with matching byte semantics',async()=>{
  const root=await mkdtemp(join(tmpdir(),'campus-media-'));
  const objects=new Map();const calls=[];
  const cloud=new GoogleCloudMediaStorage('private-bucket',{bucket(name){assert.equal(name,'private-bucket');return {file(key){calls.push(key);return {async save(data,options){assert.equal(options.resumable,false);assert.equal(options.preconditionOpts.ifGenerationMatch,0);objects.set(key,Buffer.from(data));},async download(){return [objects.get(key)];},async delete(){objects.delete(key);}};}};}});
  const local=new LocalMediaStorage(root),key=randomUUID(),data=Buffer.from('%PDF-1.4\n%%EOF');
  try{
    assert.equal(detectMime(data),'application/pdf');
    for(const storage of [local,cloud]){await storage.put(key,data);assert.deepEqual(await storage.get(key),data);await storage.delete(key);}
    assert.deepEqual(calls,[`media/${key}`,`media/${key}`,`media/${key}`]);
    await assert.rejects(cloud.put('../escape',data),/INVALID_STORAGE_KEY/);
    await assert.rejects(local.put('../escape',data),/INVALID_STORAGE_KEY/);
  }finally{await rm(root,{recursive:true,force:true});}
});
