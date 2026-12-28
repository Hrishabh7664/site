import {pool} from './db/clients.js';

export const settingKeys=['registration_open','maintenance_mode','anonymous_posts_enabled','messaging_enabled','uploads_enabled','competitive_enabled','posts_enabled','community_creation_enabled','auth_rate_multiplier','max_post_length','max_upload_bytes','terms','community_guidelines','moderation_policy','announcement'] as const;
export type SettingKey=typeof settingKeys[number];
export const defaults:Record<SettingKey,boolean|number|string>={
  registration_open:true,maintenance_mode:false,anonymous_posts_enabled:true,messaging_enabled:true,uploads_enabled:true,competitive_enabled:false,posts_enabled:true,community_creation_enabled:true,auth_rate_multiplier:1,
  max_post_length:4000,max_upload_bytes:5242880,terms:'',community_guidelines:'',moderation_policy:'',announcement:''
};
export async function setting<K extends SettingKey>(key:K):Promise<(typeof defaults)[K]>{
  const result=await pool.query('SELECT value FROM platform_settings WHERE key=$1',[key]);return (result.rows[0]?.value??defaults[key]) as (typeof defaults)[K];
}
export function validSetting(key:SettingKey,value:unknown){
  if(key==='max_post_length')return Number.isInteger(value)&&Number(value)>=100&&Number(value)<=10000;
  if(key==='max_upload_bytes')return Number.isInteger(value)&&Number(value)>=1024&&Number(value)<=5242880;
  if(key==='auth_rate_multiplier')return Number.isInteger(value)&&Number(value)>=1&&Number(value)<=5;
  if(['terms','community_guidelines','moderation_policy','announcement'].includes(key))return typeof value==='string'&&value.length<=20000;
  return typeof value==='boolean';
}
