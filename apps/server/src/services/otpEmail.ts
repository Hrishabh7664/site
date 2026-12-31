export type EmailPurpose='verify_email'|'recover_password'|'moderation_appeal';

export function otpEmail(purpose:EmailPurpose,code:string){
  const verification=purpose==='verify_email';
  const subject=verification?'Verify your Guild account':purpose==='moderation_appeal'?'Confirm your Guild appeal':'Reset your Guild password';
  const action=verification?'verify your college email and activate your Guild account':purpose==='moderation_appeal'?'submit a moderation appeal':'reset your Guild password';
  const text=`Guild\n\nUse this code to ${action}: ${code}\n\nThis code expires in 5 minutes. Do not share it with anyone. If you did not request this email, you can ignore it.\n`;
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:0;padding:28px;background:#f7f4ef;color:#24211e;font-family:Arial,sans-serif"><main style="max-width:480px;margin:auto;padding:28px;background:#fff;border-radius:16px"><strong style="font-size:22px">Guild</strong><h1 style="font-size:20px">${subject}</h1><p>Use this code to ${action}:</p><p style="font-size:32px;font-weight:700;letter-spacing:8px">${code}</p><p>This code expires in <strong>5 minutes</strong>.</p><p>Do not share this code with anyone. If you did not request this email, you can ignore it.</p></main></body></html>`;
  return {subject,text,html};
}
