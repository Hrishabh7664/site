import {pool,redis} from '../db/clients.js';
import {digest} from '../auth.js';
import {GUILD_MASTER_EMAIL,sendAdminCode} from '../adminSecurity.js';

const password=process.env.ADMIN_BOOTSTRAP_PASSWORD;
if(!password||Array.from(password).length<16||Array.from(password).length>256)throw Error('ADMIN_BOOTSTRAP_PASSWORD must be 16 to 256 characters');
try{
  const existing=await pool.query('SELECT id,role,email_verified_at FROM users WHERE lower(email)=$1',[GUILD_MASTER_EMAIL]);
  if(existing.rowCount&&existing.rows[0].role!=='super_admin')throw Error('Designated email is already assigned to another account');
  if(existing.rows[0]?.email_verified_at){process.stdout.write('Guild Master already verified; no account changes made.\n');}
  else{
    let id=existing.rows[0]?.id as string|undefined;
    if(!id){const created=await pool.query(`INSERT INTO users(username,email,password_hash,name,first_name,last_name,visible_name,avatar_url,flair,role,privacy_profile)
      VALUES('guild_master',$1,$2,'Guild Master','Guild','Master','Guild Master','','Guild Master','super_admin','private') RETURNING id`,[GUILD_MASTER_EMAIL,await digest(password)]);id=created.rows[0].id;}
    const sent=await sendAdminCode(id!,'bootstrap');process.stdout.write(sent?'Verification code sent to the designated administrator mailbox.\n':'A recent verification code is still valid.\n');
  }
}finally{await pool.end();redis.disconnect();}
