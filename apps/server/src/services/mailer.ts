import nodemailer from 'nodemailer';

export interface Mailer {
  send(to:string,subject:string,text:string,html?:string):Promise<void>;
  verify():Promise<void>;
}

export const emailProvider=process.env.EMAIL_PROVIDER??'mailpit';
if(emailProvider!=='mailpit'&&emailProvider!=='smtp')throw Error('EMAIL_PROVIDER must be mailpit or smtp');
const smtp=emailProvider==='smtp';
const host=smtp?process.env.SMTP_HOST?.trim():'mailpit';
const port=smtp?Number(process.env.SMTP_PORT):1025;
const secure=smtp?process.env.SMTP_SECURE==='true':false;
const user=process.env.SMTP_USER?.trim();
const pass=process.env.SMTP_PASS||process.env.SMTP_PASSWORD;
const from=(process.env.SMTP_FROM||process.env.MAIL_FROM||'CampusVerse <no-reply@local.test>').trim();
if(smtp&&(!host||!Number.isInteger(port)||port<1||port>65535||!user||!pass||!from||from.includes('@local.test'))){
  throw Error('SMTP mode requires SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM');
}
const transport=nodemailer.createTransport({host,port,secure,requireTLS:smtp&&!secure,tls:{rejectUnauthorized:true},auth:smtp?{user,pass}:undefined});

export const mailer:Mailer={
  async send(to,subject,text,html){await transport.sendMail({from,to,subject,text,html});},
  async verify(){await transport.verify();}
};
