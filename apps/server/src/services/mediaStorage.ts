import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Storage } from '@google-cloud/storage';

export interface MediaStorage {
  put(key:string,data:Buffer):Promise<void>;
  get(key:string):Promise<Buffer>;
  delete(key:string):Promise<void>;
}

// Storage keys are generated UUIDs, never user-supplied filenames. Another provider
// can implement this interface without changing attachment authorization routes.
export class LocalMediaStorage implements MediaStorage {
  constructor(private readonly root:string){}
  private path(key:string){return join(this.root,validKey(key));}
  async put(key:string,data:Buffer){await mkdir(this.root,{recursive:true});await writeFile(this.path(key),data,{flag:'wx'});}
  get(key:string){return readFile(this.path(key));}
  async delete(key:string){try{await unlink(this.path(key));}catch(cause:any){if(cause?.code!=='ENOENT')throw cause;}}
}

function validKey(key:string){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key))throw Error('INVALID_STORAGE_KEY');return key;}
export class GoogleCloudMediaStorage implements MediaStorage {
  constructor(private readonly bucketName:string,private readonly client:Storage=new Storage()){if(!bucketName.trim())throw Error('GCS_BUCKET_REQUIRED');}
  private file(key:string){return this.client.bucket(this.bucketName).file(`media/${validKey(key)}`);}
  async put(key:string,data:Buffer){await this.file(key).save(data,{resumable:false,preconditionOpts:{ifGenerationMatch:0}});}
  async get(key:string){const [data]=await this.file(key).download();return data;}
  async delete(key:string){try{await this.file(key).delete();}catch(cause){if((cause as {code?:number}).code!==404)throw cause;}}
}
const provider=process.env.MEDIA_STORAGE_PROVIDER??'local';
if(provider!=='local'&&provider!=='gcs')throw Error('INVALID_MEDIA_STORAGE_PROVIDER');
export const mediaStorage:MediaStorage=provider==='gcs'?new GoogleCloudMediaStorage(process.env.GCS_BUCKET??''):new LocalMediaStorage(process.env.MEDIA_STORAGE_DIR??'.uploads');

export function detectMime(data:Buffer):'image/png'|'image/jpeg'|'image/webp'|'application/pdf'|null{
  if(data.length>=24&&data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&data.toString('ascii',data.length-8,data.length-4)==='IEND')return 'image/png';
  if(data.length>=4&&data[0]===255&&data[1]===216&&data[2]===255&&data[data.length-2]===255&&data[data.length-1]===217)return 'image/jpeg';
  if(data.length>=16&&data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,12)==='WEBP'&&data.readUInt32LE(4)===data.length-8&&['VP8 ','VP8L','VP8X'].includes(data.toString('ascii',12,16)))return 'image/webp';
  if(data.length>=12&&data.toString('ascii',0,5)==='%PDF-'&&data.subarray(-1024).includes(Buffer.from('%%EOF')))return 'application/pdf';
  return null;
}
